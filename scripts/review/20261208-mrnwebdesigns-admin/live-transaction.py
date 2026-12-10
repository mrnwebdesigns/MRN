#!/usr/bin/env python3
"""Exact-target file transaction for an operator-placed SiteGround runner job."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import zipfile

HOST = "mrnwebdesigns.com"
COMPONENTS = ("mrn-admin-ui-css", "mrn-editor-lockdown", "mrn-dashboard-support")
BOOTSTRAP = "000-mrn-admin-editor-pilot.php"


def inventory(root):
    if root.resolve() != root or not root.is_dir():
        raise ValueError(f"Unsafe or missing tree: {root}")
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError(f"Invalid tree member: {path}")
        name = path.relative_to(root).as_posix()
        result[name] = hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None
    if not result:
        raise ValueError(f"Empty tree: {root}")
    return result


def read_components(mu):
    return {slug: inventory(mu / slug) for slug in COMPONENTS}


def activate(mu, work, manifest, rollback=False):
    boot = mu / BOOTSTRAP
    saved = work / "before"
    candidate = work / "candidate"
    retired = work / "retired"
    if mu.stat().st_dev != work.stat().st_dev:
        raise ValueError("Private rollback storage must be on the same filesystem")
    if rollback:
        if (not boot.is_file() or boot.is_symlink()
                or hashlib.sha256(boot.read_bytes()).hexdigest() != manifest["bootstrap"]
                or read_components(mu) != manifest["after"]
                or read_components(saved) != manifest["before"]
                or retired.exists()):
            raise ValueError("Rollback refused: installed or saved inventory drift")
        retired.mkdir(mode=0o700)
        boot.rename(retired / BOOTSTRAP)
        moved = []
        try:
            for slug in COMPONENTS:
                (mu / slug).rename(retired / slug)
                moved.append(slug)
                (saved / slug).rename(mu / slug)
        except OSError:
            for slug in reversed(moved):
                if (mu / slug).exists():
                    (mu / slug).rename(saved / slug)
                (retired / slug).rename(mu / slug)
            (retired / BOOTSTRAP).rename(boot)
            retired.rmdir()
            raise
        return
    if boot.exists() or boot.is_symlink() or saved.exists() or read_components(mu) != manifest["before"]:
        raise ValueError("Install refused: live drift or existing transaction")
    if (read_components(candidate) != manifest["after"]
            or hashlib.sha256((candidate / BOOTSTRAP).read_bytes()).hexdigest() != manifest["bootstrap"]):
        raise ValueError("Install refused: candidate inventory mismatch")
    saved.mkdir(mode=0o700)
    moved = []
    try:
        for slug in COMPONENTS:
            (mu / slug).rename(saved / slug)
            moved.append(slug)
            (candidate / slug).rename(mu / slug)
        (candidate / BOOTSTRAP).rename(boot)
    except OSError:
        for slug in reversed(moved):
            if (mu / slug).exists():
                (mu / slug).rename(candidate / slug)
            (saved / slug).rename(mu / slug)
        saved.rmdir()
        raise


def unpack(package, destination):
    destination.mkdir(mode=0o700)
    with zipfile.ZipFile(package) as archive:
        for member in archive.infolist():
            path = destination / member.filename
            parts = Path(member.filename).parts
            if (not parts or path.resolve() != path or ".." in parts
                    or not (len(parts) > 1 and parts[0] in COMPONENTS
                            or member.filename == BOOTSTRAP)):
                raise ValueError(f"Unexpected package member: {member.filename}")
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as output, archive.open(member) as source:
                shutil.copyfileobj(source, output)


def main():
    import fcntl
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("snapshot", "install", "rollback"))
    parser.add_argument("id", nargs="?")
    parser.add_argument("manifest_sha", nargs="?")
    args = parser.parse_args()
    home = Path.home().resolve()
    root = home / "www" / HOST / "public_html"
    mu = root / "wp-content/mu-plugins"
    if mu.resolve() != mu or mu.stat().st_uid != os.getuid():
        raise ValueError("Unexpected WordPress directory or owner")
    identity = subprocess.check_output(["wp", "eval", "echo wp_get_environment_type() . ' ' . wp_parse_url(home_url(), PHP_URL_HOST);"], cwd=root, text=True)
    if identity.strip() != f"production {HOST}":
        raise ValueError("Unexpected WordPress environment or host")
    if args.mode == "snapshot":
        boot = mu / BOOTSTRAP
        if boot.exists() or boot.is_symlink():
            raise ValueError("Existing production bootstrap")
        print(json.dumps({"host": HOST, "captured_at": int(time.time()),
                          "components": read_components(mu)}, sort_keys=True))
        return
    import re
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}", args.id or ""):
        raise ValueError("Invalid job ID")
    os.umask(0o022)
    private = home / "mrn-admin-pilot"
    work = private / args.id
    if work.resolve() != work or work.stat().st_uid != os.getuid():
        raise ValueError("Invalid private job directory")
    with (private / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        raw = (work / "manifest.json").read_bytes()
        if hashlib.sha256(raw).hexdigest() != args.manifest_sha:
            raise ValueError("Manifest integrity check failed")
        manifest = json.loads(raw)
        if manifest["host"] != HOST or manifest["id"] != args.id:
            raise ValueError("Manifest target mismatch")
        if args.mode == "install":
            age = time.time() - manifest["captured_at"]
            if not 0 <= age <= 6 * 3600:
                raise ValueError("Before-snapshot expired or has a future timestamp")
            subprocess.run([
                "wp", "eval",
                "if ( defined( 'MRN_EDITOR_EXPERIENCE_ENABLED' ) ) { exit( 1 ); }",
            ], cwd=root, check=True)
            package = work / "candidate.zip"
            if hashlib.sha256(package.read_bytes()).hexdigest() != manifest["package_sha256"]:
                raise ValueError("Package integrity check failed")
            unpack(package, work / "candidate")
        activate(mu, work, manifest, args.mode == "rollback")


if __name__ == "__main__":
    main()
