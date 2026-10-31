"""Validate design artifacts only; never represents application/runtime tests."""
import datetime
import hashlib
import json
import re
import subprocess
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FLOW = ROOT / '.project-flow'
OUTPUT = Path(__file__).with_name('requirement-testing-design-validation.json')
DOCS = ['changes/requirement-testing.md', 'spec.md', 'scope-candidates.md', 'design.md', 'architecture.md', 'data-model.md', 'api-contracts.md', 'ai-prompts.md', 'state-review.md', 'tech-selection.md', 'qiniu-integration.md', 'changes/delivery-status-sync.md']


def slug(text):
    return ''.join(c for c in text.lower() if c in '-_ ' or unicodedata.category(c)[0] in 'LNM').replace(' ', '-')


if not OUTPUT.exists():
    OUTPUT.write_text('{}\n')
links = 0
anchors = 0
for name in DOCS:
    path = FLOW / name
    text = path.read_text()
    assert len(re.findall(r'^```', text, re.M)) % 2 == 0, name
    for target in re.findall(r'\]\(([^)]+)\)', text):
        if target.startswith(('https:', 'http:', 'mailto:')):
            continue
        file, _, anchor = target.partition('#')
        resolved = path.parent / file if file else path
        assert resolved.exists(), (name, target)
        links += 1
        # Check anchors introduced by this increment; old document anchors are historical.
        if anchor and resolved.name == 'requirement-testing.md':
            headings = [slug(x) for x in re.findall(r'^#{1,6} (.+)$', resolved.read_text(), re.M)]
            assert anchor in headings, (name, target, headings)
            anchors += 1
text = (FLOW / DOCS[0]).read_text()
ids = re.findall(r'^\| (TC-AC-\d+) \|', text, re.M)
assert ids == [f'TC-AC-{i:02}' for i in range(1, 27)], ids
progress = json.loads((FLOW / 'progress.json').read_text())
assert progress['requirementTesting']['acceptanceIds'] == ids
assert progress['requirementTesting']['runtimeVerified'] is False
inventory = json.loads((FLOW / 'evidence/requirement-testing-license-inventory.json').read_text())
assert not inventory['missingRequiredDependencies']
assert inventory['wholeProductCommercialReleaseApproved'] is False
assert inventory['unresolvedPackageLicenseEvidence'] == ['buffers@0.1.1']
for name, digest in inventory['inputSha256'].items():
    assert hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == digest, name
changed = subprocess.check_output(['git', 'diff', '--name-only', 'HEAD'], cwd=ROOT, text=True).splitlines()
assert all(name.startswith('.project-flow/') for name in changed), changed
contract = json.loads((ROOT / 'server/openapi.json').read_text())
methods = {'get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'}
operations = sum(len(set(item) & methods) for item in contract['paths'].values())
result = {
    'checkedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'baseCommit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
    'scope': 'Design artifacts, local license metadata/files, source alignment and rule walkthrough only',
    'checks': {'documents': len(DOCS), 'localLinkTargets': links, 'newAnchors': anchors, 'acceptanceIdsUniqueAndComplete': len(ids), 'progressJsonValid': True, 'licenseInventoryValid': True, 'packageAndLockfilesUnchanged': True, 'trackedChangesOnlyProjectFlow': True, 'currentOpenapiPaths': len(contract['paths']), 'currentOpenapiOperations': operations},
    'reviewCorrections': ['Full source snapshots instead of version-only baseline', 'Partial adoption retains coverage gaps', 'Concurrent case edits guarded by testingRevision', 'TestingSourceRevision makes source validity queryable without per-row cloud calls', 'Separate terminal run facts from effective validity', 'Newer failed/running attempt cannot fall back to old passing result', 'Selected cases must be reviewed for current basis', 'Old PATs do not silently acquire test execution write permission', 'Long local execution requires nonblocking sessions and heartbeats', 'PRD history copy retention and no binary evidence upload are explicit', 'Inherited unknown licenses are not marked release approved'],
    'productDesignReadyForImplementation': True,
    'runtimeVerified': False, 'modelQualityVerified': False, 'wholeProductCommercialReleaseApproved': False,
    'notRun': ['Application unit/integration/browser tests: no implementation changes', 'New migrations/API/MCP/AI generation/local execution/capacity checks: not implemented', 'Full distributed artifact SBOM and service contract approval'],
    'gitStateAtValidation': {'committed': False, 'pushed': False},
    'deliveryTracking': 'Subsequent document delivery is tracked by dev-hotfix Git history',
    'sha256': {name: hashlib.sha256((FLOW / name).read_bytes()).hexdigest() for name in DOCS},
    'licenseInventorySha256': hashlib.sha256((FLOW / 'evidence/requirement-testing-license-inventory.json').read_bytes()).hexdigest()
}
OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(result['checks'], ensure_ascii=False))
