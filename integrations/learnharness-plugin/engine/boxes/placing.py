"""Where the names of the things in a picture stand: beside them, above or below, each joined with its thing. No box lives here."""

import numpy as np

from box import *
from boxes.common import frame_of


def _apart(wanted, sizes, lo, hi, gap):
    """Middles as near to `wanted` as they get (given from the low end up) with pieces of these sizes not touching between lo and hi."""
    out, edge = [], lo
    for at, size in zip(wanted, sizes):
        out.append(max(at, edge + size / 2))
        edge = out[-1] + size / 2 + gap
    edge = hi
    for k in range(len(out) - 1, -1, -1):
        out[k] = min(out[k], edge - sizes[k] / 2)
        edge = out[k] - sizes[k] / 2 - gap
    return out


def beside(names, column, side="right", size=0.34, gap=0.14):
    """Names in a column that stands to the `side` of the things: (text, color, where the thing is). Each is as near to the
    height of its thing as the others let it, with a thin line to it."""
    names = [n for n in names if clean(n[0])]
    if not names:
        return []
    names.sort(key=lambda n: n[2][1])
    align, edge, off = ("left", column.x0, 0.1) if side == "right" else ("right", column.x1, -0.1)
    each = (column.h - gap * (len(names) - 1)) / len(names)
    written = [label(text, size, color, width=column.w, height=max(each, 0.4), align=align, weight="SemiBold") for text, color, _ in names]
    middles = _apart([at[1] for *_, at in names], [max(w.get_height(), 0.1) for w in written], column.y0, column.y1, gap)
    lines = []
    for word, y, (_, color, at) in zip(written, middles, names):
        word.shift(np.array([edge, y, 0.0]))
        lines += [line([at, (edge - off, y)], color, 2, 0.8), dot(at, 0.055, color)]
    return lines + written


def along(names, strip, size=0.34, gap=0.25, to=None):
    """Names in a strip above or below the things, in the order in which the things stand from left to right. Each stands over its
    thing as far as the others let it. `to`: the height at which the lines leave the strip; by itself the edge nearer to the things."""
    names = [n for n in names if clean(n[0])]
    if not names:
        return []
    names.sort(key=lambda n: n[2][0])
    most = (strip.w - gap * (len(names) - 1)) / len(names)
    free = strip.w - gap * (len(names) - 1)
    wants = [text_width(clean(t), size, "SemiBold") + 0.1 for t, *_ in names]
    widths = wants if sum(wants) <= free else [min(w, most) for w in wants]
    spare = free - sum(widths)      # what short names leave goes to the long ones
    if spare > 0:
        lacking = [max(w - got, 0) for w, got in zip(wants, widths)]
        widths = [got + (spare * miss / sum(lacking) if sum(lacking) > 1e-9 else 0) for got, miss in zip(widths, lacking)]
    written = [label(text, size, color, width=w, height=strip.h, weight="SemiBold") for (text, color, _), w in zip(names, widths)]
    middles = _apart([at[0] for *_, at in names], [max(w.get_width(), 0.1) for w in written], strip.x0, strip.x1, gap)
    under = names[0][2][1] < strip.cy
    lines = []
    for word, x, (_, color, at) in zip(written, middles, names):
        # They hang at the edge nearer to the things.
        high = word.get_height() / 2
        y = strip.y0 + high if under else strip.y1 - high
        word.shift(np.array([x, y, 0.0]))
        x0, _, x1, _ = frame_of(word)
        start = (min(max(at[0], x0), x1), (strip.y0 - 0.07 if under else strip.y1 + 0.07) if to is None else to)
        lines += [line([start, at], color, 2, 0.8), dot(at, 0.055, color)]
    return lines + written


def eye(at, r, color=INK, toward=-1):
    """An eye from the side, looking to the left (-1) or the right (1)."""
    x, y = at
    top = bend_path((x + toward * r, y), (x - toward * r, y), -0.32 * toward)
    low = bend_path((x + toward * r, y), (x - toward * r, y), 0.32 * toward)
    return [polygon([*top, *low[::-1]], BG, 1), line(top, color, 4), line(low, color, 4), dot((x + toward * 0.35 * r, y), 0.38 * r, color)]
