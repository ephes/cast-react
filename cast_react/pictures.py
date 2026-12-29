"""The order in which a page loads the pictures inside the text of a post.

django-cast and many sites render these pictures with one template for every theme,
so the theme adjusts the finished HTML instead of replacing that template.
"""

import re

# Every tag as a whole, so an "<img" inside a script or inside the attribute of an embed stays as it is.
_TAG = re.compile(
    r"""<script\b.*?</script\s*>|<(?P<name>[a-z][\w-]*)(?P<attributes>(?:[^>"']|"[^"]*"|'[^']*')*)>""",
    re.IGNORECASE | re.DOTALL,
)
_FRAME_SIZE = re.compile(r"""(?<!\S)(width|height)\s*=\s*["']?([1-9]\d*)(?:px)?(?=["'\s/]|$)""", re.IGNORECASE)
_STYLE = re.compile(r"""((?:^|\s)style\s*=\s*["'])""", re.IGNORECASE)
_LOADING = re.compile(r"""(?:^|\s)loading\s*=""", re.IGNORECASE)
# The sizes django-cast writes for a picture block. A site with other sizes keeps them, and so does
# data-modal-sizes, which is for the picture viewer.
_CAST_SIZES = re.compile(r'(?<![\w-])sizes="\(max-width: 600px\) 555px, (\d+)px"')
# The text is as wide as a phone, and half a large screen at most.
_TEXT_SIZES = r'sizes="(width < 56rem) min(100vw - 2rem, \1px), min(50vw, 48rem, \1px)"'


def _keep_shape(attributes: str) -> str:
    """Keep the shape of an embedded page, which the stylesheet makes as wide as the text.

    Unlike a picture, a frame has no shape of its own: its height would always be 150 pixels.
    """
    size = {name.lower(): number for name, number in _FRAME_SIZE.findall(attributes)}
    if "height" not in size:
        return attributes
    shape = f"aspect-ratio: {size['width']} / {size['height']}" if "width" in size else f"height: {size['height']}px"
    if _STYLE.search(attributes):
        # In front, so that a size in the style of the embed itself still counts.
        return _STYLE.sub(rf"\g<1>{shape}; ", attributes, count=1)
    return f' style="{shape}"{attributes}'


def order_pictures(html: str, *, first_is_visible: bool) -> str:
    """Load pictures and videos only near the screen, apart from a first one that nothing larger stands above.

    Embedded pages always wait: they would compete with the title and the first picture.
    """
    images = 0
    media = 0

    def order(match: re.Match[str]) -> str:
        nonlocal images, media
        name = (match["name"] or "").lower()
        if name not in {"iframe", "img", "source", "video"}:
            return match[0]
        attributes = _CAST_SIZES.sub(_TEXT_SIZES, match["attributes"])
        if name == "iframe":
            attributes = _keep_shape(attributes)
        if name != "source":
            images += name == "img"
            media += name != "iframe"
            first = (name == "img" and images == 1) or (name == "video" and media == 1)
            if not (first_is_visible and first) and not _LOADING.search(attributes):
                # It stands before the address, or the browser may start the request first.
                attributes = f' loading="lazy"{attributes}'
        return f"<{match['name']}{attributes}>"

    return _TAG.sub(order, html)
