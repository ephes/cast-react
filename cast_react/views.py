"""The pictures a phone shows first, from the site itself: covers, the first one in a text, posters of videos.

They are often the largest thing on the screen. From another host, such as a CDN,
they have to wait for a connection of their own; from the site they come with the page.
"""

from collections.abc import Callable
from hashlib import sha256
from io import BytesIO
from pathlib import PurePosixPath
from typing import Any

from cast.models import Video
from django.core.cache import cache
from django.http import Http404, HttpRequest, HttpResponse
from django.shortcuts import redirect
from django.urls import NoReverseMatch, reverse
from django.views.decorators.http import require_safe
from PIL import Image, ImageOps
from wagtail.images import get_image_model

from cast_react.posts import OWN_SPECS

# The name of a file changes with its picture, so both copies may live long.
_CACHE_SECONDS = 30 * 24 * 60 * 60
_BROWSER_SECONDS = 7 * 24 * 60 * 60
# django-cast takes a poster from the video as it is, or an editor uploads a photo. Upright ones get more height.
_POSTER_BOX = (960, 1280)


def _file_name(file: Any) -> str:
    return PurePosixPath(file.name).name


def _own_address(view: str, pk: int, file: Any) -> str:
    """The address on this site, or the one of the storage if the site does not include the theme's URLs."""
    try:
        return reverse(f"cast_react:{view}", args=[pk, _file_name(file)])
    except NoReverseMatch:
        return file.url


def picture_address(rendition: Any) -> str:
    # Not the id of the rendition: Wagtail returns a fresh one without it.
    return _own_address("picture", rendition.image_id, rendition.file)


def poster_address(video: Any) -> str:
    return _own_address("poster", video.pk, video.poster)


def _webp(kind: str, pk: int, name: str, find: Callable[[], Any], read: Callable[[Any], bytes]) -> HttpResponse:
    """A picture from the cache, else from the storage. Whoever knows its name can load it there as well."""
    # The name comes from the address, and not every cache takes every character in a key.
    key = f"cast-react:{kind}:{pk}:{sha256(name.encode()).hexdigest()}"
    content = cache.get(key)
    if content is None:
        file = find()
        if not file or _file_name(file) != name:
            raise Http404
        try:
            with file.open("rb") as opened:
                content = read(opened)
        except Exception:  # Every storage has errors of its own; the browser may still reach the file.
            return redirect(file.url)
        cache.set(key, content, _CACHE_SECONDS)
    response = HttpResponse(content, content_type="image/webp")
    response["Cache-Control"] = f"public, max-age={_BROWSER_SECONDS}"
    return response


@require_safe
def picture(request: HttpRequest, image_id: int, name: str) -> HttpResponse:
    def find() -> Any:
        renditions = get_image_model().get_rendition_model().objects
        found = renditions.filter(image_id=image_id, filter_spec__in=OWN_SPECS)
        return next((rendition.file for rendition in found if _file_name(rendition.file) == name), None)

    return _webp("picture", image_id, name, find, lambda file: file.read())


def _small_poster(file: Any) -> bytes:
    with Image.open(file) as source:
        source.draft("RGB", _POSTER_BOX)  # A large JPEG opens in a smaller size, which saves time and memory.
        small = ImageOps.exif_transpose(source).convert("RGB")
    small.thumbnail(_POSTER_BOX)
    result = BytesIO()
    small.save(result, "WEBP", quality=65)
    return result.getvalue()


@require_safe
def poster(request: HttpRequest, video_id: int, name: str) -> HttpResponse:
    def find() -> Any:
        video = Video.objects.filter(pk=video_id).first()
        return video and video.poster

    return _webp("poster", video_id, name, find, _small_poster)
