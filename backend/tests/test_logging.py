import json
import logging
import sys

from conftest import make_post, pair_body

from oppwire.logging_setup import JsonFormatter, setup_logging


def test_no_post_text_or_tokens_in_logs(client, admin, caplog, dev, device_token):
    caplog.set_level(logging.DEBUG)
    secret_text = "SECRET-POST-BODY-xyz"
    client.post("/ingest", json={"posts": [make_post(1, text=secret_text)]}, headers=dev)
    client.get("/admin/posts", params={"q": secret_text}, headers=admin)
    client.post("/pair", json=pair_body("000000", label="x"))
    fmt = JsonFormatter()
    blob = "\n".join(fmt.format(r) for r in caplog.records if r.name.startswith("oppwire"))
    assert "oppwire.http" in blob
    for secret in (secret_text, device_token, "test-admin-token"):
        assert secret not in blob


def test_a_missing_error_stream_is_replaced(monkeypatch):
    # A windowed Windows app hands the backend no stderr; progress bars write to it directly.
    root = logging.getLogger()
    monkeypatch.setattr(root, "handlers", [])
    monkeypatch.setattr(root, "level", root.level)
    monkeypatch.setattr(sys, "stderr", None)
    setup_logging()
    sys.stderr.write("downloading 10%")


def test_formatter_tolerates_empty_exc_info():
    # exc_info=True outside an except block yields (None, None, None).
    record = logging.LogRecord(
        "oppwire.test", logging.ERROR, __file__, 1, "boom", (), (None, None, None)
    )
    out = json.loads(JsonFormatter().format(record))
    assert out["msg"] == "boom"
    assert "exc" not in out


def test_formatter_still_names_a_real_exception():
    try:
        raise ValueError("bad")
    except ValueError:
        record = logging.LogRecord(
            "oppwire.test", logging.ERROR, __file__, 1, "boom", (), sys.exc_info()
        )
    out = json.loads(JsonFormatter().format(record))
    assert out["exc"] == "ValueError"
