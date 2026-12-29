"""The theme in real browsers. Needs `npx playwright-core install webkit firefox chromium` once."""

import json
import re
import shutil
import subprocess
import threading
import time
import wave
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path

import pytest
from cast import devdata
from cast.models import Audio, ChapterMark, Contributor, EpisodeContributor, PostCategory
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import HttpResponse
from django.shortcuts import render
from django.template import engines
from django.urls import path, reverse
from PIL import Image
from wagtail.images import get_image_model

from example.media import serve_media
from tests.test_theme import comment_on, podcast  # noqa: F401
from tests.test_theme import urlpatterns as theme_urlpatterns

ROOT = Path(__file__).resolve().parent.parent
# A silent frame of 32 kbit/s, 26 milliseconds long.
SILENCE = b"\xff\xfb\x10\xc4" + bytes(100)


def imprint(request):
    template = engines["django"].from_string(
        '{% extends "cast/react/base.html" %}{% block content %}<h1>Imprint</h1>{% endblock %}'
    )
    return HttpResponse(template.render({}, request))


# The test server answers no Range requests for MEDIA_URL, and browsers need them to jump in an audio.
urlpatterns = [
    path("files/<path:path>", serve_media),
    path("imprint/", imprint),
    path("missing/", lambda request: render(request, "cast/react/404.html")),
    *theme_urlpatterns,
]


class SoundHandler(BaseHTTPRequestHandler):
    """Serves `/<name>.wav`, a minute of silence at twice the speed of listening.

    "missing" and "damaged" are what they say. "gone" and "lost" are in order until `/break`: then the connection
    ends in the middle, and a new one finds no file or gets no answer. `/mend` puts everything in order.
    """

    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def answer(self, status, length=0, **headers):
        self.send_response(status)
        for name, value in ({"Content_Length": length} | headers).items():
            self.send_header(name.replace("_", "-"), str(value))
        self.end_headers()

    def do_GET(self):
        name = self.path.strip("/").removesuffix(".wav")
        if name in ("start", "break", "mend"):
            self.server.phase = name
            return self.answer(200)
        phase = self.server.phase
        if phase == "break" and name == "lost":
            self.close_connection = True
            return None
        if (phase == "break" and name == "gone") or (phase != "mend" and name == "missing"):
            return self.answer(404)
        body = b"damaged" * 1000 if phase != "mend" and name == "damaged" else self.server.sound
        asked = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range", "bytes=0-"))
        start, end = int(asked[1]), min(int(asked[2] or len(body)), len(body) - 1)
        part = body[start : end + 1]
        content_range = f"bytes {start}-{end}/{len(body)}"
        try:
            self.answer(206, len(part), Content_Type="audio/wav", Content_Range=content_range, Accept_Ranges="bytes")
            self.wfile.write(part[:64000])
            for position in range(64000, len(part), 8000):
                time.sleep(0.25)
                if self.server.phase == "break":
                    self.close_connection = True
                    return None
                self.wfile.write(part[position : position + 8000])
        except OSError:
            self.close_connection = True  # The browser has read enough.
        return None


@pytest.fixture
def sound_server():
    file = BytesIO()
    with wave.open(file, "wb") as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(8000)
        sound.writeframes(bytes(16000 * 60))
    server = ThreadingHTTPServer(("127.0.0.1", 0), SoundHandler)
    server.daemon_threads = True
    server.sound = file.getvalue()
    server.phase = "start"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


needs_browsers = pytest.mark.skipif(
    not (shutil.which("node") and (ROOT / "node_modules/playwright-core").exists()), reason="needs playwright-core"
)


def assert_no_problems(script, *addresses):
    result = subprocess.run(
        ["node", f"tests/{script}", *addresses], cwd=ROOT, capture_output=True, text=True, timeout=480
    )
    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout.splitlines()[-1])
    if not report["done"]:
        pytest.skip("no browser installed: npx playwright-core install webkit firefox chromium")
    assert report["problems"] == []


@needs_browsers
@pytest.mark.urls(__name__)
@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_theme_in_real_browsers(podcast, live_server, sound_server, settings):  # noqa: F811
    settings.MEDIA_URL = "/files/"
    blog, episode, audio = podcast
    audio.mp3 = SimpleUploadedFile("silence.mp3", SILENCE * 2300, content_type="audio/mpeg")
    audio.save(duration=False, cache_file_sizes=False)
    Audio.objects.filter(pk=audio.pk).update(duration=timedelta(minutes=1))
    assert_no_problems("browser.mjs", live_server.url + episode.url, live_server.url + blog.url, sound_server)


@needs_browsers
@pytest.mark.urls(__name__)
@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_long_words_stay_on_the_page(podcast, live_server, settings):  # noqa: F811
    settings.MEDIA_URL = "/files/"
    word = "Donaudampfschifffahrtsgesellschaftskapitaenspatentpruefungskommission"
    blog, episode, audio = podcast
    blog.title = blog.subtitle = word
    blog.description = f"<p>https://example.com/{word}</p>"
    blog.save()
    ChapterMark.objects.create(audio=audio, start="00:00:00", title=word)
    ChapterMark.objects.create(audio=audio, start="00:00:20", title="W" * 100)
    category = PostCategory.objects.create(name=word, slug="long")
    contributor = Contributor.objects.create(display_name=word, slug="long")
    contributor.links.create(service="website", url="https://example.com/")
    EpisodeContributor.objects.create(episode=episode, contributor=contributor)
    audio.transcript.delete()
    line = {"start": "00:00:01.000", "start_ms": 1000, "end_ms": 3000, "speaker": word, "voice": word, "text": word}
    devdata.create_transcript(audio=audio, podlove={"transcripts": [line]})
    file = BytesIO()
    Image.new("RGB", (1600, 1000), "#884422").save(file, "JPEG")
    picture = get_image_model().objects.create(title=word, file=ContentFile(file.getvalue(), name="long.jpg"))
    pictures = [{"type": "item", "value": {"image": picture.pk, "caption": word}}] * 3
    gallery = {"type": "gallery", "value": {"layout": "default", "gallery": pictures}}
    episode.body = json.dumps([{"type": "overview", "value": [gallery]}])
    episode.title = word
    episode.categories.add(category)
    episode.tags.add(word)
    episode.save(sync_media=True, create_renditions=True)
    parent = None
    for _ in range(6):  # Each one answers the one before.
        parent = comment_on(episode, word, parent=parent, user_name=word[:50])
    paths = (
        episode.url,
        blog.url,
        f"{blog.url}?category_facets=long&tag_facets={episode.tags.get().slug}",
        reverse("cast:feed_detail", kwargs={"slug": blog.slug}),
        reverse("cast:episode-transcript", kwargs={"blog_slug": blog.slug, "episode_slug": episode.slug}),
    )
    assert_no_problems("long_words.mjs", *(live_server.url + path for path in paths))
