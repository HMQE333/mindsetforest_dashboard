"""Smooth shading of a height over the plane, and its height lines. No box lives here."""

import numpy as np

from box import *


class _Cells(VMobject):
    """Points of a grid, each with its own color, and the triangles between them. manimgl draws a curve (start, middle, end) as a
    triangle with a third corner that stands at `base_normal` and has the color of the middle: here these are given as they are."""

    def set_grid(self, points, triangles, color):
        self.set_fill(color, 1)
        self.set_stroke(width=0, opacity=0)
        self.set_points(np.concatenate([points, points[:1 + len(points) % 2]]))
        self.triangles = triangles
        rows = np.zeros((len(triangles), 3), dtype=self.data.dtype)
        a, b, c = (np.pad(points[triangles[:, k]], ((0, 0), (0, 1))) for k in range(3))
        rows["point"][:, 0], rows["point"][:, 1], rows["point"][:, 2] = b, (b + c) / 2, c
        rows["base_normal"][:, 0], rows["base_normal"][:, 1] = a, (0, 0, 1)
        rows["fill_rgba"][:] = self.data["fill_rgba"][0]
        self.rows = rows
        return self

    def set_points(self, points):
        points = np.asarray(points, dtype=float)
        return super().set_points(np.pad(points, ((0, 0), (0, 3 - points.shape[1]))))

    def set_colors(self, colors):
        self.data["fill_rgba"][:len(colors), :3] = colors
        a, b, c = (colors[self.triangles[:, k]] for k in range(3))
        self.rows["fill_rgba"][:, 0, :3], self.rows["fill_rgba"][:, 1, :3], self.rows["fill_rgba"][:, 2, :3] = b, a, c

    def get_shader_data(self):
        return self.rows.reshape(-1)

    def get_joint_angles(self, refresh=False):
        return self.data["joint_angle"][:, 0]


def _filled(corners, color):
    """Quadrilaterals (n, 4, 2) as one shape. Slivers are left out: rounded, one of them can turn round, and what is drawn
    the other way round takes away what lies there."""
    n = len(corners)
    if not n:
        return VMobject()
    k = 4 * np.arange(n)
    triangles, points = np.concatenate([np.stack([k, k + 1, k + 2], 1), np.stack([k, k + 2, k + 3], 1)]), corners.reshape(-1, 2)
    a, b, c = (points[triangles[:, j]] for j in range(3))
    big = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]) > 2e-5
    return _Cells().set_grid(points, triangles[big], color)


def above(xs, ys, z, level, color):
    """Everything of the plane where z (rows are ys) is at least `level`, with a smooth edge. Whole cells are joined along a row."""
    high = z >= level
    count = high[:-1, :-1].astype(int) + high[:-1, 1:] + high[1:, :-1] + high[1:, 1:]
    quads = []
    full = np.zeros((count.shape[0], count.shape[1] + 2), int)
    full[:, 1:-1] = count == 4
    step = np.diff(full, axis=1)
    (r, a), (_, b) = np.nonzero(step == 1), np.nonzero(step == -1)
    if len(r):
        quads.append(np.stack([np.stack([xs[a], ys[r]], 1), np.stack([xs[b], ys[r]], 1), np.stack([xs[b], ys[r + 1]], 1), np.stack([xs[a], ys[r + 1]], 1)], 1))
    r, c = np.nonzero((count > 0) & (count < 4))
    if len(r):
        at = lambda i, j: (np.stack([xs[c + j], ys[r + i]], 1), z[r + i, c + j])       # noqa: E731
        p00, p01, p11, p10 = at(0, 0), at(0, 1), at(1, 1), at(1, 0)
        for corners in ((p00, p01, p11), (p00, p11, p10)):
            points, values = np.stack([q for q, _ in corners], 1), np.stack([v for _, v in corners], 1)
            inside = values >= level
            many = inside.sum(1)
            whole = points[many == 3]
            if len(whole):
                quads.append(np.stack([whole[:, 0], whole[:, 1], whole[:, 2], whole[:, 2]], 1))
            for wanted in (1, 2):       # one corner that is alone on its side of the level
                some = many == wanted
                if not some.any():
                    continue
                q, v = points[some], values[some]
                alone = np.argmax(inside[some] if wanted == 1 else ~inside[some], axis=1)
                row = np.arange(len(q))
                o, m, n = ((q[row, (alone + k) % 3], v[row, (alone + k) % 3]) for k in range(3))
                cut = lambda s, t: s[0] + (t[0] - s[0]) * ((level - s[1]) / (t[1] - s[1]))[:, None]      # noqa: E731
                one, two = cut(o, m), cut(o, n)
                quads.append(np.stack([o[0], one, (one + two) / 2, two] if wanted == 1 else [one, m[0], n[0], two], 1))
    return _filled(np.concatenate(quads), color) if quads else VMobject()


def border(xs, ys, z, level):
    """The line of one height as short pieces [(a, b)], for `segments`."""
    out = []
    for flip in (False, True):
        i, j = np.meshgrid(np.arange(len(ys) - 1), np.arange(len(xs) - 1), indexing="ij")
        i, j = i.ravel(), j.ravel()
        tri = [(i, j), (i + 1, j + 1), (i + 1, j) if flip else (i, j + 1)]
        points = np.stack([np.stack([xs[b], ys[a]], 1) for a, b in tri], 1)
        values = np.stack([z[a, b] for a, b in tri], 1)
        inside = values >= level
        some = (inside.sum(1) % 3) > 0
        q, v, inside = points[some], values[some], inside[some]
        alone = np.where(inside.sum(1) == 1, np.argmax(inside, 1), np.argmin(inside, 1))
        row = np.arange(len(q))
        o, m, n = ((q[row, (alone + k) % 3], v[row, (alone + k) % 3]) for k in range(3))
        cut = lambda s, t: s[0] + (t[0] - s[0]) * ((level - s[1]) / (t[1] - s[1]))[:, None]      # noqa: E731
        out.append(np.stack([cut(o, m), cut(o, n)], 1))
    return np.concatenate(out)


class Sheet:
    """A height over the plane as colors that flow into one another. The points stay, only their colors change, so a moving one costs little."""

    def __init__(self, xs, ys, low, middle, high):
        n, m = len(ys), len(xs)
        i, j = (k.ravel() for k in np.meshgrid(np.arange(n - 1), np.arange(m - 1), indexing="ij"))
        a, b, c, d = i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j
        # Every other cell is cut the other way: all alike, stripes that run across the cuts look like stairs.
        turn = (i + j) % 2 == 1
        a, b, c, d = np.where(turn, b, a), np.where(turn, c, b), np.where(turn, d, c), np.where(turn, a, d)
        self.mob = _Cells().set_grid(np.stack([np.tile(xs, n), np.repeat(ys, m)], 1), np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)]), middle)
        # The colors as they are drawn on this page: what changes them for a light one does not see single points.
        self.tones = np.array([[int(shown(tone).lstrip("#")[k:k + 2], 16) / 255 for k in (0, 2, 4)] for tone in (low, middle, high)])

    def paint(self, z):
        """The sheet for heights from -1 (low) to 1 (high)."""
        v = np.clip(z, -1, 1).ravel()
        self.mob.set_colors(np.stack([np.interp(v, (-1, 0, 1), self.tones[:, k]) for k in range(3)], 1))
        return self.mob
