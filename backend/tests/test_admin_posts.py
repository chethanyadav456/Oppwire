import base64

import pytest
from conftest import make_post

from oppwire.db import utcnow
from oppwire.models import Classification, Post


def _seed(client, dev, n=5):
    posts = [make_post(i, source="x" if i % 2 else "linkedin", text=f"hello world {i}") for i in range(n)]
    client.post("/ingest", json={"posts": posts}, headers=dev)


def test_admin_only(client, dev):
    assert client.get("/admin/posts").status_code == 401
    assert client.get("/admin/posts", headers=dev).status_code == 401
    assert client.get("/admin/extensions", headers=dev).status_code == 401


def test_keyset_pagination_covers_everything_once(client, dev, admin):
    for i in range(7):  # separate requests -> distinct ingested_at
        client.post("/ingest", json={"posts": [make_post(i)]}, headers=dev)
    client.post("/ingest", json={"posts": [make_post(i) for i in range(10, 16)]}, headers=dev)  # same-timestamp batch
    seen, cursor = [], None
    while True:
        r = client.get("/admin/posts", params={"limit": 4, **({"cursor": cursor} if cursor else {})}, headers=admin).json()
        seen += [p["id"] for p in r["items"]]
        cursor = r["next_cursor"]
        if not cursor:
            break
    assert len(seen) == len(set(seen)) == 13


@pytest.mark.parametrize("timestamp", ["2026-01-01", "2026-01-01T00:00:00"])
def test_cursor_requires_timezone(client, admin, timestamp):
    cursor = base64.urlsafe_b64encode(f"{timestamp}|id".encode()).decode()
    response = client.get("/admin/posts", params={"cursor": cursor}, headers=admin)
    assert response.status_code == 400
    assert response.json()["detail"] == "bad cursor"


def test_filters(client, dev, admin, app):
    _seed(client, dev)
    assert len(client.get("/admin/posts", params={"source": "linkedin"}, headers=admin).json()["items"]) == 3
    assert len(client.get("/admin/posts", params={"q": "world 3"}, headers=admin).json()["items"]) == 1
    assert client.get("/admin/posts", params={"q": "%"}, headers=admin).json()["items"] == []  # LIKE wildcard escaped
    items = client.get("/admin/posts", headers=admin).json()["items"]
    with app.state.session_factory() as s:
        s.add(Classification(post_id=items[0]["id"], provider="builtin", category="event", priority=4,
                             summary="s", tags=[], confidence=0.9, created_at=utcnow(), is_current=True))
        s.commit()
    got = client.get("/admin/posts", params={"category": "event", "min_priority": 4}, headers=admin).json()["items"]
    assert [p["id"] for p in got] == [items[0]["id"]] and got[0]["classification"]["category"] == "event"
    assert client.get("/admin/posts", params={"min_priority": 5}, headers=admin).json()["items"] == []
    assert client.get("/admin/posts", params={"min_priority": 9}, headers=admin).status_code == 422
    assert client.get("/admin/posts", params={"cursor": "garbage"}, headers=admin).status_code == 400


def test_search_reaches_beyond_the_feed_window(client, dev, admin):
    # The app only keeps the newest 2000 posts in memory. A matching post older than that
    # must still show up in a server-side search, which is what the feed falls back to.
    client.post("/ingest", json={"posts": [make_post(99999, text="ancient needle post")]}, headers=dev)  # first in, so the oldest
    for batch in range(11):  # 2200 filler posts push the needle past the feed's newest-2000 window
        client.post("/ingest", json={"posts": [make_post(batch * 200 + i, text=f"filler {batch} {i}") for i in range(200)]}, headers=dev)
    window = []
    cursor = None
    while len(window) < 2000:
        r = client.get("/admin/posts", params={"limit": 200, **({"cursor": cursor} if cursor else {})}, headers=admin).json()
        window += [p["id"] for p in r["items"]]
        cursor = r["next_cursor"]
    hits = [p["id"] for p in client.get("/admin/posts", params={"q": "ancient needle"}, headers=admin).json()["items"]]
    assert len(hits) == 1 and hits[0] not in window


def test_search_matches_summary_and_tags(client, dev, admin, app):
    client.post("/ingest", json={"posts": [make_post(1, text="unrelated body"), make_post(2, text="nothing here either")]}, headers=dev)
    items = client.get("/admin/posts", headers=admin).json()["items"]
    first, second = items[1]["id"], items[0]["id"]  # newest first: items[0] is post 2
    with app.state.session_factory() as s:
        s.add(Classification(post_id=first, provider="builtin", category="event", priority=3,
                             summary="Hackathon in Hyderabad", tags=[], confidence=0.9, created_at=utcnow(), is_current=True))
        s.add(Classification(post_id=second, provider="builtin", category="opportunity", priority=3,
                             summary="plain", tags=["scholarship", "women-in-tech"], confidence=0.9, created_at=utcnow(), is_current=True))
        s.commit()
    assert [p["id"] for p in client.get("/admin/posts", params={"q": "hyderabad"}, headers=admin).json()["items"]] == [first]
    assert [p["id"] for p in client.get("/admin/posts", params={"q": "SCHOLARSHIP"}, headers=admin).json()["items"]] == [second]
    assert client.get("/admin/posts", params={"q": "women-in-tech"}, headers=admin).json()["items"][0]["id"] == second
    assert client.get("/admin/posts", params={"q": "absent-tag"}, headers=admin).json()["items"] == []


def test_min_priority_uses_corrected_priority_and_paginates(client, dev, admin, app):
    for i in range(6):  # separate requests -> distinct ingested_at, newest first is 5..0
        client.post("/ingest", json={"posts": [make_post(i)]}, headers=dev)
    ids = [p["id"] for p in client.get("/admin/posts", params={"limit": 10}, headers=admin).json()["items"]]
    with app.state.session_factory() as s:
        for pid in ids:
            s.add(Classification(post_id=pid, provider="builtin", category="news", priority=2, summary="s", tags=[],
                                 confidence=0.9, created_at=utcnow(), is_current=True))
        s.commit()
    raised, lowered, shifted = ids[2], ids[3], ids[4]
    client.put(f"/admin/posts/{raised}/feedback", json={"category": "opportunity"}, headers=admin)  # news 2 -> opportunity 3
    client.put(f"/admin/posts/{lowered}/feedback", json={"category": "noise"}, headers=admin)  # -> noise 1
    with app.state.session_factory() as s:
        s.get(Post, shifted).taste = 1  # 2 -> 3
        s.get(Post, raised).taste = 1  # 3 -> 4
        s.commit()
    got = lambda **p: [x["id"] for x in client.get("/admin/posts", params=p, headers=admin).json()["items"]]
    assert got(min_priority=3) == [raised, shifted]
    assert got(min_priority=4) == [raised]
    assert lowered not in got(min_priority=2)
    seen, cursor = [], None  # matches sit behind non-matches: every page must still be filled
    while True:
        r = client.get("/admin/posts", params={"min_priority": 2, "limit": 1, **({"cursor": cursor} if cursor else {})}, headers=admin).json()
        assert len(r["items"]) == 1 or not r["next_cursor"]
        seen += [p["id"] for p in r["items"]]
        cursor = r["next_cursor"]
        if not cursor:
            break
    assert sorted(seen) == sorted(set(ids) - {lowered})
