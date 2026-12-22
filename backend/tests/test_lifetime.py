import io
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

from oppwire.lifetime import watch

BACKEND = Path(__file__).parents[1]


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start(tmp_path, port, **env):
    return subprocess.Popen([sys.executable, "-m", "oppwire"], cwd=BACKEND, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                            env=os.environ | {"OPPWIRE_DATA_DIR": str(tmp_path), "OPPWIRE_PORT": str(port), "HF_HUB_OFFLINE": "1"} | env)


def test_watch_stops_then_forces_the_exit():
    calls = []
    watch(io.StringIO(""), lambda: calls.append("stop"), lambda: calls.append("exit"), grace=0)
    assert calls == ["stop", "exit"]


def test_closing_the_pipe_stops_the_backend(tmp_path):
    port = free_port()
    proc = start(tmp_path, port, OPPWIRE_EXIT_WITH_PARENT="1")
    try:
        assert proc.stdout.readline().startswith("OPPWIRE_ADMIN_TOKEN=")
        time.sleep(1)
        assert proc.poll() is None
        proc.stdin.close()
        proc.wait(timeout=10)
    finally:
        proc.kill()


def test_a_taken_port_is_reported_instead_of_a_token(tmp_path):
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        taken.listen()
        proc = start(tmp_path, taken.getsockname()[1])
        out, _ = proc.communicate(timeout=30)
    assert proc.returncode == 1
    assert out.startswith("OPPWIRE_ERROR=Port ") and "OPPWIRE_ADMIN_TOKEN" not in out


def test_the_apps_pipe_is_moved_off_stdin():
    code = "import os; from oppwire.lifetime import claim_stdin; pipe = claim_stdin(); print(os.read(0, 1), pipe.read(1))"
    done = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, input=b"x", capture_output=True, check=False, timeout=30)
    assert done.stdout.split() == [b"b''", b"b'x'"], done.stderr
