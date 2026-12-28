"""How wide a headline runs in Imbue Black, so that long words get a smaller size.

Standard library only. The table holds the glyph widths of the font in hundredths of
an em; it was read from fonts/imbue-black-latin.woff2.
"""

import re
from math import ceil

WIDTHS = {
    8: "|¦",
    14: "[]",
    16: "'",
    18: "!(),.¡",
    20: "{}",
    22: "·",
    24: ":;iªºìíîï’",
    26: '"l´',
    28: "/I`jt\xad°¸¹ÌÍÎÏ",
    30: "$1\\§",
    32: "fsv£¬",
    34: "?ALSz~¢«¿ÀÁÂÃÄÅ×",
    36: "-7CFVcy²³»Ççýÿ",
    38: "*4<>EJZrx¨ÈÉÊË÷",
    40: "+23=NTU^eo±ÑÙÚÛÜèéêëðòóôõöø„“”",
    42: "5GXY¥Ý",
    44: "689BDOPQabdgpq¤¯¶ÒÓÔÕÖØàáâãäå",
    46: "@Khknu®µÐùúûü",
    48: "0HRÞñþ",
    50: "_ß",
    54: "%M–",
    56: "&wÆ",
    57: "©Œ",
    60: "#Wæ…œ",
    62: "—",
    66: "m",
    72: "¼",
    74: "½",
    80: "¾",
}
WIDTH = {letter: width / 100 for width, letters in WIDTHS.items() for letter in letters}


def longest_word(text: str) -> float:
    """Width of the widest unbreakable piece of a headline in em."""
    words = re.split(r"\s+|(?<=-)", text.strip()) or [""]
    return max(sum(WIDTH.get(letter, 0.5) for letter in word) for word in words)


def name_step(text: str) -> int:
    """The widest word of a site name in quarters of an em, for ``cr-em-<step>``.

    The style sheet divides the available line by step / 4, so the widest word just fits.
    Names that would need more than three or four lines count as if their words were wider.
    """
    total = sum(WIDTH.get(letter, 0.19) for letter in text)
    step = max(8, ceil(longest_word(text) * 4 + 0.05), ceil(total * 4 / 3))
    return min(40, step + step % 2 if step > 20 else step)


def name_classes(text: str) -> str:
    """The classes of a site name.

    ``cr-em-<step>`` is its size, ``cr-over`` says it is tall enough to run over the
    disc, ``cr-deep`` that letters of the last line reach below it.
    """
    step = name_step(text)
    lines = [""]
    for word in text.split():
        longer = f"{lines[-1]} {word}".strip()
        if lines[-1] and sum(WIDTH.get(letter, 0.19) for letter in longer) > step / 4:
            lines.append(word)
        else:
            lines[-1] = longer
    classes = [f"cr-em-{step}"]
    # Height of the block in ems over the length of the line in ems.
    if len(lines) * 0.86 / (step / 4) > 0.55:
        classes.append("cr-over")
    if re.search("[gjpqyQJçÇ,;()]", lines[-1]):
        classes.append("cr-deep")
    return " ".join(classes)
