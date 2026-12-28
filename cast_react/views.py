"""The picture in the disc of a post, from the site itself.

It is often the largest thing on a phone's screen. From another host, such as a CDN,
it has to wait for a connection of its own; from the site it comes with the page.
"""

from hashlib import sha256
from pathlib import PurePosixPath
from typing import Any

from django.core.cache import cache
from django.http import Http404, HttpRequest, HttpResponse
from django.shortcuts import redirect
from django.urls import NoReverseMatch, reverse
from django.views.decorators.http import require_safe
from wagtail.images import get_image_model

from cast_react.posts import PAGE_COVER_SPECS

# The name of a file changes with its picture, so both copies may live long.
_CACHE_SECONDS = 30 * 24 * 60 * 60
_BROWSER_SECONDS = 7 * 24 * 60 * 60


def _file_name(rendition: Any) -> str:
    return PurePosixPath(rendition.file.name).name


def cover_address(rendition: Any) -> str:
    """The address on this site, or the one of the storage if the site does not include the theme's URLs."""
    try:
        return reverse("cast_react:cover", args=[rendition.image_id, _file_name(rendition)])
    except NoReverseMatch:
        return rendition.url


@require_safe
def cover(request: HttpRequest, image_id: int, name: str) -> HttpResponse:
    # Whoever knows the name of the file can load it from the storage as well.
    # The name comes from the address, and not every cache takes every character in a key.
    key = f"cast-react:cover:{image_id}:{sha256(name.encode()).hexdigest()}"
    content = cache.get(key)
    if content is None:
        renditions = get_image_model().get_rendition_model().objects
        squares = renditions.filter(image_id=image_id, filter_spec__in=PAGE_COVER_SPECS)
        rendition = next((square for square in squares if _file_name(square) == name), None)
        if rendition is None:
            raise Http404
        try:
            with rendition.file.open("rb") as file:
                content = file.read()
        except Exception:  # Every storage has errors of its own; the browser may still reach the file.
            return redirect(rendition.url)
        cache.set(key, content, _CACHE_SECONDS)
    response = HttpResponse(content, content_type="image/webp")
    response["Cache-Control"] = f"public, max-age={_BROWSER_SECONDS}"
    return response
