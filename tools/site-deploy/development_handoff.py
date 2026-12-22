"""Gate the development handoff on independently verified source and MainWP backup."""

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryFile

MAX_RECEIPT_BYTES = 32768
RECEIPT_LIFETIME = 900
DIGEST = re.compile(r"[a-f0-9]{64}")
NATIVE_ID = re.compile(r"[1-9][0-9]{0,18}")
LABEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
HOST = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.mrndev\.io")
USER = re.compile(r"[a-z_][a-z0-9_-]{0,31}")
REQUIRED_PARTS = frozenset(("files", "wp-config", "database", "ssh-config"))
RETENTION = {"daily": 7, "weekly": 4, "monthly": 12}
NATIVE_DESTINATION_LAYOUT = "mainwp-owned-snapshot"
HANDOFF_SCOPE = {"hosting_provider": "cloudpanel", "environment": "development", "pnp": True,
                 "exclusions": [], "backup_scope": "full"}
MAINWP_KEYS = frozenset((
    "version", "request_id", "plan_sha256", "hostname", "site_id", "url", "provider", "source_commit",
    "task_ids", "retention", "snapshot_id", "backup_type", "destination_id", "destination_path",
    "encrypted", "manifest_readable", "offsite_verified", "local_archive_removed",
    "verified_at", "development_tag_id",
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


def decode_record(raw):
    if len(raw) > MAX_RECEIPT_BYTES:
        raise RecoveryBlocked("Recovery evidence exceeded its limit.")
    try:
        return json.loads(raw)
    except (UnicodeError, ValueError):
        raise RecoveryBlocked("Recovery evidence is invalid.") from None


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
    """Call pinned Dashboard writer and reader commands using non-secret request metadata."""

    def __init__(self, writer, observer):
        self.writer, self.observer = writer, observer

    def call(self, action, target, *, observe=False):
        program = command(self.observer if observe else self.writer)
        with TemporaryFile() as output:
            try:
                result = subprocess.run(
                    [str(program), action], input=json.dumps(target, separators=(",", ":")).encode(),
                    stdout=output, stderr=subprocess.DEVNULL, timeout=600,
                    env={"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"},
                )
            except (OSError, subprocess.SubprocessError):
                raise RecoveryBlocked("The protected provider operation could not be verified.") from None
            if result.returncode:
                raise RecoveryBlocked("The protected provider operation could not be verified.")
            output.seek(0)
            return decode_record(output.read(MAX_RECEIPT_BYTES + 1))

    def complete_baseline(self, target):
        return self.call("pair-and-create-baseline", target)

    def read_baseline(self, target):
        return self.call("read-mainwp-baseline", target, observe=True)


def verify_common(record, fields, observed, now):
    """A saved receipt alone is insufficient. Require fresh provider readback."""
    if (not isinstance(record, dict) or set(record) != fields or record != observed
            or type(record["version"]) is not int or record["version"] != 1
            or not positive(record["verified_at"]) or not positive(now)
            or not 0 <= now - record["verified_at"] < RECEIPT_LIFETIME
            or not matches(DIGEST, record["request_id"]) or not matches(DIGEST, record["plan_sha256"])
            or not matches(HOST, record["hostname"])):
        raise RecoveryBlocked("Recovery evidence is missing, stale, or differs from provider readback.")


def validate_mainwp_enrollment(enrollment, origin):
    """Bind the native destination and Development tag before the handoff writes."""
    if (enrollment.get("url") != origin
            or not matches(NATIVE_ID, enrollment.get("destination_id"))
            or not positive(enrollment.get("development_tag_id"))
            or ("site_id" in enrollment and not positive(enrollment["site_id"]))):
        raise RecoveryBlocked("MainWP destination or Development tag enrollment is incomplete.")
    if "destination_layout" in enrollment:
        if enrollment["destination_layout"] != NATIVE_DESTINATION_LAYOUT or "destination_path" in enrollment:
            raise RecoveryBlocked("MainWP destination folder enrollment is ambiguous.")
    elif not safe_path(enrollment.get("destination_path")):
        raise RecoveryBlocked("The approved MainWP destination folder is unavailable.")


def verify_mainwp(record, observed, target, enrollment, now):
    """Verify the Development tag, native tasks, and approved offsite snapshot."""
    verify_common(record, MAINWP_KEYS, observed, now)
    if (
        not matches(re.compile(r"[a-f0-9]{40}"), record["source_commit"])
        or any(record[key] != target[key] for key in ("request_id", "plan_sha256", "hostname"))
        or record["provider"] != "mainwp-native-b2"
        or not positive(record["site_id"])
        or record["site_id"] != enrollment.get("site_id", record["site_id"])
        or record["url"] != "https://" + target["hostname"] or record["url"] != enrollment["url"]
        or not positive(record["snapshot_id"]) or record["backup_type"] != "full"
        or not matches(NATIVE_ID, record["destination_id"]) or record["destination_id"] != enrollment["destination_id"]
        or not safe_path(record["destination_path"])
        or not positive(record["development_tag_id"])
        or record["development_tag_id"] != enrollment["development_tag_id"]
        or not isinstance(record["task_ids"], dict) or set(record["task_ids"]) != set(RETENTION)
        or not all(positive(value) for value in record["task_ids"].values())
        or len(set(record["task_ids"].values())) != len(RETENTION)
        or record["retention"] != RETENTION
        or any(record[field] is not True for field in (
            "encrypted", "manifest_readable", "offsite_verified", "local_archive_removed",
        ))
    ):
        raise RecoveryBlocked("MainWP B2 enrollment is incomplete or differs from the approved site, destination or tag.")
    path = record["destination_path"]
    if "destination_layout" in enrollment:
        # Mirror MainWP_Backup_Remote_Path::for_upload without trusting a free-form folder.
        # The native observer supplies the exact recorded prefix independently.
        site, snapshot = record["site_id"], record["snapshot_id"]
        pattern = rf"{site}(?:-[a-z0-9](?:[a-z0-9-]{{0,78}}[a-z0-9])?)?/{snapshot}"
        if re.fullmatch(pattern, path) is None:
            raise RecoveryBlocked("The MainWP B2 folder does not belong to the selected site and snapshot.")
    elif path != enrollment["destination_path"]:
        raise RecoveryBlocked("The MainWP B2 folder differs from its exact enrollment.")
    return record["snapshot_id"]


def development_handoff(target, enrollment, provider, publish_source, read_source, journal, recheck,
                        install_child, now):
    """Release a verified new Stack installation for development after Git and MainWP proof."""
    if (target["scope"] != HANDOFF_SCOPE or target["scope"]["pnp"] is not True
            or not matches(HOST, target["hostname"]) or not matches(USER, target["user"])
            or not matches(DIGEST, target["request_id"]) or not matches(DIGEST, target["plan_sha256"])):
        raise RecoveryBlocked("Development handoff requires an approved new CloudPanel P&P target.")
    validate_mainwp_enrollment(enrollment, "https://" + target["hostname"])
    recheck()
    source = publish_source()
    expected_repo = "mrnwebdesigns/" + target["hostname"].removesuffix(".mrndev.io") + "-site"
    if (not isinstance(source, dict) or set(source) != {"repository", "repository_id", "commit", "baseline"}
            or source["repository"] != expected_repo or not positive(source["repository_id"])
            or not matches(re.compile(r"[a-f0-9]{40}"), source["commit"])
            or not matches(DIGEST, source["baseline"]) or source != read_source()):
        raise RecoveryBlocked("The initial private GitHub source and branch tip could not be verified.")
    journal("initial-source", source)
    recheck()
    install_child()
    backed_up_target = {
        **target,
        "source_commit": source["commit"],
        "repository_id": source["repository_id"],
        "destination_id": enrollment["destination_id"],
        "development_tag_id": enrollment["development_tag_id"],
    }
    started_at = now()
    mainwp = provider.complete_baseline(backed_up_target)
    snapshot = verify_mainwp(mainwp, provider.read_baseline(backed_up_target), backed_up_target, enrollment, now())
    if mainwp["verified_at"] < started_at or mainwp["source_commit"] != source["commit"] or source != read_source():
        raise RecoveryBlocked("The initial MainWP backup did not verify against the current source handoff.")
    recheck()
    journal("mainwp-baseline", mainwp)
    return {"repository": source["repository"], "commit": source["commit"],
            "mainwp_site_id": mainwp["site_id"], "mainwp_snapshot_id": snapshot}
