"""Verify independently observed recovery evidence for a new CloudPanel site.

The caller holds the existing hostname/approval lease. Provider commands keep
their credential input outside the receipt transport. This module authorizes
no provider, storage, pairing, or cleanup operations on its own.
"""

import base64
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
from tempfile import TemporaryFile

MAX_RECEIPT_BYTES = 32768
RECEIPT_LIFETIME = 900
DIGEST = re.compile(r"[a-f0-9]{64}")
LABEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
HOST = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.mrndev\.io")
USER = re.compile(r"[a-z_][a-z0-9_-]{0,31}")
REQUIRED_PARTS = frozenset(("files", "wp-config", "database", "ssh-config"))
RETENTION = {"daily": 7, "weekly": 4, "monthly": 12}
INITIAL_SCOPE = {
    "hosting_provider": "cloudpanel",
    "environment": "development",
    "pnp": True,
    "paired": False,
    "exclusions": [],
    "backup_scope": "full",
}
BINDING = frozenset(("request_id", "plan_sha256", "hostname", "root", "wordpress", "database"))
INITIAL_KEYS = BINDING | {
    "version", "provider", "bucket_id", "prefix", "manifest", "archives",
    "encrypted", "readable", "verified_at", "reference",
}
MAINWP_KEYS = frozenset((
    "version", "request_id", "plan_sha256", "hostname", "site_id", "url", "provider",
    "task_ids", "retention", "snapshot_id", "destination_id", "destination_path",
    "encrypted", "manifest_readable", "offsite_verified", "local_archive_removed",
    "verified_at",
))


class RecoveryBlocked(ValueError):
    """Safe to report without including provider input or credential values."""


def positive(value):
    return type(value) is int and value > 0


def matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def safe_path(value):
    return (
        isinstance(value, str) and 0 < len(value) <= 512
        and all(matches(LABEL, part) and part not in {".", ".."} for part in value.split("/"))
    )


def open_private_input(path):
    path = Path(path)
    if path.resolve(strict=True) != path:
        raise RecoveryBlocked("Protected input path is not physical.")
    for parent in path.parents:
        info = parent.stat()
        if info.st_uid != 0 or info.st_mode & 0o022:
            raise RecoveryBlocked("Protected input parent is not operator-owned.")
    stream = os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb")
    info = os.fstat(stream.fileno())
    if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600:
        stream.close()
        raise RecoveryBlocked("Protected input is not private.")
    return stream


def decode_record(raw):
    if len(raw) > MAX_RECEIPT_BYTES:
        raise RecoveryBlocked("Recovery evidence exceeded its limit.")
    try:
        return json.loads(raw)
    except (UnicodeError, ValueError):
        raise RecoveryBlocked("Recovery evidence is invalid.") from None


def read_private_receipt(path):
    """Read bounded, root-owned local evidence without following symlinks."""
    with open_private_input(path) as stream:
        return decode_record(stream.read(MAX_RECEIPT_BYTES + 1))


def command(record):
    path, digest = Path(record["path"]), record["sha256"]
    if (path.resolve(strict=True) != path or not path.is_file() or not os.access(path, os.X_OK)
            or not matches(DIGEST, digest)):
        raise RecoveryBlocked("The protected recovery executable is unavailable.")
    for entry in (path, *path.parents):
        info = entry.stat()
        if info.st_uid != 0 or info.st_mode & 0o022:
            raise RecoveryBlocked("The recovery executable is not operator-owned.")
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise RecoveryBlocked("The recovery executable differs from its enrollment.")
    return path


class ProtectedProvider:
    """Run enrolled writer and observer commands with private credential input."""

    def __init__(self, writer, observer, credential_file):
        self.writer, self.observer, self.credential_file = writer, observer, credential_file

    def call(self, action, target, extra, *, observe=False, credentials=False):
        program = command(self.observer if observe else self.writer)
        with (TemporaryFile() as request, TemporaryFile() as output,
              open_private_input(self.credential_file) if credentials else open(os.devnull, "rb") as source):
            withheld = ()
            if credentials:
                document = source.read(MAX_RECEIPT_BYTES + 1)
                values = decode_record(document)
                if (not isinstance(values, dict) or not values or not all(
                    isinstance(value, str) and 12 <= len(value) <= 8192 for value in values.values()
                )):
                    raise RecoveryBlocked("The protected initial credential input is invalid.")
                encoded = [document, *(value.encode() for value in values.values())]
                withheld = tuple(secret for value in encoded for secret in (
                    value, base64.b64encode(value).rstrip(b"="), base64.urlsafe_b64encode(value).rstrip(b"="),
                ))
                source.seek(0)
            request.write(json.dumps({"target": target, **extra}, separators=(",", ":")).encode())
            request.seek(0)
            try:
                result = subprocess.run(
                    [str(program), action, str(request.fileno())], stdin=source, stdout=output,
                    stderr=subprocess.DEVNULL, pass_fds=(request.fileno(),), timeout=600,
                    env={"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"},
                )
            except (OSError, subprocess.SubprocessError):
                raise RecoveryBlocked("The protected provider operation could not be verified.") from None
            if result.returncode:
                raise RecoveryBlocked("The protected provider operation could not be verified.")
            output.seek(0)
            raw = output.read(MAX_RECEIPT_BYTES + 1)
            if any(value in raw for value in withheld):
                raise RecoveryBlocked("The protected provider refused unsafe receipt content.")
            return decode_record(raw)

    def checkpoint(self, target, destination):
        return self.call("checkpoint", target, {"destination": destination}, credentials=True)

    def read_initial(self, target, destination):
        return self.call("read-initial", target, {"destination": destination}, observe=True)

    def pair_and_apply_policy(self, target, reference):
        return self.call("pair-and-apply-policy", target, {"reference": reference})

    def read_mainwp(self, target):
        return self.call("read-mainwp", target, {}, observe=True)

    def disable_initial_credentials(self, target, reference):
        return self.call("disable-initial-credentials", target, {"reference": reference})


def verify_common(record, fields, observed, now):
    """A saved receipt alone is insufficient. Require fresh provider readback."""
    if (not isinstance(record, dict) or set(record) != fields or record != observed
            or type(record["version"]) is not int or record["version"] != 1
            or not positive(record["verified_at"]) or not positive(now)
            or not 0 <= now - record["verified_at"] < RECEIPT_LIFETIME
            or not matches(DIGEST, record["request_id"]) or not matches(DIGEST, record["plan_sha256"])
            or not matches(HOST, record["hostname"])):
        raise RecoveryBlocked("Recovery evidence is missing, stale, or differs from provider readback.")


def object_paths(objects, prefix):
    keys, identifiers = set(), set()
    for obj in objects:
        if (not isinstance(obj, dict) or set(obj) != {"object_id", "key", "sha256", "size_bytes"}
                or not matches(LABEL, obj["object_id"]) or not safe_path(obj["key"])
                or not obj["key"].startswith(prefix + "/") or not matches(DIGEST, obj["sha256"])
                or not positive(obj["size_bytes"]) or obj["key"] in keys or obj["object_id"] in identifiers):
            raise RecoveryBlocked("Initial recovery object evidence is incomplete or outside the enrollment namespace.")
        keys.add(obj["key"])
        identifiers.add(obj["object_id"])


def verify_initial(record, observed, target, destination, now):
    """Verify a full encrypted B2 checkpoint before Child pairing or bootstrap.

    Target data comes from protected enrollment and the independently inspected
    WordPress runtime, never from either receipt. The caller supplies the scoped
    B2 readback after checking object hashes, archive readability, and contents.
    """
    verify_common(record, INITIAL_KEYS, observed, now)
    host, root, user = target["hostname"], target["root"], target["user"]
    expected_root = Path("/home") / user / (".mrn-wp-prepare-" + target["request_id"])
    if (not matches(USER, user) or root != str(expected_root)
            or expected_root.resolve(strict=True) != expected_root or not expected_root.is_dir()
            or any(record[key] != target[key] for key in BINDING)):
        raise RecoveryBlocked("Initial recovery evidence does not match the private WordPress target.")
    wordpress, database = record["wordpress"], record["database"]
    if (
        not isinstance(wordpress, dict)
        or set(wordpress) != {"home", "siteurl", "version", "environment", "multisite", "private"}
        or wordpress["home"] != "https://" + host or wordpress["siteurl"] != "https://" + host
        or not matches(LABEL, wordpress["version"]) or wordpress["environment"] != "development"
        or wordpress["multisite"] is not False or wordpress["private"] is not True
        or not isinstance(database, dict) or set(database) != {"name", "user", "host", "table_prefix"}
        or not all(matches(LABEL, database[key]) for key in ("name", "user", "table_prefix"))
        or database["host"] not in {"127.0.0.1", "localhost"}
    ):
        raise RecoveryBlocked("Initial recovery WordPress or database identity is invalid.")
    prefix = destination["prefix"]
    if (
        record["provider"] != "initial-b2" or not matches(LABEL, record["bucket_id"])
        or record["bucket_id"] != destination["bucket_id"] or not safe_path(prefix)
        or not prefix.endswith("/" + host + "/" + target["request_id"]) or record["prefix"] != prefix
        or record["encrypted"] is not True or record["readable"] is not True
        or not matches(LABEL, record["reference"])
        or not isinstance(record["archives"], dict) or set(record["archives"]) != REQUIRED_PARTS
    ):
        raise RecoveryBlocked("Initial recovery lacks complete, encrypted recovery in the approved B2 namespace.")
    object_paths([record["manifest"], *record["archives"].values()], prefix)
    return record["reference"]


def verify_mainwp(record, observed, target, enrollment, now):
    """Verify exact daily, weekly and monthly tasks and an offsite snapshot."""
    verify_common(record, MAINWP_KEYS, observed, now)
    if (
        any(record[key] != target[key] for key in ("request_id", "plan_sha256", "hostname"))
        or record["provider"] != "mainwp-native-b2"
        or not positive(record["site_id"])
        or record["site_id"] != enrollment.get("site_id", record["site_id"])
        or record["url"] != "https://" + target["hostname"] or record["url"] != enrollment["url"]
        or not positive(record["snapshot_id"])
        or not matches(LABEL, record["destination_id"]) or record["destination_id"] != enrollment["destination_id"]
        or not safe_path(record["destination_path"]) or record["destination_path"] != enrollment["destination_path"]
        or not isinstance(record["task_ids"], dict) or set(record["task_ids"]) != set(RETENTION)
        or not all(positive(value) for value in record["task_ids"].values())
        or len(set(record["task_ids"].values())) != len(RETENTION)
        or record["retention"] != RETENTION
        or any(record[field] is not True for field in (
            "encrypted", "manifest_readable", "offsite_verified", "local_archive_removed",
        ))
    ):
        raise RecoveryBlocked("MainWP B2 enrollment is incomplete or differs from the approved site or destination.")
    return record["snapshot_id"]


def enroll_private_site(target, destination, enrollment, provider, journal, recheck, install_child, now):
    """Advance one locked, enrolled request through verified recovery and private pairing.

    The protected provider implements checkpoint, independent readbacks,
    private pairing and credential shutdown. The worker owns the durable job
    claim and must reconcile an interrupted attempt before admission again.
    The journal callback stores each validated record as a separate private
    artifact. Publication and bootstrap may use the returned proof only while
    the same worker still holds the target lease.
    """
    scope = target["scope"]
    if (scope != INITIAL_SCOPE or scope["pnp"] is not True or scope["paired"] is not False
            or not matches(HOST, target["hostname"]) or not matches(USER, target["user"])
            or not matches(DIGEST, target["request_id"]) or not matches(DIGEST, target["plan_sha256"])):
        raise RecoveryBlocked("The initial recovery exception is limited to approved unpaired CloudPanel P&P sites.")
    recheck()
    initial = provider.checkpoint(target, destination)
    reference = verify_initial(initial, provider.read_initial(target, destination), target, destination, now())
    journal("initial-recovery", initial)
    recheck()
    install_child()

    mainwp = provider.pair_and_apply_policy(target, reference)
    snapshot = verify_mainwp(mainwp, provider.read_mainwp(target), target, enrollment, now())
    journal("mainwp-enrollment", mainwp)
    recheck()

    verify_initial(initial, provider.read_initial(target, destination), target, destination, now())
    close_initial_credentials(target, reference, provider)
    verify_initial(initial, provider.read_initial(target, destination), target, destination, now())
    verify_mainwp(mainwp, provider.read_mainwp(target), target, enrollment, now())
    recheck()
    journal("initial-exception-closed", {"request_id": target["request_id"], "reference": reference})
    return {"initial_reference": reference, "mainwp_snapshot_id": snapshot}


def close_initial_credentials(target, reference, provider):
    closed = provider.disable_initial_credentials(target, reference)
    if (not isinstance(closed, dict) or set(closed) != {"reference", "credentials_disabled", "recovery_preserved"}
            or closed["reference"] != reference or closed["credentials_disabled"] is not True
            or closed["recovery_preserved"] is not True):
        raise RecoveryBlocked("Initial credential shutdown and recovery retention were not verified.")


def abort_private_site(target, terminal, reference, provider, journal):
    """Close an explicit, protected terminal abort after writer quiescence."""
    identity = {key: target[key] for key in ("request_id", "plan_sha256", "hostname")}
    expected = {**identity, "status": "terminal_abort", "writers_quiescent": True}
    if (terminal != expected or terminal["writers_quiescent"] is not True
            or not matches(LABEL, reference)):
        raise RecoveryBlocked("Only a quiescent, exact terminal abort may close initial credentials.")
    close_initial_credentials(target, reference, provider)
    journal("initial-exception-aborted", {**identity, "reference": reference})
