import json

import pytest

from oppwire.config import DEFAULT_PORT, DEFAULT_TAURI_ORIGINS, load_config


def test_config_precedence_and_cors_origins(tmp_path):
    env = {"OPPWIRE_DATA_DIR": str(tmp_path)}
    defaults = load_config(env)
    assert defaults.port == DEFAULT_PORT
    assert defaults.cors_origins == list(DEFAULT_TAURI_ORIGINS)

    (tmp_path / "config.json").write_text(json.dumps({
        "port": 4567, "extension_id": "file", "tauri_origins": ["tauri://example"],
    }))
    config = load_config(env)
    assert config.data_dir == tmp_path
    assert config.port == 4567
    assert config.cors_origins == ["tauri://example", "chrome-extension://file"]

    override = load_config({
        **env, "OPPWIRE_PORT": "5678", "OPPWIRE_EXTENSION_ID": "env",
        "OPPWIRE_DEV_ORIGIN": "http://localhost:1420",
    })
    assert override.port == 5678
    assert override.cors_origins == [
        "tauri://example", "http://localhost:1420", "chrome-extension://env",
    ]


@pytest.mark.parametrize("port", [1024, 65535])
def test_port_bounds_are_inclusive(tmp_path, port):
    config = load_config({"OPPWIRE_DATA_DIR": str(tmp_path), "OPPWIRE_PORT": str(port)})
    assert config.port == port


@pytest.mark.parametrize("port", [1023, 65536])
def test_reject_out_of_range_file_port(tmp_path, port):
    (tmp_path / "config.json").write_text(json.dumps({"port": port}))
    with pytest.raises(ValueError, match="port out of range"):
        load_config({"OPPWIRE_DATA_DIR": str(tmp_path)})


def test_invalid_json_error_names_config_file(tmp_path):
    cfg_path = tmp_path / "config.json"
    cfg_path.write_text("{not valid json", encoding="utf-8")
    with pytest.raises(ValueError) as exc:
        load_config({"OPPWIRE_DATA_DIR": str(tmp_path)})
    message = str(exc.value)
    assert str(cfg_path) in message
    assert "config.json" in message
    assert "invalid JSON" in message


def test_non_object_json_error_names_config_file(tmp_path):
    cfg_path = tmp_path / "config.json"
    cfg_path.write_text(json.dumps(["not", "an", "object"]), encoding="utf-8")
    with pytest.raises(ValueError) as exc:
        load_config({"OPPWIRE_DATA_DIR": str(tmp_path)})
    message = str(exc.value)
    assert str(cfg_path) in message
    assert "config.json" in message
    assert "JSON object" in message


def test_invalid_port_value_error_names_config_file_key_and_value(tmp_path):
    cfg_path = tmp_path / "config.json"
    cfg_path.write_text(json.dumps({"port": "not-a-port"}), encoding="utf-8")
    with pytest.raises(ValueError) as exc:
        load_config({"OPPWIRE_DATA_DIR": str(tmp_path)})
    message = str(exc.value)
    assert str(cfg_path) in message
    assert "port" in message
    assert "not-a-port" in message


def test_invalid_tauri_origins_error_names_config_file_key_and_value(tmp_path):
    cfg_path = tmp_path / "config.json"
    cfg_path.write_text(json.dumps({"tauri_origins": "tauri://example"}), encoding="utf-8")
    with pytest.raises(ValueError) as exc:
        load_config({"OPPWIRE_DATA_DIR": str(tmp_path)})
    message = str(exc.value)
    assert str(cfg_path) in message
    assert "tauri_origins" in message
    assert "tauri://example" in message
