"""Rondo: the colour discs of the theme, drawn from the data of a post.

Standard library only, no I/O, no randomness: the same input always gives the
same output. These functions return an SVG string:

``post_disc``  one post. With audio, time runs clockwise from twelve o'clock and
               from the outer ring inwards; one ring is about a quarter of an
               hour and every chapter colours its stretch. Without audio the
               rings are the publication date.
``site_disc``  a blog or podcast: one ring per year, the newest outside. Every
               month with new posts starts a new colour, so long pauses show.
``name_disc``  a small sign for a person without a portrait.
``disc``       ``post_disc`` for a post with at most one audio.
``strip``      the disc of an audio unrolled into a bar, the track of the seek
               control.

``chapter_hues`` returns the class of every chapter, so that a list of chapters
can carry the colours of the disc.

Colours are classes only: ``a`` to ``g`` for seven hues, ``A`` to ``G`` for the
second shade of each (every other ring), ``w`` for the page itself and ``n``
for time without posts. The style sheet gives them their values, so one drawing
serves light and dark.
"""

from bisect import bisect_right
from collections.abc import Iterable, Sequence
from datetime import datetime
from hashlib import blake2b
from math import cos, pi, sin

R = 200.0  # Outer radius; the drawing sits in viewBox -200 -200 400 400.
HUB = 60.0  # Radius of the free middle for the play button or the date.
LAP = 900  # Seconds one ring stands for in an episode of ordinary length.
MIN_RINGS, MAX_RINGS = 3, 14
MIN_ARC = 0.004  # Shorter pieces of a ring would be specks.
OVERLAP = 0.0015  # Pieces reach a little under the next one, so no seam shows.

HUES = "abcdefg"  # vermilion, yellow, ultramarine, pink, emerald, sky, ink
# How strongly two hues contrast side by side, 0 to 9.
CONTRAST = {
    "ab": 6, "ac": 9, "ad": 4, "ae": 8, "af": 8, "ag": 5,
    "bc": 9, "bd": 3, "be": 7, "bf": 5, "bg": 9,
    "cd": 8, "ce": 4, "cf": 5, "cg": 1,
    "de": 8, "df": 4, "dg": 8,
    "ef": 5, "eg": 4,
    "fg": 8,
}  # fmt: skip

Piece = tuple[float, str]  # Where it starts, in turns from twelve o'clock, and its class.
Track = tuple[float | None, Sequence[float]]  # Duration and chapter starts of one audio, in seconds.


def _digest(seed: object) -> bytes:
    return blake2b(str(seed).encode(), digest_size=16).digest()


def _paint(touching: Sequence[set[int]], seed: object) -> list[str]:
    """Give every area a hue that differs from, and contrasts with, the areas it touches."""
    noise = _digest(seed)
    hues: list[str] = []
    for area, near in enumerate(touching):
        around = [hues[other] for other in near if 0 <= other < area]
        scores = {}
        for place, hue in enumerate(HUES):
            contrast = min((CONTRAST.get("".join(sorted(hue + other)), 0) for other in around), default=6)
            taste = noise[(area * 5 + place * 3) % 16] / 40
            # Black is the accent among the colours: it counts for more each time.
            weight = 15 if hue == "g" else 7
            scores[hue] = 1.5 * contrast + taste - weight * hues.count(hue) - 60 * around.count(hue)
        scores["g"] -= 5
        hues.append(max(scores, key=scores.__getitem__))
    return hues


def _shade(hue: str, ring: int) -> str:
    return hue.upper() if ring % 2 else hue


def _number(value: float) -> str:
    text = f"{value:.1f}"
    text = text.removesuffix(".0")
    if text in ("0", "-0"):
        return "0"
    return text.replace("0.", ".", 1) if text.lstrip("-").startswith("0.") else text


def _point(radius: float, turn: float) -> str:
    x, y = _number(radius * sin(2 * pi * turn)), _number(-radius * cos(2 * pi * turn))
    return x + y if y.startswith("-") else f"{x} {y}"


def _circle(name: str, radius: float) -> str:
    return f'<circle class="{name}" r="{_number(radius)}"/>'


def _wedge(name: str, radius: float, start: float, end: float) -> str:
    """A slice from the centre. The rings inside are painted over it."""
    if end - start > 0.999:
        return _circle(name, radius)
    r = _number(radius)
    return (
        f'<path class="{name}" d="M0 0 {_point(radius, start)}'
        f'A{r} {r} 0 {int(end - start > 0.5)} 1 {_point(radius, end)}"/>'
    )


def _radii(rings: int, outer: float, inner: float) -> list[float]:
    """Ring edges from outside to inside. Outer rings are a little narrower, as they are longer."""
    power = 1.3
    return [(outer**power - (outer**power - inner**power) * ring / rings) ** (1 / power) for ring in range(rings + 1)]


def _rings(rings: Sequence[Sequence[Piece]], radii: Sequence[float]) -> list[str]:
    parts = []
    for ring, radius in zip(rings, radii, strict=False):
        pieces = sorted(ring)
        for index, (start, name) in enumerate(pieces):
            if len(pieces) == 1:
                parts.append(_circle(name, radius))
                continue
            last = index == len(pieces) - 1
            end = pieces[0][0] + 1 if last else pieces[index + 1][0]
            parts.append(_wedge(name, radius, start, end + OVERLAP))
    return parts


def _svg(kind: str, *parts: str, edges: Sequence[Sequence[float]] = ()) -> str:
    # The script places the playhead with these: ring edges from outside to inside, "|" between audios.
    data = "|".join(" ".join(_number(edge) for edge in radii) for radii in edges)
    attribute = f' data-edges="{data}"' if data else ""
    head = f'<svg class="cr-disc cr-disc-{kind}" viewBox="-200 -200 400 400" aria-hidden="true"{attribute}>'
    return head + "".join(parts) + "</svg>"


def _ring_counts(durations: Sequence[float]) -> list[int]:
    if len(durations) == 1:
        return [min(MAX_RINGS, max(MIN_RINGS, round(durations[0] / LAP)))]
    counts = [max(1, round(duration / LAP)) for duration in durations]
    while sum(counts) > MAX_RINGS and max(counts) > 1:
        counts[counts.index(max(counts))] -= 1
    return counts


def _chapter_starts(duration: float, chapters: Sequence[float]) -> list[float]:
    starts = sorted({min(max(0.0, float(start)), duration) for start in chapters if start < duration})
    if len(starts) > 1:
        starts[0] = 0.0  # What comes before the first chapter belongs to it.
    return starts


def _chapter_paint(duration: float, starts: Sequence[float], count: int, seed: object) -> list[str]:
    lap = duration / count
    ends = [*starts[1:], duration]
    size = range(len(starts))
    touching: list[set[int]] = [set() for _ in size]
    for one in size:
        for two in size:
            # Neighbours in time, or one ring further in or out at the same angle.
            shared = max(
                min(ends[one], ends[two] + shift) - max(starts[one], starts[two] + shift) for shift in (-lap, lap)
            )
            if abs(one - two) == 1 or (one != two and shared > lap * 0.02):
                touching[one].add(two)
    return _paint(touching, seed)


def _audio_rings(duration: float, chapters: Sequence[float], count: int, seed: object) -> list[list[Piece]]:
    starts = _chapter_starts(duration, chapters)
    if len(starts) < 2:
        # No chapters: whole rings, each in a colour of its own.
        return [[(0.0, hue)] for hue in _paint([{ring - 1} for ring in range(count)], seed)]
    lap = duration / count
    rings: list[list[Piece]] = [[] for _ in range(count)]
    hues = _chapter_paint(duration, starts, count, seed)
    for start, end, hue in zip(starts, [*starts[1:], duration], hues, strict=True):
        for ring in range(count):
            begin, stop = max(start, ring * lap), min(end, (ring + 1) * lap)
            if stop - begin > lap * MIN_ARC:
                rings[ring].append((begin / lap - ring if rings[ring] else 0.0, _shade(hue, ring)))
    return rings


def _date_rings(when: datetime, seed: object) -> list[list[Piece]]:
    """Year, month, week, day and hour; every ring starts where the one outside it ended."""
    shares = (
        when.timetuple().tm_yday / 366,
        when.day / 31,
        when.isoweekday() / 7,
        (when.hour + 1) / 24,
        (when.minute + 1) / 60,
    )
    hues = _paint([{area - 1, area - 2, area - 3} for area in range(len(shares) * 2)], seed)
    turn, rings = 0.0, []
    for ring, share in enumerate(shares):
        # A sliver would look like a mistake.
        end = (turn + min(0.86, max(0.14, share))) % 1
        rings.append([(turn, _shade(hues[ring * 2], ring)), (end, _shade(hues[ring * 2 + 1], ring))])
        turn = end
    return rings


def _name_rings(name: object, count: int) -> list[list[Piece]]:
    key = str(name).strip().casefold()
    noise = _digest(key)
    hues = _paint([{area - 1, area - 2, area - 3} for area in range(count * 2)], key)
    turn, rings = noise[0] / 256, []
    for ring in range(count):
        end = (turn + 0.25 + noise[ring + 1] / 512) % 1
        rings.append([(turn, hues[ring * 2]), (end, hues[ring * 2 + 1])])
        turn = end
    return rings


def post_disc(
    published: datetime,
    seed: object,
    tracks: Iterable[Track] = (),
    *,
    hub: float = HUB,
) -> str:
    """The disc of one post.

    ``tracks`` holds (duration in seconds, chapter starts in seconds) for every
    audio of the post and is empty for a written one. ``hub`` is the radius left
    free in the middle, larger when a picture goes there.
    """
    audios = [(float(duration), chapters) for duration, chapters in tracks if duration and duration > 0]
    if not audios:
        rings = _date_rings(published, seed)
        radii = _radii(len(rings), R, hub)
        return _svg("text", *_rings(rings, radii), _circle("w", hub))
    counts = _ring_counts([duration for duration, _ in audios])
    # Several audios share the disc from outside to inside, parted by a ring of paper.
    edges = _radii(sum(counts), R, hub)
    parts: list[str] = []
    tracks_edges: list[list[float]] = []
    first = 0
    for index, ((duration, chapters), count) in enumerate(zip(audios, counts, strict=True)):
        radii = edges[first : first + count + 1]
        if index:
            parts.append(_circle("w", radii[0]))
            radii = [radii[0] - 6, *radii[1:]]
        parts += _rings(_audio_rings(duration, chapters, count, f"{seed}/{index}"), radii)
        tracks_edges.append(radii)
        first += count
    return _svg("audio", *parts, _circle("w", hub), edges=tracks_edges)


def _audio_part(tracks: Iterable[Track], index: int) -> tuple[float, Sequence[float], int]:
    audios = [(float(duration), chapters) for duration, chapters in tracks if duration and duration > 0]
    return *audios[index], _ring_counts([duration for duration, _ in audios])[index]


def _chapter_classes(duration: float, starts: Sequence[float], count: int, seed: object) -> list[str]:
    """The hue of every chapter in the shade that most of it has on the disc."""
    lap = duration / count
    classes = []
    for start, end, hue in zip(
        starts, [*starts[1:], duration], _chapter_paint(duration, starts, count, seed), strict=True
    ):
        shares = [min(end, (ring + 1) * lap) - max(start, ring * lap) for ring in range(count)]
        classes.append(_shade(hue, shares.index(max(shares))))
    return classes


def chapter_hues(seed: object, tracks: Iterable[Track], index: int = 0) -> list[str]:
    """The class of every chapter of one audio, in the order given; empty strings without chapters."""
    duration, chapters, count = _audio_part(tracks, index)
    starts = _chapter_starts(duration, chapters)
    if len(starts) < 2:
        return ["" for _ in chapters]
    hues = _chapter_classes(duration, starts, count, f"{seed}/{index}")
    return [hues[max(0, bisect_right(starts, start) - 1)] for start in chapters]


def strip(seed: object, tracks: Iterable[Track], index: int = 0) -> str:
    """One audio of a post unrolled from left to right, in the colours of its disc."""
    duration, chapters, count = _audio_part(tracks, index)
    starts = _chapter_starts(duration, chapters)
    if len(starts) < 2:
        starts = [ring * duration / count for ring in range(count)]
        hues = [ring[0][1] for ring in _audio_rings(duration, (), count, f"{seed}/{index}")]
    else:
        hues = _chapter_classes(duration, starts, count, f"{seed}/{index}")
    # Every piece reaches to the end and the next one covers it, so no seam shows.
    parts = "".join(
        f'<path class="{hue}" d="M{_number(start / duration * 1000)} 0H1000V1H{_number(start / duration * 1000)}"/>'
        for start, hue in zip(starts, hues, strict=True)
    )
    return f'<svg class="cr-strip" viewBox="0 0 1000 1" preserveAspectRatio="none" aria-hidden="true">{parts}</svg>'


def disc(
    kind: str,
    published: datetime,
    duration: float | None = None,
    chapters: Sequence[float] = (),
    seed: object = "",
    *,
    hub: float = HUB,
) -> str:
    """``post_disc`` for a post with at most one audio; ``kind`` is "audio" or "text"."""
    return post_disc(published, seed, [(duration, chapters)] if kind == "audio" else (), hub=hub)


def site_disc(
    months: Iterable[tuple[int, int, int]],
    today: datetime,
    seed: object = "",
    *,
    hub: float = HUB,
    max_rings: int = 7,
) -> str:
    """The years of a blog as rings. ``months`` holds (year, month, number of posts)."""
    filled = sorted({(year, month) for year, month, count in months if count > 0})
    last = today.year
    first = max(min((year for year, _ in filled), default=last), last - max_rings + 1)
    filled = [(year, month) for year, month in filled if year >= first]
    if len(filled) < 5:
        # A young blog has no history to show yet.
        return _svg("site", *_rings(_name_rings(seed, 4), _radii(4, R, hub)), _circle("w", hub))
    if len(filled) > 44:
        # A busy blog: every quarter instead of every month, or the disc turns into confetti.
        filled = sorted({(year, (month - 1) // 3 * 3 + 1) for year, month in filled})
    count = max(MIN_RINGS, last - first + 1)

    def spot(year: int, month: int) -> int:
        return (year - first) * 12 + month - 1

    starts = [spot(year, month) for year, month in filled]
    until = spot(today.year, today.month) + 1
    ends = [*starts[1:], until] if starts else []
    touching = [
        {
            other
            for other in range(area)
            if other == area - 1
            or any(min(ends[area], ends[other] + s) > max(starts[area], starts[other] + s) for s in (-12, 12))
        }
        for area in range(len(starts))
    ]
    hues = _paint(touching, seed)
    rings: list[list[Piece]] = []
    for ring in range(count):
        zero = (last - first - ring) * 12
        pieces: list[Piece] = [(0.0, "n")]
        for start, end, hue in zip(starts, ends, hues, strict=True):
            begin, stop = max(start, zero), min(end, zero + 12)
            if begin < stop:
                pieces = [piece for piece in pieces if piece[0] < (begin - zero) / 12]
                pieces.append(((begin - zero) / 12, _shade(hue, ring)))
                if stop < zero + 12:
                    pieces.append(((stop - zero) / 12, "n"))
        rings.append(pieces)
    radii = _radii(count, R, hub)
    return _svg("site", *_rings(rings, radii), _circle("w", hub))


def name_disc(name: str) -> str:
    """Three rings for a person without a portrait."""
    return _svg("name", *_rings(_name_rings(name, 3), (R, 138, 72)))
