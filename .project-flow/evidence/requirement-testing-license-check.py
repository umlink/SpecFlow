"""Offline installed-dependency evidence, not a legal compliance certification."""
import collections
import datetime
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).with_name('requirement-testing-license-inventory.json')
seen = {}
missing = []


def locate(base, name):
    for directory in [base, *base.parents]:
        candidate = directory / 'node_modules' / name / 'package.json'
        if candidate.exists():
            return candidate.resolve()
    return None


def visit(path):
    if path in seen:
        return
    data = json.loads(path.read_text())
    seen[path] = data
    for kind in ['dependencies', 'optionalDependencies']:
        for name in data.get(kind, {}):
            target = locate(path.parent, name)
            if target:
                visit(target)
            elif kind == 'dependencies':
                missing.append([data['name'], name])


for app in ['server', 'web']:
    directory = ROOT / app
    data = json.loads((directory / 'package.json').read_text())
    for name in data.get('dependencies', {}):
        target = locate(directory, name)
        if target:
            visit(target)
        else:
            missing.append([app, name])
for name in ['@playwright/test', 'vitest', 'openapi-typescript']:
    target = locate(ROOT / 'web', name)
    if target:
        visit(target)
    else:
        missing.append(['web-tool', name])

packages = {}
for manifest, data in seen.items():
    key = data['name'] + '@' + data['version']
    if key in packages:
        continue
    files = []
    for file in sorted(manifest.parent.iterdir()):
        if file.is_file() and file.name.lower().startswith(('license', 'copying', 'notice')):
            files.append({'file': file.name, 'sha256': hashlib.sha256(file.read_bytes()).hexdigest()})
    packages[key] = {'package': key, 'declaredLicense': data.get('license'), 'licenseFiles': files}

result = {
    'checkedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'method': 'Resolve installed dependencies/optionalDependencies recursively; record actual manifests and license-file hashes; no network or dependency changes',
    'scope': 'Both application production roots plus web Playwright/Vitest/openapi-typescript tools',
    'installedInstances': len(seen), 'uniquePackages': len(packages), 'missingRequiredDependencies': missing,
    'declaredLicenseCounts': dict(collections.Counter(str(p['declaredLicense']) for p in packages.values())),
    'inputSha256': {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in [ROOT / app / name for app in ['web', 'server'] for name in ['package.json', 'pnpm-lock.yaml']]},
    'manualReview': {
        'khroma@2.1.0': 'Missing metadata license; local license text explicitly MIT',
        'crc32@0.2.2': 'Missing metadata license; local LICENSE.MIT supplies MIT text; preserve actual notice',
        'buffers@0.1.1': 'Unresolved: no metadata license/local license file; old upstream URL unavailable. Do not classify as MIT or release-approved',
        'elkjs@0.9.3': 'EPL-2.0; inherited mermaid dependency; source/distribution obligations must be addressed for existing web artifacts',
        'dompurify@3.4.17': 'Select Apache-2.0 branch and retain notices',
        'jszip@3.10.2': 'Select MIT branch; do not assume GPL branch is mandatory',
        'pause-stream@0.0.11': 'Local LICENSE explicitly dual MIT/Apache; record selected MIT branch',
        'otherLicenses': 'OFL, CC-BY, BSD/ISC/PSF/Python and combined licenses require applicable notices; metadata inventory is not full source/binary review'
    },
    'coreSelectionCommercialPathAvailable': True,
    'newRuntimeDependenciesPlanned': 0,
    'wholeProductCommercialReleaseApproved': False,
    'unresolvedPackageLicenseEvidence': ['buffers@0.1.1'],
    'limits': ['No blanket legal conclusion from SPDX metadata', 'Not a complete shipped-artifact SBOM: excludes peer-only packages, unselected dev tools, OS/container/browser binaries and contracts', 'MySQL OEM redistribution, Docker Desktop, model/cloud/client contracts remain delivery-specific', 'Official upstream license texts were separately read; exact installed package notices take precedence'],
    'packages': sorted(packages.values(), key=lambda p: p['package'])
}
OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({k: result[k] for k in ['installedInstances', 'uniquePackages', 'missingRequiredDependencies', 'unresolvedPackageLicenseEvidence', 'wholeProductCommercialReleaseApproved']}, ensure_ascii=False))
