import html
import re
from urllib.parse import urlsplit

from cast import appsettings
from cast.models import Episode
from django import template
from django.conf import settings
from django.db.models import Count, Q
from django.http import HttpRequest
from django.urls import NoReverseMatch, reverse
from django.utils.encoding import escape_uri_path
from django.utils.html import json_script
from django.utils.translation import gettext

from cast_react.texts import translated_texts

try:
    from cast.follow_links import get_follow_links
except ModuleNotFoundError as exc:
    if exc.name != "cast.follow_links":
        raise
    get_follow_links = None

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


# Same limit as `LONG_TITLE_LENGTH` in Header.tsx: a longer site name gets a
# row of its own in the header on narrow phones.
LONG_TITLE_LENGTH = 20


@register.filter
def cast_react_long_title(value) -> bool:
    """Whether a site name is long, counted in characters as the reader sees them.

    `{% firstof ... as %}` stores the escaped text, so `&` would count as five
    characters; unescaping counts it as one, like the React header does.
    """
    return len(html.unescape(str(value))) > LONG_TITLE_LENGTH


@register.simple_tag
def cast_react_texts() -> str:
    """The app's texts in the page's language as JSON, or "" on an English page."""
    texts = translated_texts()
    return json_script(texts, "cast-react-texts") if texts else ""


@register.simple_tag
def cast_react_append_slash() -> str:
    return "true" if getattr(settings, "WAGTAIL_APPEND_SLASH", True) else "false"


@register.simple_tag
def cast_react_api_limit_max() -> str:
    """Largest `limit` the Wagtail pages API accepts, or "" when it has no cap.

    Wagtail reads WAGTAILAPI_LIMIT_MAX with a default of 20; None or 0 lift the cap.
    """
    limit_max = getattr(settings, "WAGTAILAPI_LIMIT_MAX", 20)
    if not limit_max:
        return ""
    return str(int(limit_max))


@register.simple_tag
def cast_react_episode_audio(page, render_detail):
    """An episode's own audio, unless the overview starts with it anyway.

    None for a written post. The post list API hands over plain `Post` objects,
    whose audio is only on the specific `Episode`. Written posts are their own
    specific page and need no query.
    """
    episode = getattr(page, "specific", None)
    audio_id = getattr(episode, "podcast_audio_id", None)
    if audio_id is None:
        return None
    if not render_detail:
        # A second player with the same audio costs queries, and the app drops it.
        # The value is an audio or, in list responses, its id.
        overview_audios = (
            getattr(child.value, "pk", child.value)
            for block in page.body
            if block.block_type != "detail"
            for child in block.value
            if child.block_type == "audio"
        )
        if next(overview_audios, None) == audio_id:
            return None
    return episode.podcast_audio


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
