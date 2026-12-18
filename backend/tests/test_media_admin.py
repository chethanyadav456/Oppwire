import pytest

from conftest import make_post


def test_requires_admin(client, dev):
    assert client.get("/admin/settings/media").status_code == 401
    assert client.put("/admin/settings/media", json={}, headers=dev).status_code == 401


def test_defaults(client, admin):
    body = client.get("/admin/settings/media", headers=admin).json()
    assert body["settings"] == {"images": True, "reader": "tesseract", "max_ai_images_per_hour": 30, "blocked_authors": [],
                                "captions": True, "speech": True, "cookie_browser": "none"}
    assert isinstance(body["tools"]["tesseract"], bool)
    assert body["ai_reading"] is False and body["last_error"] is None


def test_put_round_trips(client, admin):
    new = {"images": False, "reader": "tesseract_then_ai", "max_ai_images_per_hour": 5, "blocked_authors": ["spam.co"],
           "captions": False, "speech": False, "cookie_browser": "firefox"}
    assert client.put("/admin/settings/media", json=new, headers=admin).json()["settings"] == new
    assert client.get("/admin/settings/media", headers=admin).json()["settings"] == new


def test_unknown_reader_is_422(client, admin):
    assert client.put("/admin/settings/media", json={"reader": "magic"}, headers=admin).status_code == 422


@pytest.mark.parametrize("provider,can", [("anthropic", True), ("ollama", True), ("openai_compat", True), ("gemini", True), ("openrouter", True), ("claude_cli", False)])
def test_ai_reading_follows_the_provider(client, admin, provider, can):
    client.put("/admin/settings/llm", json={"provider": provider}, headers=admin)
    assert client.get("/admin/settings/media", headers=admin).json()["ai_reading"] is can


def test_posts_listing_includes_media_text_and_status(client, admin, dev):
    client.post("/ingest", json={"posts": [make_post()]}, headers=dev)
    item = client.get("/admin/posts", headers=admin).json()["items"][0]
    assert item["media_text"] is None and item["media_status"] is None


def test_saving_settings_clears_posts_deferred_for_ai(client, admin, app):
    app.state.media_worker.deferred.add("some-post")
    assert client.put("/admin/settings/media", json={"reader": "tesseract"}, headers=admin).status_code == 200
    assert app.state.media_worker.deferred == set()
