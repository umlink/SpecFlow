"""Local PTY/HTTP-stub check; synthetic credentials only, no live platform access."""
import json
import os
import pty
import select
import shutil
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        data = {
            "accessToken": "synthetic-access",
            "expiresAt": "2099-01-01T00:00:00.000Z",
            "userId": "test",
            "tenantId": "test",
            "personalTokenId": "test",
        } if self.path.endswith("/token") else {"userId": "test"}
        body = json.dumps({"success": True, "code": 0, "data": data}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
script = str(Path(__file__).resolve().parents[1] / "public/skills/specflow/scripts/aiflow.mjs")
try:
    for cancel in (False, True):
        with tempfile.TemporaryDirectory(prefix="specflow-pty-") as folder:
            master, slave = pty.openpty()
            process = subprocess.Popen(
                [shutil.which("node"), script, "login", "--url", f"http://127.0.0.1:{server.server_port}"],
                stdin=slave, stderr=slave, stdout=subprocess.PIPE,
                env={**os.environ, "SPECFLOW_HOME": folder},
            )
            try:
                transcript = b""
                deadline = time.time() + 5
                while b"(hidden):" not in transcript and time.time() < deadline:
                    if select.select([master], [], [], 0.1)[0]:
                        transcript += os.read(master, 4096)
                assert b"(hidden):" in transcript
                synthetic = b"afp_" + b"z" * 43
                os.write(master, b"\x03" if cancel else synthetic + b"\r")
                stdout = process.communicate(timeout=8)[0]
                while select.select([master], [], [], 0.05)[0]:
                    try:
                        chunk = os.read(master, 4096)
                    except OSError:
                        break
                    if not chunk:
                        break
                    transcript += chunk
                assert synthetic not in transcript + stdout
                assert process.returncode == (1 if cancel else 0)
                if cancel:
                    assert b"LOGIN_CANCELLED" in transcript, repr((transcript, stdout, process.returncode))
                else:
                    assert json.loads(stdout)["identity"]["userId"] == "test"
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait()
                os.close(master)
                os.close(slave)
    print("PTY hidden login and Ctrl-C cancellation: 2 passed; synthetic PAT never echoed.")
finally:
    server.shutdown()
    server.server_close()
