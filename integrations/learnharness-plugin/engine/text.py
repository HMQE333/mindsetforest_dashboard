"""Text as vector shapes, from fonts we ship.

manimgl's own Text goes through Pango: a system font (different on every computer, so labels that
fit here would overlap there), one SVG file per string, and a library without Linux wheels. Here
glyph outlines come straight from the bundled Inter (Latin with Polish, Greek, Cyrillic), then from
matplotlib's DejaVu Sans, then from any installed font that has the character.
"""

from __future__ import annotations

import os
import re
import unicodedata
from functools import lru_cache

import numpy as np
from fontTools.pens.basePen import BasePen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.ttLib import TTCollection, TTFont

import headless  # noqa: F401  (must import manimlib first)
from manimlib.mobject.types.vectorized_mobject import VGroup, VMobject

FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts")
CAP = 0.727     # height of a capital letter, in ems
LEADING = 1.28  # distance between baselines, in ems

# How words follow the view (box.set_view): (times, never under), in scene units. 0.30 units are 11 px
# in a wide picture 520 px across, 0.33 units are 11 px in a compact one of 326 px.
TYPE = {"wide": (1.0, 0.30), "compact": (1.15, 0.33)}
_times, _floor = TYPE["wide"]


def set_type(view: str) -> None:
    global _times, _floor
    _times, _floor = TYPE[view]


def sized(size: float) -> float:
    """The size that words asked for in `size` really get in the current view."""
    return max(float(size) * _times, _floor)


# How numbers are written. A Polish picture has a decimal comma and a thin space between thousands. The learner's own words
# ("f/2.8", "ver 1.2") stay as they are: `_own` holds the numbers that stand in them.
THIN = "\u202f"
_language, _own = "en", frozenset()
_DECIMAL = re.compile(r"(?<![\w.,/])(\d+)\.(\d+)(?![.,]?\d)")


def set_language(name: str, words=()) -> None:
    global _language, _own
    _language = name
    _own = frozenset(m.group() for text in words for m in re.finditer(r"\d+\.\d+", str(text)))


def language() -> str:
    return _language


def local_numbers(text: str) -> str:
    """The numbers of a picture as its language writes them, whichever way a box made them."""
    if _language != "pl":
        return text
    return _DECIMAL.sub(lambda m: m.group() if m.group() in _own else f"{m.group(1)},{m.group(2)}", text)


class _Outline(BasePen):
    """Collects a glyph as closed quadratic contours."""

    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.contours = []

    def _moveTo(self, p):
        self.contours.append([p])

    def _lineTo(self, p):
        q = self.contours[-1][-1]
        if p != q:
            self.contours[-1] += [((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), p]

    def _qCurveToOne(self, h, p):
        q = self.contours[-1][-1]
        if h == q:  # manimgl reads "handle on the anchor" as the end of a path
            h = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        self.contours[-1] += [h, p]

    def _closePath(self):
        self._lineTo(self.contours[-1][0])


class _Face:
    def __init__(self, path, number=-1):
        self.font = TTFont(path, fontNumber=number, lazy=True)
        self.glyphs = self.font.getGlyphSet()
        self.cmap = self.font.getBestCmap() or {}
        self.em = self.font["head"].unitsPerEm

    def glyph(self, char):
        name = self.cmap.get(ord(char))
        if name is None:
            return None
        pen = _Outline(self.glyphs)
        self.glyphs[name].draw(Cu2QuPen(pen, max_err=self.em / 1000, all_quadratic=True))
        contours = [np.array(c, dtype=float) / self.em for c in pen.contours if len(c) >= 3]
        return contours, self.glyphs[name].width / self.em


@lru_cache(maxsize=None)
def _face(name: str) -> _Face:
    if name == "DejaVu":
        import matplotlib
        path = os.path.join(matplotlib.get_data_path(), "fonts", "ttf", "DejaVuSans.ttf")
    else:
        path = os.path.join(FONTS, f"Inter-{name}.otf")
    return _Face(path)


@lru_cache(maxsize=256)
def _system_glyph(char: str):
    """Last resort (Chinese, Arabic...): the first installed font that knows the character."""
    from matplotlib import font_manager
    seen = set()
    for entry in font_manager.fontManager.ttflist:
        if entry.fname in seen or len(seen) > 400 or "LastResort" in entry.fname:
            continue
        seen.add(entry.fname)
        try:
            if entry.fname.lower().endswith((".ttc", ".otc")):
                TTCollection(entry.fname, lazy=True).close()
                face = _Face(entry.fname, 0)
            else:
                face = _Face(entry.fname)
            found = face.glyph(char)
        except Exception:  # a broken font on somebody's computer is not our problem
            continue
        if found and found[0]:
            return found
    return None


@lru_cache(maxsize=4096)
def _glyph(char: str, weight: str):
    if char == THIN:
        return [], 0.16
    if char.isspace():
        return [], 0.28
    for name in (weight, "Regular", "DejaVu"):
        found = _face(name).glyph(char)
        if found:
            return found
    if ord(char) < 0x2E80 and unicodedata.category(char)[0] in "MC":
        return [], 0.0
    return _system_glyph(char) or ([], 0.0)


def clean(text) -> str:
    """One line of printable text."""
    text = unicodedata.normalize("NFC", str(text))
    text = "".join(c if unicodedata.category(c)[0] != "C" else " " for c in text)
    return re.sub(rf"[^\S{THIN}]+", " ", text).strip()      # the thin space holds a number together, also at the end of a line


def text_width(text: str, size: float, weight: str = "Regular") -> float:
    """How wide `label(text, size)` comes out in the current view when it has all the room it wants."""
    return _width(text, sized(size), weight)


def _width(text: str, size: float, weight: str = "Regular") -> float:
    return size * sum(_glyph(c, weight)[1] for c in text)


def outline_points(contours) -> tuple[np.ndarray, np.ndarray]:
    """Contours joined into one manimgl path, with the index of each anchor's contour start."""
    points, starts, at = [], [], 0
    for contour in contours:
        if points:
            # A handle on top of the last anchor ends the previous contour.
            points.append(points[-1][-1:])
            starts += [at]
            at += 1
        points.append(contour)
        starts += [at] * len(contour)
        at += len(contour)
    if not points:
        return np.zeros((0, 3)), np.zeros(0, dtype=int)
    flat = np.concatenate(points)
    return np.hstack([flat, np.zeros((len(flat), 1))]), np.array(starts[0::2], dtype=int)


class Glyphs(VMobject):
    """Filled outlines drawn as one shape.

    manimgl fills a path with triangles that fan out from its first point; for a whole line of text
    they would sweep over all of it. Here every contour fans out from its own first point.
    """

    def __init__(self, points, starts, color, **kwargs):
        super().__init__(fill_color=color, fill_opacity=1, stroke_width=0, stroke_opacity=0, **kwargs)
        if len(points):
            self.set_points(points)
        self.contour_starts = starts

    def get_shader_data(self):
        data = self.data
        anchors = data["point"][0::2]
        if len(anchors) != len(self.contour_starts):  # something morphed the shape
            return super().get_shader_data()
        data["base_normal"][0::2] = data["point"][self.contour_starts]
        data["base_normal"][1::2] = (0, 0, 1)
        return data[self.get_outer_vert_indices()]

    def get_joint_angles(self, refresh=False):
        return self.data["joint_angle"][:, 0]  # no stroke, no joints


@lru_cache(maxsize=2048)
def _line_points(text: str, weight: str):
    x, contours = 0.0, []
    for char in text:
        shapes, advance = _glyph(char, weight)
        contours += [c + (x, 0) for c in shapes]
        x += advance
    return (*outline_points(contours), x)


class Label(VGroup):
    """Lines of text. `text` keeps the words, so that tests can say which label is wrong; `cut` is True
    when some of them did not fit."""

    def __init__(self, lines, size, color, weight, align, at, cut=False, asked=None):
        super().__init__()
        self.text, self.size, self.cut, self.tint = " ".join(lines), size, cut, color
        self.asked = self.text if asked is None else asked      # the whole words, before anything was cut
        widths = [_width(t, size, weight) for t in lines]
        widest = max(widths, default=0)
        x0 = {"left": 0.0, "center": -widest / 2, "right": -widest}[align]
        top = (len(lines) - 1) * LEADING / 2 - CAP / 2
        for i, line in enumerate(lines):
            points, starts, _ = _line_points(line, weight)
            if not len(points):
                continue
            dx = {"left": 0.0, "center": (widest - widths[i]) / 2, "right": widest - widths[i]}[align]
            offset = np.array([at[0] + x0 + dx, at[1] + (top - i * LEADING) * size, 0])
            self.add(Glyphs(points * size + offset, starts, color))
        self.born = self.reach()
        self.room = None        # (weight, width) of the place it was given

    def rows_needed(self) -> int:
        """On how many lines, up to four, all the words of a label that was cut would stand; 0 when it is not cut, or not even so."""
        if not self.cut or not self.room or not self.room[1]:
            return 0
        weight, width = self.room
        return next((n for n in (2, 3, 4) if "…" not in "".join(fit_text(self.asked, self.size, width, n, self.size, weight)[0])), 0)

    def reach(self) -> float:
        """The diagonal of the drawn words. It tells how much a label was scaled after it was made."""
        parts = [m.data["point"][:, :2] for m in self.get_family() if len(m.data)]
        return float(np.hypot(*np.ptp(np.concatenate(parts), axis=0))) if parts else 0.0

    def seen_size(self) -> float:
        return self.size * (self.reach() / self.born if self.born else 1.0)


def _wrap(words, size, weight, width):
    lines, line, used = [], [], 0.0
    space = _width(" ", size, weight)
    for word in words:
        w = _width(word, size, weight)
        if line and used + space + w > width:
            lines.append(" ".join(line))
            line, used = [], 0.0
        used += w + (space if line else 0)
        line.append(word)
    if line:
        lines.append(" ".join(line))
    return lines


def _cut(text, size, weight, width):
    if _width(text, size, weight) <= width:
        return text
    while text and _width(text + "…", size, weight) > width:
        text = text[:-1]
    return text.rstrip(" ,.;:") + "…" if text else ""


_VOWELS = frozenset("aąeęioóuyAĄEĘIOÓUYéäöüàèô")
_PAIRS = ("sz", "cz", "rz", "dz", "dż", "dź", "ch", "th", "sh", "ph", "ck", "qu")


def syllable_ends(word) -> list[int]:
    """Where a word may be hyphenated: after a vowel, or inside a group of consonants, never through a pair that is
    one sound and never without a vowel on both sides. Meant for Polish, harmless in English."""
    low, out = word.lower(), []
    for k in range(2, len(word) - 1):
        if not (word[k - 1].isalpha() and word[k].isalpha()):
            continue
        # An i between a consonant and a vowel only softens the consonant: "nie" is one syllable.
        soft = low[k - 1] == "i" and low[k] in _VOWELS
        if low[k] in _VOWELS or soft or low[k - 1:k + 1] in _PAIRS:
            continue
        rest = low[k:]
        first = next((j for j, c in enumerate(rest) if c in _VOWELS), None)
        if first is None or not any(c in _VOWELS for c in low[:k]):
            continue
        onset = rest[:first]
        if low[k - 1] in _VOWELS and (len(onset) == 1 or onset in _PAIRS or len(onset) > 2 and onset[:2] in _PAIRS) \
                or low[k - 1] not in _VOWELS and (len(onset) == 1 or onset in _PAIRS):
            out.append(k)
    return out


def _split(word, size, weight, width):
    """A word wider than its place, in pieces that end with a hyphen, between syllables where there is such a place."""
    parts = []
    while _width(word, size, weight) > width:
        room = next((n for n in range(len(word) - 1, 0, -1) if _width(word[:n] + "-", size, weight) <= width), 0)
        ends = [k for k in syllable_ends(word) if k <= room]
        n = max(ends, default=min(room, len(word) - 2))
        if ends and _width(word[n:], size, weight) <= width:       # two pieces do: near the middle, not two letters alone
            n = min((k for k in ends if _width(word[k:], size, weight) <= width), key=lambda k: abs(2 * k - len(word)))
        if n < 2 or len(word) - n < 2:
            break
        parts.append(word[:n] + "-")
        word = word[n:]
    return [*parts, word]


def _wrap_tight(words, size, weight, width):
    """Lines filled to the end, words broken between syllables where the line ends: the last way before words are lost."""
    lines, line, left = [], "", list(words)
    while left:
        word, start = left.pop(0), line + " " if line else ""
        if _width(start + word, size, weight) <= width:
            line = start + word
            continue
        ends = [k for k in syllable_ends(word) if _width(start + word[:k] + "-", size, weight) <= width]
        if ends:
            line, left = start + word[:ends[-1]] + "-", [word[ends[-1]:], *left]
        elif line:
            left.insert(0, word)
        else:
            return None
        lines.append(line)
        line = ""
    return [*lines, line] if line else lines


def _rows(height, size) -> int:
    """How many lines of this size stand in a place so high."""
    return max(1, int((height + (LEADING - 1) * size) / (LEADING * size) + 1e-6))


def fit_text(text, size, width, lines, smallest, weight="Regular", height=None):
    """(lines, size) such that the text fits: wrap first, then shrink, then cut with an ellipsis. With `height` as many
    lines as stand there, more of them the smaller they get. A list of words is never broken inside a word."""
    words = [w for w in text if w] if isinstance(text, list) else clean(text).split(" ")
    if not words or words == [""]:
        return [], size
    if not width:
        return [" ".join(words)], size
    smallest = min(smallest, size)
    most = (lambda s: _rows(height, s)) if height else (lambda s: lines)
    if most(size) > 1:  # a slightly smaller single line reads better than two
        whole = _width(" ".join(words), size, weight)
        if width < whole <= min(width / 0.84, width * size / smallest):
            return [" ".join(words)], size * width / whole * 0.999
    s = size
    while True:
        got = _wrap(words, s, weight, width)
        if len(got) <= most(s) and all(_width(t, s, weight) <= width + 1e-9 for t in got):
            break
        if s <= smallest:
            words = [part for w in words for part in _split(w, s, weight, width)]
            got, room = _wrap(words, s, weight, width), most(s)
            if len(got) <= room and all(_width(t, s, weight) <= width + 1e-9 for t in got):
                break
            tight = None if isinstance(text, list) else _wrap_tight(clean(text).split(" "), s, weight, width)
            if tight and len(tight) <= room:
                return tight, s
            got = [_cut(t, s, weight, width) for t in got]
            if len(got) > room:
                got = got[:room]
                last = got[-1].rstrip("…")
                while last and _width(last + "…", s, weight) > width:
                    last = last[:-1]
                got[-1] = last.rstrip(" ,.;:-") + "…"
            return got, s
        s = max(smallest, s * 0.94)
    if len(got) > 1:  # even out the lines instead of leaving one word on the last
        lo, hi = 0.0, width
        for _ in range(8):
            mid = (lo + hi) / 2
            trial = _wrap(words, s, weight, mid)
            if len(trial) == len(got) and all(_width(t, s, weight) <= mid for t in trial):
                hi, got = mid, trial
            else:
                lo = mid
    return got, s


def INK_OF(color):
    """Set by box.py: the color in which words are written that a box wants in this one."""
    return color


def label(text, size=0.34, color="#E8ECF2", at=(0, 0), width=None, lines=1, align="center",
          weight="Regular", smallest=0.28, height=None) -> Label:
    """Text that stays inside `width`: wrapped to at most `lines`, shrunk down to `smallest`, then cut.
    With `height` instead of `lines` it takes as many lines as stand in a place so high.

    `at` is the middle of the block (align="center"), or the middle of its left or right edge.
    Sizes are in scene units of the wide view, 14.2 by 8; the compact view makes them 15% larger, and in
    no view do they go under what can be read there (TYPE).
    """
    text = [local_numbers(t) for t in text] if isinstance(text, list) else local_numbers(str(text))
    got, s = fit_text(text, sized(size), width, int(lines), sized(smallest), weight, height)
    asked = clean(" ".join(text) if isinstance(text, list) else text)
    mob = Label(got, s, INK_OF(color), weight, align, (float(at[0]), float(at[1])), "".join(got).count("…") > asked.count("…"), asked)
    mob.room = weight, width
    return mob


def reading(name, value, size=0.34, color="#E8ECF2", at=(0, 0), width=None, align="center", join=": ", smallest=0.28, height=None):
    """"name: value" where the value is never cut or broken. A long name is cut, or with `height` it takes more lines."""
    name, value = local_numbers(clean(name)), local_numbers(clean(value))
    whole, least = f"{name}{join}{value}" if name else value, sized(smallest)
    if height and name:
        words = f"{name}{join}".split()
        mob = label([*words, value], size, color, at, width, 1, align, "Regular", smallest, height)
        if not mob.cut:
            return mob
    short = whole
    if width and _width(whole, least) > width:
        tail = join + value
        short = _cut(name, least, "Regular", width - _width(tail, least)) + tail
    mob = label(short, size, color, at, width, 1, align, "Regular", smallest)
    mob.cut |= short != whole
    mob.asked = whole
    return mob
