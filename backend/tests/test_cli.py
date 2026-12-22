from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

import oppwire.__main__ as cli
from oppwire import __version__
from oppwire.config import Config

BACKEND = Path(__file__).resolve().parents[1]


def _forbid_uvicorn(monkeypatch):
    def fail(*args, **kwargs):
        raise AssertionError("uvicorn must not be started")

    monkeypatch.setattr(cli.uvicorn, "Server", fail)


def test_version_prints_version_and_exits_zero(monkeypatch, capsys):
    _forbid_uvicorn(monkeypatch)
    assert cli.main(["--version"]) == 0
    captured = capsys.readouterr()
    assert __version__ in captured.out
    assert captured.err == ""


def test_python_m_oppwire_version():
    result = subprocess.run(
        [sys.executable, "-m", "oppwire", "--version"],
        cwd=BACKEND,
        capture_output=True, check=False,
        text=True,
        encoding="utf-8",
    )
    assert result.returncode == 0
    assert __version__ in result.stdout


def test_help_lists_flags(capsys):
    with pytest.raises(SystemExit) as exc:
        cli.main(["--help"])
    assert exc.value.code == 0
    output = capsys.readouterr().out
    assert "--version" in output
    assert "--check-config" in output


def test_check_config_valid_prints_status(tmp_path, monkeypatch, capsys):
    _forbid_uvicorn(monkeypatch)
    monkeypatch.setenv("OPPWIRE_DATA_DIR", str(tmp_path))
    for key in ("OPPWIRE_PORT", "OPPWIRE_EXTENSION_ID", "OPPWIRE_DEV_ORIGIN"):
        monkeypatch.delenv(key, raising=False)
    assert cli.main(["--check-config"]) == 0
    captured = capsys.readouterr()
    assert "OK" in captured.out
    assert str(tmp_path) in captured.out
    assert captured.err == ""


def test_check_config_invalid_prints_error_and_exits_one(tmp_path, monkeypatch, capsys):
    _forbid_uvicorn(monkeypatch)
    (tmp_path / "config.json").write_text(json.dumps({"port": "nope"}), encoding="utf-8")
    monkeypatch.setenv("OPPWIRE_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("OPPWIRE_PORT", raising=False)
    assert cli.main(["--check-config"]) == 1
    captured = capsys.readouterr()
    assert captured.out == ""
    assert "config.json" in captured.err
    assert "port" in captured.err
    assert "nope" in captured.err


def test_default_path_starts_uvicorn_without_cli_flags(tmp_path, monkeypatch, capsys):
    config = Config(data_dir=tmp_path, run_worker=False)
    sock = object()
    app = object()
    calls = {}

    def fake_bind(port):
        calls["port"] = port
        return sock

    def fake_create_app(cfg, token):
        calls["config"] = cfg
        calls["token"] = token
        return app

    class FakeServer:
        def __init__(self, server_config):
            calls["server_config"] = server_config

        def run(self, sockets=None):
            calls["sockets"] = sockets

    monkeypatch.setattr(cli, "setup_logging", lambda: calls.__setitem__("logging", True))
    monkeypatch.setattr(cli, "load_config", lambda: config)
    monkeypatch.setattr(cli, "bind", fake_bind)
    monkeypatch.setattr(cli, "create_app", fake_create_app)
    monkeypatch.setattr(cli.uvicorn, "Config", lambda app_, **kwargs: (app_, kwargs))
    monkeypatch.setattr(cli.uvicorn, "Server", FakeServer)
    monkeypatch.delenv("OPPWIRE_EXIT_WITH_PARENT", raising=False)

    assert cli.main([]) == 0
    assert calls["logging"] is True
    assert calls["port"] == config.port
    assert calls["config"] is config
    assert calls["sockets"] == [sock]
    assert "OPPWIRE_ADMIN_TOKEN=" in capsys.readouterr().out
