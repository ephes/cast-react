import importlib
import json
import re
import sys
from datetime import datetime
from html import unescape
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from cast import devdata
from cast.models import Audio, Blog, ChapterMark, Episode, Post, TemplateBaseDirectory, Video
from cast.models.itunes import ItunesArtWork
from cast.models.theme import get_required_template_names, get_template_base_dir_choices
from django.apps import apps
from django.contrib import messages
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.http import HttpResponse, HttpResponseRedirect
from django.template import Context, engines, loader
from django.template.loader import get_template, render_to_string
from django.test.utils import CaptureQueriesContext
from django.urls import include, path, reverse
from django.utils import timezone, translation
from django.utils.html import escape
from django.utils.safestring import mark_safe
from PIL import Image as PillowImage
from wagtail import urls as wagtail_urls
from wagtail.models import PageViewRestriction, Site

import cast_react
from cast_react import discs, posts
from cast_react.headline import name_classes
from cast_react.pictures import order_pictures
from cast_react.prose import repair_prose
from cast_react.templatetags import cast_react_tags
from cast_react.templatetags.cast_react_tags import cast_react_subscribe

THEME = "react"


needs_page_pictures = pytest.mark.skipif(
    cast_react_tags.small_posters is None, reason="django-cast serves the first pictures of a post from 0.2.71 on"
)


@pytest.fixture(autouse=True)
def empty_cache():
    """Wagtail caches the sizes of pictures, whose rows end with their test."""
    cache.clear()


@pytest.fixture
def podcast(db):
    """A podcast that uses the React theme, with one episode that has audio, a chapter and a transcript."""
    site = Site.objects.get(is_default_site=True)
    user = devdata.create_user(name="mara")
    podcast = devdata.create_podcast(owner=user, site=site)
    podcast.template_base_dir = THEME
    podcast.description = "<p>About the <b>show</b></p>"
    podcast.save()
    audio = Audio(user=user, title="Test audio", mp3=devdata.create_mp3_file())
    audio.save(duration=False, cache_file_sizes=False)
    ChapterMark.objects.create(audio=audio, start="00:00:10", title="Second chapter")
    devdata.create_transcript(
        audio=audio,
        podlove={"transcripts": [{"start": "00:00:01.000", "start_ms": 1000, "end_ms": 3000, "text": "Hello."}]},
    )
    body = devdata.add_audio_to_body(body=devdata.create_python_body(), audio=audio)
    episode = devdata.create_episode(blog=podcast, body=json.dumps(body), podcast_audio=audio)
    return podcast, episode, audio


def shown_links(html: str, path: str) -> int:
    return len(re.findall(rf'<a [^>]*href="(?:http://testserver)?{re.escape(path)}"', html))


def assert_prepaint_appearance(html: str):
    """The saved appearance is applied by a file, before any style and without an inline script."""
    head = html.split("</head>", 1)[0]
    assert '<meta name="color-scheme" content="light dark">' in head
    script = head.index('<script src="/static/cast_react/appearance.js"></script>')
    assert not re.search(r'<style\b|rel="stylesheet"', head[:script])
    inline = re.findall(r"<script(?![^>]*(?:src=|application/(?:ld\+)?json))[^>]*>(.*?)</script>", html, re.DOTALL)
    assert [text for text in inline if "site script" not in text] == []


def test_app_config():
    assert apps.get_app_config("cast_react").name == "cast_react"
    assert cast_react.__version__


def test_theme_is_discovered():
    assert THEME in dict(get_template_base_dir_choices())


@pytest.mark.parametrize("name", get_required_template_names())
def test_required_templates_exist(name):
    get_template(f"cast/{THEME}/{name}")


@pytest.mark.parametrize("name", ["400.html", "403.html", "403_csrf.html", "404.html", "500.html"])
def test_error_pages_render_without_context(name):
    html = render_to_string(f"cast/{THEME}/{name}")
    assert "<h1>" in html
    assert_prepaint_appearance(html)
    assert ':root[data-color-scheme="light"] { color-scheme: light; }' in html
    assert ':root[data-color-scheme="dark"] { color-scheme: dark; }' in html


def test_blog_index_is_complete_without_script(client, podcast):
    blog, episode, audio = podcast
    response = client.get(blog.url)
    assert response.status_code == 200
    html = response.content.decode()
    assert response.templates[0].name == f"cast/{THEME}/blog_list_of_posts.html"
    assert f'<body data-cr-page="list" data-cr-blog="{blog.url}" data-cr-feed-page="' in html
    assert "<p>About the <b>show</b></p>" in html
    assert re.search(rf'<h2[^>]*><a href="[^"]*{re.escape(episode.url)}">{re.escape(episode.title)}</a></h2>', html)
    assert "in_all heading" in html
    assert "only_in_detail heading" not in html
    assert f'data-cr-play="{audio.pk}"' in html
    assert player_payload(html, audio.pk)["sources"]
    assert shown_links(html, reverse("cast:feed_detail", kwargs={"slug": blog.slug}))
    assert_prepaint_appearance(html)
    # The production bundle from the committed manifest.
    assert re.search(r'src="/static/cast_react/main-[\w-]+\.js"', html)
    assert re.search(r'href="/static/cast_react/main-[\w-]+\.css"', html)
    assert "modulepreload" not in html


def test_list_needs_no_query_per_post(client, podcast):
    blog, episode, _audio = podcast

    def queries() -> int:
        with CaptureQueriesContext(connection) as captured:
            assert client.get(blog.url).status_code == 200
        return len(captured)

    queries()  # Fill the caches of content types and sites.
    before = queries()
    for num in (2, 3, 4):
        other = Audio(user=episode.owner, title=f"Audio {num}", mp3=devdata.create_mp3_file(unique_name=True))
        other.save(duration=False, cache_file_sizes=False)
        ChapterMark.objects.create(audio=other, start="00:00:10", title="Chapter")
        devdata.create_episode(blog=blog, podcast_audio=other, num=num)
        devdata.create_post(blog=blog, num=num + 10)
    assert queries() <= before + 2


def test_episodes_of_a_list_come_together(podcast, django_assert_num_queries):
    blog, episode, audio = podcast
    devdata.create_episode(blog=blog, podcast_audio=audio, num=2)
    devdata.create_post(blog=blog, num=3)
    rows = list(Post.objects.descendant_of(blog).order_by("pk"))
    with django_assert_num_queries(2):  # The episodes with their audio, and the chapters.
        posts.link_episodes(rows)
        for row in rows:
            row.specific  # noqa: B018
        assert [chapter.title for chapter in rows[0].specific.podcast_audio.chaptermarks.all()] == ["Second chapter"]
    assert [type(row.specific) for row in rows] == [Episode, Episode, Post]


def test_a_month_says_how_many_posts_it_has(client, podcast):
    blog, episode, _audio = podcast
    label = f'aria-label="{episode.visible_date.month}: {episode.visible_date:%B %Y}, '
    assert f'{label}1 post"' in client.get(blog.url).content.decode()
    devdata.create_post(blog=blog, num=2)
    assert f'{label}2 posts"' in client.get(blog.url).content.decode()


def test_fonts_of_the_first_screen_load_with_the_styles(client, podcast):
    head = client.get(podcast[0].url).content.decode().split("</head>")[0]
    fonts = re.findall(r'<link rel="preload" href="([^"]+)" as="font" type="font/woff2" crossorigin>', head)
    assert [re.sub(r"-[\w-]{8}\.woff2$", "", font) for font in fonts] == [
        "/static/cast_react/imbue-black-latin",
        "/static/cast_react/besley-latin",
    ]


def test_formats_of_the_audio_files_have_their_names():
    kinds = ["audio/mp4", "audio/opus", "audio/ogg; codecs=opus", "audio/flac"]
    links = cast_react_tags.cast_react_downloads({"sources": [{"src": "/a", "type": kind} for kind in kinds]})
    assert re.findall(r"download>([^<]+)<", links) == ["M4A", "Opus", "Opus", "audio/flac"]


@pytest.mark.parametrize(
    ("name", "deep"), [("Anna", False), ("Haupttag", True), ("Tagebuch Haus", False), ("Los, Ja", True)]
)
def test_letters_below_the_line_get_room(name, deep):
    assert ("cr-deep" in name_classes(name).split()) == deep


def test_header_leaves_out_the_blog_it_belongs_to(rf):
    links = [("/show/", "Show"), ("http://testserver/other/", "Other"), ("https://example.org/show/", "Friends")]
    context = {"request": rf.get("/show/one/"), "root_nav_links": links}
    for home in ("/show/", "http://testserver/show/?theme=react"):
        assert cast_react_tags.cast_react_other_sites(context, home) == links[1:]
    assert cast_react_tags.cast_react_other_sites({}, "/") == []


def test_a_site_adds_links_to_the_footer(rf, db):
    template = engines["django"].from_string(
        '{% extends "cast/react/base.html" %}{% block site_links %}<a href="/imprint/">Imprint</a>{% endblock %}'
    )
    html = template.render({}, rf.get("/about/"))
    assert '<a href="/imprint/">Imprint</a>' in html[html.index('<footer class="cr-foot') : html.index("</footer>")]


def test_a_period_takes_the_place_of_the_month(client, podcast):
    blog, episode, _audio = podcast
    html = client.get(blog.url, {"date_facets": f"{episode.visible_date:%Y-%m}", "search": "Episode"}).content.decode()
    search, period = (re.search(rf'<form[^>]*id="{name}".*?</form>', html, re.DOTALL)[0] for name in PERIOD_FORMS)
    assert 'name="date_facets"' in search
    assert 'name="date_facets"' not in period
    assert '<input type="hidden" name="search" value="Episode">' in period
    assert html.count('type="date" form="cr-period"') == 2
    # A search keeps the period.
    html = client.get(blog.url, {"date_after": "2020-01-01"}).content.decode()
    assert '<input type="hidden" name="date_after" value="2020-01-01">' in html


@pytest.mark.parametrize(
    ("facets", "sentence"),
    [
        (["search", "tag_facets", "o"], "1 episode: all topics, newest first."),
        (["search"], "1 episode."),
        (["search", "date_facets", "tag_facets", "o"], "1 episode about all topics from all months, newest first."),
        (["search", "date", "tag_facets", "o"], "1 episode about all topics from all months, newest first."),
        (["search", "date_facets", "category_facets"], "0 episodes: tools, all months. Show everything again"),
    ],
)
def test_sentence_without_filters_a_site_leaves_out(client, podcast, settings, facets, sentence):
    if not HAS_NEWSLETTER:
        pytest.skip("django-cast 0.2.70 needs all of its filters")
    settings.CAST_FILTERSET_FACETS = facets
    blog, _episode, _audio = podcast
    html = client.get(blog.url, {"category_facets": "tools", "date_after": "2020-01-01"} if facets[-1] != "o" else {})
    html = html.content.decode()
    assert ('name="date_after" value=""' in html) == ("date" in facets)
    line = re.search(r'<div class="cr-line".*?</div>\s*<p class="cr-sr"', html, re.DOTALL)[0]
    line = re.sub(r'<div class="cr-sheet">.*?</div></details>', "", line, flags=re.DOTALL)
    assert " ".join(re.sub(r"<[^>]+>|<p.*", "", line).split()).replace(" .", ".").replace(" ,", ",") == sentence


def test_numbers_for_scripts_have_no_thousands_separator(client, podcast, settings):
    settings.USE_THOUSAND_SEPARATOR = True
    settings.LANGUAGE_CODE = "de"
    blog, episode, _audio = podcast
    audio = Audio(pk=12345, user=episode.owner, title="Long", mp3=devdata.create_mp3_file(unique_name=True))
    audio.save(duration=False, cache_file_sizes=False)
    ChapterMark.objects.create(audio=audio, start="00:30:10", title="Late")
    episode.podcast_audio = audio
    episode.save()
    html = client.get(episode.url).content.decode()
    for attribute in ("data-cr-play", "data-cr-disc", "data-cr-chapters", "data-audio"):
        assert f'{attribute}="12345"' in html
    assert 'href="?t=1810"' in html
    assert "12.345" not in html


def test_filters_are_a_form_that_works_without_script(client, podcast):
    from cast.models import PostCategory

    blog, episode, _audio = podcast
    category = PostCategory.objects.create(name="Tools & <Toys>", slug="tools")
    episode.categories.add(category)
    episode.tags.add("audio")
    episode.save()
    html = client.get(blog.url).content.decode()
    form = re.search(r"<form[^>]*data-cr-filters.*?</form>", html, re.DOTALL)[0]
    assert f'action="{blog.url}" method="get"' in form
    links = dict(re.findall(r'<a[^>]* href="([^"]+)" data-cr-results-link[^>]*>(.*?)</a>', form))
    assert links["?category_facets=tools"] == "Tools &amp; &lt;Toys&gt;<small>1</small>"
    assert links["?tag_facets=audio"] == "audio<small>1</small>"
    assert f"?date_facets={episode.visible_date:%Y-%m}" in links
    assert links["?o=visible_date"] == "newest first"
    assert "Show everything again" not in form

    found = client.get(blog.url, {"category_facets": "tools", "search": "x&y", "theme": THEME}).content.decode()
    form = re.search(r"<form[^>]*data-cr-filters.*?</form>", found, re.DOTALL)[0]
    assert 'value="x&amp;y"' in form
    # Searching again keeps the category and the previewed theme.
    assert '<input type="hidden" name="category_facets" value="tools">' in form
    assert '<input type="hidden" name="theme" value="react">' in form
    assert '<a class="cr-pick-link" href="?theme=react" data-cr-results-link>Show everything again</a>' in form
    assert "No post matches" in found


def test_page_links_keep_the_filters(client, podcast, monkeypatch):
    from cast import appsettings

    blog, _episode, _audio = podcast
    monkeypatch.setattr(appsettings, "POST_LIST_PAGINATION", 1)
    devdata.create_post(blog=blog, num=2)
    html = client.get(blog.url, {"o": "visible_date", "theme": THEME}).content.decode()
    assert '<a href="?o=visible_date&amp;theme=react&amp;page=2" rel="next">Newer posts</a>' in html
    html = client.get(blog.url, {"o": "visible_date", "page": 2}).content.decode()
    assert '<a href="?o=visible_date&amp;page=1" rel="prev">Older posts</a>' in html


def test_episode_page_is_complete_without_script(client, podcast):
    blog, episode, audio = podcast
    response = client.get(episode.url)
    assert response.status_code == 200
    html = response.content.decode()
    assert f'<body data-cr-page="post" data-cr-blog="{blog.url}" data-cr-feed-page="' in html
    assert f"<title>{episode.title}</title>" in html
    assert len(re.findall(r"<h1", html)) == 1
    assert html.count('rel="canonical"') == 1
    assert "only_in_detail heading" in html
    assert "Second chapter" in html.split("cast-player-data", 1)[1].split("</script>", 1)[1]
    payload = player_payload(html, audio.pk)
    assert {"start": 10, "title": "Second chapter"} in payload["chapters"]
    cues = client.get(payload["transcript"]["url"]).json()["cues"]
    assert [cue["text"] for cue in cues] == ["Hello."]
    assert html.count(f'data-cr-play="{audio.pk}"') == 1
    # Chapters, transcript and the player's place are there before any script runs.
    assert '<a href="?t=10" data-cr-seek="10' in html
    assert 'data-cr-island="transcript"' in html
    assert re.search(rf'data-cr-island="player" data-audio="{audio.pk}">\s*<div class="cr-controls" inert>', html)
    assert_prepaint_appearance(html)


def test_people_of_an_episode_are_a_sentence():
    def person(name, role, href="", avatar=""):
        return SimpleNamespace(display_name=name, role=role, href=href, get_avatar_rendition_url=lambda: avatar)

    template = engines["django"].from_string('{% include "cast/react/_people.html" %}')

    def sentence(*people):
        html = template.render({"episode_contributors": people})
        return " ".join(re.sub(r"<[^>]+>", " ", html).split()), html

    mara = person("Mara <M>", "host", href="/mara/", avatar="/media/mara.jpg")
    text, html = sentence(mara, person("Tobias", "co_host"), person("Ines", "guest"))
    assert text == "With Mara &lt;M&gt; and Tobias , joined by Ines ."
    assert '<a href="/mara/" data-cr-person="Mara &lt;M&gt;"><img src="/media/mara.jpg"' in html
    assert '<span data-cr-person="Ines"><svg' in html
    assert sentence(person("Ines", "guest"))[0] == "With Ines ."
    # A name too long for a line on a phone may break.
    assert (
        '<a href="/a/" class="cr-long" data-cr-person='
        in sentence(person("Anna-Magdalena Beispiel", "host", "/a/"))[1]
    )
    assert sentence()[0] == ""


def test_post_ends_with_its_topics_and_files(client, podcast):
    blog, episode, audio = podcast
    episode.tags.add("audio")
    episode.save()
    html = client.get(episode.url, {"theme": THEME}).content.decode()
    assert f'More about <a href="{blog.url}?tag_facets=audio&amp;theme=react#cr-search">audio</a>.' in html
    assert re.search(r'Download the audio as <a href="[^"]+" download>MP3</a>\.', html)


def test_every_further_audio_has_a_player_in_the_text(client, podcast):
    _blog, episode, audio = podcast
    other = Audio(user=audio.user, title="Trailer", mp3=devdata.create_mp3_file(unique_name=True))
    other.save(duration=False, cache_file_sizes=False)
    episode.body = json.dumps(
        [{"type": "overview", "value": [{"type": "audio", "value": other.pk}, {"type": "audio", "value": audio.pk}]}]
    )
    episode.save()
    html = client.get(episode.url).content.decode()
    assert html.index(f'id="cast-player-data-{audio.pk}"') < html.index(f'id="cast-player-data-{other.pk}"')
    islands = re.findall(r'data-cr-island="player" data-audio="(\d+)"( data-secondary)?', html)
    assert islands == [(str(audio.pk), ""), (str(other.pk), " data-secondary")]


def comment_on(page, text, parent=None, user_name="Henrik"):
    from django.contrib.contenttypes.models import ContentType
    from django_comments import get_model

    return get_model().objects.create(
        content_type=ContentType.objects.get_for_model(page),
        object_pk=page.pk,
        site_id=1,
        user_name=user_name,
        comment=text,
        submit_date=timezone.now(),
        parent=parent,
        is_public=True,
    )


def test_comments_and_replies_are_in_the_page(client, podcast):
    _blog, episode, _audio = podcast
    first = comment_on(episode, "First <b>one</b>\n\nSecond paragraph")
    comment_on(episode, "An answer", parent=first, user_name="")
    html = client.get(episode.url).content.decode()
    assert "2 comments" in html
    assert "<p>First &lt;b&gt;one&lt;/b&gt;</p>" in html
    nested = rf'<li class="cr-note" id="comment-{first.pk}">.*?<ol class="cr-talk">.*?An answer'
    assert re.search(nested, html, re.DOTALL)
    config = re.search(r'<script id="cr-comment-config" type="application/json">(.*?)</script>', html)
    data = json.loads(config[1])
    assert data["postUrl"] and data["csrfToken"] and data["security"]["security_hash"]
    assert f'data-cr-reply="{first.pk}"' in html

    episode.comments_enabled = False
    episode.save()
    html = client.get(episode.url).content.decode()
    assert "An answer" in html
    assert "cr-comment-config" not in html
    assert "data-cr-reply" not in html


@pytest.mark.parametrize("inherited", [False, True])
def test_restricted_podcast_hides_subscription_links(client, podcast, settings, inherited):
    blog, episode, _audio = podcast
    PageViewRestriction.objects.create(
        page=blog.get_parent() if inherited else blog, restriction_type=PageViewRestriction.LOGIN
    )
    settings.CAST_FOLLOW_LINKS = {
        "apple_podcasts": "https://podcasts.apple.com/us/podcast/demo/id1234",
        "mastodon": "https://social.example/@show",
    }
    client.force_login(blog.owner)

    for url in (blog.url, episode.url):
        response = client.get(url)
        assert response.status_code == 200
        html = response.content.decode()
        assert not shown_links(html, reverse("cast:feed_detail", kwargs={"slug": blog.slug}))
        request = response.wsgi_request
        data = cast_react_subscribe(Context({"blog": blog, "request": request}))
        assert data["feedPageUrl"] == data["podcastRssUrl"] == data["blogRssUrl"] == ""
        assert data["platformLinks"] == []
        assert data["followLinks"] == [{"label": "Mastodon", "url": "https://social.example/@show", "rel": "me"}]
        assert 'type="application/rss+xml"' not in html

    for name, kwargs in (
        ("feed_detail", {}),
        ("latest_entries_feed", {}),
        ("podcast_feed_rss", {"audio_format": "mp3"}),
    ):
        url = reverse(f"cast:{name}", kwargs={"slug": blog.slug, **kwargs})
        assert client.get(url).status_code == 404


def test_subscribe_tag_uses_the_specific_podcast_and_derives_apps(rf, podcast):
    blog, _, _ = podcast
    request = rf.get("/preview/?theme=react", secure=True)
    data = cast_react_subscribe(
        Context(
            {
                "blog": Blog.objects.get(pk=blog.pk),
                "request": request,
                "follow_links": {
                    "spotify": "javascript:alert(1)",
                    "youtube": "//untrusted.example/youtube",
                    "mastodon": "https://social.example/@show",
                    "github": "https://[bad",
                    "bluesky": "/bad path",
                    "linkedin": "mailto:placeholder@example.org",
                    "email": "mailto:host@example.org",
                },
                "apple_podcasts_url": "https://podcasts.apple.com/us/podcast/demo/id1234?i=5678",
                "spotify_url": "/listen/",
            }
        )
    )
    assert data["isPodcast"] is True
    feed_page = reverse("cast:feed_detail", kwargs={"slug": blog.slug})
    assert data["feedPageUrl"] == f"https://testserver{feed_page}?theme=react"
    rss = reverse("cast:podcast_feed_rss", kwargs={"slug": blog.slug, "audio_format": "mp3"})
    assert data["podcastRssUrl"] == f"https://testserver{rss}"
    assert {link["id"]: link["url"] for link in data["platformLinks"]} == {
        "apple_podcasts": "https://podcasts.apple.com/us/podcast/demo/id1234?i=5678",
        "overcast": "https://overcast.fm/itunes1234",
        "pocket_casts": "https://pca.st/itunes/1234",
        "spotify": "https://testserver/listen/",
        "castro": "https://castro.fm/itunes/1234",
    }
    assert data["followLinks"] == [
        {"label": "Mastodon", "url": "https://social.example/@show", "rel": "me"},
        {"label": "E-mail", "url": "mailto:host@example.org", "rel": ""},
    ]


def test_subscribe_recommends_m4a_when_episodes_have_m4a_audio(client, rf, podcast):
    blog, _episode, audio = podcast
    data = cast_react_subscribe(Context({"blog": blog, "request": rf.get("/")}))
    assert data["recommendedFormat"] == "mp3"  # The fixture only has MP3 audio.

    audio.m4a = SimpleUploadedFile("episode.m4a", b"m4a audio", content_type="audio/mp4")
    audio.save(duration=False, cache_file_sizes=False)
    data = cast_react_subscribe(Context({"blog": Blog.objects.get(pk=blog.pk), "request": rf.get("/")}))
    assert data["recommendedFormat"] == "m4a"
    rss = reverse("cast:podcast_feed_rss", kwargs={"slug": blog.slug, "audio_format": "m4a"})
    assert data["podcastRssUrl"] == f"http://testserver{rss}"

    assert client.get(rss).status_code == 200
    atom = reverse("cast:podcast_feed_atom", kwargs={"slug": blog.slug, "audio_format": "m4a"})
    assert client.get(atom).status_code == 200

    html = rendered_page(client.get(reverse("cast:feed_detail", kwargs={"slug": blog.slug})))
    assert "M4A (recommended)" in html
    assert "MP3 (recommended)" not in html
    assert re.search(r'aria-label="M4A RSS feed URL"\s+value="http://testserver[^"]+" data-feed-copy-url>', html)
    assert "For older players and devices." in html


def test_subscribe_omits_an_incomplete_alternative(client, rf, podcast):
    blog, _episode, audio = podcast
    audio.m4a = SimpleUploadedFile("episode.m4a", b"m4a audio", content_type="audio/mp4")
    audio.save(duration=False, cache_file_sizes=False)
    older = Audio(user=audio.user, title="Older audio", mp3=devdata.create_mp3_file(unique_name=True))
    older.save(duration=False, cache_file_sizes=False)
    devdata.create_episode(blog=blog, podcast_audio=older, num=2)

    # M4A covers one of two episodes, so the complete MP3 feed stays recommended.
    data = cast_react_subscribe(Context({"blog": blog, "request": rf.get("/")}))
    assert data["recommendedFormat"] == "mp3"
    rss = reverse("cast:podcast_feed_rss", kwargs={"slug": blog.slug, "audio_format": "mp3"})
    assert data["podcastRssUrl"] == f"http://testserver{rss}"
    assert client.get(rss).status_code == 200
    html = rendered_page(client.get(reverse("cast:feed_detail", kwargs={"slug": blog.slug})))
    assert "MP3 (recommended)" in html
    assert "Other formats" not in html
    for kind in ("rss", "atom"):
        incomplete = reverse(f"cast:podcast_feed_{kind}", kwargs={"slug": blog.slug, "audio_format": "m4a"})
        assert incomplete not in html


def test_subscribe_page_has_no_podcast_feed_for_a_split_catalogue(client, podcast):
    blog, _episode, audio = podcast
    alternate = Audio(
        user=audio.user,
        title="Alternate audio",
        m4a=SimpleUploadedFile("alternate.m4a", b"m4a audio", content_type="audio/mp4"),
    )
    alternate.save(duration=False, cache_file_sizes=False)
    devdata.create_episode(blog=blog, podcast_audio=alternate, num=2)
    assert cast_react_subscribe(Context({"blog": blog}))["podcastRssUrl"] == ""
    html = rendered_page(client.get(reverse("cast:feed_detail", kwargs={"slug": blog.slug})))
    assert "Use the feed in any other app" not in html
    assert "Blog feeds" in html
    for audio_format in ("mp3", "m4a"):
        for kind in ("rss", "atom"):
            url = reverse(f"cast:podcast_feed_{kind}", kwargs={"slug": blog.slug, "audio_format": audio_format})
            assert url not in html


def test_subscribe_tag_reports_the_podcast_cover(rf, podcast):
    blog, _, _ = podcast
    assert cast_react_subscribe(Context({"blog": blog, "request": rf.get("/")}))["coverUrl"] == ""
    blog.itunes_artwork = ItunesArtWork.objects.create(
        original=SimpleUploadedFile("cover.png", devdata.create_image().file.read(), content_type="image/png")
    )
    blog.save()
    data = cast_react_subscribe(Context({"blog": blog, "request": rf.get("/")}))
    assert data["coverUrl"] == f"http://testserver{blog.itunes_artwork.original.url}"


@pytest.mark.parametrize("path", ["/show?target=/id1234", "/show/notid1234", "/show/id1234-extra"])
def test_subscribe_tag_requires_an_apple_id_path_segment(path):
    data = cast_react_subscribe(
        Context(
            {
                "blog": SimpleNamespace(is_podcast=True),
                "follow_links": {"apple_podcasts": f"https://podcasts.apple.com{path}"},
            }
        )
    )
    assert [link["id"] for link in data["platformLinks"]] == ["apple_podcasts"]


def api_item(client, blog: Blog, **params) -> dict:
    query = {
        "child_of": blog.pk,
        "type": "cast.Post",
        "use_post_filter": "true",
        "render_for_feed": "false",
        **params,
    }
    response = client.get("/cast/api/wagtail/pages/", query)
    assert response.status_code == 200, response.content
    items = response.json()["items"]
    assert len(items) == 1
    return items[0]


def player_payload(html: str, audio_pk: int) -> dict:
    script = re.search(rf'<script id="cast-player-data-{audio_pk}" type="application/json">(.*?)</script>', html, re.S)
    assert script is not None, "player payload missing"
    return json.loads(script.group(1))


def test_api_post_body_renders_overview_and_detail_in_the_right_fields(client, podcast):
    blog, episode, _audio = podcast
    item = api_item(client, blog, slug=episode.slug, fields="html_overview,html_detail")
    overview, detail = item["html_overview"], item["html_detail"]
    for html in (overview, detail):
        assert '<section class="block-overview">' in html
        assert "in_all heading" in html
    assert '<section class="block-detail">' not in overview
    assert "only_in_detail heading" not in overview
    assert '<section class="block-detail">' in detail
    assert "only_in_detail heading" in detail


def test_api_overview_html_carries_the_player_payload(client, podcast):
    blog, _episode, audio = podcast
    item = api_item(client, blog, fields="html_overview")
    html = item["html_overview"]
    payload = player_payload(html, audio.pk)
    assert payload["audioId"] == audio.pk
    assert payload["sources"]
    assert {"start": 10, "title": "Second chapter"} in payload["chapters"]
    assert payload["transcript"]["url"].endswith(
        f"/cast/api/audios/{audio.pk}/player-transcript/?post_id={item['id']}"
    )
    assert "only_in_detail" not in html


def test_api_detail_html_and_transcript_endpoint(client, podcast):
    blog, episode, audio = podcast
    item = api_item(client, blog, slug=episode.slug, fields="html_detail,comments,comments_are_enabled")
    assert "only_in_detail" in item["html_detail"]
    payload = player_payload(item["html_detail"], audio.pk)
    cues = client.get(payload["transcript"]["url"]).json()["cues"]
    assert [cue["text"] for cue in cues] == ["Hello."]


def test_feed_rendering_has_no_player_markup(client, podcast):
    blog, _episode, _audio = podcast
    # Without render_for_feed=false the API renders posts as it does for feeds.
    response = client.get(
        "/cast/api/wagtail/pages/",
        {"child_of": blog.pk, "type": "cast.Post", "fields": "html_overview"},
    )
    html = response.json()["items"][0]["html_overview"]
    assert "cast-player-data" not in html
    assert "cast-audio-player" not in html


def test_episode_audio_without_audio_block_still_has_a_player(client, podcast):
    blog, episode, audio = podcast
    episode.body = json.dumps(devdata.create_python_body())
    episode.save()
    item = api_item(client, blog, slug=episode.slug, type="cast.Episode", fields="html_detail")
    assert player_payload(item["html_detail"], audio.pk)["audioId"] == audio.pk


def test_list_overview_of_episode_audio_without_audio_block_has_a_player(client, podcast):
    blog, episode, audio = podcast
    episode.body = json.dumps(devdata.create_python_body())
    episode.save()
    # The list asks for the base type, so the API renders plain `Post` objects.
    item = api_item(client, blog, fields="html_overview")
    assert player_payload(item["html_overview"], audio.pk)["audioId"] == audio.pk


def test_list_overview_builds_the_player_of_its_audio_block_once(client, podcast):
    blog, episode, audio = podcast
    episode.body = json.dumps([{"type": "overview", "value": [{"type": "audio", "value": audio.pk}]}])
    episode.save()
    with CaptureQueriesContext(connection) as queries:
        item = api_item(client, blog, fields="html_overview")
    assert item["html_overview"].count("cast-player-data-") == 1
    # The payload is the only reader of the chapter marks.
    assert sum('FROM "cast_chaptermark"' in query["sql"] for query in queries) == 1


def test_list_overview_puts_the_episode_audio_before_another_one(client, podcast):
    blog, episode, audio = podcast
    other = Audio(user=audio.user, title="Trailer", mp3=devdata.create_mp3_file())
    other.save(duration=False, cache_file_sizes=False)
    episode.body = json.dumps([{"type": "overview", "value": [{"type": "audio", "value": other.pk}]}])
    episode.save()
    html = api_item(client, blog, fields="html_overview")["html_overview"]
    assert html.index(f'id="cast-player-data-{audio.pk}"') < html.index(f'id="cast-player-data-{other.pk}"')


def render_social_meta(**context) -> str:
    source = get_template(f"cast/{THEME}/episode.html").template.source
    end = "{% endblock social_meta %}"
    block = source[source.index("{% block social_meta %}") : source.index(end) + len(end)]
    engine = engines["django"].engine
    parent = engine.from_string("{% block social_meta %}{% endblock social_meta %}")
    context |= {
        "parent": parent,
        "episode": SimpleNamespace(podcast_audio=object()),
        "page": Post(title="Episode", visible_date=timezone.now()),
    }
    return engine.from_string("{% extends parent %}" + block).render(Context(context))


@pytest.mark.parametrize(
    ("stream", "expected"),
    [
        ({"podcast_audio_url": "/only.mp3", "podcast_audio_mime_type": "audio/mpeg"}, "audio/mpeg"),
        ({"podcast_audio_url": "/episode.m4a", "podcast_audio_mime_type": "audio/mp4"}, "audio/mp4"),
        # django-cast 0.2.70 and older name only an M4A stream and no type.
        ({"podcast_audio_url": "/episode.m4a"}, "audio/mp4"),
    ],
)
def test_player_card_names_the_type_of_its_stream(stream, expected):
    html = render_social_meta(social_cover_image_url="/cover.jpg", **stream)
    assert f'<meta name="twitter:player:stream" content="{stream["podcast_audio_url"]}">' in html
    assert f'<meta name="twitter:player:stream:content_type" content="{expected}">' in html
    assert f'<meta property="og:audio" content="{stream["podcast_audio_url"]}">' in html


@pytest.mark.parametrize("cover", ["", "/cover.jpg"])
def test_link_preview_without_a_stream_has_no_audio_tags(cover):
    html = render_social_meta(social_cover_image_url=cover)
    assert "twitter:player" not in html
    assert "og:audio" not in html


def test_theme_parameter_selects_this_theme_for_api_html(client, podcast):
    blog, _episode, _audio = podcast
    blog.template_base_dir = "plain"
    blog.save()
    ours = f'<script id="cast-player-data-{_audio.pk}" type="application/json">'
    plain = api_item(client, blog, fields="html_overview")["html_overview"]
    themed = api_item(client, blog, fields="html_overview", theme=THEME)["html_overview"]
    assert ours not in plain
    assert ours in themed


def test_preview_shows_the_draft(client, podcast):
    _blog, episode, _audio = podcast
    episode.title = "Unsaved title"
    response = episode.make_preview_request()
    response.render()
    html = response.content.decode()
    assert re.search(r"<h1[^>]*>Unsaved title</h1>", html)
    assert "only_in_detail" in html
    assert "Unsaved title" not in client.get(episode.url).content.decode()


def unsaved_draft(blog, owner, *, podcast_audio=None, body=None):
    # As Wagtail's "preview on create" does: an unsaved page placed below its parent.
    draft = Episode(
        title="Brand new",
        slug="brand-new",
        owner=owner,
        podcast_audio=podcast_audio,
        body=json.dumps(body or devdata.create_python_body()),
    )
    draft.depth = blog.depth + 1
    draft.path = blog.get_last_child()._inc_path()
    response = draft.make_preview_request()
    response.render()
    html = response.content.decode()
    assert re.search(r"<h1[^>]*>Brand new</h1>", html)
    return html


def test_preview_of_a_never_saved_episode_has_its_episode_player(podcast):
    blog, episode, audio = podcast
    html = unsaved_draft(blog, episode.owner, podcast_audio=audio)
    # The transcript endpoint needs the id of a saved post.
    assert player_payload(html, audio.pk)["transcript"] is None


def test_preview_of_a_never_saved_post_has_its_audio_block_player(podcast):
    blog, episode, audio = podcast
    body = devdata.add_audio_to_body(body=devdata.create_python_body(), audio=audio)
    html = unsaved_draft(blog, episode.owner, body=body)
    # The transcript endpoint needs the id of a saved post.
    assert player_payload(html, audio.pk)["transcript"] is None


def test_preview_of_a_saved_episode_keeps_transcripts(podcast):
    _blog, episode, audio = podcast
    saved = episode.make_preview_request()
    saved.render()
    assert player_payload(saved.content.decode(), audio.pk)["transcript"]["url"]


def test_example_media_view_answers_range_requests(rf, podcast):
    from django.http import Http404

    from example.media import serve_media

    _blog, _episode, audio = podcast

    def get(range_header=None, path=audio.mp3.name):
        headers = {"Range": range_header} if range_header else {}
        return serve_media(rf.get("/media/" + path, headers=headers), path)

    whole = get()
    assert whole.status_code == 200
    assert whole["Accept-Ranges"] == "bytes"
    content = b"".join(whole.streaming_content)
    part = get("bytes=2-5")
    assert part.status_code == 206
    assert b"".join(part.streaming_content) == content[2:6]
    assert part["Content-Range"] == f"bytes 2-5/{len(content)}"
    assert b"".join(get("bytes=-3").streaming_content) == content[-3:]
    assert get(f"bytes={len(content)}-").status_code == 416
    with pytest.raises(Http404):
        get(path="../settings.py")


def test_example_media_stays_inside_the_resolved_root(db, rf, settings, tmp_path):
    from django.http import Http404

    from example.media import serve_media

    media = tmp_path / "media"
    media.mkdir()
    settings.MEDIA_ROOT = media
    inside = media / "sound.mp3"
    inside.write_bytes(b"demo audio")
    (media / "alias.mp3").symlink_to(inside)
    outside = tmp_path / "elsewhere.mp3"
    outside.write_bytes(b"fixture")
    (media / "outside.mp3").symlink_to(outside)

    request = rf.get("/")
    response = serve_media(request, "alias.mp3")
    try:
        assert b"".join(response.streaming_content) == b"demo audio"
    finally:
        response.close()
    with pytest.raises(Http404):
        serve_media(request, "outside.mp3")


def rendered_page(response) -> str:
    assert response.status_code == 200
    html = response.content.decode()
    assert '<header class="cr-top cr-top-inner">' in html
    assert '<div class="cr-row cr-page">' in html
    assert 'class="cr-foot cr-row"' in html
    assert re.search(r'</nav>\s*<details class="cr-menu" data-cr-popup>', html)
    assert_prepaint_appearance(html)
    assert re.search(r'src="/static/cast_react/main-[\w-]+\.js"', html)
    assert re.search(r'href="/static/cast_react/main-[\w-]+\.css"', html)
    return html


STATIC = Path(cast_react.__file__).parent / "static" / "cast_react"
PERIOD_FORMS = ("cr-search", "cr-period")


def home_link(html: str) -> tuple[str, str]:
    return re.search(r'<p class="cr-home"><a href="([^"]*)">(.*?)</a></p>', html).groups()


def test_appearance_menu_opens_without_script():
    html = render_to_string(f"cast/{THEME}/_appearance_menu.html")
    assert '<span class="cr-sr">Appearance</span></summary>' in html
    assert re.findall(r'name="cr-scheme" value="(\w+)" autocomplete="off"( checked)?', html) == [
        ("light", ""),
        ("dark", ""),
        ("system", " checked"),
    ]


def test_feed_detail_uses_the_page_layout(client, podcast, settings):
    blog, _episode, _audio = podcast
    blog.email = "host@example.org"
    blog.save()
    settings.CAST_FOLLOW_LINKS = {
        "apple_podcasts": "https://podcasts.apple.com/us/podcast/demo/id1234",
        "spotify": "https://example.org/listen",
        "youtube": "https://www.youtube.com/@show",
        "mastodon": "https://social.example/@show",
        "linkedin": "https://www.linkedin.com/in/show/",
        "github": "https://github.com/show",
        "bluesky": "https://bsky.app/profile/show.example",
    }
    url = reverse("cast:feed_detail", kwargs={"slug": blog.slug})
    response = client.get(url)
    html = rendered_page(response)
    assert response.templates[0].name == "cast/react/feed_detail.html"
    assert f"<title>Subscribe – {blog.title}</title>" in html
    assert "<h1>Subscribe</h1>" in html
    assert "<p>About the <b>show</b></p>" in html
    assert home_link(html) == (blog.url, blog.title)
    assert f'<a href="http://testserver{url}" aria-current="page">Subscribe</a>' in html
    assert "Listen in <a" in html
    assert 'href="https://example.org/listen"' in html
    assert 'href="https://castro.fm/itunes/1234"' in html
    assert "Use the feed in any other app" in html
    assert "MP3 (recommended)" in html
    assert "Other formats" not in html
    assert "Blog feeds" in html
    assert html.count("data-copy-feed hidden") == 4
    for name in ["latest_entries_feed", "latest_entries_atom_feed"]:
        feed = reverse(f"cast:{name}", kwargs={"slug": blog.slug})
        assert f'href="{feed}"' in html
    for audio_format in ["mp3", "m4a", "oga", "opus"]:
        for kind in ["rss", "atom"]:
            feed = reverse(f"cast:podcast_feed_{kind}", kwargs={"slug": blog.slug, "audio_format": audio_format})
            assert (f'href="{feed}"' in html) is (audio_format == "mp3")
            assert (f'value="http://testserver{feed}"' in html) is (audio_format == "mp3")
    assert re.search(r'aria-label="MP3 RSS feed URL"\s+value="http://testserver[^"]+" data-feed-copy-url>', html)

    follow = re.search(r'<section class="cr-feed cr-feed-follow">(.*?)</section>', html, re.DOTALL)
    assert follow is not None
    assert "<h2>Follow the show</h2>" in follow[1]
    assert '<a href="https://social.example/@show" rel="me">Mastodon</a>' in follow[1]
    assert '<a href="mailto:host@example.org">E-mail</a>' in follow[1]
    for key in ("linkedin", "github", "bluesky"):
        assert f'href="{settings.CAST_FOLLOW_LINKS[key]}"' in follow[1]
    assert 'href="https://example.org/listen"' not in follow[1]
    assert html.index("Use the feed in any other app") < html.index("cr-feed-follow") < html.index("Blog feeds")


def test_feed_page_keeps_the_podlove_override(podcast, rf):
    blog, _, _ = podcast
    template = engines["django"].from_string(
        '{% extends "cast/react/feed_detail.html" %}'
        '{% block podlove_subscribe_button %}<button type="button">Podlove subscribe</button>{% endblock %}'
    )
    html = template.render({"blog": blog, "is_podcast": True}, rf.get("/"))
    assert '<button type="button">Podlove subscribe</button>' in html


def test_written_blog_has_feeds_without_podcast_apps(client, db):
    blog = devdata.create_blog(site=Site.objects.get(is_default_site=True))
    blog.template_base_dir = THEME
    blog.description = "<p>A collection of articles.</p>"
    blog.save()

    assert client.get(blog.url).status_code == 200
    data = cast_react_subscribe(Context({"blog": blog}))
    assert data["isPodcast"] is False
    assert data["platformLinks"] == []
    assert data["podcastRssUrl"] == ""

    feed_page = reverse("cast:feed_detail", kwargs={"slug": blog.slug})
    html = rendered_page(client.get(feed_page))
    assert f"<title>Feeds – {blog.title}</title>" in html
    assert "<h1>Feeds</h1>" in html
    assert "<p>A collection of articles.</p>" in html
    assert f'<a href="http://testserver{feed_page}" aria-current="page">Feeds</a>' in html
    assert "A feed reader collects new posts" in html
    assert "MP3" not in html
    assert "Listen in" not in html
    assert "<h2>Follow</h2>" in html  # written blogs get follow links too
    assert "Follow the show" not in html
    assert html.count("data-copy-feed hidden") == 2
    assert re.search(r'aria-label="Blog RSS feed URL"\s+value="http://testserver[^"]+" data-feed-copy-url>', html)
    for name in ["latest_entries_feed", "latest_entries_atom_feed"]:
        feed = reverse(f"cast:{name}", kwargs={"slug": blog.slug})
        assert f'href="{feed}"' in html


def test_theme_select_has_a_label_and_returns_to_the_page(client, podcast):
    blog, _episode, _audio = podcast
    url = reverse("cast:feed_detail", kwargs={"slug": blog.slug})
    response = client.get(url, {"theme": THEME, "template_base_dir": THEME, "keep": ["a", "b"]})
    html = rendered_page(response)
    menu = re.search(r'<details class="cr-menu".*?</details>', html, re.DOTALL)[0]
    select_id = re.search(r'<select class="cr-choose" id="([^"]+)" name="template_base_dir" required>', menu)
    assert select_id is not None
    assert f'<label for="{select_id[1]}">Site theme</label>' in menu
    assert f'<option value="{THEME}" selected>' in menu
    assert '<noscript><button type="submit">Apply theme</button></noscript>' in menu

    next_field = re.search(r'<input type="hidden" name="next" value="([^"]+)">', menu)
    assert next_field is not None
    next_url = unescape(next_field[1])
    assert next_url == f"{url}?keep=a&keep=b"
    other_theme = next(slug for slug, _name in get_template_base_dir_choices() if slug != THEME)
    response = client.post(reverse("cast:select-theme"), {"template_base_dir": other_theme, "next": next_url})
    assert response.status_code == 302
    assert response["Location"] == next_url
    assert client.session["template_base_dir"] == other_theme


@pytest.mark.parametrize("with_episode", [True, False])
def test_transcript_uses_the_page_layout(client, podcast, with_episode):
    blog, episode, _audio = podcast
    if with_episode:
        url = episode.get_transcript_url()
    else:
        url = reverse("cast:html-transcript-no-post", args=[episode.transcript.pk])
    response = client.get(url, {"theme": THEME})
    html = response.content.decode()
    assert response.templates[0].name == "cast/react/transcript.html"
    assert "<span>Hello.</span>" in html
    if with_episode:
        assert f"<title>Transcript: {episode.title}</title>" in html
        assert home_link(html) == (blog.url, blog.title)
        assert f'<a href="{episode.url}">Back to episode</a>' in html
        assert f'<a class="cr-stamp" href="{episode.url}?t=0:01">0:01</a>' in html
        assert re.search(r'<time datetime="\d{4}-\d{2}-\d{2}T[^"]+">', html)
    else:
        assert "<title>Transcript</title>" in html
        # Newer versions of django-cast name the blog whose page opens the transcript.
        assert home_link(html) in [("/", "Start page"), (blog.url, blog.title)]
        assert '<span class="cr-stamp">0:01</span>' in html
        assert "Back to episode" not in html


@pytest.mark.parametrize(
    ("start", "clock"), [("00:00:01.000", "0:01"), ("00:12:04.500", "12:04"), ("01:02:03.000", "1:02:03"), ("", "")]
)
def test_start_of_a_transcript_line(start, clock):
    assert cast_react_tags.cast_react_start(start) == clock


@pytest.mark.urls(__name__)
def test_cover_picture_sits_in_the_disc_of_a_written_post(client, podcast):
    blog, episode, _audio = podcast
    post = devdata.create_post(blog=blog, num=2, body=json.dumps([]))
    html = client.get(post.url).content.decode()
    assert '<span class="cr-hub cr-day"' in html
    post.cover_image = devdata.create_image()
    post.save()
    for url, squares in ((blog.url, 2), (post.url, 3)):
        html = client.get(url).content.decode()
        picture = re.search(r'<img class="cr-hub cr-cover" src="/media/[^"]+\.webp" srcset="([^"]+)"', html)
        assert picture is not None
        assert picture[1].count(".webp ") == squares
    # A picture whose file is gone gives way to the day.
    post.cover_image.renditions.all().delete()
    post.cover_image.file.storage.delete(post.cover_image.file.name)
    assert cast_react_tags.cast_react_cover(post) is None


@pytest.mark.parametrize("cut", [0, 60, -20], ids=["empty", "header only", "truncated"])
def test_list_survives_a_broken_cover_picture(client, podcast, cut):
    blog, _episode, _audio = podcast
    photo = BytesIO()
    PillowImage.effect_noise((400, 400), 60).convert("RGB").save(photo, "JPEG")
    broken, sound = (devdata.create_post(blog=blog, num=number, body=json.dumps([])) for number in (2, 3))
    for post in (broken, sound):
        post.cover_image = devdata.create_image()
        post.save()
    file = broken.cover_image.file
    with file.storage.open(file.name, "wb") as original:
        original.write(photo.getvalue()[:cut])
    response = client.get(blog.url)
    assert response.status_code == 200
    html = response.content.decode()
    assert broken.title in html
    assert html.count('class="cr-hub cr-cover"') == 1


@needs_page_pictures
def test_large_cover_picture_can_come_from_the_site(client, podcast):
    blog, _episode, _audio = podcast
    post = devdata.create_post(blog=blog, num=2, body=json.dumps([]))
    post.cover_image = devdata.create_image()
    post.save()
    addresses = re.findall(r"(/page-pictures/[^ \"]+) \d+w", client.get(post.url).content.decode())
    assert len(addresses) == 3
    for address in addresses:
        response = client.get(address)
        assert (response.status_code, response["Content-Type"]) == (200, "image/webp")
    # The small pictures of a list keep the address of the storage.
    assert "/page-pictures/" not in client.get(blog.url).content.decode()


def test_pictures_in_the_text_wait_for_the_disc(client, podcast):
    blog, _episode, _audio = podcast
    image = devdata.create_image()
    blocks = [
        {"type": "overview", "value": [{"type": "image", "value": image.pk}, {"type": "image", "value": image.pk}]}
    ]
    post = devdata.create_post(blog=blog, num=2, body=json.dumps(blocks))

    def pictures(url):
        return re.findall(r'<img[^>]*class="cast-image"', client.get(url).content.decode())

    # The disc shows only the day: the first picture may be the largest thing on the screen.
    assert ['loading="lazy"' in picture for picture in pictures(post.url)] == [False, True]
    assert ['loading="lazy"' in picture for picture in pictures(blog.url)] == [True, True]
    post.cover_image = image
    post.save()
    assert ['loading="lazy"' in picture for picture in pictures(post.url)] == [True, True]


@needs_page_pictures
def test_first_pictures_of_a_text_can_come_from_the_site(client, podcast):
    blog, _episode, audio = podcast
    image = devdata.create_image()
    large = BytesIO()
    PillowImage.new("RGB", (3000, 2000), "teal").save(large, "JPEG")
    video = Video(user=audio.user, title="Film")
    video.calc_poster = False
    video.original = SimpleUploadedFile("film.mp4", b"film")
    video.poster = SimpleUploadedFile("poster.jpg", large.getvalue())
    video.save()
    picture = {"type": "image", "value": image.pk}
    blocks = [picture, picture, {"type": "video", "value": video.pk}]
    post = devdata.create_post(blog=blog, num=2, body=json.dumps([{"type": "overview", "value": blocks}]))

    def own_sources():
        html = client.get(post.url).content.decode()
        # With its size, or the text below jumps as soon as the poster is there.
        [film] = re.findall(r"<video[^>]*>", html)
        assert re.search(r'poster="/page-pictures/[^"]+"', film)
        assert 'width="3000"' in film
        assert 'height="2000"' in film
        return re.findall(r'<source[^>]* srcset="(/page-pictures/[^"]+)"', html)

    # A copy for phones only of the first picture, and only where nothing larger stands above it.
    [address] = own_sources()
    assert client.get(address)["Content-Type"] == "image/webp"
    post.cover_image = image
    post.save()
    assert own_sources() == []


def test_pictures_keep_their_addresses_with_an_older_django_cast(client, podcast, monkeypatch):
    monkeypatch.setattr(cast_react_tags, "small_posters", None)
    blog, _episode, _audio = podcast
    blocks = [{"type": "image", "value": devdata.create_image().pk}]
    post = devdata.create_post(blog=blog, num=2, body=json.dumps([{"type": "overview", "value": blocks}]))
    html = client.get(post.url).content.decode()
    assert "cast-image" in html
    assert "/page-pictures/" not in html


def test_order_of_pictures():
    text = """<img src="a" alt="1 > 0"><IMG src=b><img loading="eager" src="c"><img src="d" data-loading="x"><imgx>"""
    assert order_pictures(text, first_is_visible=True) == (
        """<img src="a" alt="1 > 0"><IMG loading="lazy" src=b><img loading="eager" src="c">"""
        """<img loading="lazy" src="d" data-loading="x"><imgx>"""
    )
    assert order_pictures('<img src="a">', first_is_visible=False) == '<img loading="lazy" src="a">'


def test_order_of_videos_and_embeds():
    def waiting(text, visible):
        result = order_pictures(text, first_is_visible=visible)
        assert result.replace(' loading="lazy"', "") == text
        return [name for name, attributes in re.findall(r"<(\w+)( loading=.lazy.)?", result) if attributes]

    assert waiting('<iframe src="a"></iframe><video poster="b"><video poster="c">', True) == ["iframe", "video"]
    assert waiting('<img src="a"><video poster="b"><iframe src="c"></iframe>', True) == ["video", "iframe"]
    assert waiting('<video poster="a"><img src="b"><img src="c">', True) == ["img"]
    assert waiting('<video poster="a"><img src="b">', False) == ["video", "img"]


@pytest.mark.parametrize(
    ("attributes", "expected"),
    [
        ('width="200" height="113" src="a"', 'style="aspect-ratio: 200 / 113" width="200" height="113" src="a"'),
        ("height=315 width=560px", 'style="aspect-ratio: 560 / 315" height=315 width=560px'),
        ('width="100%" height="152"', 'style="height: 152px" width="100%" height="152"'),
        (
            'style="border: 0" width="4" height="3"',
            'style="aspect-ratio: 4 / 3; border: 0" width="4" height="3"',
        ),
        ('width="560" height="100%"', 'width="560" height="100%"'),
        ('src="a?width=4&amp;height=3"', 'src="a?width=4&amp;height=3"'),
        ('data-width="4" data-height="3"', 'data-width="4" data-height="3"'),
    ],
    ids=["embed", "without quotes", "full width", "own style", "no height", "address", "data"],
)
def test_embedded_pages_keep_their_shape(attributes, expected):
    text = f'<iframe loading="lazy" {attributes}></iframe>'
    result = order_pictures(text, first_is_visible=False)
    assert " ".join(result.split()).replace(' loading="lazy"', "") == f"<iframe {expected}></iframe>"


@pytest.mark.parametrize(
    "text",
    [
        """<iframe loading="lazy" srcdoc="<img src='x'>"></iframe>""",
        """<script>const a = "<img src=x>";</script >""",
        '<img loading="lazy" src="a" data-modal-sizes="(max-width: 600px) 555px, 1110px">',
    ],
    ids=["embed", "script", "gallery"],
)
def test_order_of_pictures_leaves_the_rest_alone(text):
    assert order_pictures(text, first_is_visible=False) == text


def test_pictures_in_the_text_name_their_width():
    text = '<source sizes="(max-width: 600px) 555px, 493px"><source sizes="100vw">'
    assert order_pictures(text, first_is_visible=True) == (
        '<source sizes="(width < 56rem) min(100vw - 2rem, 493px), min(50vw, 48rem, 493px)"><source sizes="100vw">'
    )


def repaired(text, level=1):
    return repair_prose(text, level=level, open_picture="Open picture", embedded="Embedded content from %(host)s")


@pytest.mark.parametrize(
    ("level", "levels", "announced"),
    [
        (1, [3, 3, 4, 2, 3], [2, 2, 3, 2, 3]),
        (1, [2, 3, 2], [2, 3, 2]),
        (2, [3, 5, 5, 3], [3, 4, 4, 3]),
        (2, [2, 4], [2, 3]),
        (1, [4, 3, 4], [2, 2, 3]),
    ],
)
def test_heading_levels_of_a_text_follow_each_other(level, levels, announced):
    html = repaired("".join(f'<h{own} class="a">T</h{own}>' for own in levels), level)
    found = re.findall(r'<h(\d) class="a"(?: aria-level="(\d)")?>T</h\d>', html)
    assert [int(own) for own, _ in found] == levels
    assert [int(level or own) for own, level in found] == announced


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("<p>a</p><h3> <br/>&nbsp;</h3><h3>b</h3>", '<p>a</p><h3 aria-level="2">b</h3>'),
        ('<h2><a href="x"> </a></h2><h3>b</h3>', '<h3 aria-level="2">b</h3>'),
        ('by <a href="https://example.org/x" role="link"> </a>me', "by  me"),
        ('a<a href="https://example.org/"><br/></a>b', "a<br/>b"),
        (
            '<a href="https://example.org/a.width-555.jpg"><picture><img alt="" src="a"></picture></a>',
            '<a href="https://example.org/a.width-555.jpg" aria-label="Open picture">'
            '<picture><img alt="" src="a"></picture></a>',
        ),
        (
            '<a href="https://example.org/?a=1&amp;b=2"><img src="a"></a>',
            '<a href="https://example.org/?a=1&amp;b=2" aria-label="example.org"><img src="a"></a>',
        ),
        (
            '<iframe allow="a; b" src="https://www.example.org/embed/1"></iframe>',
            '<iframe allow="a; b" src="https://www.example.org/embed/1" title="Embedded content from www.example.org">'
            "</iframe>",
        ),
        (
            '<a href="https://example.org/"><i class="icon"></i></a>',
            '<a href="https://example.org/" aria-label="example.org"><i class="icon"></i></a>',
        ),
        (
            '<a href="https://example.org]/a"><img src=a></a><iframe src="https://[x]/"></iframe>',
            '<a href="https://example.org]/a" aria-label="https://example.org]/a"><img src=a></a>'
            '<iframe src="https://[x]/" title="Embedded content from https://[x]/"></iframe>',
        ),
    ],
    ids=[
        "heading",
        "heading with a link",
        "link",
        "line break",
        "picture",
        "picture of a link",
        "frame",
        "icon",
        "broken addresses",
    ],
)
def test_nameless_parts_of_a_text(text, expected):
    assert repaired(text) == expected


@pytest.mark.parametrize(
    "text",
    [
        '<a href="a.jpg"><img alt="A cat" src="a"></a>',
        '<a href="a.jpg" aria-label="A cat"><img src="a"></a>',
        '<a id="anchor"></a><a href="b"><b>b</b></a>',
        '<iframe title="A film" src="https://example.org/"></iframe>',
        "<!-- <h3></h3> --><script>const a = '<h3></h3><a href=x></a>';</script>",
        '<h3 aria-level="2">a</h3><h3 aria-level="2">b</h3>',
        '<h2 id="top"></h2>',
        '<a href="https://example.org/" title="Example"></a>',
        '<a href="https://example.org/"><i aria-label="Example"></i></a>',
        "<h2>a <a href='b'>1 &lt; 2</a></h2><p>5 < 6</p>",
        '<h3 role="presentation">a</h3>',
        "<h2>never closed <a href='x'>",
    ],
)
def test_everything_else_in_a_text_stays(text):
    assert repaired(text) == text


def test_repairs_reach_the_page_of_a_post_and_the_list(client, podcast):
    blog, episode, _audio = podcast
    body = json.dumps([{"type": "overview", "value": [{"type": "paragraph", "value": "<h4>Small</h4>"}]}])
    post = devdata.create_post(blog=blog, num=2, body=body)
    assert '<h4 aria-level="2">Small</h4>' in re.sub(
        r' data-block-key="[^"]*"', "", client.get(post.url).content.decode()
    )
    assert '<h4 aria-level="3">Small</h4>' in re.sub(
        r' data-block-key="[^"]*"', "", client.get(blog.url).content.decode()
    )


@pytest.mark.urls(__name__)
@pytest.mark.parametrize("namespace", ["cast", "podcast"])
def test_theme_chooser_uses_the_page_layout(client, db, namespace):
    url = reverse(f"{namespace}:select-theme")
    assert client.post(url, {"template_base_dir": THEME, "next": "/"}).status_code == 302
    response = client.get(url)
    html = rendered_page(response)
    assert "<title>Select Theme</title>" in html
    assert '<meta name="description" content="Choose how these pages look.">' in html
    assert home_link(html) == ("/", "Start page")
    assert 'class="cast-select-theme"' in html
    assert 'class="cr-theme-select"' not in html
    assert f'data-current-theme="{THEME}"' in html
    assert f'name="template_base_dir" value="{THEME}"' in html
    assert 'class="btn btn-primary"' in html

    partial = client.get(url, HTTP_HX_REQUEST="true")
    assert partial.status_code == 200
    assert partial.templates[0].name == "cast/react/select_theme.html"
    assert 'aria-current="true"' in partial.content.decode()
    assert '<span class="cr-current-theme">Current theme</span>' in partial.content.decode()


def about(request):
    template = engines["django"].from_string(
        '{% extends "cast/react/base.html" %}'
        "{% block title %}About us{% endblock %}"
        "{% block css %}<style>/* site styles */</style>{% endblock %}"
        "{% block javascript %}{{ block.super }}<script>/* site script */</script>{% endblock %}"
        "{% block content %}<h1>About us</h1><p>Our site.</p>{% endblock %}"
    )
    return HttpResponse(template.render({"root_nav_links": [("/contact/", "Contact")]}, request))


MESSAGES = {
    "success": (messages.SUCCESS, "Saved <b>your</b> & settings"),
    "error": (messages.ERROR, "<script>alert('no')</script> failed"),
    "warning": (messages.WARNING, "Check the address"),
    "info": (messages.INFO, "Welcome back"),
}


def notify(request):
    """Add the messages named in `?level=` and redirect like a form view does."""
    for name in request.GET.getlist("level"):
        level, text = MESSAGES[name]
        messages.add_message(request, level, text)
    return HttpResponseRedirect(request.GET.get("next", "/about/"))


urlpatterns = [
    path("about/", about),
    path("notify/", notify),
    path("cast/", include("cast.urls", namespace="cast")),
    path("podcast/", include("cast.urls", namespace="podcast")),
    path("show/comments/", include("cast.comments.urls")),
    path("", include(wagtail_urls)),
]


@pytest.mark.urls(__name__)
@pytest.mark.parametrize(
    ("saved_theme", "site_theme", "selected_theme"),
    [
        ("plain", None, "plain"),
        # django-cast 0.2.70 and newer ignore a retired saved theme: the site default applies.
        ("removed-theme", None, "bootstrap4"),
        ("removed-theme", "retired-site-theme", ""),
    ],
)
def test_theme_select_of_a_fixed_react_page_shows_the_saved_theme(client, db, saved_theme, site_theme, selected_theme):
    if site_theme is not None:
        site = Site.objects.get(is_default_site=True)
        TemplateBaseDirectory.for_site(site)
        TemplateBaseDirectory.objects.filter(site=site).update(name=site_theme)
    session = client.session
    session["template_base_dir"] = saved_theme
    session.save()

    html = rendered_page(client.get("/about/"))
    select = re.search(r'<select[^>]+name="template_base_dir"[^>]*>(.*?)</select>', html, re.DOTALL)
    assert select is not None
    options = re.findall(r'<option value="([^"]*)"([^>]*)>', select[1])
    assert [value for value, attrs in options if "selected" in attrs] == [selected_theme]
    if not selected_theme:
        assert options[0] == ("", " selected disabled")
        assert '<option value="" selected disabled>Choose…</option>' in select[1]
    else:
        assert all(value for value, _ in options)


def test_theme_select_defaults_to_react_without_theme_context(rf, db):
    html = render_to_string(
        "cast/react/_appearance_menu.html",
        {"template_base_dir": ""},
        request=rf.get("/about/"),
    )
    assert f'<option value="{THEME}" selected>' in html


@pytest.mark.urls(__name__)
def test_site_page_content_block_renders_without_a_blog(client, db):
    Site.objects.filter(is_default_site=True).update(site_name="Our site")
    html = rendered_page(client.get("/about/", SCRIPT_NAME="/subsite"))
    assert "<title>About us</title>" in html
    assert "<h1>About us</h1><p>Our site.</p>" in html
    assert home_link(html) == ("/subsite/", "Our site")
    assert re.search(r'<nav class="cr-ways"[^>]*>\s*<a href="/contact/">Contact</a>\s*</nav>', html)
    assert "<style>/* site styles */</style>" in html
    assert "<script>/* site script */</script>" in html


@pytest.mark.urls(__name__)
def test_page_layout_without_messages_is_unchanged(client, db):
    html = rendered_page(client.get("/about/"))
    assert "cr-message" not in html
    assert re.search(r'<main id="main-content"[^>]*>\s*<div class="cr-row cr-page">', html)


@pytest.mark.urls(__name__)
@pytest.mark.parametrize(
    ("level", "css_class", "role", "label", "shown"),
    [
        ("success", "cr-message--success", "status", "Done:", "Saved &lt;b&gt;your&lt;/b&gt; &amp; settings"),
        ("error", "cr-message--error", "alert", "Error:", "&lt;script&gt;alert(&#x27;no&#x27;)&lt;/script&gt; failed"),
        ("warning", "cr-message--warning", "status", "Warning:", "Check the address"),
        ("info", "cr-message--info", "status", "Note:", "Welcome back"),
    ],
)
def test_page_layout_shows_a_message_after_a_redirect(client, db, level, css_class, role, label, shown):
    response = client.get("/notify/", {"level": level}, follow=True)
    html = rendered_page(response)
    expected = (
        f'<p class="cr-message {css_class}" role="{role}">'
        f'<strong class="cr-message__label">{label}</strong> {shown}</p>'
    )
    assert html.count(expected) == 1
    assert html.count('class="cr-message ') == 1
    assert "<b>your</b>" not in html
    assert "<script>alert" not in html
    # The message sits above the page content, inside the main landmark.
    main = r'<main id="main-content"[^>]*>\s*<div class="cr-messages">.*?</div>\s*<div class="cr-row cr-page">'
    assert re.search(main, html, re.DOTALL)
    # Shown once, then gone.
    assert "cr-message" not in rendered_page(client.get("/about/"))


@pytest.mark.urls(__name__)
def test_page_layout_shows_every_message_once(client, db):
    response = client.get("/notify/", {"level": ["success", "error"]}, follow=True)
    html = rendered_page(response)
    assert html.count('class="cr-message ') == 2
    assert html.count("Saved &lt;b&gt;your&lt;/b&gt; &amp; settings") == 1
    assert html.count("alert(&#x27;no&#x27;)") == 1
    assert html.index("cr-message--success") < html.index("cr-message--error")


@pytest.mark.urls(__name__)
def test_a_list_shows_messages_too(client, podcast):
    blog, _episode, _audio = podcast
    html = client.get("/notify/", {"level": "success", "next": blog.url}, follow=True).content.decode()
    assert html.count('class="cr-message cr-message--success"') == 1


def test_site_page_can_replace_the_messages_block(rf, db):
    request = rf.get("/about/")
    request.session = {}
    storage = messages.storage.default_storage(request)
    request._messages = storage
    messages.success(request, "Shown by the site")
    template = engines["django"].from_string(
        '{% extends "cast/react/base.html" %}'
        "{% block messages %}{% endblock %}"
        "{% block content %}{% for message in messages %}<p>{{ message }}</p>{% endfor %}{% endblock %}"
    )
    html = rendered_page(HttpResponse(template.render({"messages": storage}, request)))
    assert html.count("Shown by the site") == 1
    assert "cr-message" not in html


def test_site_name_is_escaped():
    template = engines["django"].from_string(
        '{% firstof name as title_text %}{% include "cast/react/_page_header.html" %}'
    )
    name = "Tom & Jerry's <Show>"
    assert home_link(template.render({"name": name})) == ("/", escape(name))


def test_site_page_keeps_theme_assets_when_overriding_css_and_javascript():
    template = engines["django"].from_string(
        '{% extends "cast/react/base.html" %}'
        "{% block css %}<style>/* site styles */</style>{% endblock %}"
        "{% block javascript %}<script>/* site script */</script>{% endblock %}"
    )
    html = rendered_page(HttpResponse(template.render()))
    assert "<style>/* site styles */</style>" in html
    assert "<script>/* site script */</script>" in html


# Newsletter (django-cast 0.2.71+) -----------------------------------------

HAS_NEWSLETTER = cast_react_tags.newsletter_signup_form is not None


def newsletter_route(monkeypatch):
    """Give django-cast releases without the newsletter a stand-in for its signup route."""
    real_reverse = cast_react_tags.reverse

    def reverse_with_newsletter(name, *args, **kwargs):
        if name == "cast:newsletter-subscribe" and not HAS_NEWSLETTER:
            return f"/cast/newsletter/subscribe/{kwargs['kwargs']['slug']}/"
        return real_reverse(name, *args, **kwargs)

    monkeypatch.setattr(cast_react_tags, "reverse", reverse_with_newsletter)


@pytest.mark.parametrize("missing", ["cast.newsletter.mail", "cast.templatetags.cast_newsletter"])
def test_tags_load_without_the_newsletter(monkeypatch, missing):
    monkeypatch.setitem(sys.modules, missing, None)
    try:
        module = importlib.reload(cast_react_tags)
        assert module.enabled_newsletter_site_for is None
        assert module.newsletter_signup_form is None
        assert module.cast_react_newsletter_form(Context({})) == ""
        assert module.newsletter_url(SimpleNamespace(slug="show", get_site=lambda: None)) == ""
    finally:
        monkeypatch.undo()
        importlib.reload(cast_react_tags)


class MissingNewsletterDependency:
    """An import finder for which django-cast's newsletter needs a module that is not installed."""

    def find_spec(self, fullname, path, target=None):
        if fullname in {"cast.newsletter", "cast.newsletter.mail"}:
            raise ModuleNotFoundError("No module named 'missing_dependency'", name="missing_dependency")
        return None


def test_tags_do_not_hide_a_missing_dependency_of_the_newsletter(monkeypatch):
    for name in ("cast.newsletter", "cast.newsletter.mail"):
        monkeypatch.delitem(sys.modules, name, raising=False)
    monkeypatch.setattr(sys, "meta_path", [MissingNewsletterDependency(), *sys.meta_path])
    try:
        with pytest.raises(ModuleNotFoundError) as error:
            importlib.reload(cast_react_tags)
        assert error.value.name == "missing_dependency"
    finally:
        monkeypatch.undo()
        importlib.reload(cast_react_tags)


def test_feed_page_without_newsletter_is_unchanged(client, podcast, monkeypatch):
    """The state of django-cast 0.2.70, or of a site with the newsletter turned off."""
    monkeypatch.setattr(cast_react_tags, "enabled_newsletter_site_for", None)
    monkeypatch.setattr(cast_react_tags, "newsletter_signup_form", None)
    blog, episode, _audio = podcast
    html = rendered_page(client.get(reverse("cast:feed_detail", kwargs={"slug": blog.slug})))
    assert "cr-feed-newsletter" not in html
    assert "By email" not in html
    assert "cast-newsletter-form" not in html
    for url in (blog.url, episode.url):
        assert "By email" not in client.get(url).content.decode()


def test_feed_page_shows_the_newsletter_form(client, podcast, monkeypatch, settings):
    settings.CAST_FOLLOW_LINKS = {"mastodon": "https://social.example/@show"}
    seen = []

    def signup_form(context):
        seen.append(context.get("blog"))
        return mark_safe('<form class="cast-newsletter-form" method="post"></form>')

    monkeypatch.setattr(cast_react_tags, "newsletter_signup_form", signup_form)
    blog, _episode, _audio = podcast
    html = rendered_page(client.get(reverse("cast:feed_detail", kwargs={"slug": blog.slug})))
    section = re.search(r'<section class="cr-feed cr-feed-newsletter">(.*?)</section>', html, re.DOTALL)
    assert section is not None
    assert "<h2>By email</h2>" in section[1]
    assert '<form class="cast-newsletter-form" method="post"></form>' in section[1]
    assert [page.pk for page in seen] == [blog.pk]
    newsletter_at = html.index("cr-feed-newsletter")
    assert html.index("Use the feed in any other app") < newsletter_at < html.index("cr-feed-follow")


def test_feed_page_hides_an_empty_newsletter_form(client, podcast, monkeypatch):
    monkeypatch.setattr(cast_react_tags, "newsletter_signup_form", lambda context: "")
    blog, _episode, _audio = podcast
    html = rendered_page(client.get(reverse("cast:feed_detail", kwargs={"slug": blog.slug})))
    assert "cr-feed-newsletter" not in html


def test_subscribe_tag_links_to_an_enabled_newsletter(rf, podcast, monkeypatch):
    newsletter_route(monkeypatch)
    enabled = {}
    monkeypatch.setattr(cast_react_tags, "enabled_newsletter_site_for", lambda blog: enabled.get(blog.pk))
    blog, _, _ = podcast
    signup = cast_react_tags.reverse("cast:newsletter-subscribe", kwargs={"slug": blog.slug})

    def newsletter_link(path="/"):
        return cast_react_subscribe(Context({"blog": blog, "request": rf.get(path)}))["newsletterUrl"]

    assert newsletter_link() == ""
    enabled[blog.pk] = object()
    assert newsletter_link() == f"http://testserver{signup}"
    assert newsletter_link("/?theme=react") == f"http://testserver{signup}?theme=react"
    assert (
        cast_react_subscribe(Context({"blog": SimpleNamespace(is_podcast=True), "follow_links": {}}))["newsletterUrl"]
        == ""
    )

    PageViewRestriction.objects.create(page=blog, restriction_type=PageViewRestriction.LOGIN)
    assert newsletter_link() == ""


def test_subscribe_tag_ignores_a_newsletter_without_route(rf, podcast, monkeypatch):
    def no_route(name, *args, **kwargs):
        raise cast_react_tags.NoReverseMatch(name)

    monkeypatch.setattr(cast_react_tags, "enabled_newsletter_site_for", lambda blog: object())
    monkeypatch.setattr(cast_react_tags, "reverse", no_route)
    blog, _, _ = podcast
    assert cast_react_tags.newsletter_url(blog) == ""


def render_newsletter_page(rf, blog):
    template = engines["django"].from_string(
        '{% extends "cast/react/newsletter/base.html" %}'
        "{% block newsletter_title %}Newsletter – Ground Loop{% endblock %}"
        '{% block newsletter_content %}<h1>Newsletter</h1><form class="cast-newsletter-form"></form>{% endblock %}'
    )
    return template.render({"blog": blog}, rf.get("/cast/newsletter/subscribe/show/"))


@pytest.mark.parametrize("with_blog", [True, False])
def test_newsletter_shell_uses_the_page_layout_and_is_never_indexed(rf, podcast, with_blog):
    blog, _, _ = podcast
    assert not blog.noindex
    html = rendered_page(HttpResponse(render_newsletter_page(rf, blog if with_blog else None)))
    assert re.findall(r'<meta name="robots"[^>]*>', html) == ['<meta name="robots" content="noindex">']
    assert "<title>Newsletter – Ground Loop</title>" in html
    assert '<a class="cr-skip" href="#main-content">' in html
    main = re.search(r'<main id="main-content"[^>]*>(.*?)</main>', html, re.DOTALL)
    assert main is not None
    assert re.search(
        r'<div class="cast-newsletter">\s*<h1>Newsletter</h1><form class="cast-newsletter-form"></form>\s*</div>',
        main[1],
    )
    assert home_link(html)[0] == (blog.url if with_blog else "/")


@pytest.mark.skipif(not HAS_NEWSLETTER, reason="django-cast without the newsletter (before 0.2.71)")
def test_newsletter_pages_and_form_with_django_cast(client, podcast):
    from cast.models import NewsletterSettings

    blog, episode, _audio = podcast
    feed_page = reverse("cast:feed_detail", kwargs={"slug": blog.slug})
    signup = reverse("cast:newsletter-subscribe", kwargs={"slug": blog.slug})
    assert "cr-feed-newsletter" not in rendered_page(client.get(feed_page))
    assert not shown_links(client.get(episode.url).content.decode(), signup)

    newsletter_settings = NewsletterSettings.for_site(blog.get_site())
    newsletter_settings.enabled = True
    newsletter_settings.save()

    html = rendered_page(client.get(feed_page))
    section = re.search(r'<section class="cr-feed cr-feed-newsletter">(.*?)</section>', html, re.DOTALL)
    assert section is not None
    assert f'<form class="cast-newsletter-form" method="post" action="{signup}">' in section[1]
    assert shown_links(client.get(episode.url).content.decode(), signup) == 1

    response = client.get(signup)
    html = rendered_page(response)
    assert "cast/react/newsletter/base.html" in [template.name for template in response.templates]
    assert re.findall(r'<meta name="robots"[^>]*>', html) == ['<meta name="robots" content="noindex">']
    assert '<div class="cast-newsletter">' in html
    assert f'action="{signup}"' in html


@pytest.mark.parametrize(("alt", "label"), [("", 'aria-label="Bild 1 öffnen"'), ("A desk", 'alt="A desk"')])
def test_gallery_link_always_has_a_name(alt, label):
    image = {"default_alt_text": alt, "modal": {"width": 1110}, "thumbnail": {"width": 120}}
    with translation.override("de"):
        html = loader.render_to_string("cast/react/gallery.html", {"gallery_entries": [{"image": image}]})
    assert label in html
    assert ("aria-label" in html) == (not alt)


def test_an_episode_names_its_notes_for_screen_readers(client, podcast):
    _blog, episode, _audio = podcast
    html = client.get(episode.url).content.decode()
    assert html.index("</h1>") < html.index('<h2 class="cr-sr">About this episode</h2>') < html.index("cr-notes")


def test_no_script_imports_the_entry():
    """Hashed static files give the entry a second address, and with it a second player state."""
    manifest = json.loads((STATIC / "manifest.json").read_text())
    entries = {name for name, chunk in manifest.items() if chunk.get("isEntry")}
    assert entries == {"js/cast_react/main.ts"}
    for chunk in manifest.values():
        assert not entries & {*chunk.get("imports", ()), *chunk.get("dynamicImports", ())}
    entry_files = {manifest[name]["file"] for name in entries}
    for script in STATIC.glob("*.js"):
        assert not [file for file in entry_files if file in script.read_text()]


def test_chapters_have_the_colours_they_have_on_the_disc():
    # Four rings of 900 seconds. The last chapter only shows on rings with the second shade.
    tracks = [(3600, [0, 300, 1700, 2750])]
    drawn = set(re.findall(r'class="([a-gA-G])"', discs.post_disc(datetime(2026, 1, 1), "seed", tracks)))
    hues = discs.chapter_hues("seed", tracks)
    assert set(hues) <= drawn
    assert [hue.isupper() for hue in hues] == [False, True, False, True]
    assert re.findall(r'class="([a-gA-G])"', discs.strip("seed", tracks)) == hues
