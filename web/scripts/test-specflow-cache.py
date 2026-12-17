#!/usr/bin/env python3
"""Opt-in regression for reviewed Skill templates. Uses synthetic inputs and no platform credentials."""
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import unittest


guide = Path(__file__).resolve().parents[1] / 'public/skills/specflow/references/cache-digest.md'
content = guide.read_text(encoding='utf-8')


def template(language):
    return content.split(f'```{language}\n', 1)[1].split('\n```', 1)[0]


# The outer file can be written by a different host. The original inner string must survive.
payload = '{"name":"中文 <div>&</div>","version":0}'
task = ['scope', 'project', 'requirement', 'tasks', 'fingerprint', payload]
cases = [
    ['["https://host:8443","tenant","user","patId"]'],
    ['scope', 'project', 'rules', '0', ''],
    json.loads(json.dumps(task, ensure_ascii=True)),
    json.loads(json.dumps(task, ensure_ascii=False)),
    task[:-1] + [payload.replace('<', r'\u003c')],
    ['s', 'p', 'r', 'requirement', '1', '0', payload],
    ['s', 'p', 'r', 'requirement', '1', '1', payload],
    ['s', 'p', 'r', 'prd', 'res', 'att', '1', 'hash', 'A\r\n中文🏠\n'],
    ['s', 'p', 'r', 'prd', 'res', 'att', '2', 'hash', 'A\r\n中文🏠\n'],
]
expected = [hashlib.sha256(b'\n'.join(part.encode('utf-8') for part in row)).hexdigest() for row in cases]


class DigestTemplates(unittest.TestCase):
    def test_python(self):
        code = template('python') + '\nimport json, sys\nfor row in json.load(sys.stdin): print(specflow_digest(row))'
        result = subprocess.run([sys.executable, '-I', '-c', code], input=json.dumps(cases),
                                text=True, capture_output=True, check=True, timeout=15)
        self.assertEqual(result.stdout.splitlines(), expected)
        self.assertEqual(expected[2], expected[3])
        self.assertNotEqual(expected[2], expected[4])
        self.assertNotEqual(expected[5], expected[6])
        self.assertNotEqual(expected[-2], expected[-1])

    def check_powershell(self, shell):
        # EncodedCommand preserves non-ASCII fixtures even on Windows PowerShell 5.1.
        lines = [template('powershell')]
        for row in cases:
            args = ','.join("'" + part.replace("'", "''") + "'" for part in row)
            lines.append(f'Get-SpecflowDigest -Parts @({args})')
        command = base64.b64encode('\n'.join(lines).encode('utf-16le')).decode('ascii')
        result = subprocess.run([shell, '-NoProfile', '-NonInteractive', '-EncodedCommand', command],
                                text=True, capture_output=True, check=True, timeout=15)
        self.assertEqual(result.stdout.splitlines(), expected)

    @unittest.skipUnless(shutil.which('powershell.exe'), 'Windows PowerShell unavailable')
    def test_windows_powershell(self):
        self.check_powershell('powershell.exe')

    @unittest.skipUnless(shutil.which('pwsh'), 'PowerShell 7 unavailable')
    def test_pwsh(self):
        self.check_powershell('pwsh')


if __name__ == '__main__':
    unittest.main()
