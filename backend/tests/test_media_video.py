import json
import threading
import wave
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from typing import ClassVar

import pytest
from conftest import make_post
from sqlalchemy import select

from oppwire.llm.base import MAX_POST_CHARS
from oppwire.llm.registry import LLMSettings
from oppwire.llm.worker import _view, save_settings
from oppwire.media import video
from oppwire.media.fetch import MediaError
from oppwire.media.settings import MediaSettings, save_media_settings
from oppwire.media.video import (
    LoginRequired,
    Skip,
    Unavailable,
    classify_error,
    parse_json3,
    pick_track,
    post_link,
)
from oppwire.media.video_worker import VideoWorker
from oppwire.models import Classification, Post
from oppwire.schemas import post_id

SPOKEN = "Hackathon registration closes 2026-12-20. Apply now"


@pytest.mark.parametrize("url", [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/shorts/AbCdEf12345", "https://x.com/a/status/123",
    "https://www.instagram.com/p/CxYz123_ab/", "https://www.instagram.com/reel/Reel9_-x/",
    "https://www.linkedin.com/feed/update/urn:li:activity:7000000000000000000/",
])
def test_post_links_on_the_four_platforms_are_allowed(url):
    assert post_link(url)


@pytest.mark.parametrize("url", [
    "http://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://evil.test/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/redirect?q=x",
    "https://www.youtube.com.evil.test/watch?v=a", "https://x.com/a", "https://www.instagram.com:8443/p/a/", "file:///etc/passwd",
    "https://[bad", None,
])
def test_anything_else_is_refused(url):
    assert not post_link(url)


def test_uploaded_captions_win_over_automatic_ones():
    def track(tag):
        return [{"ext": "vtt", "url": f"{tag}.vtt"}, {"ext": "json3", "url": tag}]
    info = {"language": "hi", "subtitles": {"live_chat": track("chat"), "de": track("de"), "en": track("en")},
            "automatic_captions": {"hi-orig": track("auto")}}
    assert pick_track(info) == "en"
    assert pick_track({**info, "subtitles": {}}) == "auto"
    assert pick_track({"automatic_captions": {"fr": track("fr"), "en": track("en")}}) == "en"
    assert pick_track({"subtitles": {"live_chat": track("chat")}}) is None


def test_caption_json_becomes_plain_lines():
    data = {"events": [{"segs": [{"utf8": "Apply "}, {"utf8": "now"}]}, {"segs": [{"utf8": "\n"}]}, {}, {"segs": [{"utf8": "today"}]}]}
    assert parse_json3(json.dumps(data).encode()) == "Apply now\ntoday"


@pytest.mark.parametrize("payload", [
    {"events": 5}, {"events": {"a": 1}}, {"events": ["x"]}, {"events": [{"segs": None}]},
    {"events": [{"segs": ["x"]}]}, {"events": [{"segs": [{"utf8": None}]}]}, {"events": [{"segs": [{"utf8": 3}]}]},
])
def test_malformed_nested_captions_are_a_media_error(payload):
    with pytest.raises(MediaError):
        parse_json3(json.dumps(payload).encode())


@pytest.mark.parametrize("message,kind", [
    ("Instagram sent an empty media response. Use --cookies-from-browser", LoginRequired),
    ("Sign in to confirm you're not a bot", LoginRequired),
    ("Unable to download webpage: HTTP Error 429: Too Many Requests", Unavailable),
    ("Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided>", Unavailable),
    ("Unable to download webpage: HTTP Error 404: Not Found", MediaError),
])
def test_download_errors_are_sorted_without_leaking_the_message(message, kind):
    error = classify_error(Exception(f"ERROR: https://x.com/secret {message}"))
    assert type(error) is kind and "secret" not in str(error)


@pytest.fixture
def ctx(client, dev, app):
    class C:
        pass
    c = C()
    c.n, c.calls, c.results = 0, [], {}

    def read(url, captions, speech, browser, stop):
        c.calls.append((url, captions, speech, browser))
        result = c.results[url]
        result = result(browser) if callable(result) else result
        if isinstance(result, Exception):
            raise result
        return result

    c.video = VideoWorker(app.state.session_factory, read=read)

    async def add(result=(SPOKEN, "captions"), source="youtube", text="a caption about nothing much", video=True, author="alice"):
        c.n += 1
        url = {"youtube": f"https://www.youtube.com/watch?v=vid{c.n:08}", "x": f"https://x.com/a/status/{c.n}"}[source]
        media = [{"type": "video", "url": url}] if video and source != "youtube" else []
        post = make_post(c.n, source=source, url=url, text=text, author=author, media=media)
        assert client.post("/ingest", json={"posts": [post]}, headers=dev).status_code == 200
        await app.state.worker.run_once()
        c.results[url] = result
        return post_id(source, post["native_id"])

    def post(pid):
        with app.state.session_factory() as s:
            return s.get(Post, pid)

    def current(pid):
        with app.state.session_factory() as s:
            return s.scalars(select(Classification).where(Classification.post_id == pid, Classification.is_current.is_(True))).one()

    def settings(**kw):
        with app.state.session_factory() as s:
            save_media_settings(s, MediaSettings(**kw))
            save_settings(s, LLMSettings(prefs={"avoid": ["crypto"]}))

    c.add, c.post, c.current, c.settings, c.app = add, post, current, settings, app
    return c


async def test_video_text_is_stored_and_reclassifies_the_post(ctx):
    pid = await ctx.add()
    assert await ctx.video.run_once() == 1
    row, cls = ctx.post(pid), ctx.current(pid)
    assert (row.video_status, row.video_text, row.video_source) == ("done", SPOKEN, "captions")
    assert cls.category == "opportunity" and cls.deadline.date().isoformat() == "2026-12-20"
    assert ctx.calls[0][1:] == (True, True, None)


async def test_posts_without_video_are_left_alone(ctx):
    pid = await ctx.add(source="x", video=False)
    assert await ctx.video.run_once() == 0 and ctx.calls == [] and ctx.post(pid).video_status is None


async def test_speech_off_reads_only_youtube_and_turning_it_on_reopens(ctx):
    ctx.settings(speech=False)
    silent, clip = await ctx.add(result=("", None)), await ctx.add(source="x", result=(SPOKEN, "speech"))
    await ctx.video.run_once()
    assert ctx.post(silent).video_status == "skipped" and ctx.post(clip).video_status is None and len(ctx.calls) == 1
    ctx.settings(speech=True)
    assert ctx.post(silent).video_status is None


async def test_both_off_reads_nothing(ctx):
    ctx.settings(captions=False, speech=False)
    await ctx.add()
    assert await ctx.video.run_once() == 0 and ctx.calls == []


async def test_spam_is_skipped_without_download(ctx):
    pid = await ctx.add(text="buy CRYPTO now")
    ctx.settings()
    await ctx.video.run_once()
    assert ctx.post(pid).video_status == "skipped" and ctx.calls == []


async def test_long_video_is_skipped_and_says_why(ctx):
    pid = await ctx.add(result=Skip("Video is longer than 15 minutes."))
    await ctx.video.run_once()
    assert (ctx.post(pid).video_status, ctx.post(pid).video_error) == ("skipped", "Video is longer than 15 minutes.")


async def test_cookies_are_used_only_after_a_login_refusal(ctx):
    pid = await ctx.add(source="x", result=lambda browser: (SPOKEN, "speech") if browser else LoginRequired("Needs a login."))
    await ctx.video.run_once()
    await ctx.video.run_once()
    assert (ctx.post(pid).video_status, ctx.post(pid).video_attempts) == ("failed", 2)
    assert [c[3] for c in ctx.calls] == [None, None]
    ctx.settings(cookie_browser="firefox")  # reopens the failed video
    assert (ctx.post(pid).video_status, ctx.post(pid).video_attempts) == (None, 0)
    await ctx.video.run_once()
    assert ctx.post(pid).video_status == "done" and [c[3] for c in ctx.calls[2:]] == [None, "firefox"]


async def test_unavailable_waits_without_using_attempts_and_others_go_on(ctx):
    older = await ctx.add()
    stuck = await ctx.add(result=Unavailable("The platform is not answering."))
    await ctx.video.run_once()
    assert ctx.video.waiting and ctx.video.status()["last_error"] == "The platform is not answering."
    await ctx.video.run_once()
    assert ctx.post(older).video_status == "done"
    assert (ctx.post(stuck).video_status, ctx.post(stuck).video_attempts) == (None, 0)


async def test_unexpected_error_costs_an_attempt(ctx):
    pid = await ctx.add(result=KeyError("boom"))
    await ctx.video.run_once()
    assert ctx.post(pid).video_attempts == 1 and ctx.video.status()["last_error"] == "unexpected error (KeyError)"


async def test_rescan_with_a_new_caption_reopens_a_skipped_video(ctx, client, dev):
    ctx.settings()
    pid = await ctx.add(text="buy crypto now")
    await ctx.video.run_once()
    row = ctx.post(pid)
    body = make_post(1, source="youtube", url=row.url, text="a better caption") | {"native_id": row.native_id}
    client.post("/ingest", json={"posts": [body]}, headers=dev)
    assert ctx.post(pid).video_status is None


async def test_caption_image_and_video_text_all_reach_the_provider(ctx):
    pid = await ctx.add(text="c" * 9000)
    with ctx.app.state.session_factory() as s:
        p = s.get(Post, pid)
        p.media_text, p.video_text = f'{"i" * 1999}E', f'START{"v" * 8000}'
        s.commit()
    with ctx.app.state.session_factory() as s:
        text = _view(s.get(Post, pid)).text
    assert len(text) <= MAX_POST_CHARS and "iE" in text and "START" in text and text.startswith("c")


def test_admin_shows_video_settings_and_tools(client, admin):
    body = client.get("/admin/settings/media", headers=admin).json()
    assert (body["settings"]["captions"], body["settings"]["speech"], body["settings"]["cookie_browser"]) == (True, True, "none")
    assert body["tools"]["yt_dlp"] and body["tools"]["whisper"] and body["last_video_error"] is None
    assert client.put("/admin/settings/media", json={"cookie_browser": "netscape"}, headers=admin).status_code == 422


class FakeYDL:
    # ClassVar on purpose: the fixture reseats these per test and instances read them after construction
    info: ClassVar[dict | None] = {}
    downloads: ClassVar[list] = []
    captions: ClassVar[bytes] = b""

    def __init__(self, options):
        self.outtmpl = options["outtmpl"]

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def extract_info(self, url, download):
        return None if self.info is None else dict(self.info)

    def urlopen(self, url):
        return BytesIO(self.captions)

    def process_ie_result(self, info, download):
        self.downloads.append(info)
        Path(self.outtmpl.replace("%(ext)s", "m4a")).write_bytes(b"audio")


class FakeModel:
    duration = 30.0

    def transcribe(self, path, vad_filter):
        return iter([SimpleNamespace(text=" Apply now ")]), SimpleNamespace(duration=self.duration)


@pytest.fixture
def ydl(monkeypatch):
    FakeYDL.info, FakeYDL.downloads, FakeYDL.captions = {"duration": 30}, [], b""
    monkeypatch.setattr("yt_dlp.YoutubeDL", FakeYDL)
    monkeypatch.setattr(video, "_model", FakeModel())
    return FakeYDL


def read(speech=True, url="https://x.com/a/status/1"):
    return video.read_video(url, True, speech, None, threading.Event())


def test_audio_is_downloaded_and_transcribed(ydl):
    assert read() == ("Apply now", "speech") and len(ydl.downloads) == 1


def test_the_first_video_of_a_carousel_is_read(ydl):
    ydl.info = {"entries": [{"duration": 30, "id": "first"}, {"id": "second"}]}
    read()
    assert [d["id"] for d in ydl.downloads] == ["first"]


@pytest.mark.parametrize("info", [None, {"entries": None}, {"entries": []}])
def test_missing_video_metadata_reports_no_video(ydl, info):
    ydl.info = info
    with pytest.raises(MediaError, match="^The post has no video[.]$"):
        read()
    assert ydl.downloads == []


@pytest.mark.parametrize("payload", [b"", b"<html>not captions</html>", b"[]", b"null", b"\xff"])
def test_invalid_caption_response_reports_media_error(ydl, payload):
    ydl.info = {
        "subtitles": {"en": [{"ext": "json3", "url": "https://www.youtube.com/api/timedtext?v=fixture"}]},
    }
    ydl.captions = payload
    with pytest.raises(MediaError, match="^The video captions could not be read[.]$"):
        read(url="https://www.youtube.com/watch?v=fixture0000")
    assert ydl.downloads == []


def test_video_captions_are_used_without_downloading_audio(ydl):
    ydl.info = {
        "subtitles": {"en": [{"ext": "json3", "url": "https://www.youtube.com/api/timedtext?v=fixture"}]},
    }
    ydl.captions = b'{"events":[{"segs":[{"utf8":"Text from captions"}]}]}'
    assert read(url="https://www.youtube.com/watch?v=fixture0000") == ("Text from captions", "captions")
    assert ydl.downloads == []


@pytest.mark.parametrize("info", [{"duration": 901}, {"is_live": True}])
def test_long_and_live_videos_are_not_downloaded(ydl, info):
    ydl.info = info
    with pytest.raises(Skip):
        read()
    assert ydl.downloads == []


def test_length_is_checked_again_after_download_when_the_platform_hides_it(ydl):
    ydl.info, video._model.duration = {}, 901.0
    with pytest.raises(Skip):
        read()


def test_speech_off_downloads_nothing(ydl):
    assert read(speech=False) == ("", None) and ydl.downloads == []


def test_nothing_is_downloaded_when_the_speech_model_cannot_be_loaded(ydl, monkeypatch):
    def broken(*args, **kwargs):
        raise OSError("offline")

    monkeypatch.setattr(video, "_model", None)
    monkeypatch.setattr("faster_whisper.WhisperModel", broken)
    with pytest.raises(Unavailable):
        read()
    assert ydl.downloads == []


def test_a_link_off_the_platforms_never_reaches_the_downloader(ydl):
    with pytest.raises(Skip):
        video.read_video("https://evil.test/a", True, True, None, threading.Event())


def test_the_installed_libraries_can_decode_audio(tmp_path):
    from faster_whisper.audio import decode_audio

    with wave.open(str(tmp_path / "a.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\0\0" * 1600)
    assert len(decode_audio(str(tmp_path / "a.wav"))) == 1600
