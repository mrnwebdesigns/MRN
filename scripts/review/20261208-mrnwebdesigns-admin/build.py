#!/usr/bin/env python3
"""Build the explicit pilot artifact from clean committed source and a readonly target snapshot."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[2]
COMPONENTS = ("mrn-admin-ui-css", "mrn-editor-lockdown", "mrn-dashboard-support")
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None
parser = argparse.ArgumentParser()
parser.add_argument("--before", type=Path, required=True, help="wp-content snapshot root")
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--update-component", choices=COMPONENTS, action="append", help="Update only these components on an enabled pilot; may be repeated")
args = parser.parse_args()
if subprocess.check_output(["git", "status", "--porcelain"], cwd=SOURCE).strip():
    raise SystemExit("Source must be clean and committed")
if args.output.exists():
    raise SystemExit("Output already exists")
paths = subprocess.check_output(["git", "ls-files", *["mu-plugins/" + c for c in (tuple(dict.fromkeys(args.update_component)) if args.update_component else COMPONENTS)]],
                                cwd=SOURCE, text=True).splitlines()
mapping = {p: SOURCE / p for p in paths if "/tests/" not in p and
           (Path(p).suffix in (".php", ".js", ".css", ".svg", ".png") or p.endswith("/stack.lock"))}
if not args.update_component:
    for name in ("inc/builder/performance.php", "inc/template-functions.php"):
        mapping["themes/mrn-base-stack/" + name] = SOURCE / "stack/themes/mrn-base-stack" / name
    mapping["mu-plugins/000-mrn-admin-editor-pilot.php"] = HERE / "000-mrn-admin-editor-pilot.php"
records = {}
args.output.mkdir(mode=0o700, parents=True)
for name, source in sorted(mapping.items()):
    if source.is_symlink() or not source.is_file():
        raise SystemExit("Invalid source: " + name)
    old = sha(args.before / name)
    new = sha(source)
    if old == new:
        continue
    target = args.output / "payload" / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
    records[name] = dict(before=old, after=new)
helper = SOURCE / "tools/site-deploy/backup.php"
shutil.copyfile(helper, args.output / "backup.php")
shutil.copyfile(HERE / "deploy.py", args.output / "deploy.py")
manifest = dict(host="mrnwebdesigns.mrndev.io", pilot_before=bool(args.update_component),
                commit=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=SOURCE, text=True).strip(),
                backup_helper_sha256=sha(helper), files=records)
(args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(json.dumps(dict(commit=manifest["commit"], files=len(records), output=str(args.output))))
