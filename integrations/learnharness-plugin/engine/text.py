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
    return re.sub(r"\s+", " ", text).strip()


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

    def __init__(self, lines, size, color, weight, align, at, cut=False):
        super().__init__()
        self.text, self.size, self.cut = " ".join(lines), size, cut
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


def _split(word, size, weight, width):
    """A word wider than its place, in pieces that end with a hyphen."""
    parts = []
    while _width(word, size, weight) > width:
        n = len(word) - 1
        while n > 1 and _width(word[:n] + "-", size, weight) > width:
            n -= 1
        if n < 3 or len(word) - n < 2:
            break
        parts.append(word[:n] + "-")
        word = word[n:]
    return [*parts, word]


def fit_text(text, size, width, lines, smallest, weight="Regular"):
    """(lines, size) such that the text fits: wrap first, then shrink, then cut with an ellipsis."""
    words = clean(text).split(" ")
    if words == [""]:
        return [], size
    if not width:
        return [" ".join(words)], size
    smallest = min(smallest, size)
    if lines > 1:  # a slightly smaller single line reads better than two
        whole = _width(" ".join(words), size, weight)
        if width < whole <= min(width / 0.84, width * size / smallest):
            return [" ".join(words)], size * width / whole * 0.999
    s = size
    while True:
        got = _wrap(words, s, weight, width)
        if len(got) <= lines and all(_width(t, s, weight) <= width + 1e-9 for t in got):
            break
        if s <= smallest:
            got = _wrap([part for w in words for part in _split(w, s, weight, width)], s, weight, width)
            got = [_cut(t, s, weight, width) for t in got]
            if len(got) > lines:
                got = got[:lines]
                last = got[-1].rstrip("…")
                while last and _width(last + "…", s, weight) > width:
                    last = last[:-1]
                got[-1] = last.rstrip(" ,.;:") + "…"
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


def label(text, size=0.34, color="#E8ECF2", at=(0, 0), width=None, lines=1, align="center",
          weight="Regular", smallest=0.3) -> Label:
    """Text that stays inside `width`: wrapped to at most `lines`, shrunk down to `smallest`, then cut.

    `at` is the middle of the block (align="center"), or the middle of its left or right edge.
    Sizes are in scene units of the wide view, 14.2 by 8; the compact view makes them 15% larger, and in
    no view do they go under what can be read there (TYPE).
    """
    got, s = fit_text(text, sized(size), width, int(lines), sized(smallest), weight)
    return Label(got, s, color, weight, align, (float(at[0]), float(at[1])),
                 "".join(got).count("…") > clean(text).count("…"))


def reading(name, value, size=0.34, color="#E8ECF2", at=(0, 0), width=None, align="center", join=": ", smallest=0.3):
    """"name: value" where a long name is cut and the value never is."""
    name, value = clean(name), clean(value)
    whole, least = f"{name}{join}{value}" if name else value, sized(smallest)
    short = whole
    if width and _width(whole, least) > width:
        tail = join + value
        short = _cut(name, least, "Regular", width - _width(tail, least)) + tail
    mob = label(short, size, color, at, width, 1, align, "Regular", smallest)
    mob.cut |= short != whole
    return mob
