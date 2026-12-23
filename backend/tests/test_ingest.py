import pytest
from conftest import EXT_ID, make_post
from sqlalchemy import select

from oppwire.llm.worker import reclassify
from oppwire.models import Classification, Post
from oppwire.schemas import post_id


def test_auth_required(client, admin):
    body = {"posts": [make_post()]}
    assert client.post("/ingest", json=body).status_code == 401
    assert client.post("/ingest", json=body, headers={"Authorization": "Bearer junk"}).status_code == 401
    assert client.post("/ingest", json=body, headers=admin).status_code == 401  # admin token is not a device token
    assert client.post("/ingest", json=body, headers={"Authorization": "Basic abc"}).status_code == 401


def test_unpaired_extension_rejected(client, admin, dev):
    assert client.post("/ingest", json={"posts": []}, headers=dev).status_code == 200
    eid = client.get("/admin/extensions", headers=admin).json()[0]["id"]
    assert client.delete(f"/admin/extensions/{eid}", headers=admin).status_code == 204
    assert client.post("/ingest", json={"posts": []}, headers=dev).status_code == 401
    assert client.delete("/admin/extensions/999", headers=admin).status_code == 404


def test_token_alone_or_wrong_instance_is_rejected(client, dev):
    body = {"posts": [make_post()]}
    token_only = {"Authorization": dev["Authorization"]}
    assert client.post("/ingest", json=body, headers=token_only).status_code == 401
    assert client.post("/ingest", json=body, headers={**dev, "X-Oppwire-Instance": "inst-unknown000000000"}).status_code == 401


def test_ingest_idempotent(client, dev, admin):
    body = {"posts": [make_post(1), make_post(2)]}
    assert client.post("/ingest", json=body, headers=dev).json() == {"accepted": 2, "duplicates": 0}
    assert client.post("/ingest", json=body, headers=dev).json() == {"accepted": 0, "duplicates": 2}
    assert len(client.get("/admin/posts", headers=admin).json()["items"]) == 2


def test_duplicates_within_one_request(client, dev):
    body = {"posts": [make_post(1), make_post(1), make_post(2)]}
    assert client.post("/ingest", json=body, headers=dev).json() == {"accepted": 2, "duplicates": 1}


def test_same_native_id_different_source_is_distinct(client, dev):
    body = {"posts": [make_post(1), make_post(1, source="linkedin")]}
    assert client.post("/ingest", json=body, headers=dev).json()["accepted"] == 2


def test_reingest_updates_content_and_version(client, dev, admin):
    client.post("/ingest", json={"posts": [make_post(1)]}, headers=dev)
    client.post("/ingest", json={"posts": [make_post(1, text="edited", extractor_version="2")]}, headers=dev)
    item = client.get("/admin/posts", headers=admin).json()["items"][0]
    assert item["text"] == "edited" and item["extractor_version"] == "2"


def test_max_200(client, dev):
    assert client.post("/ingest", json={"posts": [make_post(i) for i in range(200)]}, headers=dev).status_code == 200
    assert client.post("/ingest", json={"posts": [make_post(i) for i in range(201)]}, headers=dev).status_code == 422


def test_validation_errors(client, dev):
    bad = [
        make_post(source="myspace"),
        make_post(native_id=""),
        make_post(url="javascript:alert(1)"),
        make_post(media=[{"type": "image", "url": "data:text/html,x"}]),
        make_post(extractor_version=""),
        make_post(text="x" * 20_001),
        make_post(posted_at="not a date"),
    ]
    for p in bad:
        assert client.post("/ingest", json={"posts": [p]}, headers=dev).status_code == 422, p
    assert client.post("/ingest", json={}, headers=dev).status_code == 422


def test_one_invalid_post_rejects_whole_batch(client, dev, admin):
    r = client.post("/ingest", json={"posts": [make_post(1), make_post(2, source="bad")]}, headers=dev)
    assert r.status_code == 422
    assert client.get("/admin/posts", headers=admin).json()["items"] == []


def test_updates_last_seen(client, dev, admin):
    assert client.get("/admin/extensions", headers=admin).json()[0]["last_seen_at"] is None
    client.post("/ingest", json={"posts": []}, headers=dev)
    assert client.get("/admin/extensions", headers=admin).json()[0]["last_seen_at"] is not None


def test_naive_timestamps_treated_as_utc(client, dev, admin):
    client.post("/ingest", json={"posts": [make_post(1, posted_at="2026-01-02T03:04:05")]}, headers=dev)
    assert client.get("/admin/posts", headers=admin).json()["items"][0]["posted_at"].startswith("2026-01-02T03:04:05")


def test_cors(client):
    ok = client.options("/ingest", headers={"Origin": f"chrome-extension://{EXT_ID}",
                                            "Access-Control-Request-Method": "POST"})
    assert ok.headers["access-control-allow-origin"] == f"chrome-extension://{EXT_ID}"
    for origin in ("chrome-extension://someoneelse", "https://evil.example"):
        r = client.options("/ingest", headers={"Origin": origin, "Access-Control-Request-Method": "POST"})
        assert "access-control-allow-origin" not in r.headers


def test_dev_origin_opt_in():
    from oppwire.config import load_config
    assert "http://localhost:1420" not in load_config({}).cors_origins
    assert "http://localhost:1420" in load_config({"OPPWIRE_DEV_ORIGIN": "http://localhost:1420"}).cors_origins


def test_new_media_links_reopen_a_failed_read(client, dev, app):
    def send(name):
        media = [{"type": "image", "url": f"https://pbs.twimg.com/{name}.jpg"}]
        client.post("/ingest", json={"posts": [make_post(1, media=media)]}, headers=dev)

    def row():
        with app.state.session_factory() as s:
            return s.get(Post, post_id("x", "1"))

    send("a")
    with app.state.session_factory() as s:
        p = s.get(Post, post_id("x", "1"))
        p.media_status, p.media_attempts, p.media_error = "failed", 2, "HTTP 403"
        s.commit()
    send("a")
    assert (row().media_status, row().media_attempts) == ("failed", 2)
    send("b")
    assert (row().media_status, row().media_attempts, row().media_error) == (None, 0, None)


def _img(name, sig="1"):
    return {"type": "image", "url": f"https://pbs.twimg.com/{name}.jpg?sig={sig}"}


def _read_post(client, dev, app, status="done", **post):
    client.post("/ingest", json={"posts": [make_post(1, **post)]}, headers=dev)
    with app.state.session_factory() as s:
        p = s.get(Post, post_id("x", "1"))
        p.media_status, p.media_text = status, "old image text" if status == "done" else None
        s.commit()


def _row(app):
    with app.state.session_factory() as s:
        return s.get(Post, post_id("x", "1"))


@pytest.mark.parametrize("change", [{"text": "a real caption now"}, {"author": "bob"}])
def test_skipped_post_is_reopened_when_caption_or_author_changes(client, dev, app, change):
    _read_post(client, dev, app, status="skipped")
    client.post("/ingest", json={"posts": [make_post(1, **change)]}, headers=dev)
    assert _row(app).media_status is None


def test_new_image_invalidates_the_old_image_text(client, dev, app):
    _read_post(client, dev, app, media=[_img("a")])
    with app.state.session_factory() as s:
        reclassify(s, None, post_id("x", "1"))  # classified with the old image text
    client.post("/ingest", json={"posts": [make_post(1, media=[_img("b")])]}, headers=dev)
    assert (_row(app).media_status, _row(app).media_text) == (None, None)
    with app.state.session_factory() as s:
        current = s.scalars(select(Classification).where(Classification.is_current.is_(True))).one()
    assert "old image text" not in current.summary


@pytest.mark.parametrize("media", [[_img("a", sig="2"), _img("b", sig="2")], [_img("a")], []],
                         ids=["new-signatures", "one-not-loaded", "none-loaded"])
def test_same_images_seen_again_are_not_read_twice(client, dev, app, media):
    _read_post(client, dev, app, media=[_img("a"), _img("b")])
    client.post("/ingest", json={"posts": [make_post(1, media=media)]}, headers=dev)
    assert (_row(app).media_status, _row(app).media_text) == ("done", "old image text")


def _video_post(client, dev, app, status, **post):
    client.post("/ingest", json={"posts": [make_post(1, **post)]}, headers=dev)
    with app.state.session_factory() as s:
        p = s.get(Post, post_id("x", "1"))
        p.video_status, p.video_attempts, p.video_error = status, 2, "no video"
        s.commit()


@pytest.mark.parametrize("status", ["skipped", "failed"])
def test_a_new_url_reopens_the_video(client, dev, app, status):
    _video_post(client, dev, app, status)
    client.post("/ingest", json={"posts": [make_post(1)]}, headers=dev)
    assert _row(app).video_status == status, "the same post seen again keeps its video status"
    client.post("/ingest", json={"posts": [make_post(1, url="https://x.com/alice/status/1?fixed")]}, headers=dev)
    assert (_row(app).video_status, _row(app).video_attempts, _row(app).video_error) == (None, 0, None)


def test_a_skipped_video_is_reopened_when_video_media_appears(client, dev, app):
    _video_post(client, dev, app, "skipped")
    media = [{"type": "video", "url": "https://video.twimg.com/clip.mp4"}]
    client.post("/ingest", json={"posts": [make_post(1, media=media)]}, headers=dev)
    assert _row(app).video_status is None


def test_opportunity_sources_and_kind_round_trip(client, dev, admin):
    post = make_post(1, source="devfolio", native_id="cf5fb5645ec44de88ee455be936825da", kind="hackathon")
    assert client.post("/ingest", json={"posts": [post]}, headers=dev).status_code == 200
    row = client.get("/admin/posts?limit=1", headers=admin).json()["items"][0]
    assert row["source"] == "devfolio"
    assert row["kind"] == "hackathon"


@pytest.mark.parametrize("kind", ["other", "jobs", "EVENT"])
def test_kind_rejects_unknown_values(client, dev, kind):
    r = client.post("/ingest", json={"posts": [make_post(1, source="unstop", kind=kind)]}, headers=dev)
    assert r.status_code == 422
