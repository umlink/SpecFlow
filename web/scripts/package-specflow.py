#!/usr/bin/env python3
"""Publish/check SpecFlow metadata and Markdown ZIP using Python 3 stdlib only."""
import argparse
import datetime
import hashlib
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
root = public / 'specflow'
if ([p for p in files if p.name == 'SKILL.md'] != [root / 'SKILL.md']
        or any(root not in p.parents for p in files)):
    raise SystemExit('Expected exactly one Skill under specflow/SKILL.md.')

expected = {}
for path in files:
    content = path.read_text(encoding='utf-8')
    if path.name == 'SKILL.md':
        if not content.startswith('---\n'):
            raise SystemExit(f'Missing frontmatter: {path}')
        header, body = content[4:].split('\n---\n', 1)
        if not re.search(r'^name: specflow$', header, re.M):
            raise SystemExit('Expected Skill name specflow.')
        if re.search(r'^metadata:\s*$', header, re.M):
            if re.search(r'^  version:.*$', header, re.M):
                header = re.sub(r'^  version:.*$', f'  version: {version}', header, flags=re.M)
            else:
                header = re.sub(r'^metadata:\s*$', f'metadata:\n  version: {version}', header, flags=re.M)
        else:
            header += f'\nmetadata:\n  version: {version}'
        body = re.sub(r'^版本：`[^`]+`。\n\n', '', body.lstrip('\n'), count=1)
        content = f'---\n{header}\n---\n\n版本：`{version}`。\n\n{body}'
    archive_name = path.relative_to(public).as_posix()
    expected[archive_name] = content.encode('utf-8')
    if args.check:
        if path.read_text(encoding='utf-8') != content:
            raise SystemExit(f'Outdated Skill version: {path}')
    elif path.read_bytes() != expected[archive_name]:
        path.write_bytes(expected[archive_name])

# Every local guide must be reachable from the installed entry, including after a move.
seen = set()
pending = [root / 'SKILL.md']
while pending:
    path = pending.pop()
    name = path.relative_to(public).as_posix()
    if name in seen:
        continue
    seen.add(name)
    for link in re.findall(r'\]\(([^)#\s]+)(?:#[^)]*)?\)', expected[name].decode('utf-8')):
        if not link.endswith('.md') or link.startswith(('http://', 'https://')):
            continue
        target = (path.parent / link).resolve()
        if root not in target.parents or target.relative_to(public).as_posix() not in expected:
            raise SystemExit(f'Broken or external Skill reference: {name} -> {link}')
        pending.append(target)
if expected.keys() - seen:
    raise SystemExit(f'Unreachable Skill documents: {sorted(expected.keys() - seen)}')


def check_template_fields(body, schema, guide_name, *, location='body'):
    # Whole-value placeholders are filled from the field guide at runtime.
    if not isinstance(body, dict):
        raise SystemExit(f'Expected an object in {guide_name}: {location}')
    properties = {}
    for variant in schema.get('oneOf', [schema]):
        properties.update(variant.get('properties', {}))
    expected_fields = set(properties)
    if guide_name == 'download-resource.md' and location == 'body':
        # entryPath selects HTML for text extraction. Download always returns the original file.
        expected_fields.discard('entryPath')
    differences = expected_fields ^ body.keys()
    if differences:
        raise SystemExit(f'Template fields differ in {guide_name} at {location}: {", ".join(sorted(differences))}')
    for key, value in body.items():
        if isinstance(value, dict):
            check_template_fields(value, properties[key], guide_name, location=f'{location}.{key}')


def check_api_contracts():
    paths = json.loads((web.parent / 'server/openapi.json').read_text(encoding='utf-8'))['paths']
    operations = {
        (method.upper(), path): operation
        for path, methods in paths.items() if path.startswith('/api/developer/')
        for method, operation in methods.items() if 'operationId' in operation
    }
    if len({op['operationId'] for op in operations.values()}) != len(operations):
        raise SystemExit('Duplicate developer operationId in OpenAPI.')
    # Keep reviewed contract fingerprints out of the installed Skill.
    digests = json.loads((web / 'scripts/specflow-contracts.json').read_text(encoding='utf-8'))
    documented = set()
    for guide in sorted((public / 'specflow/references/api').glob('*.md')):
        if guide.name == 'index.md':
            continue
        content = guide.read_text(encoding='utf-8')
        template = re.search(r'^```json\n(.*?)\n```', content, re.M | re.S)
        if not template:
            raise SystemExit(f'Missing request template: {guide.name}')
        request = json.loads(template[1])
        method, path = request.get('method'), request.get('path')
        key = (method, path)
        if key not in operations or key in documented:
            raise SystemExit(f'Unknown or duplicate OpenAPI operation: {guide.name}')
        documented.add(key)
        operation = operations[key]
        auth = 'pat' if operation['operationId'] == 'exchangeDeveloperToken' else 'developer'
        content_types = operation.get('requestBody', {}).get('content', {})
        payload_format = 'multipart' if 'multipart/form-data' in content_types else 'json'
        if (request.get('auth'), request.get('format')) != (auth, payload_format):
            raise SystemExit(f'Unexpected credential or payload format: {guide.name}')
        json_input = content_types.get('application/json')
        if json_input is not None:
            check_template_fields(request.get('body'), json_input['schema'], guide.name)
        # The template includes method/path, value sources, defaults and multipart fields.
        contract = {'operation': operation, 'request': request}
        canonical = json.dumps(contract, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
        if hashlib.sha256(canonical.encode('utf-8')).hexdigest() != digests.pop(guide.stem, None):
            raise SystemExit(f'Review OpenAPI contract or request template: {guide.name}')
    if digests:
        raise SystemExit(f'Unused contract fingerprints: {", ".join(sorted(digests))}')
    missing = operations.keys() - documented
    if missing:
        raise SystemExit(f'Missing Skill API guides: {sorted(missing)}')


def check_workspace_skills():
    for installed in (web.parent / '.agents/skills', web.parent / '.claude/skills'):
        paths = {p.relative_to(installed).as_posix(): p
                 for folder in installed.glob('specflow*') if folder.is_dir()
                 for p in folder.rglob('*.md')}
        if not paths:
            continue
        differences = sorted(paths.keys() ^ expected.keys())
        if differences:
            raise SystemExit(f'{installed}: workspace Skill file list differs: {", ".join(differences)}')
        for name, path in paths.items():
            if path.read_text(encoding='utf-8') != expected[name].decode('utf-8'):
                raise SystemExit(f'{installed}: workspace Skill differs from distribution: {name}')


manifest = public / 'specflow-release.json'
manifest_bytes = (json.dumps(release, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
archive = public / 'specflow.zip'
if args.check:
    check_api_contracts()
    check_workspace_skills()
    if not manifest.exists() or manifest.read_text(encoding='utf-8') != manifest_bytes.decode('utf-8'):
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
