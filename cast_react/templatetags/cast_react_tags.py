import datetime
import html
import re
from urllib.parse import urlencode, urlsplit

from cast import appsettings
from cast.models import Episode
from django import template
from django.conf import settings
from django.db.models import Count, Q
from django.http import HttpRequest, QueryDict
from django.urls import NoReverseMatch, reverse
from django.utils import timezone
from django.utils.encoding import escape_uri_path
from django.utils.formats import date_format
from django.utils.html import format_html, format_html_join, json_script
from django.utils.safestring import SafeString, mark_safe
from django.utils.translation import gettext, npgettext, pgettext
from django_vite.templatetags.django_vite import vite_asset, vite_asset_url

from cast_react import discs
from cast_react.headline import name_classes
from cast_react.pictures import order_pictures
from cast_react.posts import (
    PAGE_COVER_SPECS,
    comment_threads,
    cover_pictures,
    disc_seed,
    disc_tracks,
    facet_counts,
    link_blog,
    link_episodes,
    list_covers,
    post_tracks,
    publication_months,
)
from cast_react.prose import repair_prose
from cast_react.texts import translated_texts

try:
    from cast.follow_links import get_follow_links
except ModuleNotFoundError as exc:
    if exc.name != "cast.follow_links":
        raise
    get_follow_links = None

try:
    from cast.page_pictures import phone_picture, picture_address, place_pictures, small_posters
except ModuleNotFoundError as exc:
    # The first pictures of a post from the site itself arrived in django-cast 0.2.71.
    if exc.name != "cast.page_pictures":
        raise
    small_posters = None

    def picture_address(rendition):
        return rendition.url


try:
    from cast.blog_index import public_posts
except ImportError:
    # Older django-cast releases used Wagtail's public() queryset method.
    def public_posts(queryset):
        return queryset.public()


try:
    # The newsletter arrived in django-cast 0.2.71.
    from cast.newsletter.mail import enabled_newsletter_site_for
    from cast.templatetags.cast_newsletter import newsletter_signup_form
except ModuleNotFoundError as exc:
    if exc.name not in {"cast.newsletter", "cast.newsletter.mail", "cast.templatetags.cast_newsletter"}:
        raise
    enabled_newsletter_site_for = newsletter_signup_form = None


register = template.Library()

# Preference order for the recommended feed. M4A (AAC) sounds better than MP3
# at the same size and plays in every common podcast app.
PODCAST_FORMATS = ("m4a", "mp3", "oga", "opus")

PLATFORMS = (
    ("apple_podcasts", "Apple Podcasts", "podcast"),
    ("overcast", "Overcast", "headphones"),
    ("pocket_casts", "Pocket Casts", "headphones"),
    ("spotify", "Spotify", "music"),
    ("youtube", "YouTube", "video"),
    ("castro", "Castro", "headphones"),
)
FOLLOW_LINKS = (
    ("mastodon", "Mastodon", "me"),
    ("linkedin", "LinkedIn", ""),
    ("github", "GitHub", ""),
    ("bluesky", "Bluesky", ""),
    ("email", "E-mail", ""),
)


def safe_link(value, request, *, allow_mailto=False):
    if (
        not isinstance(value, str)
        or "\\" in value
        or any(char.isspace() or ord(char) < 32 or char == "\x7f" for char in value)
    ):
        return ""
    try:
        url = urlsplit(value)
        if url.scheme in {"https", "http"} and url.hostname:
            _ = url.port  # Validate the port if one was provided.
            return value
        if allow_mailto and url.scheme == "mailto" and url.path:
            return value
        if value.startswith("/") and not value.startswith("//"):
            return request.build_absolute_uri(value) if request else value
    except ValueError:
        pass
    return ""


def feed_url(name, slug, **kwargs):
    try:
        return reverse(f"cast:{name}", kwargs={"slug": slug, **kwargs})
    except NoReverseMatch:
        # Older django-cast releases may not have the feed detail route.
        return ""


def available_podcast_formats(blog):
    """Preferred formats with files for every episode included in the podcast feed."""
    episodes = (
        public_posts(Episode.objects.using(blog._state.db).live())
        .descendant_of(blog)
        .filter(podcast_audio__isnull=False)
    )
    counts = episodes.aggregate(
        total=Count("pk"),
        **{
            audio_format: Count(f"podcast_audio__{audio_format}", filter=~Q(**{f"podcast_audio__{audio_format}": ""}))
            for audio_format in PODCAST_FORMATS
        },
    )
    total = counts["total"]
    return [audio_format for audio_format in PODCAST_FORMATS if total and counts[audio_format] == total]


def newsletter_url(blog):
    """The newsletter signup page of a blog, or "" while its site has no newsletter."""
    if enabled_newsletter_site_for is None or not getattr(blog, "slug", "") or not hasattr(blog, "get_site"):
        return ""
    if enabled_newsletter_site_for(blog) is None:
        return ""
    try:
        return reverse("cast:newsletter-subscribe", kwargs={"slug": blog.slug})
    except NoReverseMatch:
        return ""


def keep_react_preview(url, request):
    """Keep `?theme=react` on a site-relative link while the reader previews the theme."""
    previewing = request and (request.GET.get("template_base_dir") or request.GET.get("theme")) == "react"
    if url.startswith("/") and previewing:
        parts = urlsplit(url)
        return parts._replace(query=f"{parts.query}&theme=react" if parts.query else "theme=react").geturl()
    return url


def cover_url(blog):
    """The podcast artwork URL, or "" when the blog has none."""
    artwork = getattr(blog, "itunes_artwork", None)
    original = getattr(artwork, "original", None)
    try:
        return original.url if original else ""
    except ValueError:
        return ""


@register.simple_tag(takes_context=True)
def cast_react_subscribe(context):
    blog = context.get("blog")
    # A post can carry the base Blog page instead of its Podcast subtype.
    blog = getattr(blog, "specific", blog)
    request = context.get("request")
    slug = getattr(blog, "slug", "")
    is_podcast = bool(getattr(blog, "is_podcast", False))
    get_view_restrictions = getattr(blog, "get_view_restrictions", None)
    feeds_available = get_view_restrictions is None or not get_view_restrictions().exists()
    follow_links = context.get("follow_links")
    if follow_links is None:
        if get_follow_links:
            try:
                follow_links = get_follow_links(blog)
            except NoReverseMatch:
                follow_links = get_follow_links(None)
        else:
            follow_links = getattr(appsettings, "CAST_FOLLOW_LINKS", {})

    feed_page = blog_rss = podcast_rss = ""
    available_formats = []
    if feeds_available:
        feed_page = safe_link(follow_links.get("feed_detail"), None) or (feed_url("feed_detail", slug) if slug else "")
        blog_rss = (
            safe_link(context.get("blog_feed_url"), request)
            or safe_link(follow_links.get("rss"), request)
            or (safe_link(feed_url("latest_entries_feed", slug), request) if slug else "")
        )
        if slug and is_podcast:
            available_formats = available_podcast_formats(blog)
            if available_formats:
                podcast_rss = feed_url("podcast_feed_rss", slug, audio_format=available_formats[0])
    feed_page = keep_react_preview(feed_page, request)
    newsletter_page = keep_react_preview(newsletter_url(blog), request) if feeds_available else ""

    platform_urls = {}
    if feeds_available and is_podcast:
        platform_urls = {
            key: safe_link(follow_links.get(key), request) or safe_link(context.get(f"{key}_url"), request)
            for key in ("apple_podcasts", "spotify", "youtube")
        }
        apple_path = urlsplit(platform_urls["apple_podcasts"]).path
        if match := re.search(r"/id([0-9]+)(?:/|$)", apple_path):
            apple_id = match[1]
            platform_urls.update(
                overcast=f"https://overcast.fm/itunes{apple_id}",
                pocket_casts=f"https://pca.st/itunes/{apple_id}",
                castro=f"https://castro.fm/itunes/{apple_id}",
            )

    return {
        "feedPageUrl": safe_link(feed_page, request),
        "legacyFeedUrl": feed_page or blog_rss,
        "isPodcast": is_podcast,
        "podcastRssUrl": safe_link(podcast_rss, request),
        "recommendedFormat": available_formats[0] if available_formats else "",
        "availableFormats": available_formats,
        "coverUrl": safe_link(cover_url(blog), request) if is_podcast else "",
        "blogRssUrl": blog_rss,
        "newsletterUrl": safe_link(newsletter_page, request),
        "platformLinks": [
            {"id": key, "label": label, "icon": icon, "url": platform_urls[key]}
            for key, label, icon in PLATFORMS
            if platform_urls.get(key)
        ],
        "followLinks": [
            {"label": gettext("E-mail") if key == "email" else label, "url": url, "rel": rel}
            for key, label, rel in FOLLOW_LINKS
            if (url := safe_link(follow_links.get(key), request, allow_mailto=key == "email"))
        ],
    }


@register.simple_tag(takes_context=True)
def cast_react_newsletter_form(context):
    """django-cast's newsletter signup form for the blog in the context.

    Empty before django-cast 0.2.71 and while the blog's site has no newsletter.
    """
    if newsletter_signup_form is None:
        return ""
    return newsletter_signup_form(context)


@register.simple_tag(takes_context=True)
def cast_react_absolute_link(context, value):
    return safe_link(value, context.get("request"))


@register.simple_tag
def cast_react_bundle() -> str:
    """Stylesheet and script of the theme, without django-vite's hints to preload further scripts.

    Where Django hashes static files, the hints name other addresses than the
    imports inside of the scripts, and browsers would download everything twice.
    """
    tags = vite_asset("js/cast_react/main.ts", app="cast_react").split("\n")
    return mark_safe("\n".join(tag for tag in tags if 'rel="modulepreload"' not in tag))


@register.simple_tag
def cast_react_fonts() -> SafeString:
    """Load the two fonts of every first screen together with the style sheet."""
    if settings.DJANGO_VITE.get("cast_react", {}).get("dev_mode"):
        return SafeString("")
    return format_html_join(
        "\n",
        '<link rel="preload" href="{}" as="font" type="font/woff2" crossorigin>',
        ((vite_asset_url(f"fonts/{name}.woff2", app="cast_react"),) for name in ("imbue-black-latin", "besley-latin")),
    )


@register.simple_tag
def cast_react_texts() -> str:
    """The app's texts in the page's language as JSON, or "" on an English page."""
    texts = translated_texts()
    return json_script(texts, "cast-react-texts") if texts else ""


@register.simple_tag(takes_context=True)
def cast_react_other_sites(context, home):
    """The site's navigation without the blog the reader is in; the addresses may be with or without the host."""
    request = context.get("request")

    def place(address):
        parts = urlsplit(address)
        return parts.netloc or (request.get_host() if request else ""), parts.path.rstrip("/")

    return [(url, text) for url, text in context.get("root_nav_links") or () if place(url) != place(home)]


@register.simple_tag(takes_context=True)
def cast_react_rows(context, posts):
    """The posts of a list with their audio."""
    request = context.get("request")
    posts = list(posts)
    link_episodes(posts)
    link_blog(posts, context.get("page"))
    covers = list_covers(posts)
    rows = []
    for post in posts:
        tracks = post_tracks(post, render_detail=False, request=request)
        rows.append(
            {
                "post": post,
                "tracks": tracks,
                "track": tracks[0] if tracks else None,
                "cover": covers.get(post.pk),
            }
        )
    return rows


@register.simple_tag
def cast_react_cover(page):
    """The cover picture of one post, or None."""
    if not page.cover_image_id:
        return None
    return cover_pictures([page.cover_image_id], PAGE_COVER_SPECS, picture_address).get(page.cover_image_id)


@register.simple_tag
def cast_react_media(page, first_is_visible):
    """What the page of a post knows about the pictures in its text, for the filter below."""
    small = None
    if small_posters is not None:
        small = {"phone_picture": phone_picture(page) if first_is_visible else "", "posters": small_posters(page)}
    return {"first_is_visible": first_is_visible, "small": small}


@register.filter
def cast_react_pictures(text, media=None) -> SafeString:
    """The finished text of a post with its pictures in loading order."""
    text = str(text)
    if media and media["small"]:
        text = place_pictures(text, **media["small"])
    return mark_safe(order_pictures(text, first_is_visible=bool(media and media["first_is_visible"])))


@register.filter
def cast_react_prose(text, level=1) -> SafeString:
    """The finished text of a post, readable for screen readers below a heading of this level."""
    return mark_safe(
        repair_prose(
            str(text),
            level=level,
            open_picture=pgettext("cast-react", "Open picture"),
            embedded=pgettext("cast-react", "Embedded content from %(host)s"),
        )
    )


@register.simple_tag(takes_context=True)
def cast_react_tracks(context, page, render_detail=False):
    """The player payloads of one post, an episode's own audio first."""
    return post_tracks(page, render_detail=render_detail, request=context.get("request"))


@register.simple_tag
def cast_react_further_track(tracks, audio):
    """The payload of an audio block, unless it is the post's first audio, which has its own place."""
    audio_id = getattr(audio, "pk", audio)
    return next((track for track in tracks[1:] if track["audioId"] == audio_id), None)


@register.filter
def cast_react_track_json(track):
    """A player payload as the JSON script the app reads."""
    return json_script(track, f"cast-player-data-{track['audioId']}")


def in_sentence(items, last_word) -> SafeString:
    """Escaped parts as a sentence would list them: "A, B or C"."""
    if len(items) < 2:
        return items[0] if items else SafeString("")
    first = format_html_join(", ", "{}", ((item,) for item in items[:-1]))
    return format_html("{} {} {}", first, last_word, items[-1])


# Up to this length a name fits in a line on the narrowest phone, so the style sheet keeps it in one piece.
LONG_NAME = 18


@register.filter
def cast_react_long(name) -> SafeString:
    """The class for a name in a sentence that may need more than one line."""
    return mark_safe(' class="cr-long"') if len(str(name)) > LONG_NAME else SafeString("")


@register.simple_tag
def cast_react_links(links, last_word) -> SafeString:
    items = [
        format_html(
            '<a href="{}"{}>{}</a>', link["url"], mark_safe(' rel="me"') if link.get("rel") else "", link["label"]
        )
        for link in links
    ]
    return in_sentence(items, last_word)


@register.simple_tag
def cast_react_people(contributors):
    """Hosts and guests of an episode as parts of a sentence, everybody with a portrait or a disc."""
    everybody, hosts, guests = [], [], []
    for assignment in contributors:
        name, avatar = assignment.display_name, assignment.get_avatar_rendition_url()
        picture = (
            format_html('<img src="{}" width="80" height="80" alt="" decoding="async">', avatar)
            if avatar
            else mark_safe(discs.name_disc(name))
        )
        if assignment.href:
            person = format_html(
                '<a href="{}"{} data-cr-person="{}">{}{}</a>',
                assignment.href,
                cast_react_long(name),
                name,
                picture,
                name,
            )
        else:
            person = format_html('<span data-cr-person="{}">{}{}</span>', name, picture, name)
        everybody.append(person)
        (guests if assignment.role == "guest" else hosts).append(person)
    last_word = pgettext("cast-react", "and")
    return {
        "all": in_sentence(everybody, last_word),
        "hosts": in_sentence(hosts, last_word),
        "guests": in_sentence(guests, last_word),
    }


@register.simple_tag
def cast_react_jumps(track, comment_count, comment_form) -> SafeString:
    """Links to the parts of a post below its text."""
    parts = []
    if track and track["chapters"]:
        count = len(track["chapters"])
        text = npgettext("cast-react jump", "%(count)s chapter", "%(count)s chapters", count) % {"count": count}
        parts.append(("chapters", text))
    if track and track["transcript"]:
        parts.append(("transcript", pgettext("cast-react jump", "a transcript")))
    if comment_count:
        text = npgettext("cast-react jump", "%(count)s comment", "%(count)s comments", comment_count)
        parts.append(("comments", text % {"count": comment_count}))
    elif comment_form:
        parts.append(("comments", pgettext("cast-react jump", "room for your comment")))
    links = [format_html('<a href="#{}">{}</a>', name, text) for name, text in parts]
    return in_sentence(links, pgettext("cast-react", "and"))


@register.simple_tag(takes_context=True)
def cast_react_topics(context, page) -> SafeString:
    """The categories and tags of a post as links to the list that shows only them."""
    blog = context.get("blog")
    if not page.pk or not blog:
        return SafeString("")
    base = context.get("blog_url_for_request") or blog.url
    topics = [("category_facets", category) for category in page.categories.all()]
    topics += [("tag_facets", tag) for tag in page.tags.all()]
    links = [
        format_html(
            '<a href="{}#cr-search"{}>{}</a>',  # To the results, past the large name of the blog.
            keep_react_preview(f"{base}?{urlencode({key: topic.slug})}", context.get("request")),
            cast_react_long(topic.name),
            topic.name,
        )
        for key, topic in topics
    ]
    return in_sentence(links, pgettext("cast-react", "and"))


AUDIO_NAMES = {
    "audio/mp4": "M4A",
    "audio/mpeg": "MP3",
    "audio/ogg": "Ogg",
    "audio/ogg; codecs=opus": "Opus",
    "audio/opus": "Opus",
}


@register.simple_tag
def cast_react_downloads(track) -> SafeString:
    """The audio files of an episode as links, one per format."""
    sources = track["sources"] if track else []
    links = [
        format_html('<a href="{}" download>{}</a>', source["src"], AUDIO_NAMES.get(source["type"], source["type"]))
        for source in sources
    ]
    return in_sentence(links, pgettext("cast-react", "or"))


@register.simple_tag
def cast_react_clock_face(duration) -> SafeString:
    """The clock at zero, the same as `Clock` in Player.tsx."""
    seconds = duration or 0
    text = "0:00:00" if seconds >= 3600 else "00:00" if seconds >= 600 else "0:00"
    signs = "".join(f"<b>{sign}</b>" if sign.isdigit() else sign for sign in text)
    return mark_safe(f'<span class="cr-time">{signs}</span>')


@register.simple_tag
def cast_react_chapter_rows(track):
    """Chapters with the size of their dot: its area grows with the length of the chapter."""
    starts = [chapter["start"] for chapter in track["chapters"]]
    ends = [*starts[1:], track["duration"] or (starts[-1] if starts else 0)]
    return [
        {
            **chapter,
            "seconds": int(chapter["start"]),
            # Four minutes are as high as one line of text.
            "size": f"{min(2.6, max(0.22, (max(0, end - start) / 240) ** 0.5)):.2f}",
        }
        for chapter, start, end in zip(track["chapters"], starts, ends, strict=True)
    ]


@register.simple_tag
def cast_react_disc(post, tracks=(), cover=None) -> SafeString:
    """The colour disc of a post, drawn from its audio or its date; narrower rings leave room for a picture."""
    published = timezone.localtime(post.visible_date) if timezone.is_aware(post.visible_date) else post.visible_date
    seed = disc_seed(tracks) if tracks else post.pk or post.title
    hub = 132 if cover and not tracks else discs.HUB
    return mark_safe(discs.post_disc(published, seed, disc_tracks(tracks), hub=hub))


@register.simple_tag
def cast_react_strip(tracks, audio_id) -> SafeString:
    """One audio of a post unrolled into a bar, the track of its seek control."""
    drawn = [track for track in tracks if track["duration"]]
    index = next((index for index, track in enumerate(drawn) if track["audioId"] == audio_id), None)
    if index is None:
        return SafeString("")
    return mark_safe(discs.strip(disc_seed(tracks), disc_tracks(tracks), index))


@register.simple_tag
def cast_react_disc_size(track) -> int:
    """How large the disc of a post is, 1 to 4: the longer the episode, the larger."""
    minutes = (track["duration"] or 0) / 60 if track else 0
    return 1 if minutes < 30 else 2 if minutes < 60 else 3 if minutes < 90 else 4


@register.filter
def cast_react_name_classes(name) -> str:
    """How large a site name can be set; its widest word decides."""
    return name_classes(html.unescape(str(name)))


@register.simple_tag
def cast_react_name_disc(name) -> SafeString:
    """A sign for a person without a portrait."""
    return mark_safe(discs.name_disc(str(name)))


@register.simple_tag
def cast_react_site_disc(blog, name, picture="") -> SafeString:
    """The disc of a blog or podcast: the months in which it published something."""
    if not blog or not blog.pk:
        return mark_safe(discs.name_disc(html.unescape(str(name))))
    hub = 84 if picture else discs.HUB
    return mark_safe(discs.site_disc(publication_months(blog), timezone.localtime(), blog.title, hub=hub))


@register.filter
def cast_react_clock(seconds) -> str:
    """Seconds as 1:02:03 or 2:03, the same as `formatTime` in time.ts."""
    whole = max(0, int(seconds or 0))
    hours, minutes, rest = whole // 3600, whole % 3600 // 60, whole % 60
    return f"{hours}:{minutes:02d}:{rest:02d}" if hours else f"{minutes}:{rest:02d}"


@register.filter
def cast_react_start(value) -> str:
    """The start of a transcript line as a clock: "01:02:03.456" as "1:02:03", "00:00:01.000" as "0:01"."""
    clock = str(value or "").split(".")[0]
    return re.sub(r"^(?:00:)?0?(?=\d)", "", clock)


@register.filter
def cast_react_duration(seconds) -> str:
    """A duration the way a person would say it: 1 h 12 min, 38 min, 45 s."""
    if not seconds or seconds <= 0:
        return ""
    if seconds < 60:
        return f"{round(seconds)} s"
    hours, minutes = divmod(round(seconds / 60), 60)
    if not hours:
        return f"{minutes} min"
    return f"{hours} h {minutes} min" if minutes else f"{hours} h"


FILTER_KEYS = ("search", "date_after", "date_before", "date_facets", "category_facets", "tag_facets", "o")
# So many topics are set large, the ones with the most posts.
LARGE_TOPICS = 8


def filter_href(request, **changes) -> str:
    """The same list with other filters; `None` or "" drops one. Search and theme preview stay."""
    params = request.GET.copy() if request else QueryDict(mutable=True)
    params.pop("page", None)
    for key, value in changes.items():
        params.pop(key, None)
        if value:
            params[key] = value
    for key in [key for key, value in params.items() if not value]:
        del params[key]
    return f"?{params.urlencode()}" if params else request.path if request else "?"


def month_name(slug: str) -> str:
    try:
        year, month = (int(part) for part in slug.split("-"))
        return date_format(datetime.date(year, month, 1), "F Y")
    except ValueError:
        return slug


def facet_links(facets, key, request, selected):
    threshold = max(3, sorted((facet["count"] for facet in facets), reverse=True)[:LARGE_TOPICS][-1]) if facets else 0
    return [
        {
            "name": facet["name"],
            "count": facet["count"],
            "href": filter_href(request, **{key: facet["slug"]}),
            "large": facet["count"] >= threshold,
            "selected": facet["slug"] == selected,
        }
        for facet in sorted(facets, key=lambda facet: (-facet["count"], facet["name"].casefold()))
    ]


def month_grid(facets, request, selected):
    """The months with posts as years of twelve, the newest year first."""
    years: dict[str, dict[str, int]] = {}
    for facet in facets:
        year, _, month = facet["slug"].partition("-")
        years.setdefault(year, {})[month] = facet["count"]
    grid = []
    for row, (year, counts) in enumerate(sorted(years.items(), reverse=True)):
        months = []
        for number in range(1, 13):
            slug = f"{year}-{number:02d}"
            count = counts.get(f"{number:02d}", 0)
            months.append(
                {
                    "number": number,
                    "name": month_name(slug),
                    "count": count,
                    "hue": discs.HUES[(number + row) % 6],
                    "href": filter_href(request, date_facets=slug, date_after=None, date_before=None),
                    "selected": slug == selected,
                }
            )
        grid.append({"year": year, "months": months})
    return grid


# The filter behind each value of the address. A site can leave out filters with
# django-cast's setting CAST_FILTERSET_FACETS.
FILTER_NAMES = {key: "date" if key in ("date_after", "date_before") else key for key in FILTER_KEYS}


def count_posts(context, filterset, months) -> int | None:
    """The number of posts found, or None where django-cast does not say."""
    if "date_facets" in filterset.filters:
        # Every post has exactly one month, so the months add up to the number of posts.
        return sum(month["count"] for month in months)
    return None if context.get("is_paginated") else len(context.get("object_list") or ())


def period_name(values, months) -> str:
    if values["date_facets"]:
        return month_name(values["date_facets"])
    after, before = (parse_day(values[key]) for key in ("date_after", "date_before"))
    if after and before:
        return pgettext("cast-react filter sentence", "%(after)s to %(before)s") % {"after": after, "before": before}
    if after:
        return pgettext("cast-react filter sentence", "the time since %(after)s") % {"after": after}
    if before:
        return pgettext("cast-react filter sentence", "the time until %(before)s") % {"before": before}
    return pgettext("cast-react filter sentence", "all months")


def parse_day(value: str) -> str:
    try:
        return date_format(datetime.date.fromisoformat(value))
    except ValueError:
        return ""


def facet_name(facets, slug, any_name) -> str:
    return next((facet["name"] for facet in facets if facet["slug"] == slug), slug) if slug else any_name


@register.simple_tag(takes_context=True)
def cast_react_filters(context, filterset):
    """What a list shows and what else it could show, as one sentence.

    "69 episodes about [all topics] from [all months], [newest first]." The parts
    in brackets open; without script they are `<details>` full of links. It is one
    message with placeholders, so every language can order the parts its own way.
    """
    request = context.get("request")
    query = request.GET if request else {}
    values = {key: query.get(key, "") if FILTER_NAMES[key] in filterset.filters else "" for key in FILTER_KEYS}
    has_period = "date" in filterset.filters
    facets = facet_counts(filterset)
    months, tags, categories = facets["date_facets"], facets["tag_facets"], facets["category_facets"]
    total = count_posts(context, filterset, months)
    oldest_first = values["o"] == "visible_date"
    engine = context.template.engine

    def pick(kind, label, **extra):
        return engine.get_template("cast/react/_filter_pick.html").render(
            context.new({"kind": kind, "label": label, "values": values, "request": request, **extra})
        )

    parts = {
        "category": pick(
            "category",
            facet_name(
                categories, values["category_facets"], pgettext("cast-react filter sentence", "all categories")
            ),
            links=facet_links(categories, "category_facets", request, values["category_facets"]),
            all_label=pgettext("cast-react filter sentence", "all categories"),
            all_href=filter_href(request, category_facets=None) if values["category_facets"] else "",
        ),
        "tag": pick(
            "tag",
            facet_name(tags, values["tag_facets"], pgettext("cast-react filter sentence", "all topics")),
            links=facet_links(tags, "tag_facets", request, values["tag_facets"]),
            all_label=pgettext("cast-react filter sentence", "all topics"),
            all_href=filter_href(request, tag_facets=None) if values["tag_facets"] else "",
        ),
        "month": pick(
            "month",
            period_name(values, months),
            years=month_grid(months, request, values["date_facets"]),
            has_period=has_period,
            all_label=pgettext("cast-react filter sentence", "all months"),
            all_href=(
                filter_href(request, date_facets=None, date_after=None, date_before=None)
                if values["date_facets"] or values["date_after"] or values["date_before"]
                else ""
            ),
        ),
        "order": pick(
            "order",
            pgettext("cast-react filter sentence", "oldest first")
            if oldest_first
            else pgettext("cast-react filter sentence", "newest first"),
            href=filter_href(request, o=None if oldest_first else "visible_date"),
        ),
    }
    podcast = bool(getattr(context.get("blog"), "is_podcast", False))
    if total is None:
        amount = (
            pgettext("cast-react filter sentence", "Episodes")
            if podcast
            else pgettext("cast-react filter sentence", "Posts")
        )
    else:
        amount = (
            npgettext("cast-react filter sentence", "%(total)s episode", "%(total)s episodes", total)
            if podcast
            else npgettext("cast-react filter sentence", "%(total)s post", "%(total)s posts", total)
        ) % {"total": total}
    offered = {
        "category": bool(categories or values["category_facets"]),
        "tag": "tag_facets" in filterset.filters,
        "month": "date_facets" in filterset.filters or has_period,
        "order": "o" in filterset.filters,
    }
    if offered["tag"] and offered["month"] and offered["order"]:
        sentence = (
            pgettext(
                "cast-react filter sentence",
                "%(amount)s in %(category)s about %(tag)s from %(month)s, %(order)s.",
            )
            if offered["category"]
            else pgettext("cast-react filter sentence", "%(amount)s about %(tag)s from %(month)s, %(order)s.")
        )
    else:
        chosen = [(parts[part],) for part, is_offered in offered.items() if is_offered]
        parts = {"chosen": format_html_join(", ", "{}", chosen)}
        sentence = "%(amount)s: %(chosen)s." if chosen else "%(amount)s."
    return {
        "values": values,
        "active": any(values[key] for key in FILTER_KEYS if key != "o"),
        "clear_href": filter_href(request, **dict.fromkeys(FILTER_KEYS)),
        # The form sends these along with a new search, the one of the date fields with a new period.
        "kept": [(key, values[key]) for key in FILTER_KEYS if values[key] and key != "search"],
        "kept_with_period": [(key, values[key]) for key in FILTER_KEYS if values[key] and not key.startswith("date_")],
        "amount": amount,
        # The message comes from the theme's catalog, the parts are rendered templates.
        "sentence": format_html(sentence.replace("%(", "{").replace(")s", "}"), amount=amount, **parts),
        "total": total,
    }


@register.simple_tag
def cast_react_comments(page):
    comments = page.comments if page.pk else []
    return {"count": len(comments), "threads": comment_threads(comments)}


@register.simple_tag(takes_context=True)
def cast_react_comment_form(context, page):
    """What the comment form sends besides the reader's text; empty while comments are closed."""
    blog = context.get("blog")
    if not page.pk or not blog or not context.get("comments_are_enabled"):
        return {}
    security = page.comments_security_data
    if not security.get("security_hash"):
        return {}
    return {
        "postUrl": blog.comment_post_url,
        "csrfToken": str(context.get("csrf_token", "")),
        "security": security,
    }


@register.simple_tag(takes_context=True)
def cast_react_href(context, url) -> str:
    """A link within the blog that stays in a `?theme=react` preview."""
    return keep_react_preview(str(url), context.get("request"))


@register.simple_tag
def cast_react_path(url) -> str:
    return urlsplit(str(url)).path


@register.simple_tag(takes_context=True)
def cast_react_page_href(context, number) -> str:
    """Another page of the same list: filters and a theme preview stay."""
    request = context.get("request")
    params = request.GET.copy() if request else QueryDict(mutable=True)
    params["page"] = str(number)
    return f"?{params.urlencode()}"


@register.simple_tag
def cast_react_selected_theme(
    choices: list[tuple[str, str]], current_theme: str | None, saved_theme: str | None
) -> str:
    theme = current_theme or saved_theme or "react"
    return theme if any(slug == theme for slug, _ in choices) else ""


@register.simple_tag(takes_context=True)
def cast_react_is_theme_chooser(context: template.Context) -> bool:
    # django-cast's context processor also provides theme_form on ordinary pages.
    return context.template_name == "cast/select_theme_page.html" and bool(context.get("theme_form"))


@register.simple_tag
def cast_react_theme_return_path(request: HttpRequest) -> str:
    """Keep the current page and its query parameters when leaving a theme preview."""
    params = request.GET.copy()
    params.pop("theme", None)
    params.pop("template_base_dir", None)
    path = escape_uri_path(request.path)
    return f"{path}?{params.urlencode()}" if params else path
