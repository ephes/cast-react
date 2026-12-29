"""The theme in real browsers. Needs `npx playwright-core install webkit firefox chromium` once."""

import json
import shutil
import subprocess
from datetime import timedelta
from pathlib import Path

import pytest
from cast.models import Audio
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import HttpResponse
from django.template import engines
from django.urls import path

from example.media import serve_media
from tests.test_theme import podcast  # noqa: F401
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
urlpatterns = [path("files/<path:path>", serve_media), path("imprint/", imprint), *theme_urlpatterns]


@pytest.mark.urls(__name__)
@pytest.mark.django_db(transaction=True, serialized_rollback=True)
@pytest.mark.skipif(
    not (shutil.which("node") and (ROOT / "node_modules/playwright-core").exists()), reason="needs playwright-core"
)
def test_theme_in_real_browsers(podcast, live_server, settings):  # noqa: F811
    settings.MEDIA_URL = "/files/"
    blog, episode, audio = podcast
    audio.mp3 = SimpleUploadedFile("silence.mp3", SILENCE * 2300, content_type="audio/mpeg")
    audio.save(duration=False, cache_file_sizes=False)
    Audio.objects.filter(pk=audio.pk).update(duration=timedelta(minutes=1))
    result = subprocess.run(
        ["node", "tests/browser.mjs", live_server.url + episode.url, live_server.url + blog.url],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=240,
    )
    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout.splitlines()[-1])
    if not report["done"]:
        pytest.skip("no browser installed: npx playwright-core install webkit firefox chromium")
    assert report["problems"] == []
