"""What several boxes share. No box lives here."""

import re

import numpy as np

from box import *


def ease(s):
    s = min(max(s, 0.0), 1.0)
    return s * s * (3 - 2 * s)


def other_side(box):
    """The parameters to draw as a ghost, or None."""
    return box.versus.p if box.versus and not box.versus.halves else None


def same_scale(box, p):
    """All parameter sets the axes must fit: the box's own, and the other side of a comparison."""
    return [p, box.versus.p] if box.versus else [p]


def colors_of(box, p, *keys, palette=None):
    """`named_colors` for the names in these parameters (a list, or one text each), the same in both halves of a comparison."""
    names = lambda q: [n for k in keys for n in (q[k] if isinstance(q[k], list) else [q[k]])]        # noqa: E731
    return named_colors(names(p), names(box.versus.p) if box.versus and box.versus.halves else (), palette)


def ghost_curve(plot, xs, ys):
    """The other side's curve: as strong as the box's own, in a color nothing else has. Where the box's own curve lies
    on it, that one is dashed from now on."""
    ghost = plot.curve(xs, ys, GHOST, 5)
    plot.beneath.append((np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)))
    return ghost


def on_axis(plot_label, value) -> list:
    """What a place on the axis means, the longest way first: "temperature: 9.1 °C", "9.1 °C", "9.1". An axis is named "what, unit" or "what (unit)"."""
    text = clean(plot_label)
    text = re.sub(r"\s*[:,(]\s*\d[\d\s.,]*=.*$", "", text)        # "distance: 1 = the edge" explains a number of the axis
    cut = re.match(r"(.+?)(?:,\s*([^,()]+)|\s*\(([^()]+)\))$", text)
    unit = (cut.group(2) or cut.group(3)).strip() if cut else ""
    if cut and (len(unit) > 14 or re.search(r"\d", unit.replace("CO2", "").replace("m2", "").replace("m3", ""))):
        cut, unit = None, ""        # "hour, 25 = 1:00" is an explanation
    name = clean(cut.group(1)) if cut else re.split(r",\s|\s\(", text)[0]
    short = amount(value, unit)
    named = f"{name} = {short}" if len(name) == 1 else f"{name}: {short}" if name else short
    return list(dict.fromkeys([named, short, fmt(value)]))


SKETCH = {"sketch": switch(False, "Sketch", "Szkic, bez liczb"),
          "sketch_name": words("sketch", "Word for a sketch", "Słowo: szkic", max=16, used_when={"sketch": [True]})}
# The program fills it with the numbers of the request, "39 2.5"; nobody is asked for it. A sketch writes no amounts, but these are not made up.
GIVEN = {"given": words("", "Numbers from the question, written even in a sketch", "Liczby z pytania, zapisane także w szkicu", max=120, used_when={"sketch": [True]})}


def given_near(p, value, spread):
    """The number they gave that this place of a curve stands for, or None. `spread`: how far the values of the picture reach."""
    said = [float(n) for n in re.findall(r"(?<![\w.])-?\d+(?:\.\d+)?", p.given.replace("−", "-"))]
    best = min(said, key=lambda n: abs(n - value), default=None)
    return best if best is not None and abs(best - value) <= 0.01 * spread else None


_AMOUNT = r"[-−]?\d+(?:[\s\u202f]\d{3})*(?:[.,]\d+)?(?!\d)"
_TIMES = {"tys": 1e3, "thousand": 1e3, "mln": 1e6, "million": 1e6, "mld": 1e9, "billion": 1e9}
_ONCE = re.compile(rf"(?:^|[,(;:]\s*|\s)((?:dawniej|kiedyś|niegdyś|wcześniej|przedtem|norma|normalnie|w normie|limit|pełn\w+|pojemność|maks\w*|"
                   rf"formerly|once|used to be|before|normally|norm|normal|full|capacity|max\w*)\b[^\d,;)]{{0,14}}{_AMOUNT}(?:\s*(?:tys|mln|mld|thousand|million|billion)\b\.?)?)", re.I)


def reference_words():
    """The parameter for `named_amount`."""
    return words("", "Line to compare with: 'formerly 100'", "Wielkość do porównania, rysowana linią, np. „dawniej 100”", max=24)


def named_amount(p, axis_name=""):
    """(the amount, its words) of what the picture is to be measured against: "formerly 100", "norm 5.5". From the parameter, or out of the name of
    the axis when somebody wrote it there. It is drawn as a line that the scale always reaches, in a sketch too: it was given."""
    text = clean(p.reference)
    if not text:
        found = _ONCE.search(clean(axis_name))
        if not found or re.search(r"(?<!\d)(?:1[89]|20)\d\d$", found[1]):        # "formerly 1990" is a year
            return None
        text = found[1]
    got = re.search(_AMOUNT, text)
    if not got:
        return None
    times = next((v for k, v in _TIMES.items() if text[got.end():].strip().lower().startswith(k)), 1)
    return float(re.sub(r"[\s\u202f]", "", got.group()).replace(",", ".").replace("−", "-")) * times, text


def level_line(plot, value, text, color, curves=(), taken=(), dash=True):
    """A named line across a plot at one height, its words where no curve runs. `curves`: [(xs, ys)], `taken`: frames of other words."""
    a, y = plot.area, float(plot.py(value))
    if not a.y0 - 1e-9 <= y <= a.y1 + 1e-9:
        return []
    paths = [np.stack([np.linspace(a.x0, a.x1, 120), np.full(120, y)], 1), *(CurveNames._path(plot, *one) for one in curves)]
    word = label(text, 0.32, color, width=a.w * 0.6, weight="SemiBold")
    at = CurveNames._place(a, paths, 0, word, list(taken)) if len(word.submobjects) else None
    return [dashed((a.x0, y), (a.x1, y), color, 3.5 if dash else 2.5), *(plate(word.shift(np.array([*at, 0.0]))) if at is not None else [])]


def corner_words(p, y) -> tuple:
    """For Plot(corner=...): that this is a sketch, and that the axis does not begin at zero. Where there is no room for the
    second one, the break in the axis says it alone."""
    first = sketch_word(p) if "sketch" in p else ""
    if y[0] <= 0 <= y[1]:
        return (first,)
    cut = "oś nie od zera" if language() == "pl" else "axis not from 0"
    return (f"{first}, {cut}" if first else cut, first)


def sketch_word(p) -> str:
    """For Plot(corner=...): numbers that somebody made up are not written, and the picture says that it is a sketch."""
    return p.sketch_name if p.sketch else ""


def with_unit(name, unit):
    """"water, l": the name of a scale without numbers, which says once what it measures."""
    name, unit = clean(name), clean(unit)
    if not unit or re.search(rf"(?<!\w){re.escape(unit)}(?!\w)", name):
        return name
    return f"{name}, {unit}" if name else unit


def no_unit(p, names, example) -> list:
    """For `remarks` of bars with numbers: a bar called "cheese" with a 2 beside it reads as two cheeses, whatever the 2 counts."""
    named = any(re.search(r"[^\W\d_]{3,}", n) for n in names)
    if list(names) == example or p.sketch or clean(p.unit) or clean(p.title) or not named:
        return []
    return ["unit is empty, and numbers stand at the bars: they read as so many of the things in the names. Write what is counted or measured there in unit (loaves, zł, minutes)"]


def scale_head(p, x, area, unit=None):
    """In a sketch without a Plot: what its bars measure, once, at the foot under the place where they begin."""
    unit = clean(p.unit if unit is None else unit)
    if not (p.sketch and unit):
        return []
    foot = area.cut("bottom", sized(0.32) * 1.4, 0.05)[0]
    return [label(f"{unit} →", 0.32, MUTED, at=(x, foot.cy), width=max(foot.x1 - x - text_width(clean(p.sketch_name), 0.32) - 0.3, 0.5), align="left")]


def said_a_sketch(p, area):
    """(the word, the rest of the area) for a box without a Plot: a line at the foot."""
    if not p.sketch:
        return [], area
    foot, rest = area.cut("bottom", sized(0.32) * 1.4, 0.05)
    return [label(p.sketch_name, 0.32, MUTED, at=(foot.x1, foot.cy), width=foot.w, align="right")], rest


def frame_of(mob):
    """(x0, y0, x1, y1) of something drawn."""
    (x0, y0), (x1, y1) = mob.get_corner((-1, -1, 0))[:2], mob.get_corner((1, 1, 0))[:2]
    return float(x0), float(y0), float(x1), float(y1)


def plate(word):
    """The word on a patch of the background, so that no line of the grid runs through it."""
    if not len(word.submobjects):
        return []
    x0, y0, x1, y1 = frame_of(word)
    return [card(Area(x0 - 0.07, y0 - 0.05, x1 + 0.07, y1 + 0.05), BG, BG, 0.8, 0, 0.06), word]


class CurveNames:
    """Both names of a comparison, each right at its own curve. Empty when nothing is compared.

    `curves` are (xs, ys) of the box's own side and of the other one. Every place along a curve is tried, above, below
    and beside it, and the one is taken that no curve (`also`: more of them) and no other word (`avoid`) touches."""

    def __init__(self, box, plot, own, other, color, avoid=(), also=()):
        self.still, self._own, self._from = [], [], 0.0
        if other_side(box) is None:
            return
        paths = [self._path(plot, *curve_) for curve_ in (own, other, *also)]
        taken = [frame_of(m) for m in avoid if len(m.submobjects) or m.has_points()]
        placed = [[], []]
        # The shorter curve has fewer places for its name, so it chooses first.
        for k in sorted((0, 1), key=lambda j: len(paths[j])):
            text, tint = ((box.versus.name, color), (box.versus.other, GHOST))[k]
            word = label(text, 0.32, tint, width=plot.area.w * 0.42, lines=2, weight="SemiBold")
            at = self._place(plot.area, paths, k, word, taken) if len(word.submobjects) and len(paths[k]) else None
            if at is None:
                continue
            word.shift(np.array([*at, 0.0]))
            taken.append(frame_of(word))
            placed[k] = plate(word)
            if k == 0:
                a = plot.area
                self._from = plot.x[0] + (frame_of(word)[0] + 0.3 - a.x0) / a.w * (plot.x[1] - plot.x[0])
        self._own, self.still = placed

    @staticmethod
    def _path(plot, xs, ys):
        """The curve as it is seen, a point every 0.08 units."""
        out = []
        for run in plot.runs(np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)):
            at = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(run, axis=0).T))])
            steps = np.linspace(0, at[-1], max(int(at[-1] / 0.08), 1) + 1)
            out.append(np.stack([np.interp(steps, at, run[:, k]) for k in (0, 1)], 1))
        return np.concatenate(out) if out else np.zeros((0, 2))

    @staticmethod
    def _place(area, paths, k, word, taken):
        x0, y0, x1, y1 = frame_of(word)
        half, middle = np.array([(x1 - x0) / 2, (y1 - y0) / 2]), np.array([(x0 + x1) / 2, (y0 + y1) / 2])
        own, rest = paths[k], [p for j, p in enumerate(paths) if j != k and len(p)]
        best, chosen = None, None
        for share in np.linspace(0.02, 1, 40):
            on = own[int(share * (len(own) - 1))]
            # A little farther off when the near place touches the other curve or its dots.
            for off, way in [(off, way) for off in (0.13, 0.26) for way in ((0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1), (1, 0), (-1, 0))]:
                at = on + np.array(way) * (half + off)
                low, high = np.array([area.x0, area.y0]) + half + 0.08, np.array([area.x1, area.y1]) - half - 0.02
                if (at < low).any() or (at > high).any():
                    continue
                cost = 0.25 * (1 - share) + 0.1 * abs(way[0]) + 2 * (off - 0.13)
                for path in paths:
                    cost += 3 * int((np.abs(path - at) < half + 0.11).all(1).sum()) if len(path) else 0
                for a0, b0, a1, b1 in taken:
                    if at[0] + half[0] > a0 - 0.1 and at[0] - half[0] < a1 + 0.1 and at[1] + half[1] > b0 - 0.06 and at[1] - half[1] < b1 + 0.06:
                        cost += 200
                if rest:        # nearer to its own curve than to the other one, or nobody knows whose name it is
                    near = lambda path: float(np.hypot(*np.maximum(np.abs(path - at) - half, 0).T).min())       # noqa: E731
                    cost += 4 * max(0.5 - (min(map(near, rest)) - near(own)), 0)
                if best is None or cost < best:
                    best, chosen = cost, at - middle
        return chosen

    def own(self, x=np.inf):
        """The name of the box's own side, once its curve has come that far."""
        return self._own if x >= self._from else []


def two_words(area, first, second, size=0.34, side="top", gap=0.45, smallest=0.3, ends=True):
    """Places for two texts at the edge of an area: at its two ends in one row when both fit there, else one under the other,
    each with the whole width. Returns ([where the first goes, where the second goes], the rest of the area); the
    places are the keyword arguments of label() and reading(). `ends=False` puts them in the middle of their halves."""
    widths = [text_width(clean(t), size) + 0.04 for t in (first, second)]
    one = widths[0] + widths[1] + gap <= area.w if ends else max(widths) <= (area.w - gap) / 2
    one = one or not (clean(first) and clean(second))
    rows = 1 if one else 2
    strip, rest = area.cut(side, sized(size) * 1.38 * rows, 0.06)
    if not one:
        return [dict(at=(strip.x0, r.cy) if ends else r.center, width=strip.w, align="left" if ends else "center") for r in strip.rows(2)], rest
    if ends:
        left = strip.w if not clean(second) else min(max(widths[0], strip.w - gap - widths[1]), strip.w)
        return [dict(at=(strip.x0, strip.cy), width=left, align="left"),
                dict(at=(strip.x1, strip.cy), width=strip.w if not clean(first) else strip.w - gap - widths[0], align="right")], rest
    a, b = strip.columns(2, gap)
    return [dict(at=a.center, width=a.w), dict(at=b.center, width=b.w)], rest


def settled_from(t, distance, near, shown=np.inf):
    """The time from which `distance` stays within `near` for good, or None when that is after `shown`, the end of the picture.
    Give a course that runs well past the end: a swing that is just passing the middle there has not settled."""
    outside = np.nonzero(np.abs(distance) > near)[0]
    if not len(outside):
        return float(t[0])
    if outside[-1] >= len(t) - 1 or t[outside[-1] + 1] > shown:
        return None
    return float(t[outside[-1] + 1])


def swings_of(distance):
    """How far each full swing past the middle goes, in order. The first approach is no swing, nor is one that is still under way."""
    side = np.sign(distance)
    cross = np.nonzero(side[1:] * side[:-1] < 0)[0] + 1
    return [float(np.abs(distance[a:b]).max()) for a, b in zip(cross, cross[1:])]
