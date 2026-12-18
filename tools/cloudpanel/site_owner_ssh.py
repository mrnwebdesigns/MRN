#!/usr/bin/python3
"""Enroll CloudPanel site-owner SSH keys and serve their public halves."""

import argparse
from collections import Counter
from contextlib import closing
from dataclasses import asdict, dataclass
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import sqlite3
import stat
import subprocess
import sys
import tempfile
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from uuid import UUID


DATABASE = Path("/home/clp/htdocs/app/data/db.sq3")
STATE = Path("/var/lib/mrn-cloudpanel-site-ssh")
CONFIG = Path("/etc/mrn/cloudpanel-site-ssh.json")
PUBLIC_KEYS = Path("/etc/ssh/mrn-cloudpanel-site-owner-keys")
OP_ACCOUNT = "mrnwebdesigns.1password.com"
INFISICAL_URL = "https://app.infisical.com/api"
SECRET_ENV = "prod"
SECRET_PATH = "/sites"
RESERVED = {"root", "clp", "kyle", "mrn-ops", "mrndev-stack-manager"}
USER = re.compile(r"[a-z][-a-z0-9_]{2,31}")
DOMAIN_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
DOMAIN = re.compile(rf"(?:{DOMAIN_LABEL}\.)+{DOMAIN_LABEL}")
OP_ID = re.compile(r"[a-z0-9]{26}")
ED25519_PUBLIC = re.compile(r"ssh-ed25519 [A-Za-z0-9+/]{68}")


class EnrollmentError(ValueError):
    pass


@dataclass(frozen=True)
class Site:
    id: int
    domain: str
    user: str
    created_at: str


@dataclass(frozen=True)
class Owner:
    site: Site
    uid: int
    home_device: int
    home_inode: int

    @property
    def binding(self):
        record = json.dumps(asdict(self), sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(record.encode()).hexdigest()


def inventory():
    with closing(sqlite3.connect(DATABASE.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
        return [
            Site(*row) for row in db.execute(
                "SELECT id, domain_name, user, created_at FROM site ORDER BY id"
            )
        ]


def unique_sites(sites):
    by_user = Counter(site.user for site in sites)
    by_domain = Counter(str(site.domain).lower() for site in sites)
    return [
        site for site in sites if isinstance(site.user, str)
        and USER.fullmatch(site.user) and site.user not in RESERVED
        and isinstance(site.domain, str) and len(site.domain) <= 253
        and isinstance(site.created_at, str) and bool(site.created_at)
        and DOMAIN.fullmatch(site.domain)
        and by_user[site.user] == by_domain[site.domain] == 1
    ]


def resolve_owner(site):
    account = pwd.getpwnam(site.user)
    home = Path("/home") / site.user
    if account.pw_uid < 1000 or Path(account.pw_dir) != home or home.resolve() != home:
        raise EnrollmentError("unexpected Linux account or home")
    info = home.stat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != account.pw_uid:
        raise EnrollmentError("site home owner differs")
    return Owner(site, account.pw_uid, info.st_dev, info.st_ino)


def trusted(path, *, directory=False, private=False):
    info = path.lstat()
    expected = stat.S_ISDIR if directory else stat.S_ISREG
    mask = 0o077 if private else 0o022
    if not expected(info.st_mode) or info.st_uid != 0 or info.st_mode & mask:
        raise EnrollmentError("unexpected ownership, type or permissions")
    return path


def create_file(path, value, mode=0o600):
    # Link into place without clobbering an existing target, including a symlink.
    with tempfile.NamedTemporaryFile(dir=path.parent) as staged:
        os.fchmod(staged.fileno(), mode)
        staged.write(value.encode())
        staged.flush()
        os.fsync(staged.fileno())
        os.link(staged.name, path)
    parent = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(parent)
    finally:
        os.close(parent)


def public_key(private):
    if not isinstance(private, str) or not private.startswith(
        "-----BEGIN OPENSSH PRIVATE KEY-----\n"
    ):
        raise EnrollmentError("OpenSSH private key unavailable")
    # An unlinked file gives OpenSSH the mode-0600 descriptor it requires.
    file = (
        os.fdopen(os.memfd_create("mrn-cloudpanel-ssh"), "w+b")
        if hasattr(os, "memfd_create") else tempfile.TemporaryFile()
    )
    with file as key:
        os.fchmod(key.fileno(), 0o600)
        key.write((private.rstrip() + "\n").encode())
        key.seek(0)
        result = subprocess.run(
            ["/usr/bin/ssh-keygen", "-y", "-P", "", "-f", f"/dev/fd/{key.fileno()}"],
            pass_fds=(key.fileno(),), stdin=subprocess.DEVNULL, capture_output=True,
            text=True, timeout=10,
        )
    public = " ".join(result.stdout.split()[:2])
    if result.returncode or not ED25519_PUBLIC.fullmatch(public):
        raise EnrollmentError("invalid ed25519 identity")
    return public


def cached_public(path):
    public = trusted(path).read_text().strip()
    if not ED25519_PUBLIC.fullmatch(public):
        raise EnrollmentError("invalid installed public key")
    return public


def authorize(user):
    if PUBLIC_KEYS.exists():
        trusted(PUBLIC_KEYS, directory=True)
        for site in unique_sites(inventory()):
            if site.user == user:
                owner = resolve_owner(site)
                key = PUBLIC_KEYS / (owner.binding + ".pub")
                if key.exists() and not key.with_suffix(".revoked").exists():
                    print(cached_public(key))
                return


class RecoveryVault:
    def __init__(self, config, token):
        self.vault = config["op_vault_id"]
        identity = config["op_service_account_id"]
        if not OP_ID.fullmatch(self.vault) or not re.fullmatch(r"[A-Za-z0-9]{26}", identity):
            raise EnrollmentError("explicit 1Password vault and service account IDs required")
        self.env = {
            "PATH": "/usr/local/bin:/usr/bin:/bin",
            "HOME": str(STATE),
            "OP_ACCOUNT": OP_ACCOUNT,
            "OP_SERVICE_ACCOUNT_TOKEN": token,
        }
        binary = Path(config.get("op_binary", "/usr/local/bin/op"))
        if not binary.is_absolute():
            raise EnrollmentError("1Password CLI requires an absolute path")
        self.binary = str(trusted(binary.resolve()))
        who = self.run("whoami")
        if (who.get("url", "").removeprefix("https://").rstrip("/") != OP_ACCOUNT
                or who.get("user_uuid") != identity):
            raise EnrollmentError("1Password service account mismatch")

    def run(self, *args):
        result = subprocess.run(
            [self.binary, *args, "--format=json"], env=self.env,
            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=40,
        )
        if result.returncode:
            raise EnrollmentError("1Password operation failed")
        return json.loads(result.stdout)

    def get_or_create(self, owner, attempt):
        title = f"CloudPanel SSH - {owner.site.domain} - {owner.site.user} - {owner.binding[:16]}"
        binding = {
            "mrn_cloudpanel_binding": owner.binding,
            "mrn_domain": owner.site.domain,
            "mrn_site_user": owner.site.user,
        }
        rows = self.run("item", "list", "--vault", self.vault)
        matches = [row for row in rows if row.get("title") == title]
        if len(matches) > 1:
            raise EnrollmentError("ambiguous 1Password recovery item")
        if matches:
            item_id = matches[0]["id"]
        else:
            if attempt.exists():
                raise EnrollmentError("previous 1Password create unconfirmed; reconcile the recovery vault")
            create_file(attempt, owner.binding + "\n")
            item_id = self.run(
                "item", "create", "--vault", self.vault, "--category=SSH Key",
                "--title", title, "--ssh-generate-key=ed25519", "--tags=mrn-cloudpanel-site-ssh",
                *[f"{key}[text]={value}" for key, value in binding.items()],
            )["id"]
        if not OP_ID.fullmatch(item_id):
            raise EnrollmentError("invalid 1Password item ID")
        item = self.run("item", "get", item_id, "--vault", self.vault)
        fields = {field["id"]: field for field in item["fields"]}
        labels = {field.get("label"): field.get("value") for field in item["fields"]}
        if (item.get("vault", {}).get("id") != self.vault or item.get("title") != title
                or item.get("category") != "SSH_KEY"
                or any(labels.get(key) != value for key, value in binding.items())):
            raise EnrollmentError("1Password recovery item binding differs")
        private = fields["private_key"]
        return item_id, private.get("ssh_formats", {}).get("openssh", {}).get(
            "value", private.get("value")
        )


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class SecretStore:
    def __init__(self, project, client):
        self.project = str(UUID(project))
        self.opener = build_opener(NoRedirect, ProxyHandler({}))
        self.token = self.request("/v1/auth/universal-auth/login", payload={
            "clientId": str(UUID(client["clientId"])),
            "clientSecret": client["clientSecret"],
        })["accessToken"]

    def request(self, path, *, query=None, payload=None):
        url = INFISICAL_URL + path
        if query:
            url += "?" + urlencode(query)
        headers = {"Accept": "application/json"}
        if path != "/v1/auth/universal-auth/login":
            headers["Authorization"] = "Bearer " + self.token
        if payload is not None:
            headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode() if payload is not None else None
        try:
            with self.opener.open(Request(url, data=body, headers=headers), timeout=15) as result:
                return json.load(result)
        except HTTPError as error:
            status = error.code
            error.close()
            if status == 404 and query is not None:
                return None
            raise EnrollmentError(f"Infisical operation failed (HTTP {status})") from None

    def ensure(self, owner, private, expected):
        name = f"SSH_KEY_CLOUDPANEL_{owner.binding.upper()}"
        path = "/v4/secrets/" + name
        location = {
            "projectId": self.project, "environment": SECRET_ENV,
            "secretPath": SECRET_PATH, "type": "shared",
        }
        query = {**location, "expandSecretReferences": "false", "includeImports": "false"}
        result = self.request(path, query=query)
        if result is None:
            self.request(path, payload={
                **location, "secretValue": private.rstrip() + "\n",
                "secretComment": f"CloudPanel {owner.site.domain} / {owner.site.user}",
                "skipMultilineEncoding": True,
            })
            result = self.request(path, query=query)
        secret = (result or {}).get("secret", {})
        if (secret.get("secretKey") != name or secret.get("environment") != SECRET_ENV
                or secret.get("secretPath") != SECRET_PATH or secret.get("type") != "shared"
                or public_key(secret.get("secretValue")) != expected):
            raise EnrollmentError("Infisical key readback differs; existing secret preserved")
        return name


def enroll(owner, recovery, secrets):
    key = PUBLIC_KEYS / (owner.binding + ".pub")
    if key.with_suffix(".revoked").exists():
        return
    if key.exists():
        cached_public(key)
        return
    journal = STATE / f"site-{owner.site.id}.binding"
    if not journal.exists():
        create_file(journal, owner.binding + "\n")
    if trusted(journal, private=True).read_text().strip() != owner.binding:
        raise EnrollmentError("previously enrolled CloudPanel row changed; operator review required")
    op_item, private = recovery.get_or_create(owner, STATE / (owner.binding + ".attempt"))
    public = public_key(private)
    secret = secrets.ensure(owner, private, public)
    if owner.site not in unique_sites(inventory()) or resolve_owner(owner.site) != owner:
        raise EnrollmentError("CloudPanel owner changed before activation")
    create_file(key, public + "\n", mode=0o644)
    print(f"enrolled {owner.site.domain} ({owner.site.user}) {secret} 1Password item {op_item}")


def run(args):
    sites = inventory()
    if args.plan:
        for site in unique_sites(sites):
            print(f"{site.domain}\t{site.user}")
        return 0
    STATE.mkdir(mode=0o700, exist_ok=True)
    trusted(STATE, directory=True, private=True)
    baseline = STATE / "baseline.json"
    with (STATE / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        sites = inventory()
        if args.baseline:
            create_file(baseline, json.dumps([asdict(site) for site in sites]) + "\n")
            print(f"Recorded {len(sites)} existing sites")
            return 0
        previous = [Site(**row) for row in json.loads(trusted(baseline, private=True).read_text())]
        previous_ids = {site.id for site in previous}
        previous_users = {site.user for site in previous}
        previous_domains = {site.domain for site in previous}
        eligible = set(unique_sites(sites))
        if args.adopt:
            unprocessed = [site for site in sites if site.domain == args.adopt and site in previous]
        else:
            unprocessed = [
                site for site in sites if site.id not in previous_ids
                and site.user not in previous_users and site.domain not in previous_domains
                and (not args.pilot or site.domain == args.pilot)
            ]
        candidates = [site for site in unprocessed if site in eligible]
        if args.pilot and len(candidates) != 1:
            raise EnrollmentError("pilot must be one unambiguous site created after baseline")
        if args.adopt and len(candidates) != 1:
            raise EnrollmentError("adoption requires one unchanged, unambiguous baseline site")
        config = json.loads(trusted(CONFIG, private=True).read_text())
        if (args.scan or args.adopt) and config.get("automatic") is not True:
            raise EnrollmentError("automatic enrollment and baseline adoption are disabled until pilot acceptance")
        trusted(PUBLIC_KEYS, directory=True)
        failures = 0
        for site in unprocessed:
            if site not in eligible:
                print(f"skipped CloudPanel row {site.id}: invalid or ambiguous site owner", file=sys.stderr)
                failures += 1
        pending = []
        for site in candidates:
            try:
                owner = resolve_owner(site)
                path = PUBLIC_KEYS / (owner.binding + ".pub")
                if path.with_suffix(".revoked").exists():
                    continue
                if path.exists():
                    cached_public(path)
                else:
                    pending.append(owner)
            except (EnrollmentError, OSError, KeyError):
                print(f"pending {site.domain}: CloudPanel owner or public key requires review", file=sys.stderr)
                failures += 1
        if pending:
            credential_dir = Path(os.environ["CREDENTIALS_DIRECTORY"])
            recovery = RecoveryVault(config, (credential_dir / "onepassword").read_text().strip())
            secrets = SecretStore(
                config["infisical_project_id"],
                json.loads((credential_dir / "infisical").read_text()),
            )
            for owner in pending:
                try:
                    enroll(owner, recovery, secrets)
                except EnrollmentError as error:
                    print(f"pending {owner.site.domain}: {error}", file=sys.stderr)
                    failures += 1
                except (OSError, KeyError, ValueError, subprocess.SubprocessError, sqlite3.Error):
                    print(f"pending {owner.site.domain}: enrollment operation failed", file=sys.stderr)
                    failures += 1
        return int(bool(failures))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--authorize", metavar="USER")
    mode.add_argument("--plan", action="store_true")
    mode.add_argument("--baseline", action="store_true")
    mode.add_argument("--pilot", metavar="DOMAIN")
    mode.add_argument("--adopt", metavar="DOMAIN")
    mode.add_argument("--scan", action="store_true")
    args = parser.parse_args()
    try:
        if os.geteuid() != 0:
            raise EnrollmentError("root required")
        if args.authorize is not None:
            authorize(args.authorize)
            return 0
        return run(args)
    except EnrollmentError as error:
        print(f"CloudPanel SSH enrollment: {error}", file=sys.stderr)
    except (OSError, KeyError, ValueError, TypeError, subprocess.SubprocessError, sqlite3.Error):
        print("CloudPanel SSH enrollment operation failed", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
