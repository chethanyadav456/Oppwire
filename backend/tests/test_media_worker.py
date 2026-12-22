import asyncio
import dataclasses
from datetime import timedelta

import httpx
import pytest
import respx
from conftest import ADMIN, make_post
from fastapi.testclient import TestClient
from sqlalchemy import select

from oppwire.db import utcnow
from oppwire.llm.base import (
    MAX_POST_CHARS,
    NotAuthenticated,
    NotConfigured,
    ProviderError,
    ProviderUnavailable,
    RateLimited,
)
from oppwire.llm.registry import LLMSettings, build_provider
from oppwire.llm.worker import _view, save_settings
from oppwire.main import create_app
from oppwire.media import worker as media_worker
from oppwire.media.fetch import MediaError
from oppwire.media.settings import MediaSettings, save_media_settings
from oppwire.media.worker import PAUSE_SECONDS, MediaWorker
from oppwire.models import Classification, Post
from oppwire.schemas import ClassificationOut, post_id

POSTER = "Hackathon registration closes 2026-12-20. Apply now"


class Vision:
    model = "v"

    def __init__(self):
        self.calls, self.reply, self.fail = 0, "text the AI read from the poster", None

    async def read_image(self, data, mime):
        self.calls += 1
        if self.fail:
            raise self.fail
        return self.reply


class Blind:
    model = "b"


class Refusing(Vision):  # the fake fetch returns the url as the image bytes, so `marker` picks the images to refuse
    def __init__(self, marker=b"refused"):
        super().__init__()
        self.marker, self.refusing, self.refused = marker, True, 0

    async def read_image(self, data, mime):
        if self.refusing and self.marker in data:
            self.refused += 1
            raise ProviderError("Provider returned HTTP 400.")
        return await super().read_image(data, mime)


class Scripted(Vision):
    def __init__(self, *outcomes):
        super().__init__()
        self.outcomes = list(outcomes)

    async def read_image(self, data, mime):
        self.calls += 1
        if data == media_worker.PROBE_PNG:  # the script is about the post images; the probe just proves vision works
            return "probe"
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome


@pytest.fixture
def ctx(client, dev, app):
    class C:
        pass
    c = C()
    c.app, c.n, c.ocr, c.fetched, c.tesseract = app, 0, {}, [], "/fake/tesseract"
    c.provider = Vision()

    async def fetch(url):
        c.fetched.append(url)
        if "expired" in url:
            raise MediaError("Image download failed (HTTP 403).")
        return url.encode(), "image/jpeg"

    async def ocr(data, exe):
        return c.ocr[data.decode()]

    c.media = MediaWorker(app.state.session_factory, app.state.secrets, fetch=fetch, ocr=ocr,
                          find=lambda: c.tesseract, build=lambda s, secrets: c.provider)

    async def add(text="a caption about nothing much", ocr=(POSTER, 90.0), author="alice", images=1, url_part="ok"):
        c.n += 1
        urls = [f"https://pbs.twimg.com/{url_part}-{c.n}-{i}.jpg" for i in range(images)]
        c.ocr.update({u: ocr for u in urls})
        post = make_post(c.n, text=text, author=author, media=[{"type": "image", "url": u} for u in urls])
        client.post("/ingest", json={"posts": [post]}, headers=dev)
        await app.state.worker.run_once()  # gives it the built-in classification
        return post_id("x", post["native_id"])

    def post(pid):
        with app.state.session_factory() as s:
            return s.get(Post, pid)

    def current(pid):
        with app.state.session_factory() as s:
            return s.scalars(select(Classification).where(Classification.post_id == pid, Classification.is_current.is_(True))).one()

    def settings(provider="off", **kw):
        with app.state.session_factory() as s:
            save_media_settings(s, MediaSettings(**kw))
            save_settings(s, LLMSettings(provider=provider, prefs={"avoid": ["crypto"]}))

    c.add, c.post, c.current, c.settings = add, post, current, settings
    return c


@pytest.fixture
def clock(ctx):
    now = [0.0]
    ctx.media.clock = lambda: now[0]
    return now


READERS = pytest.mark.parametrize("reader", ["ai", "tesseract_then_ai"])
NO_TEXT = ("", 0.0)  # Tesseract finds nothing, so the fallback reader needs the provider


def state(ctx, pid):
    post = ctx.post(pid)
    return post.media_status, post.media_attempts


async def test_poster_with_link_in_bio_caption_is_read_and_reclassified(ctx):
    pid = await ctx.add(text="link in bio", ocr=(POSTER, 90.0))
    assert await ctx.media.run_once() == 1
    row, cls = ctx.post(pid), ctx.current(pid)
    assert (row.media_status, row.media_text) == ("done", POSTER)
    assert cls.category == "opportunity" and cls.deadline.date().isoformat() == "2026-12-20"


async def test_image_without_text_is_done_and_keeps_its_classification(ctx):
    pid = await ctx.add(ocr=("", 0.0))
    before = ctx.current(pid).id
    await ctx.media.run_once()
    assert ctx.post(pid).media_status == "done" and ctx.current(pid).id == before


async def test_expired_link_backs_off_then_fails_after_two_attempts(ctx, clock):
    bad, good = await ctx.add(url_part="expired"), await ctx.add()
    await ctx.media.run_once()
    assert (ctx.post(bad).media_status, ctx.post(bad).media_attempts) == (None, 1)
    assert ctx.post(good).media_status == "done"
    fetched = len(ctx.fetched)
    await ctx.media.run_once()  # cooling: not downloaded again, and the second attempt is not burned
    assert (len(ctx.fetched), ctx.post(bad).media_attempts) == (fetched, 1)
    clock[0] += PAUSE_SECONDS
    await ctx.media.run_once()
    assert (ctx.post(bad).media_status, ctx.post(bad).media_attempts) == ("failed", 2)
    assert "403" in ctx.post(bad).media_error


async def test_unexpected_error_costs_an_attempt_instead_of_stalling(ctx):
    pid = await ctx.add()
    ctx.ocr.clear()  # the fake reader now raises KeyError
    await ctx.media.run_once()
    assert ctx.post(pid).media_attempts == 1
    assert ctx.media.status()["last_error"] == "unexpected error (KeyError)"


async def test_missing_tesseract_waits_without_using_attempts(ctx):
    pid = await ctx.add()
    ctx.tesseract = None
    assert await ctx.media.run_once() == 0
    assert (ctx.post(pid).media_status, ctx.post(pid).media_attempts) == (None, 0)
    assert ctx.media.status()["last_error"] == "Tesseract is not installed."


async def test_spam_blocked_author_and_avoid_word_are_skipped_without_download(ctx):
    ctx.settings(blocked_authors=["Spammer"])
    ids = [await ctx.add(text="GIVEAWAY! follow me"), await ctx.add(author="spammer"), await ctx.add(text="buy CRYPTO now")]
    await ctx.media.run_once()
    assert [ctx.post(i).media_status for i in ids] == ["skipped"] * 3
    assert ctx.fetched == []


async def test_saving_settings_reopens_skipped_posts(ctx):
    ctx.settings(blocked_authors=["alice"])
    pid = await ctx.add()
    await ctx.media.run_once()
    assert ctx.post(pid).media_status == "skipped"
    ctx.settings(blocked_authors=[])
    assert ctx.post(pid).media_status is None


async def test_turned_off_reads_nothing(ctx):
    ctx.settings(images=False)
    await ctx.add()
    assert await ctx.media.run_once() == 0 and ctx.fetched == []


async def test_reads_at_most_four_images(ctx):
    pid = await ctx.add(images=6)
    await ctx.media.run_once()
    assert len(ctx.fetched) == 4 and ctx.post(pid).media_status == "done"


async def test_posts_older_than_7_days_are_left_alone(ctx):
    pid = await ctx.add()
    with ctx.app.state.session_factory() as s:
        s.get(Post, pid).ingested_at = utcnow() - timedelta(days=8)
        s.commit()
    assert await ctx.media.run_once() == 0 and ctx.post(pid).media_status is None


async def test_fallback_calls_ai_only_when_tesseract_is_poor(ctx):
    ctx.settings("anthropic", reader="tesseract_then_ai")
    good = await ctx.add(ocr=(POSTER, 90.0))
    await ctx.media.run_once()
    assert ctx.provider.calls == 0 and ctx.post(good).media_text == POSTER
    poor = await ctx.add(ocr=("", 0.0))
    await ctx.media.run_once()
    assert ctx.provider.calls == 1 and ctx.post(poor).media_text == ctx.provider.reply


async def test_ai_cap_keeps_tesseract_text_in_fallback_mode(ctx):
    ctx.settings("anthropic", reader="tesseract_then_ai", max_ai_images_per_hour=1)
    ids = [await ctx.add(ocr=("dim", 70.0)), await ctx.add(ocr=("dim", 70.0))]
    await ctx.media.run_once()
    assert ctx.provider.calls == 1
    assert sorted(ctx.post(i).media_text for i in ids) == sorted(["dim", ctx.provider.reply])


async def test_ai_cap_makes_posts_wait_in_ai_mode(ctx):
    ctx.settings("anthropic", reader="ai", max_ai_images_per_hour=1)
    older, newer = await ctx.add(), await ctx.add()
    await ctx.media.run_once()
    assert ctx.post(newer).media_status == "done"
    assert (ctx.post(older).media_status, ctx.post(older).media_attempts) == (None, 0)


async def test_cap_reached_mid_post_keeps_what_was_read(ctx):
    ctx.settings("anthropic", reader="ai", max_ai_images_per_hour=1)
    pid = await ctx.add(images=3)
    await ctx.media.run_once()
    assert ctx.post(pid).media_status == "done" and ctx.post(pid).media_text == ctx.provider.reply


async def test_ai_rate_limit_pauses_without_using_attempts(ctx):
    ctx.settings("anthropic", reader="ai")
    ctx.provider.fail = RateLimited("slow down")
    pid = await ctx.add()
    await ctx.media.run_once()
    await ctx.media.run_once()
    assert ctx.provider.calls == 1 and ctx.post(pid).media_attempts == 0
    assert ctx.media.status()["last_error"] == "slow down"


@pytest.mark.parametrize("provider", ["claude_cli", "off"])
async def test_provider_without_vision_uses_tesseract(ctx, provider):
    ctx.settings(provider, reader="ai")
    ctx.provider = Blind()
    pid = await ctx.add()
    await ctx.media.run_once()
    assert ctx.post(pid).media_text == POSTER


async def test_llm_batch_in_flight_does_not_overwrite_the_image_result(ctx):
    pid = await ctx.add(text="good morning everyone, hope you have a lovely day")
    ctx.settings("claude_cli")
    worker = ctx.app.state.worker

    class SlowLLM:
        model = "s"

        async def classify_batch(self, posts, prefs):
            await ctx.media.run_once()  # the image is read while the LLM is still thinking
            return [ClassificationOut(id=p.id, summary="caption only", category="noise", priority=1, confidence=0.99) for p in posts]

    ctx.media.build = lambda s, secrets: Blind()
    worker.build = lambda s, secrets: SlowLLM()
    await worker.run_once()
    cls = ctx.current(pid)
    assert (cls.provider, cls.category) == ("builtin", "opportunity")


async def test_long_caption_does_not_push_out_image_text(ctx):
    pid = await ctx.add(text="x" * 10_000)
    await ctx.media.run_once()
    assert ctx.current(pid).category == "opportunity"


def test_lifespan_starts_the_media_loop(config, monkeypatch):
    started = []

    async def run_forever(self):
        started.append(self)
        await asyncio.sleep(60)

    monkeypatch.setattr(MediaWorker, "run_forever", run_forever)
    app = create_app(dataclasses.replace(config, run_worker=True), ADMIN)
    with TestClient(app, base_url="http://127.0.0.1") as c:
        c.get("/health")
    assert started == [app.state.media_worker]


async def test_missing_tesseract_downloads_nothing(ctx):
    for _ in range(3):
        await ctx.add()
    ctx.tesseract = None
    await ctx.media.run_once()
    assert ctx.fetched == [] and ctx.media.waiting


async def test_ai_cap_stops_the_pass_before_more_downloads(ctx):
    ctx.settings("anthropic", reader="ai", max_ai_images_per_hour=1)
    for _ in range(3):
        await ctx.add()
    await ctx.media.run_once()
    await ctx.media.run_once()
    assert len(ctx.fetched) == 1


async def test_ai_without_a_key_downloads_nothing(ctx):
    ctx.settings("anthropic", reader="ai")

    def build(s, secrets):
        raise NotConfigured("No key stored.")

    ctx.media.build = build
    await ctx.add()
    await ctx.media.run_once()
    assert ctx.fetched == [] and ctx.media.status()["last_error"] == "No key stored."


async def test_waiting_backs_off_for_a_minute(ctx, monkeypatch):
    slept = []

    async def sleep(seconds):
        slept.append(seconds)
        raise asyncio.CancelledError

    await ctx.add()
    ctx.tesseract = None
    monkeypatch.setattr("oppwire.media.worker.asyncio.sleep", sleep)
    with pytest.raises(asyncio.CancelledError):
        await ctx.media.run_forever()
    assert slept == [60]


@pytest.mark.parametrize("outcome", [httpx.ConnectError("x"), httpx.ConnectTimeout("x"), httpx.ReadTimeout("x"),
                                     httpx.Response(500), httpx.Response(404, json={"error": "model not found"})])
async def test_unavailable_provider_spends_no_attempts(ctx, clock, outcome):
    ctx.settings("ollama", reader="ai")
    ctx.media.build = build_provider  # the real adapter, so its error mapping reaches the worker
    ids = [await ctx.add() for _ in range(3)]
    with respx.mock:
        route = respx.post("http://127.0.0.1:11434/api/chat")
        route.mock(side_effect=outcome) if isinstance(outcome, Exception) else route.mock(return_value=outcome)
        for _ in range(3):
            await ctx.media.run_once()
            await ctx.media.run_once()  # still paused: nothing is asked
            clock[0] += PAUSE_SECONDS
        assert route.call_count == 3 and len(ctx.fetched) == 3  # one post per window, not the whole queue
        assert [state(ctx, i) for i in ids] == [(None, 0)] * 3
        route.mock(side_effect=None, return_value=httpx.Response(200, json={"message": {"content": "read"}}))
        assert await ctx.media.run_once() == 3


async def test_one_refused_image_fails_alone_while_the_provider_works(ctx, clock):
    class Picky(Vision):
        async def read_image(self, data, mime):
            if b"refused" in data:
                raise ProviderError("Provider returned HTTP 400.")
            return await super().read_image(data, mime)

    ctx.settings("anthropic", reader="ai")
    ctx.provider = Picky()
    older = await ctx.add()
    bad = await ctx.add(url_part="refused")
    await ctx.media.run_once()
    assert ctx.post(older).media_status == "done" and ctx.post(bad).media_attempts == 1
    await ctx.add()
    clock[0] += PAUSE_SECONDS
    await ctx.media.run_once()
    assert ctx.post(bad).media_status == "failed"


@pytest.mark.parametrize("reader", ["tesseract", "tesseract_then_ai"])
async def test_junk_from_an_unknown_script_is_not_stored(ctx, reader):
    ctx.settings("anthropic", reader=reader)
    ctx.provider.reply = ""
    pid = await ctx.add(ocr=("20 aw Yer a1 anit and more junk", 33.0))
    before = ctx.current(pid).id
    await ctx.media.run_once()
    assert (ctx.post(pid).media_status, ctx.post(pid).media_text) == ("done", "")
    assert ctx.current(pid).id == before


async def test_image_text_sends_an_ai_classified_post_back_to_the_ai(ctx):
    pid = await ctx.add(text="good morning everyone, hope you have a lovely day",
                        ocr=("Acme announced a new release, now available everywhere", 90.0))
    ctx.settings("claude_cli")
    sent = []

    class LLM:
        model = "s"

        async def classify_batch(self, posts, prefs):
            sent.extend(p.id for p in posts)
            return [ClassificationOut(id=p.id, summary="ai", category="opportunity", priority=5, confidence=0.95) for p in posts]

    worker = ctx.app.state.worker
    worker.build = lambda s, secrets: LLM()
    ctx.media.build = lambda s, secrets: Blind()
    await worker.run_once()
    await ctx.media.run_once()
    await worker.run_once()
    assert sent == [pid, pid] and ctx.current(pid).provider == "claude_cli"


async def test_saving_unchanged_settings_keeps_posts_skipped(ctx):
    ctx.settings(blocked_authors=["alice"])
    pid = await ctx.add()
    await ctx.media.run_once()
    ctx.settings(blocked_authors=["alice"], max_ai_images_per_hour=5)
    assert ctx.post(pid).media_status == "skipped"


async def test_changing_avoid_words_reopens_skipped_posts(ctx, client, admin):
    ctx.settings()  # avoid: crypto
    pid = await ctx.add(text="buy crypto now")
    await ctx.media.run_once()
    assert ctx.post(pid).media_status == "skipped"
    client.put("/admin/settings/llm", json={"prefs": {"avoid": []}}, headers=admin)
    assert ctx.post(pid).media_status is None


async def test_capped_fallback_defers_textless_posts_without_blocking_or_redownloading(ctx):
    clock = [0.0]
    ctx.media.clock = lambda: clock[0]
    ctx.settings("anthropic", reader="tesseract_then_ai", max_ai_images_per_hour=1)
    older_readable = await ctx.add()
    waiting = [await ctx.add(ocr=("", 0.0)) for _ in range(5)]  # a full batch ahead of the readable one
    first = await ctx.add(ocr=("", 0.0))  # newest: takes the only AI call
    for _ in range(3):
        await ctx.media.run_once()
    assert ctx.post(first).media_text == ctx.provider.reply
    assert ctx.post(older_readable).media_status == "done"
    assert [(ctx.post(i).media_status, ctx.post(i).media_attempts) for i in waiting] == [(None, 0)] * 5
    assert len(ctx.fetched) == len(set(ctx.fetched))
    clock[0] = 3601
    await ctx.media.run_once()
    assert ctx.post(waiting[-1]).media_text == ctx.provider.reply


async def test_fallback_without_a_key_waits_for_one(ctx):
    ctx.settings("anthropic", reader="tesseract_then_ai")

    def build(s, secrets):
        raise NotConfigured("No key stored.")

    ctx.media.build = build
    pid = await ctx.add(ocr=("", 0.0))
    await ctx.media.run_once()
    await ctx.media.run_once()
    assert ctx.post(pid).media_status is None and len(ctx.fetched) == 1
    assert ctx.media.status()["last_error"] is not None


async def test_fallback_refusal_on_a_textless_image_is_retried_later(ctx):
    ctx.settings("ollama", reader="tesseract_then_ai")
    ctx.provider = Refusing()  # refuses the post image but reads the probe fine: a genuine refusal
    pid = await ctx.add(ocr=("", 0.0), url_part="refused")
    await ctx.media.run_once()
    await ctx.media.run_once()
    assert (ctx.post(pid).media_status, ctx.post(pid).media_attempts) == (None, 1)
    assert len(ctx.fetched) == 1


@READERS
async def test_a_blind_model_waits_posts_instead_of_failing_them(ctx, reader):
    # A vision-incapable model rejects every image with the same 4xx a refusal produces. The probe
    # image fails the same way, so the model is blind and posts must wait uncharged, not burn attempts.
    ctx.settings("ollama", reader=reader)
    ctx.provider.fail = ProviderError("Provider returned HTTP 400.")
    pid = await ctx.add(ocr=NO_TEXT)
    assert await ctx.media.run_once() == 0
    assert (ctx.post(pid).media_status, ctx.post(pid).media_attempts) == (None, 0)
    assert ctx.media.status()["last_error"] == media_worker.BLIND
    assert ctx.provider.calls == 2  # the read plus the one probe


@READERS
async def test_the_blind_verdict_is_cached_and_costs_nothing_more(ctx, clock, reader):
    ctx.settings("ollama", reader=reader)
    ctx.provider.fail = ProviderError("Provider returned HTTP 400.")
    pid = await ctx.add(ocr=NO_TEXT)
    await ctx.media.run_once()
    calls = ctx.provider.calls
    clock[0] += 10 * PAUSE_SECONDS  # past every pause: nothing should be asked again anyway
    await ctx.media.run_once()
    assert ctx.provider.calls == calls and ctx.post(pid).media_attempts == 0
    # a different model probes afresh instead of inheriting the verdict
    ctx.provider.model = "other"
    await ctx.media.run_once()
    assert ctx.provider.calls == calls + 2


async def test_an_inconclusive_probe_keeps_the_refusal_and_probes_again(ctx):
    class Flaky(Vision):
        async def read_image(self, data, mime):
            from oppwire.media.worker import PROBE_PNG
            self.calls += 1
            if data == PROBE_PNG:
                raise RateLimited("slow down")
            raise ProviderError("Provider returned HTTP 400.")

    ctx.settings("ollama", reader="ai")
    ctx.provider = Flaky()
    pid = await ctx.add(ocr=NO_TEXT)
    await ctx.media.run_once()
    # the probe was inconclusive, so the post is charged as a genuine refusal and nothing is cached
    assert ctx.post(pid).media_attempts == 1
    assert ctx.media.vision == {}


@pytest.mark.parametrize("path,body", [("/admin/settings/llm", {"provider": "ollama"}),
                                       ("/admin/settings/media", {"reader": "ai"})])
async def test_a_settings_change_reprobes_a_blind_model(ctx, client, admin, path, body):
    # The verdict key cannot see a same-name model gaining vision server-side, so every settings
    # change clears the cache: without that, fixing the setup would leave posts waiting forever.
    ctx.app.state.media_worker = ctx.media
    ctx.settings("ollama", reader="ai")
    ctx.provider.fail = ProviderError("Provider returned HTTP 400.")
    pid = await ctx.add(ocr=NO_TEXT)
    await ctx.media.run_once()
    assert ctx.media.vision and ctx.post(pid).media_attempts == 0
    calls = ctx.provider.calls
    r = client.put(path, json=body, headers=admin)
    assert r.status_code == 200 and ctx.media.vision == {}
    ctx.provider.fail = None  # the user fixed the model under the same name
    await ctx.media.run_once()
    assert ctx.post(pid).media_status == "done" and ctx.provider.calls > calls


async def test_a_working_model_probe_once_then_never_again(ctx, clock):
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Refusing()
    first, second = await ctx.add(url_part="refused"), await ctx.add(url_part="refused")
    await ctx.media.run_once()
    assert ctx.post(first).media_attempts == 1 and ctx.post(second).media_attempts == 1
    assert ctx.media.vision  # the probe proved vision works
    assert (ctx.provider.refused, ctx.provider.calls) == (2, 1)  # two refused reads, one probe
    clock[0] += PAUSE_SECONDS
    await ctx.media.run_once()
    assert (ctx.provider.refused, ctx.provider.calls) == (4, 1)  # two retries, and never another probe


async def test_longest_caption_and_image_text_both_reach_the_provider(ctx):
    pid = await ctx.add(text="c" * 9000)
    with ctx.app.state.session_factory() as s:
        p = s.get(Post, pid)
        p.media_text = f'{"m" * 1999}E'
        s.commit()
    with ctx.app.state.session_factory() as s:
        view = _view(s.get(Post, pid))
    assert len(view.text) <= MAX_POST_CHARS and view.text.endswith("mE")


@pytest.mark.parametrize("change", [{"author": "someone else"}, {"posted_at": "2026-01-01T00:00:00Z"}])
async def test_result_for_a_post_that_changed_mid_flight_is_dropped(ctx, client, dev, change):
    pid = await ctx.add(text="good morning everyone, hope you have a lovely day")
    ctx.settings("claude_cli")
    post = ctx.post(pid)

    class LLM:
        model = "s"

        async def classify_batch(self, posts, prefs):
            body = make_post(1, text=post.text, media=post.media) | {"native_id": post.native_id, "url": post.url} | change
            assert client.post("/ingest", json={"posts": [body]}, headers=dev).status_code == 200
            return [ClassificationOut(id=p.id, summary="stale", category="news", priority=3, confidence=0.9) for p in posts]

    ctx.app.state.worker.build = lambda s, secrets: LLM()
    await ctx.app.state.worker.run_once()
    assert ctx.current(pid).provider == "builtin"


async def test_deferred_posts_are_forgotten_when_skipped_or_failed(ctx):
    ctx.settings("anthropic", reader="tesseract_then_ai")
    spam = await ctx.add(text="crypto moon soon")
    broken = await ctx.add(url_part="expired")
    ctx.media.deferred.update({spam, broken})
    await ctx.media.run_once()
    assert ctx.post(spam).media_status == "skipped" and ctx.post(broken).media_attempts == 1
    assert ctx.media.deferred == set(), "a stale deferred id keeps last_error set when nothing waits on the AI"


async def test_deferred_posts_are_dropped_outside_the_fallback_reader(ctx):
    ctx.settings("anthropic", reader="tesseract")
    ctx.media.deferred.add("gone")
    await ctx.media.run_once()
    assert ctx.media.deferred == set()


@READERS
async def test_lone_refused_image_backs_off_then_fails_at_the_cap(ctx, clock, reader):
    ctx.settings("anthropic", reader=reader)
    ctx.provider = Refusing()
    pid = await ctx.add(ocr=NO_TEXT, url_part="refused")
    assert await ctx.media.run_once() == 0
    assert state(ctx, pid) == (None, 1) and ctx.post(pid).media_error == "Provider returned HTTP 400."
    clock[0] = PAUSE_SECONDS - 1
    assert await ctx.media.run_once() == 0
    assert (len(ctx.fetched), ctx.provider.refused) == (1, 1)
    clock[0] = PAUSE_SECONDS
    assert await ctx.media.run_once() == 1
    assert state(ctx, pid) == ("failed", 2)
    clock[0] = 100 * PAUSE_SECONDS
    assert await ctx.media.run_once() == 0
    assert ctx.provider.refused == 2 and ctx.media.retry_at == {}


async def test_each_refused_post_has_its_own_deadline_and_holds_nothing_back(ctx, clock):
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Refusing()
    first = await ctx.add(url_part="refused")
    await ctx.media.run_once()
    clock[0] = 100
    second, healthy = await ctx.add(url_part="refused"), await ctx.add()
    assert await ctx.media.run_once() == 1
    assert state(ctx, healthy) == ("done", 0)
    clock[0] = PAUSE_SECONDS
    await ctx.media.run_once()
    assert (state(ctx, first), state(ctx, second)) == (("failed", 2), (None, 1))
    clock[0] = 100 + PAUSE_SECONDS
    await ctx.media.run_once()
    assert state(ctx, second) == ("failed", 2)


async def test_backoff_doubles_with_each_attempt(ctx, clock, monkeypatch):
    monkeypatch.setattr(media_worker, "MAX_ATTEMPTS", 4)  # the real cap leaves room for one wait only
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Refusing()
    pid = await ctx.add(url_part="refused")
    await ctx.media.run_once()
    for attempts, delay in enumerate((PAUSE_SECONDS, 2 * PAUSE_SECONDS, 4 * PAUSE_SECONDS), start=1):
        charged_at = clock[0]
        clock[0] = charged_at + delay - 1
        await ctx.media.run_once()
        assert ctx.provider.refused == attempts
        clock[0] = charged_at + delay
        await ctx.media.run_once()
        assert ctx.provider.refused == attempts + 1
    assert state(ctx, pid) == ("failed", 4)


async def test_cooling_posts_do_not_take_batch_slots_from_older_ones(ctx, clock, monkeypatch):
    monkeypatch.setattr(media_worker, "BATCH", 2)
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Refusing()
    older = await ctx.add()
    for _ in range(2):
        await ctx.add(url_part="refused")
    await ctx.media.run_once()
    assert await ctx.media.run_once() == 1
    assert state(ctx, older) == ("done", 0)


async def test_refused_image_that_is_read_later_is_saved(ctx, clock):
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Refusing()
    pid = await ctx.add(url_part="refused")
    await ctx.media.run_once()
    ctx.provider.refusing = False
    clock[0] = PAUSE_SECONDS
    assert await ctx.media.run_once() == 1
    assert state(ctx, pid) == ("done", 1) and ctx.post(pid).media_text == ctx.provider.reply
    assert ctx.post(pid).media_error is None and ctx.media.retry_at == {}


@READERS
async def test_several_refused_images_cost_one_attempt_per_pass(ctx, reader):
    ctx.settings("anthropic", reader=reader)
    ctx.provider = Refusing()
    pid = await ctx.add(ocr=NO_TEXT, images=3, url_part="refused")
    await ctx.media.run_once()
    assert ctx.provider.refused == 3 and state(ctx, pid) == (None, 1)


@pytest.mark.parametrize("marker", [b"-0.jpg", b"-1.jpg"])
async def test_text_from_one_image_survives_a_refusal_of_another(ctx, marker):
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Refusing(marker)
    pid = await ctx.add(images=2)
    await ctx.media.run_once()
    assert state(ctx, pid) == ("done", 0) and ctx.post(pid).media_text == ctx.provider.reply
    assert ctx.media.retry_at == {}


@READERS
@pytest.mark.parametrize("error,wait", [(ProviderUnavailable("down"), PAUSE_SECONDS), (NotConfigured("no model"), PAUSE_SECONDS),
                                        (NotAuthenticated("bad key"), PAUSE_SECONDS), (RateLimited("slow", 900), 900),
                                        (RateLimited("slow", 1), PAUSE_SECONDS)])
async def test_provider_faults_pause_without_charging(ctx, clock, reader, error, wait):
    ctx.settings("anthropic", reader=reader)
    ctx.provider.fail = error
    ids = [await ctx.add(ocr=NO_TEXT) for _ in range(3)]
    for window in range(1, 4):
        assert await ctx.media.run_once() == 0
        clock[0] = window * wait - 1
        assert await ctx.media.run_once() == 0
        assert ctx.provider.calls == window and ctx.media.status()["last_error"] == str(error)
        clock[0] = window * wait
    assert [state(ctx, i) for i in ids] == [(None, 0)] * 3 and ctx.media.retry_at == {}
    ctx.provider.fail = None
    assert await ctx.media.run_once() == 3
    assert ctx.media.deferred == set()


async def test_outage_after_a_refusal_keeps_the_attempt_count(ctx, clock):
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Scripted(ProviderError("refused"), ProviderUnavailable("down"), ProviderUnavailable("down"),
                            ProviderError("refused"))
    pid = await ctx.add()
    for window in range(3):
        clock[0] = window * PAUSE_SECONDS
        await ctx.media.run_once()
        assert state(ctx, pid) == (None, 1)
    clock[0] = 3 * PAUSE_SECONDS
    await ctx.media.run_once()
    assert state(ctx, pid) == ("failed", 2)


@READERS
@pytest.mark.parametrize("outcomes,expected", [
    (("first", ProviderUnavailable("down")), ("done", "first")),
    ((ProviderError("refused"), ProviderUnavailable("down")), (None, None)),
    ((ProviderError("refused"), "second"), ("done", "second")),
])
async def test_outage_part_way_through_a_post_never_charges_it(ctx, reader, outcomes, expected):
    ctx.settings("anthropic", reader=reader)
    ctx.provider = Scripted(*outcomes)
    pid = await ctx.add(ocr=NO_TEXT, images=2)
    await ctx.media.run_once()
    assert (ctx.post(pid).media_status, ctx.post(pid).media_text) == expected
    assert ctx.post(pid).media_attempts == 0 and ctx.media.retry_at == {}


@READERS
async def test_hourly_limit_after_a_refusal_is_not_charged(ctx, reader):
    ctx.settings("anthropic", reader=reader, max_ai_images_per_hour=1)
    ctx.provider = Refusing(b"-0.jpg")
    pid = await ctx.add(ocr=NO_TEXT, images=2)
    await ctx.media.run_once()
    assert state(ctx, pid) == (None, 0) and ctx.media.retry_at == {}


@pytest.mark.parametrize("error", [ProviderUnavailable("down"), ProviderError("refused")])
async def test_fallback_keeps_tesseract_text_when_the_provider_cannot_help(ctx, error):
    ctx.settings("anthropic", reader="tesseract_then_ai")
    ctx.provider.fail = error
    pid = await ctx.add(ocr=("dim", 70.0))
    await ctx.media.run_once()
    assert state(ctx, pid) == ("done", 0) and ctx.post(pid).media_text == "dim"


@pytest.mark.parametrize("path,body", [("/admin/settings/llm", {"provider": "anthropic"}),
                                       ("/admin/settings/media", {"reader": "ai"}),
                                       ("/admin/secrets/anthropic", {"api_key": "synthetic-test-key"})])
async def test_changing_settings_or_the_key_retries_a_cooling_post_now(ctx, clock, client, admin, path, body):
    ctx.app.state.media_worker = ctx.media
    ctx.settings("anthropic", reader="ai")
    ctx.provider = Refusing()
    given_up = await ctx.add(url_part="refused")
    await ctx.media.run_once()
    clock[0] = PAUSE_SECONDS
    await ctx.media.run_once()
    cooling = await ctx.add(url_part="refused")
    await ctx.media.run_once()
    assert client.put(path, json=body, headers=admin).status_code in (200, 204)
    assert state(ctx, cooling) == (None, 1)
    await ctx.media.run_once()
    assert (state(ctx, cooling), state(ctx, given_up)) == (("failed", 2), ("failed", 2))
    assert ctx.provider.refused == 4


async def test_post_deleted_while_being_read_gets_no_cooldown(ctx):
    class Deleting(Vision):
        async def read_image(self, data, mime):
            with ctx.app.state.session_factory() as s:
                s.delete(s.get(Post, pid))
                s.commit()
            raise ProviderError("refused")

    ctx.settings("anthropic", reader="ai")
    ctx.provider = Deleting()
    pid = await ctx.add()
    assert await ctx.media.run_once() == 0
    assert ctx.post(pid) is None and ctx.media.retry_at == {}


async def test_cancellation_is_not_counted_against_the_post(ctx):
    ctx.settings("anthropic", reader="ai")
    ctx.provider.fail = asyncio.CancelledError()
    pid = await ctx.add()
    with pytest.raises(asyncio.CancelledError):
        await ctx.media.run_once()
    assert state(ctx, pid) == (None, 0)
