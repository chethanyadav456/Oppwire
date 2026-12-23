import httpx
import respx

from oppwire.opportunities.luma import BOOTSTRAP


def test_opportunity_settings_round_trip(client, admin):
    r = client.get("/admin/opportunities/settings", headers=admin)
    assert r.status_code == 200
    assert r.json()["settings"]["enabled"] is True
    assert set(r.json()["worker"]["sources"]) == {"devfolio", "unstop", "luma"}

    body = r.json()["settings"] | {"interval_hours": 12, "luma": {"enabled": True, "local": False, "places": ["bengaluru"]}}
    r = client.put("/admin/opportunities/settings", json=body, headers=admin)
    assert r.status_code == 200
    assert r.json()["settings"]["interval_hours"] == 12
    assert r.json()["settings"]["luma"]["places"] == ["bengaluru"]


def test_opportunity_settings_reject_bad_place(client, admin):
    body = client.get("/admin/opportunities/settings", headers=admin).json()["settings"]
    body["luma"]["places"] = ["not a place"]
    assert client.put("/admin/opportunities/settings", json=body, headers=admin).status_code == 422


def test_manual_sync_route_accepts_source(client, admin, app):
    class FakeWorker:
        def status(self):
            return {"running": False, "sources": {}}

        def request_sync(self, source=None):
            return True

    app.state.opportunity_worker = FakeWorker()
    r = client.post("/admin/opportunities/sync?source=unstop", headers=admin)
    assert r.status_code == 202
    assert r.json()["started"] is True


@respx.mock
def test_luma_places_route(client, admin):
    payload = {"places": [{"event_count": 4, "place": {
        "api_id": "discplace-1", "slug": "bengaluru", "name": "Bengaluru",
        "coordinate": {"latitude": 12.9789, "longitude": 77.5917},
    }}]}
    respx.get(BOOTSTRAP).mock(return_value=httpx.Response(200, json=payload))
    r = client.get("/admin/opportunities/luma-places", headers=admin)
    assert r.status_code == 200
    assert r.json()["places"] == [{
        "slug": "bengaluru", "name": "Bengaluru", "api_id": "discplace-1", "event_count": 4,
        "timezone": None, "latitude": 12.9789, "longitude": 77.5917,
    }]


def test_custom_feeds_round_trip(client, admin):
    feed = {
        "id": "hackathons",
        "name": "Hackathons",
        "icon": "calendar",
        "sources": ["devfolio", "unstop"],
        "categories": ["opportunity"],
        "kinds": ["hackathon"],
        "query": "ai",
        "has_deadline": True,
    }
    r = client.put("/admin/custom-feeds", json={"feeds": [feed]}, headers=admin)
    assert r.status_code == 200
    assert r.json()["feeds"][0]["name"] == "Hackathons"
    assert client.get("/admin/custom-feeds", headers=admin).json()["feeds"][0]["id"] == "hackathons"


def test_custom_feeds_validate_ids_and_enums(client, admin):
    feed = {"id": "hackathons", "name": "One", "icon": "list", "sources": [], "categories": [], "kinds": [], "query": "", "has_deadline": False}
    dupe = feed | {"name": "Two"}
    assert client.put("/admin/custom-feeds", json={"feeds": [feed, dupe]}, headers=admin).status_code == 422
    bad = feed | {"id": "bad", "kinds": ["other"]}
    assert client.put("/admin/custom-feeds", json={"feeds": [bad]}, headers=admin).status_code == 422


def test_admin_posts_filter_by_kind(client, admin, dev):
    from conftest import make_post
    client.post("/ingest", json={"posts": [make_post(1, source="devfolio", kind="hackathon"), make_post(2, source="unstop", kind="job")]}, headers=dev)
    rows = client.get("/admin/posts?kind=hackathon", headers=admin).json()["items"]
    assert len(rows) == 1
    assert rows[0]["kind"] == "hackathon"
