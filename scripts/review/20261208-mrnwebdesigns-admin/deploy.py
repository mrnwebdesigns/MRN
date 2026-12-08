#!/usr/bin/env python3
"""Exact-host, reviewed-file pilot installation. No content or theme activation."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import pwd
import re
import subprocess
import time

HOST = "mrnwebdesigns.mrndev.io"
OWNER = "mrnwebdesigns-stack"
ROOT = Path("/home") / OWNER / "htdocs" / HOST
COMPONENTS = ("mrn-admin-ui-css", "mrn-editor-lockdown", "mrn-dashboard-support")
BOOTSTRAP = "mu-plugins/000-mrn-admin-editor-pilot.php"
THEME_FILES = ("themes/mrn-base-stack/inc/builder/performance.php",
               "themes/mrn-base-stack/inc/template-functions.php",
               "themes/mrn-base-stack/functions.php",
               "themes/mrn-base-stack/style.css")
PACKAGE = Path(__file__).resolve().parent
STATE = PACKAGE / "transaction.json"

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None

def permitted(name):
    parts = PurePosixPath(name).parts
    return (not name.startswith("/") and ".." not in parts and
            (name == BOOTSTRAP or name in THEME_FILES or
             (len(parts) >= 3 and parts[0] == "mu-plugins" and
              parts[1] in COMPONENTS and "tests" not in parts and
              (Path(name).suffix in (".php", ".css", ".js", ".svg", ".png") or
               parts[-1] == "stack.lock"))))

def write_json(path, value):
    temporary = path.with_suffix(".tmp")
    with temporary.open("w") as stream:
        os.fchmod(stream.fileno(), 0o600)
        json.dump(value, stream, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)

def run_wp(code):
    run = subprocess.run(["wp", "--path=" + str(ROOT), "eval", code],
                         capture_output=True, text=True, timeout=90)
    if run.returncode:
        raise RuntimeError("WordPress validation failed")
    lines = [line[11:] for line in run.stdout.splitlines() if line.startswith("MRN_RESULT=")]
    if len(lines) != 1:
        raise RuntimeError("WordPress validation returned no unique receipt")
    return json.loads(lines[0])

def identity():
    result = run_wp("""
    echo 'MRN_RESULT=' . wp_json_encode(array(
      'home' => home_url(), 'siteurl' => site_url(),
      'environment' => wp_get_environment_type(),
      'stylesheet' => get_stylesheet(), 'template' => get_template(),
      'pilot' => function_exists('mrn_editor_experience_enabled') && mrn_editor_experience_enabled(),
      'ui' => function_exists('mrn_admin_appearance_enabled'),
      'backup' => isset($GLOBALS['updraftplus']) && is_callable(array($GLOBALS['updraftplus'], 'backupnow_database')),
      'services' => get_option('updraft_service', array())
    ));
    """)
    for key, value in dict(home="https://" + HOST, siteurl="https://" + HOST,
                           environment="development", stylesheet="mrnwebdesigns-child",
                           template="mrn-base-stack").items():
        if result.get(key) != value:
            raise RuntimeError("Target identity mismatch: " + key)
    if not result.get("backup") or "s3" not in result.get("services", []):
        raise RuntimeError("Expected remote Updraft service unavailable")
    return result

def safe_target(name):
    path = ROOT / "wp-content" / name
    if path.resolve() != path or any(p.is_symlink() for p in [path, *path.parents]):
        raise RuntimeError("Symlink target rejected: " + name)
    parent = path.parent
    while not parent.exists():
        parent = parent.parent
    if parent.stat().st_uid != os.getuid():
        raise RuntimeError("Parent owner mismatch: " + name)
    if path.exists() and (not path.is_file() or path.stat().st_uid != os.getuid()):
        raise RuntimeError("File owner/type mismatch: " + name)
    return path

def verify_files(manifest, state):
    for name, record in manifest["files"].items():
        if digest(safe_target(name)) != record[state]:
            raise RuntimeError("Installed file drift: " + name)

def replace(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name("." + target.name + ".mrn-team-review.tmp")
    with temporary.open("xb") as stream:
        os.fchmod(stream.fileno(), 0o644)
        stream.write(source.read_bytes())
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, target)

def restore(manifest, changed):
    # Disable first, restore entrypoints next, then remove newly introduced dependencies.
    order = sorted(changed, key=lambda n: (n != BOOTSTRAP, "/includes/" in n or "/assets/" in n))
    for name in order:
        target = safe_target(name)
        old = manifest["files"][name]["before"]
        if old is None:
            if target.exists():
                target.unlink()
        else:
            source = PACKAGE / "rollback" / name
            if digest(source) != old:
                raise RuntimeError("Rollback inventory invalid: " + name)
            replace(source, target)

def backup_database(commit):
    label = "pre-admin-review-" + commit[:12]
    env = dict(os.environ, MRN_BACKUP_LABEL=label)
    run = subprocess.run(["wp", "--path=" + str(ROOT), "eval-file", str(PACKAGE / "backup.php")],
                 env=env, capture_output=True, text=True, timeout=600)
    log = PACKAGE / "backup.log"
    log.write_text(run.stdout + run.stderr)
    log.chmod(0o600)
    lines = [line[11:] for line in run.stdout.splitlines() if line.startswith("MRN_RESULT=")]
    backup = json.loads(lines[-1]) if lines else {}
    if run.returncode or not backup.get("valid") or backup.get("label") != label or "s3" not in backup.get("services", []):
        raise RuntimeError("Remote backup verification failed; inspect private backup.log")
    return backup

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("check", "install", "rollback"))
    args = parser.parse_args()
    if pwd.getpwuid(os.getuid()).pw_name != OWNER or ROOT.resolve() != ROOT:
        raise RuntimeError("Wrong host root or site owner")
    manifest = json.loads((PACKAGE / "manifest.json").read_text())
    if manifest.get("host") != HOST or not re.fullmatch(r"[a-f0-9]{40}", manifest.get("commit", "")):
        raise RuntimeError("Wrong candidate identity")
    if not manifest.get("files") or (not manifest.get("pilot_before", False) and BOOTSTRAP not in manifest["files"]):
        raise RuntimeError("Incomplete candidate")
    for name, record in manifest["files"].items():
        if not permitted(name):
            raise RuntimeError("Out-of-scope path: " + name)
        source = PACKAGE / "payload" / name
        if source.resolve() != source or digest(source) != record["after"]:
            raise RuntimeError("Candidate hash/path mismatch: " + name)
        if name.endswith(".php"):
            subprocess.run(["php", "-l", str(source)], check=True, capture_output=True, timeout=30)
    if digest(PACKAGE / "backup.php") != manifest["backup_helper_sha256"]:
        raise RuntimeError("Backup helper mismatch")
    before = identity()
    if args.mode == "check":
        verify_files(manifest, "before")
        if before["pilot"] != manifest.get("pilot_before", False):
            raise RuntimeError("Unexpected prior pilot state")
        print(json.dumps(dict(status="preflight-passed", commit=manifest["commit"],
                              host=HOST, files=len(manifest["files"]), identity=before)))
        return
    # All instances of this reviewed deployment serialize across private package directories.
    with (ROOT.parent.parent / ".mrn-admin-pilot-deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.mode == "rollback":
            receipt = json.loads(STATE.read_text())
            if receipt.get("status") != "installed":
                raise RuntimeError("Explicit investigation required for non-installed transaction")
            verify_files(manifest, "after")
            receipt["rollback_backup"] = backup_database(manifest["commit"])
            verify_files(manifest, "after")
            restore(manifest, list(manifest["files"]))
            verify_files(manifest, "before")
            if identity()["pilot"] != manifest.get("pilot_before", False):
                raise RuntimeError("Pilot state was not restored after rollback")
            receipt.update(status="rolled-back", rolled_back_at=int(time.time()))
            write_json(STATE, receipt)
            print(json.dumps(dict(status="rolled-back", host=HOST)))
            return
        if STATE.exists() or (PACKAGE / "rollback").exists():
            raise RuntimeError("Transaction already exists; inspect or explicitly roll back")
        verify_files(manifest, "before")
        if before["pilot"] != manifest.get("pilot_before", False):
            raise RuntimeError("Unexpected prior pilot state")
        backup = backup_database(manifest["commit"])
        checked_at = time.time()
        verify_files(manifest, "before")
        if identity()["pilot"] != manifest.get("pilot_before", False):
            raise RuntimeError("Pilot state changed during backup")
        receipt = dict(status="backed-up", host=HOST, commit=manifest["commit"], backup=backup,
                       checked_at=int(checked_at), files=manifest["files"], changed=[])
        write_json(STATE, receipt)
        for name, record in manifest["files"].items():
            if record["before"] is not None:
                saved = PACKAGE / "rollback" / name
                saved.parent.mkdir(parents=True, exist_ok=True)
                saved.write_bytes(safe_target(name).read_bytes())
                saved.chmod(0o600)
                if digest(saved) != record["before"]:
                    raise RuntimeError("Rollback source changed")
        if time.time() - checked_at > 300:
            raise RuntimeError("Backup receipt too old")
        # Existing disabled pilot gate keeps the UI off until the final bootstrap.
        order = sorted(manifest["files"], key=lambda n: (
            n == BOOTSTRAP, n.endswith(tuple(c + ".php" for c in COMPONENTS)), n))
        try:
            for name in order:
                if digest(safe_target(name)) != manifest["files"][name]["before"]:
                    raise RuntimeError("Concurrent write detected: " + name)
                receipt["changed"].append(name)
                write_json(STATE, receipt)
                replace(PACKAGE / "payload" / name, safe_target(name))
            verify_files(manifest, "after")
            if not identity()["pilot"]:
                raise RuntimeError("Pilot did not activate")
            receipt.update(status="installed", installed_at=int(time.time()))
            write_json(STATE, receipt)
        except Exception:
            restore(manifest, receipt["changed"])
            receipt["status"] = "rolled-back-after-error"
            write_json(STATE, receipt)
            raise
        print(json.dumps(dict(status=receipt["status"], host=HOST, commit=manifest["commit"],
                              backup_nonce=backup["nonce"], files=len(manifest["files"]))))
if __name__ == "__main__":
    main()
