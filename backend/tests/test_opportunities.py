import asyncio
import json

import httpx
import pytest
import respx

from oppwire.models import Setting
from oppwire.opportunities import devfolio, luma, unstop
from oppwire.opportunities.normalize import (
    FetchError,
    FetchResult,
    html_text,
    send_with_retries,
)
from oppwire.opportunities.settings import (
    STATE_KEY,
    OpportunitySettings,
    save_opportunity_settings,
)
from oppwire.opportunities.worker import OpportunityWorker
from oppwire.schemas import PostIn


def test_html_text_preserves_blocks_and_removes_markup():
    assert html_text("<p>Hello <strong>world</strong></p><ul><li>One</li><li>Two</li></ul>") == "Hello world\n- One\n- Two"


def _devfolio_row(i: int) -> dict:
    return {
        "uuid": f"uuid-{i}",
        "slug": f"hack-{i}",
        "name": f"Hack {i}",
        "tagline": "Build useful things",
        "desc": "<p>Bring a team.</p><ul><li>AI</li></ul>",
        "starts_at": "2027-01-10T10:00:00+00:00",
        "ends_at": "2027-01-11T10:00:00+00:00",
        "is_online": False,
        "city": "Bengaluru",
        "country": "India",
        "participants_count": 200,
        "team_min": 2,
        "team_size": 4,
        "themes": [{"theme": {"name": "AI"}}],
        "settings": {
            "reg_starts_at": "2026-12-01T00:00:00+00:00",
            "reg_ends_at": "2027-01-01T00:00:00+00:00",
            "site": "https://example.com",
        },
    }


@respx.mock
async def test_devfolio_fetches_pages_and_normalizes(monkeypatch):
    monkeypatch.setattr(devfolio, "PAGE_SIZE", 2)
    monkeypatch.setattr(devfolio, "DELAY_SECONDS", 0)

    def reply(request):
        variables = json.loads(request.content)["variables"]
        offset = variables["offset"]
        rows = [_devfolio_row(offset + 1), _devfolio_row(offset + 2)] if offset == 0 else [_devfolio_row(99)]
        return httpx.Response(200, json={"data": {"hackathons": rows}})

    route = respx.post(devfolio.ENDPOINT).mock(side_effect=reply)
    async with httpx.AsyncClient() as client:
        result = await devfolio.fetch(client, OpportunitySettings(), {})
    assert route.call_count == 6  # three states, two pages each in this fixture
    assert result.pages == 6
    assert len(result.posts) == 3
    post = result.posts[0]
    assert post.source == "devfolio"
    assert post.kind == "hackathon"
    assert post.url == "https://hack-1.devfolio.co/"
    assert post.author_url == "https://example.com"
    assert "Registration closes: 2027-01-01T00:00:00+00:00" in post.text
    assert "- AI" in post.text


@respx.mock
async def test_devfolio_graphql_errors_are_safe_status():
    respx.post(devfolio.ENDPOINT).mock(return_value=httpx.Response(200, json={"errors": [{"message": "bad"}]}))
    async with httpx.AsyncClient() as client:
        with pytest.raises(FetchError, match="rejected"):
            await devfolio.fetch(client, OpportunitySettings(), {})


def test_unstop_normalizes_job_details():
    row = {
        "id": 123,
        "title": "Backend Engineer",
        "type": "jobs",
        "subtype": "jobs",
        "visibility": "public",
        "details": "<p>Build APIs.</p>",
        "seo_url": "https://unstop.com/jobs/backend-engineer-123",
        "end_date": "2027-01-07T00:00:00+05:30",
        "regnRequirements": {"start_regn_dt": "2026-12-20T00:00:00+05:30", "end_regn_dt": "2027-01-06T00:00:00+05:30", "min_team_size": 1, "max_team_size": 1},
        "updated_at": "2026-12-23T14:51:42+05:30",
        "region": "online",
        "locations": [{"city": "Dehradun", "state": "Uttarakhand", "country": "India"}],
        "jobDetail": {
            "type": "in_office", "timing": "full_time", "paid_unpaid": "paid", "pay_in": "annually",
            "min_salary": 300000, "max_salary": 650000, "currency": "fa-rupee", "show_salary": 1, "not_disclosed": False,
        },
        "organisation": {"name": "Acme", "public_url": "c/acme-1"},
        "required_skills": [{"skill_name": "Python"}, {"skill": "SQL"}],
        "filters": [{"type": "eligible", "name": "Fresher"}],
    }
    post = unstop.normalize(row, "jobs")
    assert post.kind == "job"
    assert post.author == "Acme"
    assert post.author_url == "https://unstop.com/c/acme-1"
    assert "Location: Dehradun, Uttarakhand, India (in office)" in post.text
    assert "Application closes: 2027-01-06T00:00:00+05:30" in post.text
    assert "Application opens: 2026-12-20T00:00:00+05:30" in post.text
    assert "Required skills: Python, SQL" in post.text
    assert "Employment type: full time" in post.text
    assert "Salary: INR 300,000 to 650,000 per year" in post.text
    assert post.text.endswith("Build APIs.")


@respx.mock
async def test_unstop_uses_open_latest_feed_and_watermark(monkeypatch):
    monkeypatch.setattr(unstop, "FEEDS", ("jobs",))
    monkeypatch.setattr(unstop, "DELAY_SECONDS", 0)
    rows = [
        {"id": 2, "title": "Newer", "type": "jobs", "subtype": "jobs", "visibility": "public", "updated_at": "2026-12-23T15:00:00+05:30", "approved_date": "2026-12-23 15:00:00 GMT+0530"},
        {"id": 1, "title": "Older", "type": "jobs", "subtype": "jobs", "visibility": "public", "updated_at": "2026-12-22T15:00:00+05:30", "approved_date": "2026-12-22 15:00:00 GMT+0530"},
    ]

    def reply(request):
        assert request.url.params["oppstatus"] == "open"
        assert request.url.params["sort"] == "latest"
        return httpx.Response(200, json={"data": {"data": rows, "last_page": 1}})

    respx.get(unstop.ENDPOINT).mock(side_effect=reply)
    async with httpx.AsyncClient() as client:
        first = await unstop.fetch(client, OpportunitySettings(), {})
        second = await unstop.fetch(client, OpportunitySettings(), first.state)
    assert [p.native_id for p in first.posts] == ["2", "1"]
    assert first.state["jobs"]["approved_at"] == "2026-12-23T15:00:00+05:30"
    assert [p.native_id for p in second.posts] == ["2"]  # the equal watermark overlaps; older rows stop the scan


def _luma_entry() -> dict:
    return {
        "api_id": "evt-1",
        "event": {
            "api_id": "evt-1",
            "name": "AI Builders Meetup",
            "start_at": "2027-01-05T15:00:00.000Z",
            "end_at": "2027-01-05T17:00:00.000Z",
            "location_type": "offline",
            "url": "ai-builders",
            "visibility": "public",
            "geo_address_info": {"city": "Bengaluru", "region": "Karnataka", "country": "India"},
        },
        "calendar": {"name": "Builders Club", "is_personal": False, "slug": "builders"},
        "hosts": [{"name": "Ada"}],
        "guest_count": 42,
        "ticket_info": {"is_free": True, "price": {"cents": 0, "currency": "usd"}, "spots_remaining": 8},
        "registration_availability": "open",
    }


@respx.mock
async def test_luma_places_and_event_normalization():
    place_payload = {"places": [{"event_count": 19, "place": {
        "api_id": "discplace-1", "slug": "bengaluru", "name": "Bengaluru", "timezone": "Asia/Kolkata",
        "coordinate": {"latitude": 12.9789, "longitude": 77.5917},
    }}]}
    event_payload = {"entries": [_luma_entry()], "has_more": False, "next_cursor": None}
    detail_payload = {
        "description_mirror": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Bring a sketchbook."}]}]},
        "categories": [{"name": "Tech"}],
    }
    respx.get(luma.BOOTSTRAP).mock(return_value=httpx.Response(200, json=place_payload))
    respx.get(luma.EVENTS).mock(return_value=httpx.Response(200, json=event_payload))
    detail_route = respx.get(luma.EVENT_DETAIL).mock(return_value=httpx.Response(200, json=detail_payload))
    async with httpx.AsyncClient() as client:
        places = await luma.fetch_places(client)
        result = await luma.fetch(client, OpportunitySettings(), {})
    assert places[0]["slug"] == "bengaluru"
    post = result.posts[0]
    assert post.kind == "event"
    assert post.author == "Builders Club"
    assert post.author_url == "https://lu.ma/builders"
    assert post.url == "https://lu.ma/ai-builders"
    assert "Location: Bengaluru, Karnataka, India" in post.text
    assert "Price: Free" in post.text
    assert "Categories: Tech" in post.text
    assert post.text.endswith("Bring a sketchbook.")
    assert detail_route.call_count == 1
    assert result.state["enriched"] == ["evt-1"]


async def test_worker_ingests_and_isolates_source_errors(app):
    async def good(client, settings, state):
        post = PostIn(source="devfolio", native_id="h1", kind="hackathon", author="Devfolio", text="Hackathon\nRegistration closes: 2027-01-01",
                      url="https://example.devfolio.co", extractor_version="test")
        return FetchResult(posts=[post], state={"watermark": "1"}, pages=1)

    async def bad(client, settings, state):
        raise FetchError("source unavailable")

    async def empty(client, settings, state):
        return FetchResult(posts=[], state={}, pages=0)

    worker = OpportunityWorker(app.state.session_factory, client_factory=lambda: httpx.AsyncClient(),
                               adapters={"devfolio": good, "unstop": bad, "luma": empty})
    result = await worker.sync()
    assert result["results"]["devfolio"] == {"seen": 1, "accepted": 1, "updated": 0}
    assert result["results"]["unstop"] == {"error": "source unavailable"}
    status = worker.status()["sources"]
    assert status["devfolio"]["last_error"] is None
    assert status["unstop"]["last_error"] == "source unavailable"
    with app.state.session_factory() as db:
        state = db.get(Setting, STATE_KEY).value
        assert state["devfolio"] == {"watermark": "1"}


async def test_worker_skips_disabled_sources(app):
    async def good(client, settings, state):
        return FetchResult(posts=[], state={}, pages=0)

    with app.state.session_factory() as db:
        save_opportunity_settings(db, OpportunitySettings(unstop={"enabled": False}))
    worker = OpportunityWorker(app.state.session_factory, client_factory=lambda: httpx.AsyncClient(),
                               adapters={"devfolio": good, "unstop": good, "luma": good})
    result = await worker.sync()
    assert result["results"]["unstop"] == {"skipped": True}


async def test_manual_sync_rejects_a_second_click_before_the_task_starts(app):
    async def empty(client, settings, state):
        return FetchResult(posts=[], state={}, pages=0)

    worker = OpportunityWorker(app.state.session_factory, client_factory=lambda: httpx.AsyncClient(),
                               adapters={"devfolio": empty, "unstop": empty, "luma": empty})
    assert worker.request_sync("devfolio") is True
    assert worker.request_sync("devfolio") is False
    await asyncio.gather(*tuple(worker._tasks))


@respx.mock
async def test_transient_source_response_is_retried(monkeypatch):
    async def no_sleep(delay):
        return None

    monkeypatch.setattr("oppwire.opportunities.normalize.asyncio.sleep", no_sleep)
    route = respx.get("https://example.com/data").mock(side_effect=[httpx.Response(429), httpx.Response(200, json={"ok": True})])
    async with httpx.AsyncClient() as client:
        response = await send_with_retries(lambda: client.get("https://example.com/data"), "Example")
    assert response.status_code == 200
    assert route.call_count == 2
