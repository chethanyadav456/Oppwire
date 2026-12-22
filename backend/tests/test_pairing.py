from datetime import timedelta

from conftest import INSTANCE, pair_body, pair_extension
from sqlalchemy import update

from oppwire.db import utcnow
from oppwire.models import PairedExtension, PairingCode


def test_code_generation_is_admin_only(client, admin):
    assert client.post("/admin/pairing-code").status_code == 401
    assert client.post("/admin/pairing-code", headers={"Authorization": "Bearer nope"}).status_code == 401
    r = client.post("/admin/pairing-code", headers=admin)
    assert r.status_code == 200
    assert len(r.json()["code"]) == 6 and r.json()["code"].isdigit()


def test_pair_succeeds_and_stores_only_hash(client, admin, app):
    code = client.post("/admin/pairing-code", headers=admin).json()["code"]
    token = client.post("/pair", json=pair_body(code)).json()["token"]
    rows = client.get("/admin/extensions", headers=admin).json()
    assert [(r["browser"], r["profile_label"], r["status"]) for r in rows] == [("Chrome", "Work", "paired")]
    assert "token_hash" not in rows[0] and token not in str(rows)
    with app.state.session_factory() as s:
        assert s.query(PairedExtension).one().token_hash != token


def test_two_profiles_can_both_pair(client, admin):
    pair_extension(client, admin, "inst-aaaaaaaaaaaaaaaa", "Work")
    pair_extension(client, admin, "inst-bbbbbbbbbbbbbbbb", "Personal")
    assert [r["profile_label"] for r in client.get("/admin/extensions", headers=admin).json()] == ["Work", "Personal"]


def test_same_instance_cannot_pair_twice_and_the_code_is_not_burned(client, admin):
    pair_extension(client, admin)
    code = client.post("/admin/pairing-code", headers=admin).json()["code"]
    r = client.post("/pair", json=pair_body(code))
    assert r.status_code == 409 and r.json()["detail"] == "This browser profile is already paired"
    # the refused attempt left the code usable for a different profile
    assert client.post("/pair", json=pair_body(code, "inst-bbbbbbbbbbbbbbbb")).status_code == 200
    assert len(client.get("/admin/extensions", headers=admin).json()) == 2


def test_unique_constraint_is_enforced_by_the_database(app):
    from sqlalchemy.exc import IntegrityError
    with app.state.session_factory() as s:
        for _ in range(2):
            s.add(PairedExtension(extension_instance_id=INSTANCE, browser="Chrome", profile_label="x", token_hash=None))
        try:
            s.commit()
            raise AssertionError("duplicate instance id was accepted")
        except IntegrityError:
            s.rollback()


def test_repairing_a_removed_instance_updates_its_row(client, admin, app):
    old = pair_extension(client, admin, label="Work")
    ext_id = client.get("/admin/extensions", headers=admin).json()[0]["id"]
    assert client.delete(f"/admin/extensions/{ext_id}", headers=admin).status_code == 204
    assert client.post("/ingest", json={"posts": []}, headers=old).status_code == 401
    new = pair_extension(client, admin, label="Renamed")
    assert client.post("/ingest", json={"posts": []}, headers=old).status_code == 401  # the old token stays dead
    assert client.post("/ingest", json={"posts": []}, headers=new).status_code == 200
    with app.state.session_factory() as s:
        row = s.query(PairedExtension).one()  # still exactly one row
        assert (row.id, row.profile_label, row.status) == (ext_id, "Renamed", "paired")


def test_extension_can_unpair_itself_and_then_pair_again(client, admin):
    h = pair_extension(client, admin)
    assert client.post("/unpair", headers=h).status_code == 200
    assert client.get("/admin/extensions", headers=admin).json() == []
    assert client.post("/ingest", json={"posts": []}, headers=h).status_code == 401
    pair_extension(client, admin)


def test_ping_updates_last_seen_and_requires_pairing(client, admin, dev):
    assert client.get("/admin/extensions", headers=admin).json()[0]["last_seen_at"] is None
    assert client.post("/ping", headers=dev).status_code == 200
    assert client.get("/admin/extensions", headers=admin).json()[0]["last_seen_at"] is not None
    assert client.post("/ping").status_code == 401


def test_code_is_single_use(client, admin):
    code = client.post("/admin/pairing-code", headers=admin).json()["code"]
    assert client.post("/pair", json={"code": code, "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"}).status_code == 200
    assert client.post("/pair", json={"code": code, "extension_instance_id": "inst-bbbbbbbbbbbbbbbb", "browser": "Chrome", "profile_label": "b"}).status_code == 400


def test_code_expires(client, admin, app):
    code = client.post("/admin/pairing-code", headers=admin).json()["code"]
    with app.state.session_factory() as s:
        s.execute(update(PairingCode).values(expires_at=utcnow() - timedelta(seconds=1)))
        s.commit()
    assert client.post("/pair", json={"code": code, "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"}).status_code == 400


def test_bad_code_and_malformed_code(client):
    assert client.post("/pair", json={"code": "000000", "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"}).status_code == 400
    assert client.post("/pair", json={"code": "12", "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"}).status_code == 422


def test_brute_force_is_rate_limited(client, admin):
    code = client.post("/admin/pairing-code", headers=admin).json()["code"]
    wrong = "000000" if code != "000000" else "111111"
    statuses = [client.post("/pair", json={"code": wrong, "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"}).status_code for _ in range(5)]
    assert statuses == [400] * 5
    # locked out: even the correct code is refused until the window passes
    r = client.post("/pair", json={"code": code, "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"})
    assert r.status_code == 429 and r.headers["retry-after"] == "60"


def test_lockout_lifts_after_window(client, admin, app):
    code = client.post("/admin/pairing-code", headers=admin).json()["code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        client.post("/pair", json={"code": wrong, "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"})
    app.state.pair_limiter.hits.clear()  # equivalent to 60s passing; the window maths is covered below
    assert client.post("/pair", json={"code": code, "extension_instance_id": INSTANCE, "browser": "Chrome", "profile_label": "a"}).status_code == 200


def test_limiter_window():
    from oppwire.deps import FailureLimiter
    now = [0.0]
    lim = FailureLimiter(limit=5, window=60, clock=lambda: now[0])
    for _ in range(5):
        lim.fail()
    assert lim.blocked()
    now[0] = 60.1
    assert not lim.blocked()


def test_non_loopback_host_rejected(app):
    from fastapi.testclient import TestClient
    with TestClient(app, base_url="http://evil.example") as c:
        assert c.get("/health").status_code == 400
