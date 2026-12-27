"""What several boxes share. No box lives here."""

import numpy as np

from box import *

GHOST = "#9AA5B4"         # the other side of a comparison: there from the first frame, faint, and still


def ease(s):
    s = min(max(s, 0.0), 1.0)
    return s * s * (3 - 2 * s)


def other_side(box):
    """The parameters to draw as a ghost, or None."""
    return box.versus.p if box.versus and not box.versus.halves else None


def same_scale(box, p):
    """All parameter sets the axes must fit: the box's own, and the other side of a comparison."""
    return [p, box.versus.p] if box.versus else [p]


def names_row(box, area, color):
    """(what says which curve is which, the area that is left). Nothing when nothing is compared."""
    if other_side(box) is None:
        return [], area
    row, rest = area.cut("top", sized(0.32) * 1.35, 0.08)
    return [legend([(box.versus.name, color), (box.versus.other, GHOST)], row, 0.32)], rest


def ghost_curve(plot, xs, ys):
    return plot.curve(xs, ys, GHOST, 3.5, 0.65)


def settled_from(t, distance, near):
    """The time from which `distance` stays within `near` for good, or None."""
    outside = np.nonzero(np.abs(distance) > near)[0]
    if not len(outside):
        return float(t[0])
    return None if outside[-1] >= len(t) - 1 else float(t[outside[-1] + 1])
