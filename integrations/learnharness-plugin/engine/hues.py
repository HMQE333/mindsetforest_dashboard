"""What names say about colors. A part called "red" that is drawn in blue teaches the opposite of its name, so a box asks here first."""

import colorsys
import re

# (words, verbs, color). Whole words only: "białko" and "szarpie" name no color.
COLORS = [(re.compile(rf"\b(?:{words_})\b", re.I), re.compile(rf"\b(?:{verbs})\b", re.I), hex_) for words_, verbs, hex_ in (
    (r"zielon\w*|zieleń|green", r"(?:z|za|po)?ziele(?:ni|nie)\w*", "#4CA64C"),
    (r"czerwon\w*|czerwień|red", r"(?:s|za|po)?czerwien\w*|reddens", "#D94A44"),
    (r"niebiesk\w*|blue", r"(?:z|po)?niebieszcz\w*", "#4A8FE0"),
    (r"żółt\w*|yellow", r"(?:z|po|za)?żółk\w*|yellows", "#F0CB3C"),
    (r"pomarańczow\w*|orange", r"(?:s)?pomarańczowi\w*", "#EE8A32"),
    (r"fiolet\w*|purple|violet", r"(?:s|z)?fiolet?owi\w*", "#9660C8"),
    (r"różow\w*|pink", r"(?:z|po|za)?różowi\w*", "#EE8FB4"),
    (r"brązow\w*|brown", r"(?:z|po|za)?brązowi\w*|(?:z)?brunatni\w*|browns", "#8C5E3A"),
    (r"czarn(?:y|a|e|ego|ej|ą|ym|ych|o)|czerń|black", r"(?:s|po|za)?czerni\w*|blackens", "#0B0B0D"),
    (r"biał(?:y|a|e|ego|ej|ą|ym|ych)|biel|biało|white", r"(?:z|po)?biel(?:e|a)\w*|whitens", "#F6F6F2"),
    (r"szar(?:y|a|e|ego|ej|ą|ym|ych|ość|o)|grey|gray", r"(?:po|z)?szarz\w*", "#8E9299"))]
# Colors that only names of parts have: a stage that "turns navy" is left to the words.
_MORE = [(re.compile(rf"\b(?:{words_})\b", re.I), hex_) for words_, hex_ in (
    (r"turkus\w*|cyjan\w*|cyan|turquoise", "#27B8C4"), (r"magenta|purpur\w*|amarant\w*", "#C93A9A"), (r"granatow\w*|navy", "#2B4590"), (r"bordow\w*|maroon", "#7E2234"), (r"beżow\w*|beige", "#D8C29D"))]
_DARK = re.compile(r"\b(?:brak(?:uje)? światła|bez światła|ciemność|ciemności|mrok\w*|no light|without light|lack of light|darkness)\b", re.I)
_DENIED = re.compile(r"\b(?:nie|bez|brak\w*|oprócz|no|not|non|without|except)\b", re.I)
_GONE = re.compile(r"\bubył[oa]?\b|\bubyt(?:ek|ki)\b|^brak$|\bbrakuj\w+|^(?:już )?nie ma\b|\bzniknęł?\w*|\bzniknięt\w*|^pust(?:e|y|a|o)(?: miejsc\w*| pol[ea])?$|\bgone\b|^missing\b|\bvanished\b|^empty(?: seats?| space)?$|^(?:nothing|nic)$", re.I)
# Words that may stand beside a color without giving the thing another one: "red light", "farba czerwona".
_BESIDE = re.compile(r"\b(?:światł\w*|kolor\w*|barw\w*|farb\w*|lamp\w*|promie\w*|jasn\w*|ciemn\w*|część|części|light|lights?|colou?rs?|paint\w*|lamps?|rays?|bright|dark|pale|deep|part|the|a)\b|[^\w]+", re.I)

DARKNESS = "#0B0B0D"


def name_color(name: str) -> "str | None":
    """The color that a name gives its thing; None when it names none, or says that it is not there. Of several it is a grey, which stands for none of them."""
    if _DARK.search(name):
        return DARKNESS
    found = colors_in(name)
    return None if not found or _DENIED.search(name) else found[0] if len(found) == 1 else MANY


MANY = "#8E9299"          # "red and yellow" is neither


def colors_in(name: str) -> list:
    """Every color that is spoken of, said or denied."""
    return [hex_ for noun, *_, hex_ in [*COLORS, *_MORE] if noun.search(name)]


def only_color(name: str) -> bool:
    """Whether a name is nothing but a color: "red", "czerwone światło", and not "green tea"."""
    if name_color(name) in (None, MANY):
        return False
    rest = _DARK.sub("", name)
    for noun, *_ in [*COLORS, *_MORE]:
        rest = noun.sub("", rest)
    return not _BESIDE.sub("", rest)


def is_gone(name: str) -> bool:
    """Whether a name says that there is nothing: what sank away, a missing piece, an empty seat."""
    return bool(_GONE.search(name.strip())) and not _DARK.search(name)


_HUES = ((15, "red"), (42, "orange"), (68, "yellow"), (165, "green"), (190, "teal"), (250, "blue"), (290, "purple"), (345, "pink"), (361, "red"))


def color_word(rgb) -> str:
    """What a color is called when somebody speaks of it."""
    h, s, v = colorsys.rgb_to_hsv(*(float(c) for c in rgb))
    if v < 0.2:
        return "black"
    if s < (0.28 if v > 0.4 else 0.4):
        return "white" if v > 0.85 else "grey"
    word = next(name for end, name in _HUES if 360 * h < end)
    return "brown" if word == "orange" and v < 0.62 else word
