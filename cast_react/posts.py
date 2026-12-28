"""What the theme's templates need to know about posts: audio, facets and comments.

django-cast's view context holds the posts; this module derives the rest from
them, with one query for the episodes of a list page.
"""

import re
from collections.abc import Callable, Iterable, Iterator
from operator import attrgetter
from typing import Any

from cast.models import Audio, Blog, Episode, Post, Video
from cast.player import build_player_payload
from django.db.models import Count
from django.db.models.functions import TruncMonth
from wagtail.images import get_image_model
from wagtail.images.models import SourceImageIOError

from cast_react import discs


def link_blog(posts: Iterable[Any], blog: Any) -> None:
    """Tell the posts of a list their blog, which django-cast's player would look up for each of them."""
    if not isinstance(blog, Blog):
        return
    for post in posts:
        if post.path and post.path.startswith(blog.path) and post.depth == blog.depth + 1:
            post._blog = post.specific._blog = blog


def link_episodes(posts: Iterable[Any]) -> None:
    """Look up the episodes among the posts of a list with one query.

    django-cast lists plain ``Post`` objects. Asking each for ``specific`` costs
    several queries per row; the result is stored where Wagtail caches it.
    """
    posts = [post for post in posts if post.pk is not None]
    if not posts:
        return
    episodes = (
        Episode.objects.using(posts[0]._state.db)
        .filter(pk__in=[post.pk for post in posts])
        .select_related("podcast_audio__transcript", "cover_image")
        .prefetch_related("podcast_audio__chaptermarks")
    )
    by_id = {episode.pk: episode for episode in episodes}
    for post in posts:
        if (episode := by_id.get(post.pk)) is None:
            post.__dict__["specific"] = post
            continue
        # The list has loaded these already, with their picture sizes.
        for field in ("cover_image", "owner"):
            if field in post._state.fields_cache:
                setattr(episode, field, post._state.fields_cache[field])
        post.__dict__["specific"] = episode


# The picture in the middle of a disc: a square for the list and one for large or dense screens.
COVER_SPECS = ("fill-320x320|format-webp", "fill-640x640|format-webp")
# On its own page the picture is often the largest thing on a phone, so there is a square that fits one.
# Photos with much detail weigh too much at Wagtail's default quality.
PAGE_COVER_SPECS = (
    COVER_SPECS[0],
    "fill-480x480|format-webp|webpquality-65",
    "fill-640x640|format-webp|webpquality-65",
)
# The first picture in a text without a cover, for phones: as wide as the screen at two pixels per point.
TEXT_SPEC = "width-760|format-webp|webpquality-65"
# The sizes that the theme's own address serves.
OWN_SPECS = (*PAGE_COVER_SPECS, TEXT_SPEC)
# Blocks that put no picture before the first picture block.
_BLOCKS_WITHOUT_PICTURE = {"audio", "code", "heading", "paragraph"}


def list_covers(posts: Iterable[Any]) -> dict[int, dict[str, str]]:
    """The cover pictures of a list by post id. Posts from django-cast's cache do not know their picture."""
    ids = [post.pk for post in posts]
    image_ids = dict(
        Post.objects.filter(pk__in=ids, cover_image__isnull=False).values_list("pk", "cover_image_id") if ids else ()
    )
    pictures = cover_pictures(set(image_ids.values()))
    return {pk: pictures[image_id] for pk, image_id in image_ids.items() if image_id in pictures}


def cover_pictures(
    ids: Iterable[int],
    specs: tuple[str, ...] = COVER_SPECS,
    address: Callable[[Any], str] = attrgetter("url"),
) -> dict[int, dict[str, str]]:
    """The addresses of cover pictures by image id."""
    if not ids:
        return {}
    pictures = {}
    for image in get_image_model().objects.filter(pk__in=ids).prefetch_renditions(*specs):
        try:
            renditions = image.get_renditions(*specs)
        except SourceImageIOError:
            continue  # The file is gone; the disc shows the day instead.
        squares = [renditions[spec] for spec in specs]
        srcset = ", ".join(f"{address(square)} {square.width}w" for square in squares)
        pictures[image.pk] = {"src": address(squares[0]), "srcset": srcset}
    return pictures


def _resolve(values: Iterable[Any], model: Any) -> list[Any]:
    """The objects of chooser blocks, which hold ids on a page and objects in a preview."""
    values = [value for value in values if value is not None]
    ids = [value for value in values if isinstance(value, int)]
    found = model.objects.in_bulk(ids) if ids else {}
    objects = (found.get(value) if isinstance(value, int) else value for value in values)
    return [item for item in objects if item is not None]


def first_text_picture(page: Any) -> Any | None:
    """The phone size of the picture a text begins with, or None."""
    for block in page.body:
        for child in block.value:
            if child.block_type in _BLOCKS_WITHOUT_PICTURE:
                continue
            image = _resolve([child.value], get_image_model()) if child.block_type == "image" else []
            # A GIF may move and an SVG scales, which the copy would not.
            if not image or image[0].file.name.lower().endswith((".gif", ".svg")):
                return None
            try:
                return image[0].get_rendition(TEXT_SPEC)
            except SourceImageIOError:
                return None
    return None


def videos_with_poster(page: Any) -> list[Any]:
    """The videos in the text of a post that show a poster before they play."""
    values = [child.value for block in page.body for child in block.value if child.block_type == "video"]
    return [video for video in _resolve(values, Video) if video.poster]


def publication_months(blog: Any) -> list[tuple[int, int, int]]:
    """(year, month, number of posts) of everything a blog has published."""
    months = (
        Post.objects.using(blog._state.db)
        .live()
        .descendant_of(blog)
        .annotate(month=TruncMonth("visible_date"))
        .values_list("month")
        .annotate(count=Count("pk"))
        .order_by("month")
    )
    return [(month.year, month.month, count) for month, count in months if month is not None]


def body_audios(page: Any, *, render_detail: bool) -> Iterator[Any]:
    """The audio blocks of a post in their order: objects, or ids in list and API responses."""
    for block in page.body:
        if block.block_type == "detail" and not render_detail:
            continue
        for child in block.value:
            if child.block_type == "audio" and child.value is not None:
                yield child.value


def post_audios(page: Any, *, render_detail: bool) -> list[Any]:
    """Every audio of a post once, an episode's own first."""
    own = getattr(getattr(page, "specific", None), "podcast_audio", None)
    audios = {own.pk: own} if own is not None else {}
    unresolved = [
        audio for audio in body_audios(page, render_detail=render_detail) if getattr(audio, "pk", audio) not in audios
    ]
    ids = {audio for audio in unresolved if isinstance(audio, int)}
    lookup = dict(page.media_lookup.get("audio", {})) if ids else {}
    if missing := ids - lookup.keys():
        # A body saved without django-cast's media links, for example by an import.
        lookup |= Audio.objects.using(page._state.db).in_bulk(missing)
    for audio in unresolved:
        found = lookup.get(audio) if isinstance(audio, int) else audio
        if found is not None:
            audios.setdefault(found.pk, found)
    return list(audios.values())


def post_tracks(page: Any, *, render_detail: bool, request: Any) -> list[dict[str, Any]]:
    """django-cast's player payload for every audio of a post."""
    tracks = []
    for audio in post_audios(page, render_detail=render_detail):
        payload = build_player_payload(audio, post=page, request=request)
        if not page.pk:
            # The transcript endpoint needs the id of the post; a preview of a new post has none.
            payload["transcript"] = None
        tracks.append(payload)
    colour_chapters(tracks)
    return tracks


def disc_tracks(tracks: list[dict[str, Any]]) -> list[tuple[float | None, list[float]]]:
    """What discs.py needs to know about the audio of a post."""
    return [(track["duration"], [chapter["start"] for chapter in track["chapters"]]) for track in tracks]


def colour_chapters(tracks: list[dict[str, Any]]) -> None:
    """Give every chapter the hue it has on the disc of its post."""
    drawn = [track for track in tracks if track["duration"]]
    for index, track in enumerate(drawn):
        hues = discs.chapter_hues(disc_seed(tracks), disc_tracks(tracks), index)
        for chapter, hue in zip(track["chapters"], hues, strict=True):
            chapter["hue"] = hue


def disc_seed(tracks: list[dict[str, Any]]) -> int:
    return tracks[0]["audioId"]


CHOICE_LABEL = re.compile(r"(.*) \((\d+)\)", re.DOTALL)


def facet_counts(filterset: Any) -> dict[str, list[dict[str, Any]]]:
    """The choices of the filter form with the number of posts behind each.

    django-cast keeps them as choices like ("audio", "Audio (12)"), also in a list
    page rebuilt from its cache.
    """
    result: dict[str, list[dict[str, Any]]] = {}
    for name in ("date_facets", "category_facets", "tag_facets"):
        post_filter = filterset.filters.get(name)
        result[name] = []
        for slug, label in getattr(post_filter, "extra", {}).get("choices", ()):
            match = CHOICE_LABEL.fullmatch(str(label))
            text, count = (match[1], int(match[2])) if match else (str(label), 0)
            if slug:
                result[name].append({"slug": str(slug), "name": text, "count": count})
    result["date_facets"].sort(key=lambda facet: facet["slug"], reverse=True)
    return result


def comment_threads(comments: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Comments with their replies below them.

    A reply whose parent is hidden moves to the top level instead of disappearing.
    """
    nodes = {comment["id"]: {**comment, "replies": []} for comment in comments}
    roots = []
    for node in nodes.values():
        parent = nodes.get(node["parent"])
        (parent["replies"] if parent is not None else roots).append(node)
    return roots
