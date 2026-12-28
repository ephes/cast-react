"""The order in which a page loads the pictures inside the text of a post.

django-cast and many sites render these pictures with one template for every theme,
so the theme adjusts the finished HTML instead of replacing that template.
"""

import re
from collections.abc import Mapping
from html import escape, unescape

# Every tag as a whole, so an "<img" inside a script or inside the attribute of an embed stays as it is.
_TAG = re.compile(
    r"""<script\b.*?</script\s*>|<(?P<name>[a-z][\w-]*)(?P<attributes>(?:[^>"']|"[^"]*"|'[^']*')*)>""",
    re.IGNORECASE | re.DOTALL,
)
_POSTER = re.compile(r"""(?<![\w-])poster="([^"]*)\"""", re.IGNORECASE)
_LOADING = re.compile(r"""(?:^|\s)loading\s*=""", re.IGNORECASE)
# The sizes django-cast writes for a picture block. A site with other sizes keeps them, and so does
# data-modal-sizes, which is for the picture viewer.
_CAST_SIZES = re.compile(r'(?<![\w-])sizes="\(max-width: 600px\) 555px, (\d+)px"')
# The text is as wide as a phone, and half a large screen at most.
_TEXT_SIZES = r'sizes="(width < 56rem) min(100vw - 2rem, \1px), min(50vw, 48rem, \1px)"'


def order_pictures(
    html: str, *, first_is_visible: bool, phone_picture: str = "", posters: Mapping[str, str] | None = None
) -> str:
    """Load pictures only near the screen, apart from a first one that nothing larger stands above.

    ``phone_picture`` is the address of a small copy of the first picture, ``posters`` has new
    addresses for the posters of videos.
    """
    seen = 0

    def small_poster(match: re.Match[str]) -> str:
        address = (posters or {}).get(unescape(match[1]))
        return f'poster="{escape(address)}"' if address else match[0]

    def order(match: re.Match[str]) -> str:
        nonlocal seen, phone_picture
        name = (match["name"] or "").lower()
        if name == "video":
            return f"<{match['name']}{_POSTER.sub(small_poster, match['attributes'])}>"
        if name not in {"img", "source"}:
            return match[0]
        attributes = _CAST_SIZES.sub(_TEXT_SIZES, match["attributes"])
        if name == "img":
            seen += 1
            if not (first_is_visible and seen == 1) and not _LOADING.search(attributes):
                # It stands before the address, or the browser may start the request first.
                attributes = f' loading="lazy"{attributes}'
        before = ""
        if phone_picture and name == "source" and seen == 0:
            before = f'<source media="(width < 30rem)" srcset="{escape(phone_picture)}" type="image/webp">'
            phone_picture = ""
        return f"{before}<{match['name']}{attributes}>"

    return _TAG.sub(order, html)
