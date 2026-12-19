"""Config: defaults < <data_dir>/config.json < environment. Host is fixed to loopback."""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

HOST = "127.0.0.1"
DEFAULT_PORT = 47821
DEFAULT_TAURI_ORIGINS = ("tauri://localhost", "http://tauri.localhost", "https://tauri.localhost")


@dataclass(frozen=True)
class Config:
    port: int = DEFAULT_PORT
    data_dir: Path = Path.home() / ".oppwire"
    extension_id: str | None = None
    tauri_origins: tuple[str, ...] = DEFAULT_TAURI_ORIGINS
    allowed_hosts: tuple[str, ...] = ("127.0.0.1", "localhost")
    run_worker: bool = True

    @property
    def db_url(self) -> str:
        return f"sqlite:///{self.data_dir / 'oppwire.db'}"

    @property
    def cors_origins(self) -> list[str]:
        origins = list(self.tauri_origins)
        if self.extension_id:
            origins.append(f"chrome-extension://{self.extension_id}")
        return origins


def load_config(env: dict[str, str] | None = None) -> Config:
    env = os.environ if env is None else env
    data_dir = Path(env.get("OPPWIRE_DATA_DIR") or Path.home() / ".oppwire")
    file_cfg: dict = {}
    cfg_path = data_dir / "config.json"
    if cfg_path.exists():
        try:
            raw = json.loads(cfg_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            raise json.JSONDecodeError(f"invalid JSON in {cfg_path}: {e.msg}", e.doc, e.pos) from None
        except OSError as e:
            raise ValueError(f"could not read {cfg_path}: {e}") from None
        if not isinstance(raw, dict):
            raise ValueError(f"invalid config in {cfg_path}: expected a JSON object, got {type(raw).__name__}")
        file_cfg = raw

    env_port = env.get("OPPWIRE_PORT")
    raw_port = env_port or file_cfg.get("port") or DEFAULT_PORT
    try:
        port = int(raw_port)
    except (TypeError, ValueError):
        source = "OPPWIRE_PORT" if env_port else f"port in {cfg_path}"
        raise ValueError(f"invalid port in {source}: {raw_port!r} (expected an integer)") from None
    if not 1024 <= port <= 65535:
        where = "OPPWIRE_PORT" if env_port else str(cfg_path)
        raise ValueError(f"port out of range: {port} ({where})")

    file_extension_id = file_cfg.get("extension_id")
    if file_extension_id is not None and not isinstance(file_extension_id, str):
        raise ValueError(f"invalid extension_id in {cfg_path}: {file_extension_id!r} (expected a string or null)")
    origins = file_cfg.get("tauri_origins")
    if origins is not None and (not isinstance(origins, list) or not all(isinstance(o, str) for o in origins)):
        raise ValueError(f"invalid tauri_origins in {cfg_path}: {origins!r} (expected a list of strings)")

    return Config(
        port=port,
        data_dir=data_dir,
        extension_id=env.get("OPPWIRE_EXTENSION_ID") or file_extension_id or None,
        tauri_origins=tuple(origins or DEFAULT_TAURI_ORIGINS)
        + ((env["OPPWIRE_DEV_ORIGIN"],) if env.get("OPPWIRE_DEV_ORIGIN") else ()),  # `tauri dev` serves the UI from vite
    )
