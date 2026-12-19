"""Writes a fake `claude` executable. Behaviour per call is chosen by a list of modes, so tests can script sequences."""
from __future__ import annotations

import json
import stat
from pathlib import Path

SCRIPT = r'''#!/usr/bin/env python3
import json, os, sys, time
d = os.environ["FAKE_CLAUDE_DIR"]
args = sys.argv[1:]
if args == ["--version"]:
    print("2.1.0 (Claude Code)"); sys.exit(0)
stdin = sys.stdin.read()
os.makedirs(d + "/calls", exist_ok=True)
n = len(os.listdir(d + "/calls"))
cfg = json.load(open(d + "/cfg.json"))
mode = cfg["modes"][min(n, len(cfg["modes"]) - 1)]
rec = {"args": args, "stdin": stdin, "cwd": os.getcwd(), "cwd_listing": os.listdir(os.getcwd()),
       "anthropic_env": [k for k in os.environ if k.startswith("ANTHROPIC") or k.startswith("CLAUDE_CODE_USE")], "start": time.time()}
time.sleep(cfg.get("sleep", 0))
rec["end"] = time.time()
json.dump(rec, open(f"{d}/calls/{n}.json", "w"))
def out(obj, code=0):
    print(json.dumps(obj)); sys.exit(code)
if mode == "ok":
    if "--json-schema" not in args:
        out({"type": "result", "is_error": False, "result": "OK"})
    ids = [p["id"] for p in json.loads(stdin)["posts"]]
    res = [{"id": i, "summary": "s", "category": "event", "priority": 4, "deadline": None, "tags": ["t"], "confidence": 0.9} for i in ids]
    out({"type": "result", "is_error": False, "result": "", "structured_output": {"results": res}})
if mode == "empty": out({"type": "result", "is_error": False, "result": "", "structured_output": {"results": []}})
if mode == "missing": out({"type": "result", "is_error": False, "result": "I could not produce structured output"})
if mode == "badshape": out({"type": "result", "is_error": False, "structured_output": {"results": [{"id": "x", "category": "bogus"}]}})
if mode == "exit1": sys.stderr.write("boom: something broke\n"); sys.exit(1)
if mode == "notlogged": out({"type": "result", "is_error": True, "result": "Not logged in · Please run /login"}, 1)
if mode == "ratelimit": out({"type": "result", "is_error": True, "result": "Claude usage limit reached. Resets at 5pm"}, 1)
if mode == "malformed": print("this is {not json"); sys.exit(0)
'''


class FakeClaude:
    def __init__(self, root: Path):
        self.dir = root / "fake-claude"
        (self.dir / "bin").mkdir(parents=True)
        exe = self.dir / "bin" / "claude"
        exe.write_text(SCRIPT)
        exe.chmod(exe.stat().st_mode | stat.S_IEXEC)
        self.script("ok")

    @property
    def bin(self) -> str:
        return str(self.dir / "bin")

    def script(self, *modes: str, sleep: float = 0) -> None:
        (self.dir / "cfg.json").write_text(json.dumps({"modes": list(modes), "sleep": sleep}))
        for f in (self.dir / "calls").glob("*.json") if (self.dir / "calls").exists() else []:
            f.unlink()

    def calls(self) -> list[dict]:
        d = self.dir / "calls"
        return [json.loads(p.read_text()) for p in sorted(d.glob("*.json"), key=lambda p: int(p.stem))] if d.exists() else []

    def sent_ids(self) -> list[list[str]]:
        """The post ids each call was sent, in call order."""
        return [[p["id"] for p in json.loads(c["stdin"])["posts"]] for c in self.calls()]
