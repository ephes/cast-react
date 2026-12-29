"""The theme in real browsers. Needs `npx playwright-core install webkit firefox chromium` once."""

import json
import shutil
import subprocess
from datetime import timedelta
from io import BytesIO
from pathlib import Path

import pytest
from cast import devdata
from cast.models import Audio, ChapterMark, Contributor, EpisodeContributor, PostCategory
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import HttpResponse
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
urlpatterns = [path("files/<path:path>", serve_media), path("imprint/", imprint), *theme_urlpatterns]


needs_browsers = pytest.mark.skipif(
    not (shutil.which("node") and (ROOT / "node_modules/playwright-core").exists()), reason="needs playwright-core"
)


def assert_no_problems(script, *addresses):
    result = subprocess.run(
        ["node", f"tests/{script}", *addresses], cwd=ROOT, capture_output=True, text=True, timeout=240
    )
    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout.splitlines()[-1])
    if not report["done"]:
        pytest.skip("no browser installed: npx playwright-core install webkit firefox chromium")
    assert report["problems"] == []


@needs_browsers
@pytest.mark.urls(__name__)
@pytest.mark.django_db(transaction=True, serialized_rollback=True)
def test_theme_in_real_browsers(podcast, live_server, settings):  # noqa: F811
    settings.MEDIA_URL = "/files/"
    blog, episode, audio = podcast
    audio.mp3 = SimpleUploadedFile("silence.mp3", SILENCE * 2300, content_type="audio/mpeg")
    audio.save(duration=False, cache_file_sizes=False)
    Audio.objects.filter(pk=audio.pk).update(duration=timedelta(minutes=1))
    assert_no_problems("browser.mjs", live_server.url + episode.url, live_server.url + blog.url)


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
