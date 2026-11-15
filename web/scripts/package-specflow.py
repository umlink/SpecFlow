#!/usr/bin/env python3
"""Publish/check SpecFlow metadata and Markdown ZIP using Python 3 stdlib only."""
import argparse
import datetime
import json
from pathlib import Path
import re
import zipfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true', help='Validate without changing files')
args = parser.parse_args()
web = Path(__file__).resolve().parents[1]
public = web / 'public' / 'skills'
release = json.loads((web / 'specflow-release.json').read_text(encoding='utf-8'))
version = release['version']
if not isinstance(version, str) or not re.fullmatch(r'(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)', version):
    raise SystemExit('Release version must be a stable major.minor.patch string.')
datetime.date.fromisoformat(release['releasedAt'])
if not isinstance(release['changes'], list) or not release['changes'] or not all(
    isinstance(item, str) and item.strip() and len(item) <= 200 for item in release['changes']
):
    raise SystemExit('Release changes must contain nonempty summaries of at most 200 characters.')

files = sorted(p for d in public.glob('specflow*') if d.is_dir() for p in d.rglob('*.md'))
if not files:
    raise SystemExit('No Skill documents found.')
expected = {}
for path in files:
    content = path.read_text(encoding='utf-8')
    if path.name == 'SKILL.md':
        if not content.startswith('---\n'):
            raise SystemExit(f'Missing frontmatter: {path}')
        header, body = content[4:].split('\n---\n', 1)
        if re.search(r'^metadata:\s*$', header, re.M):
            if re.search(r'^  version:.*$', header, re.M):
                header = re.sub(r'^  version:.*$', f'  version: {version}', header, flags=re.M)
            else:
                header = re.sub(r'^metadata:\s*$', f'metadata:\n  version: {version}', header, flags=re.M)
        else:
            header += f'\nmetadata:\n  version: {version}'
        body = re.sub(r'^版本：`[^`]+`。\n\n', '', body.lstrip('\n'), count=1)
        content = f'---\n{header}\n---\n\n版本：`{version}`。\n\n{body}'
    expected[str(path.relative_to(public))] = content.encode('utf-8')
    if args.check:
        if path.read_bytes() != expected[str(path.relative_to(public))]:
            raise SystemExit(f'Outdated Skill version: {path}')
    elif path.read_bytes() != expected[str(path.relative_to(public))]:
        path.write_bytes(expected[str(path.relative_to(public))])

manifest = public / 'specflow-release.json'
manifest_bytes = (json.dumps(release, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
archive = public / 'specflow.zip'
if args.check:
    if not manifest.exists() or manifest.read_bytes() != manifest_bytes:
        raise SystemExit('Published release manifest is out of date.')
    with zipfile.ZipFile(archive) as package:
        if len(package.namelist()) != len(expected) or set(package.namelist()) != set(expected):
            raise SystemExit('ZIP file list does not match source Markdown.')
        for name, content in expected.items():
            if package.read(name) != content:
                raise SystemExit(f'ZIP differs from source: {name}')
else:
    manifest.write_bytes(manifest_bytes)
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as package:
        for name, content in expected.items():
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            package.writestr(info, content)
print(f'SpecFlow {version}: {len(expected)} documents {"verified" if args.check else "packaged"}.')
