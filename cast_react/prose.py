"""Small repairs to the finished text of a post, so that everybody can find their way in it.

Posts are written over many years and in several editors. What they show stays as it is;
only what a screen reader gets to hear changes.
"""

import re
from collections.abc import Iterator
from html import escape, unescape
from urllib.parse import urlsplit

# Tags as a whole. Comments, scripts and styles are one piece each, so nothing inside them counts.
_PIECE = re.compile(
    r"""<!--.*?-->|<(?P<raw>script|style|textarea)\b.*?</(?P=raw)\s*>"""
    r"""|<(?P<close>/?)(?P<name>[a-z][\w-]*)(?P<attributes>(?:[^>"']|"[^"]*"|'[^']*')*)>""",
    re.IGNORECASE | re.DOTALL,
)
_ATTRIBUTE = re.compile(r"""([\w:-]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?""")
_HEADING = re.compile(r"h[1-6]")
_WRAPPERS = {"a", "b", "br", "em", "i", "span", "strong", "u"}
_MARKS = {"class", "id", "name", "style"}
_PICTURE_FILE = re.compile(r"\.(?:avif|gif|jpe?g|png|svg|webp)$", re.IGNORECASE)


def _attributes(source: str) -> dict[str, str]:
    return {name.lower(): unescape(value.strip("\"'")).strip() for name, value in _ATTRIBUTE.findall(source)}


def _has_name(attributes: dict[str, str]) -> bool:
    return any(attributes.get(name) for name in ("aria-label", "aria-labelledby", "title"))


def _elements(html: str) -> Iterator[tuple[str, dict[str, str], int, int, int, int]]:
    """Name, attributes and the four borders of every heading, link and frame. None of them can hold its like."""
    opened: dict[str, tuple[dict[str, str], int, int]] = {}
    for piece in _PIECE.finditer(html):
        name = (piece["name"] or "").lower()
        if name not in {"a", "iframe"} and not _HEADING.fullmatch(name):
            continue
        if not piece["close"]:
            opened[name] = (_attributes(piece["attributes"]), piece.start(), piece.end())
        elif name in opened:
            attributes, start, inner = opened.pop(name)
            yield name, attributes, start, inner, piece.start(), piece.end()


def _says_something(inner: str) -> bool:
    """Whether a screen reader finds anything to read in this HTML."""
    for piece in _PIECE.finditer(inner):
        if piece["name"]:
            attributes = _attributes(piece["attributes"])
            if attributes.get("alt") or _has_name(attributes):
                return True
    return bool(unescape(_PIECE.sub("", inner)).strip())


def _is_empty(attributes: dict[str, str], inner: str) -> bool:
    """Whether an element has no name and nothing to see. Styles can draw an icon into anything with a class."""
    if _has_name(attributes) or attributes.keys() & _MARKS or unescape(_PIECE.sub("", inner)).strip():
        return False
    for piece in _PIECE.finditer(inner):
        if piece["name"] and not piece["close"]:
            child = _attributes(piece["attributes"])
            if piece["name"].lower() not in _WRAPPERS or _has_name(child) or child.keys() & _MARKS:
                return False
    return True


def _host_and_path(address: str) -> tuple[str, str]:
    try:
        parts = urlsplit(address)
        return parts.hostname or address, parts.path
    except ValueError:  # Typed wrong, for example with a stray bracket.
        return address, ""


def repair_prose(html: str, *, level: int, open_picture: str, embedded: str) -> str:
    """Name what has no name, drop what is empty, and let heading levels follow each other.

    ``level`` is the level of the heading above the text. ``open_picture`` names a link around a
    picture; ``embedded`` names a frame and has a place for its host, ``%(host)s``.
    """
    changes: list[tuple[int, int, str]] = []
    outline: list[tuple[int, int]] = []  # (level in the text, level to announce)
    for name, attributes, start, inner, end, stop in sorted(_elements(html), key=lambda element: element[2]):
        if name == "iframe":
            source = attributes.get("src", "")
            if source and not _has_name(attributes):
                host, _path = _host_and_path(source)
                changes.append((inner - 1, inner - 1, f' title="{escape(embedded % {"host": host})}"'))
        elif _is_empty(attributes, html[inner:end]):
            # An empty heading or link: nothing to see, but a stop for everybody who moves by them.
            # The words around a link need the line break or space inside it.
            changes.append((start, stop, html[inner:end] if name == "a" else ""))
        elif name == "a":
            href = attributes.get("href", "")
            if href and not _has_name(attributes) and not _says_something(html[inner:end]):
                host, path = _host_and_path(href)
                label = open_picture if _PICTURE_FILE.search(path) else host
                changes.append((inner - 1, inner - 1, f' aria-label="{escape(label)}"'))
        elif "role" not in attributes:
            own = int(name[1])
            while outline and outline[-1][0] >= own:
                outline.pop()
            announced = min(own, (outline[-1][1] if outline else level) + 1)
            if attributes.get("aria-level", "").isdecimal():
                announced = int(attributes["aria-level"])
            outline.append((own, announced))
            if announced != own and "aria-level" not in attributes:
                changes.append((inner - 1, inner - 1, f' aria-level="{announced}"'))
    result, position = [], 0
    for start, stop, text in sorted(changes):
        if start < position:
            continue  # Inside something that is already gone.
        result += [html[position:start], text]
        position = stop
    return "".join([*result, html[position:]])
