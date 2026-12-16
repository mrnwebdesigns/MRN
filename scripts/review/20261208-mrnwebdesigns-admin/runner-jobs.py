#!/usr/bin/env python3
"""Build offline SiteGround placed jobs using cutover PR #56's v1 job schema."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import zipfile

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[2]
sys.path.insert(0, str(HERE))
from deploy import COMPONENTS, permitted

TARGET = "siteground-mrnwebdesigns-com"
HOST = "mrnwebdesigns.com"
BOOT = "000-mrn-admin-editor-pilot.php"
ROOT = "$HOME/www/mrnwebdesigns.com/public_html"
TRANSACTION = "live-transaction.py"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(name, command):
    return dict(name=name, type="run", command=command, timeoutSeconds=600)


def gate(job, purpose):
    return dict(name="backup", type="gate", message=(
        f"Site 85 / {HOST}: start_database_backup_v1 with label pre-{job}-{purpose}. "
        "Use get_database_backup_status_v1 to confirm the matching database-only "
        "backup is remotely verified and retain its receipt before continuing."))


def upload(folder, remote, name):
    return dict(name="upload-" + name.replace(".", "-"), type="upload",
                file="payload/" + name, sha256=sha(folder / "payload" / name),
                remotePath=f"{remote}/{name}", timeoutSeconds=600)


def write_job(out, job, steps):
    stamp = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=6)
    document = dict(version=1, id=job, target=TARGET, description="MRN admin production pilot",
                    expiresAt=stamp.strftime("%Y-%m-%dT%H:%M:%SZ"), steps=steps)
    path = out / "job.json"
    path.write_text(json.dumps(document, indent=2) + "\n")
    return sha(path)


def package(output, job, before_file):
    before = json.loads(before_file.read_text())
    if before.get("host") != HOST or set(before["components"]) != set(COMPONENTS):
        raise ValueError("Fresh before-snapshot for all three components is required")
    captured_at = before.get("captured_at")
    if type(captured_at) is not int or not 0 <= time.time() - captured_at <= 6 * 3600:
        raise ValueError("Before-snapshot expired or has a missing/future timestamp")
    if any(not tree for tree in before["components"].values()):
        raise ValueError("Snapshot contains an empty component")
    if subprocess.check_output(["git", "status", "--porcelain"], cwd=SOURCE).strip():
        raise ValueError("Package requires clean committed source")
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=SOURCE, text=True).strip()
    tracked = subprocess.check_output(
        ["git", "ls-files", *["mu-plugins/" + slug for slug in COMPONENTS]], cwd=SOURCE, text=True)
    after = {slug: {} for slug in COMPONENTS}
    bundle = output / "candidate.zip"
    with zipfile.ZipFile(bundle, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(tracked.splitlines()):
            if not permitted(name):
                continue
            _, slug, relative = name.split("/", 2)
            source = SOURCE / name
            if source.resolve() != source or not source.is_file():
                raise ValueError(f"Unsafe package source: {name}")
            for parent in Path(relative).parents:
                if parent != Path("."):
                    after[slug][parent.as_posix()] = None
            after[slug][relative] = sha(source)
            archive.writestr(f"{slug}/{relative}", source.read_bytes())
        bootstrap = HERE / "000-mrn-admin-editor-pilot-production.php"
        archive.writestr(BOOT, bootstrap.read_bytes())
    if any(not tree for tree in after.values()):
        raise ValueError("Candidate contains an empty component")
    manifest = output / "manifest.json"
    manifest.write_text(json.dumps(dict(host=HOST, id=job, commit=commit,
                                        captured_at=captured_at, before=before["components"], after=after,
                                        bootstrap=sha(bootstrap), package_sha256=sha(bundle)),
                                   indent=2, sort_keys=True) + "\n")
    return sha(manifest)


def build(kind, out, job, before=None):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,53}", job):
        raise ValueError("Invalid job ID")
    install = out / job
    payload = install / "payload"
    payload.mkdir(mode=0o700, parents=True)
    shutil.copyfile(HERE / TRANSACTION, payload / TRANSACTION)
    remote = f"mrn-admin-pilot/{job}"
    command = f'cd "{ROOT}" && python3 "$HOME/{remote}/{TRANSACTION}"'
    cache = run("caches", f'cd "{ROOT}" && wp cache flush && wp sg purge')
    steps = [upload(install, remote, TRANSACTION)]
    if kind == "snapshot":
        steps.append(dict(name="before", type="download", file="before.json",
                          command=command + " snapshot", maxBytes=1 << 20, timeoutSeconds=120))
        return {"snapshotManifestSha256": write_job(install, job, steps)}
    manifest_hash = package(payload, job, before)
    steps.extend(upload(install, remote, name) for name in ("candidate.zip", "manifest.json"))
    steps.extend([gate(job, "install"), run("install", f"{command} install {job} {manifest_hash}"), cache])
    rollback_id = job + "-rollback"
    rollback = out / rollback_id
    rollback.mkdir(mode=0o700)
    rollback_steps = [gate(job, "rollback"), run("rollback", f"{command} rollback {job} {manifest_hash}"), cache]
    return dict(packageSha256=sha(payload / "candidate.zip"), packageManifestSha256=manifest_hash,
                installManifestSha256=write_job(install, job, steps),
                rollbackManifestSha256=write_job(rollback, rollback_id, rollback_steps))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("kind", choices=("snapshot", "admin-pilot"))
    parser.add_argument("--id", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--before", type=Path)
    args = parser.parse_args()
    if args.kind == "admin-pilot" and args.before is None:
        parser.error("--before is required for admin-pilot")
    print(json.dumps(build(args.kind, args.out, args.id, args.before), indent=2))
