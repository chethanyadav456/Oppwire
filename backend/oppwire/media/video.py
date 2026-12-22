"""Text from a post's video: YouTube captions, else speech transcribed on this machine.

Post links come from feed content, so only post pages on the four platforms reach yt-dlp. Error messages are stored and
shown: they never include urls or what the platform sent back.
"""
from __future__ import annotations

import json
import logging
import re
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit

from .fetch import MediaError

log = logging.getLogger(__name__)

MAX_SECONDS = 15 * 60
MAX_BYTES = 200 * 1024 * 1024
MODEL = "base"
MODEL_REVISION = "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66"  # Systran/faster-whisper-base, pinned so a changed upstream repo is never fetched
_POSTS = {
    "youtube.com": r"/watch$|/shorts/[\w-]+", "youtu.be": r"/[\w-]+", "instagram.com": r"/(p|reel)/[\w-]+",
    "linkedin.com": r"/feed/update/urn:li:activity:\d+", "x.com": r"/\w+/status/\d+", "twitter.com": r"/\w+/status/\d+",
}
_LOGIN = re.compile(r"log[ -]?in|logged[ -]in|sign in|cookies|registered users|authenticat", re.IGNORECASE)
_TRANSIENT = re.compile(r"HTTP Error (429|5\d\d)|timed out|connection|resolve|nodename nor servname|unreachable|urlopen", re.IGNORECASE)
_model = None


class LoginRequired(MediaError):
    """The platform wants a signed-in browser."""


class Skip(MediaError):
    """Not read on purpose."""


class Unavailable(Exception):
    """Try again later, without using up an attempt."""


def post_link(url: str | None) -> bool:
    try:
        parts = urlsplit(url or "")
        host, port = (parts.hostname or "").removeprefix("www.").removeprefix("m."), parts.port
    except ValueError:
        return False
    path = _POSTS.get(host)
    return bool(path) and parts.scheme == "https" and port in (None, 443) and bool(re.match(path, parts.path))


def pick_track(info: dict) -> str | None:
    """Url of the caption track to read: uploaded before automatic, the video's own language before English."""
    language = info.get("language")
    for tracks, preferred in ((info.get("subtitles"), []), (info.get("automatic_captions"), ["-orig"])):
        tracks = {k: v for k, v in (tracks or {}).items() if k != "live_chat"}
        wanted = [k for suffix in preferred for k in tracks if k.endswith(suffix)]
        wanted += [k for k in (language, "en") if k in tracks] + [k for k in tracks if k.startswith("en")]
        if not preferred:  # any uploaded track beats automatic ones; automatic ones include machine translations
            wanted += list(tracks)
        for key in wanted:
            if url := next((f["url"] for f in tracks[key] if f.get("ext") == "json3"), None):
                return url
    return None


def parse_json3(data: bytes) -> str:
    try:
        payload = json.loads(data)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise MediaError("The video captions could not be read.") from None
    if not isinstance(payload, dict):
        raise MediaError("The video captions could not be read.")
    try:
        lines = ["".join(s.get("utf8", "") for s in e.get("segs", [])).strip() for e in payload.get("events", [])]
    except (AttributeError, TypeError):  # events, an event, segs or utf8 has the wrong shape
        raise MediaError("The video captions could not be read.") from None
    return "\n".join(line for line in lines if line)


def classify_error(e: Exception) -> Exception:
    text = str(e)
    if _LOGIN.search(text):
        return LoginRequired("The video needs a signed-in browser.")
    if _TRANSIENT.search(text):
        return Unavailable("The platform is not answering. Trying again later.")
    return MediaError("The video could not be downloaded.")


def load_model():
    global _model
    if _model is None:
        try:
            from faster_whisper import WhisperModel  # slow to import
            _model = WhisperModel(MODEL, device="cpu", compute_type="int8", revision=MODEL_REVISION)  # downloads the model the first time
        except Exception as e:  # noqa: BLE001 - any load failure means the speech model is unavailable
            raise Unavailable(f"The speech model could not be loaded ({type(e).__name__}).") from None
    return _model


def transcribe(path: Path, stop: threading.Event) -> str:
    model = load_model()
    try:
        segments, info = model.transcribe(str(path), vad_filter=True)  # vad: music alone otherwise becomes made-up words
        if info.duration > MAX_SECONDS:  # some platforms do not say how long a video is before it is downloaded
            raise Skip("Video is longer than 15 minutes.")
        lines = []
        for segment in segments:  # the work happens here, so this is where a shutdown can interrupt it
            if stop.is_set():
                raise Unavailable("Stopped.")
            lines.append(segment.text.strip())
    except (Skip, Unavailable):
        raise
    except Exception:
        log.exception("transcription failed")  # the detail stays in the log, not in the message the user sees
        raise MediaError("The audio could not be read.") from None
    return "\n".join(lines)


def read_video(url: str, captions: bool, speech: bool, browser: str | None, stop: threading.Event) -> tuple[str, str | None]:
    """Returns (text, "captions" or "speech"); ("", None) when there were no captions and speech is off."""
    import yt_dlp
    from yt_dlp.cookies import CookieLoadError

    if not post_link(url):
        raise Skip("The post has no video link that can be opened.")

    def watch(progress):
        if stop.is_set() or progress.get("downloaded_bytes", 0) > MAX_BYTES:
            raise yt_dlp.utils.DownloadCancelled("stopped")

    with tempfile.TemporaryDirectory(prefix="oppwire-video-") as tmp:
        options = {
            "quiet": True, "no_warnings": True, "noprogress": True, "noplaylist": True, "socket_timeout": 30,
            "format": "bestaudio/best", "outtmpl": f"{tmp}/audio.%(ext)s", "max_filesize": MAX_BYTES,
            "allowed_extractors": ["youtube", "instagram", "twitter", "linkedin"],  # never follow a card to another site
            "ignore_no_formats_error": True, "progress_hooks": [watch], "js_runtimes": {"deno": {}, "node": {}},
        }
        if browser:
            options["cookiesfrombrowser"] = (browser,)
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                info = ydl.extract_info(url, download=False)
                if info is not None and "entries" in info:  # a carousel or a post with several videos: the first one
                    info = next(iter(info["entries"] or ()), None)
                if info is None:
                    raise MediaError("The post has no video.")
                if info.get("is_live"):
                    raise Skip("Live videos are not read.")
                if captions and (track := pick_track(info)) and track.startswith("https://www.youtube.com/") and (text := parse_json3(ydl.urlopen(track).read())):
                    return text, "captions"
                if not speech:
                    return "", None
                if (info.get("duration") or 0) > MAX_SECONDS:
                    raise Skip("Video is longer than 15 minutes.")
                load_model()  # before downloading audio there would be no way to read
                ydl.process_ie_result(info, download=True)
        except CookieLoadError:
            raise MediaError(f"Could not read cookies from {browser}.") from None
        except yt_dlp.utils.DownloadCancelled:
            if stop.is_set():
                raise Unavailable("Stopped.") from None
            raise Skip("Video is too large.") from None
        except yt_dlp.utils.YoutubeDLError as e:
            raise classify_error(e) from None
        audio = next((p for p in Path(tmp).iterdir() if p.suffix != ".part"), None)
        if audio is None:
            raise MediaError("The video has no audio that can be downloaded.")
        return transcribe(audio, stop), "speech"
