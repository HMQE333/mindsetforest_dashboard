"""Boxes about arrows in the plane: which of them a change leaves on their line, and how far two of them agree."""

import math

import numpy as np

from box import *
from boxes.common import frame_of, plate, same_scale
from boxes.motion import _on_the_way as on_the_way

AROUND = 24


def staying(a, b, c, d):
    """The lines that x -> a x + b y, y -> c x + d y keeps, from the closed formula: ("none" | "one" | "two" | "all", [(factor, a unit arrow)]),
    the line that stretches most first."""
    half, root = (a + d) / 2, ((a - d) / 2) ** 2 + b * c
    if abs(b) < 1e-9 and abs(c) < 1e-9 and abs(a - d) < 1e-9:
        return "all", [(a, np.array([1.0, 0.0])), (a, np.array([0.0, 1.0]))]
    if root < -1e-9:
        return "none", []
    factors = [half] if root < 1e-9 else sorted((half + math.sqrt(root), half - math.sqrt(root)), key=lambda f: (-round(abs(f), 9), -f))
    out = []
    for f in factors:
        rows = max(((a - f, b), (c, d - f)), key=lambda row: math.hypot(*row))
        v = np.array([-rows[1], rows[0]]) / math.hypot(*rows)
        out.append((f, v if (v[0], v[1]) > (1e-9, 0) or abs(v[0]) < 1e-9 and v[1] > 0 else -v))
    return ("one" if len(out) == 1 else "two"), out


def _times(factor):
    return f"×({fmt(factor, 3)})" if factor < 0 else f"×{fmt(factor, 3)}"


class EigenDirections(Box):
    manifest = {
        "id": "eigen_directions",
        "title": {"en": "Directions that stay", "pl": "Kierunki, które zostają"},
        "says": {"en": "Few arrows stay on their own line when the plane is changed: nearly all others turn aside, these only stretch.",
                 "pl": "Zmiana płaszczyzny obraca prawie każdą strzałkę, ale kilka zostaje na swojej prostej i tylko się rozciąga."},
        "always": {"en": "the same change is made at every repeat; arrows start equally long, all round",
                   "pl": "przy każdym powtórzeniu ta sama zmiana; strzałki startują równej długości, we wszystkie strony"},
        "regime": "none when (a - d)² + 4 b c < 0 (a turn); repeated, nearly all swing to the line that stretches most; not for area: matrix_transform",
        "good_for": ["eigenvector", "eigenvalue", "principal axis", "what a system settles into", "long-run mix", "PageRank idea", "power iteration",
                     "wektor własny", "wartość własna", "oś główna", "do czego układ zmierza", "macierz"],
        "shape": ["transformation", "invariant directions", "convergence by repeating"],
        "params": {
            "title": TITLE,
            "a": number(-2, 2, 1.5, "First arrow lands at x", "Pierwsza strzałka ląduje w x", 0.05),
            "c": number(-2, 2, 0.5, "First arrow lands at y", "Pierwsza strzałka ląduje w y", 0.05),
            "b": number(-2, 2, 1, "Second arrow lands at x", "Druga strzałka ląduje w x", 0.05),
            "d": number(-2, 2, 1, "Second arrow lands at y", "Druga strzałka ląduje w y", 0.05),
            "repeats": integer(1, 8, 1, "Repeats", "Powtórzenia"),
            "stays_name": words("stays on its line", "Name of what stays", "Nazwa tego, co zostaje", max=24),
        },
        "facts": {
            "lines_that_stay": fact("lines that stay", "proste, które zostają"),
            "strongest_factor": fact("stretch along the strongest line, each time", "rozciągnięcie wzdłuż najsilniejszej prostej, za każdym razem", unit="×"),
            "other_factor": fact("stretch along the other line, each time", "rozciągnięcie wzdłuż drugiej prostej, za każdym razem", unit="×"),
            "strongest_angle": fact("direction of the strongest line", "kierunek najsilniejszej prostej", unit="°"),
            "largest_turn": fact("how far the arrow that turned most has turned", "o ile obróciła się strzałka, która obróciła się najbardziej", unit="°"),
        },
        "main": ["repeats", "a", "b"], "ghost": [],
        "example": {"repeats": 2, "stays_name": "keeps its direction"},
    }

    @staticmethod
    def matrix(p):
        return np.array([[p.a, p.b], [p.c, p.d]], dtype=float)

    def _moved(self, p, start, s):
        """The arrows after s changes; inside one they go straight to where it takes them, or round where no line stays."""
        m = self.matrix(p)
        whole = int(math.floor(s + 1e-9))
        after = np.linalg.matrix_power(m, whole) @ start
        rest = max(s - whole, 0.0)
        if rest < 1e-9:
            return after
        return on_the_way(m, rest) @ after if staying(p.a, p.b, p.c, p.d)[0] == "none" else (1 - rest) * after + rest * (m @ after)

    def _arrows(self, p):
        """The starting arrows as columns: the ones all round, then both ways along every line that stays."""
        kind, lines = staying(p.a, p.b, p.c, p.d)
        turn = np.arange(AROUND) * 2 * np.pi / AROUND
        around = np.stack([np.cos(turn), np.sin(turn)])
        if kind == "all":
            return around, around[:, :0]
        own = np.array([way * v for _, v in lines for way in (1, -1)]).T.reshape(2, -1)
        if own.size:        # one that stands almost on such a line would only blur it
            around = around[:, (around.T @ own).max(1) < math.cos(math.radians(4))]
        return around, own

    def facts(self, p):
        kind, lines = staying(p.a, p.b, p.c, p.d)
        around, _ = self._arrows(p)
        end = self._moved(p, around, p.repeats)
        there = np.hypot(*end) > 1e-9
        cos = (around * end).sum(0)[there] / np.hypot(*end)[there]
        angle = math.degrees(math.atan2(lines[0][1][1], lines[0][1][0])) if kind in ("one", "two") else None
        # Two factors of one size: neither line is the stronger one.
        level = kind == "two" and abs(abs(lines[0][0]) - abs(lines[1][0])) < 1e-9
        return {"lines_that_stay": {"none": 0, "one": 1, "two": 2, "all": "all"}[kind], "strongest_factor": round(lines[0][0], 3) + 0.0 if lines else None,
                "other_factor": round(lines[1][0], 3) + 0.0 if kind == "two" else None, "strongest_angle": None if angle is None or level else round(angle, 1),
                "largest_turn": round(float(np.degrees(np.arccos(np.clip(cos, -1, 1)).max())), 1) + 0.0 if len(cos) else None}

    def _setup(self, p):
        self.kind, self.lines = staying(p.a, p.b, p.c, p.d)
        self.around, self.own = self._arrows(p)
        self.field = f = body(p)
        self.o, self.reach = np.array(f.center), min(f.h / 2 - 0.1, 3.25 if narrow() else 9)
        # The scale: the longest arrow fits at every moment, and what has once been made smaller does not grow back.
        self.moments = np.linspace(0, p.repeats, 20 * p.repeats + 1)
        size = [max(1, *(np.hypot(*self._moved(q, np.concatenate(self._arrows(q), 1), min(s, q.repeats))).max() for q in same_scale(self, p))) for s in self.moments]
        self.longest = np.maximum.accumulate(size)
        self.base = [title(p.title)]
        self.names, taken = [], []
        if self.kind in ("one", "two"):
            ends = []
            for f_, v in self.lines:
                got = clip_segment(self.o - 20 * v, self.o + 20 * v, f)
                ends.append(got)
                self.base.append(line(got, YELLOW, 2.5, 0.7))
            for k, ((f_, v), got) in enumerate(zip(self.lines, ends)):
                word = VGroup(label(_times(f_), 0.42, YELLOW, weight="SemiBold"))
                if k == 0 and p.stays_name:
                    name = label(p.stays_name, 0.32, YELLOW, width=2.1 if narrow() else 3.4, lines=3 if narrow() else 2)
                    word.add(name.shift(np.array([0, -0.3 - name.get_height() / 2 - 0.05, 0])))
                word.shift(-np.array(word.get_center()))
                place = self._beside(word, got, v, [e for j, e in enumerate(ends) if j != k], taken)
                if place is not None:
                    word.shift(np.array([*place, 0]))
                    w, h = word.get_width() / 2, word.get_height() / 2
                    taken.append((place[0] - w, place[1] - h, place[0] + w, place[1] + h))
                    self.names += [card(Area(place[0] - w - 0.07, place[1] - h - 0.05, place[0] + w + 0.07, place[1] + h + 0.05), BG, BG, 0.85, 0, 0.06), *word.submobjects]
        elif self.kind == "all":
            foot = Area(f.x0, f.y0, f.cx - self.reach - 0.1 if not narrow() else f.x0 + 1.9, f.y0 + 0.6)
            self.names = [label(_times(self.lines[0][0]), 0.42, YELLOW, at=(foot.x0, foot.cy), width=foot.w, align="left", weight="SemiBold")]

    def _beside(self, word, got, v, others, taken):
        """A place next to the outer part of a line, away from the ring of arrows, from the other line and from other words."""
        w, h, f = word.get_width() / 2 + 0.1, word.get_height() / 2 + 0.08, self.field
        side = np.array([-v[1], v[0]])
        best, chosen = None, None
        for end, way in ((got[1], v), (got[0], -v)):
            for back in np.linspace(0, 4, 17):
                on = np.array(end) - way * back
                for s in (1, -1):
                    at = on + s * side * (abs(side[0]) * w + abs(side[1]) * h + 0.06)
                    at = np.array([min(max(at[0], f.x0 + w), f.x1 - w), min(max(at[1], f.y0 + h), f.y1 - h)])
                    clear = lambda path: not (np.abs(np.linspace(path[0], path[1], 200) - at) < (w - 0.05, h - 0.05)).all(1).any()        # noqa: E731, B023
                    if not clear(got) or any(at[0] - w < c and at[0] + w > a_ and at[1] - h < d_ and at[1] + h > b_ for a_, b_, c, d_ in taken):
                        continue
                    gap = np.maximum(np.abs(at - self.o) - (w, h), 0)
                    inside = max(self.reach - math.hypot(*gap), 0)
                    cost = 2.5 * inside + 0.15 * back + (0 if s > 0 else 0.1) + 3 * sum(not clear(o) for o in others)
                    if best is None or cost < best:
                        best, chosen = cost, at
        return chosen

    def _draw(self, p, s):
        o, u = self.o, self.reach / float(np.interp(s, self.moments, self.longest))
        parts = [ring(o, u, FAINT, 2.5)]
        now = self._moved(p, self.around, s) * u
        if self.kind != "all":
            parts.append(segments([(o + 0.9 * u * v, o + u * v) for v in self.around.T], MUTED, 2.5, 0.8))        # where each one pointed at the start
        tint = YELLOW if self.kind == "all" else BLUE
        parts += [self._bundle(o, now, tint, 3, 0.2)]
        if self.kind == "none":        # one of them to follow with the eye, or a turn by a right angle would look like nothing
            parts.append(self._bundle(o, now[:, :1], INK, 7, 0.3))
        if self.own.size:
            parts += [self._bundle(o, self._moved(p, self.own, s) * u, YELLOW, 7, 0.3)]
        return [*parts, dot(o, 0.08, INK), *self.names]

    @staticmethod
    def _bundle(o, ends, color, width, tip):
        """Many arrows from one point as two shapes."""
        shafts, heads = [], []
        for v in ends.T:
            size = math.hypot(*v)
            if size < 0.03:
                continue
            d, t = v / size, min(tip, 0.6 * size)
            side = np.array([-d[1], d[0]]) * t * 0.45
            shafts.append([o, o + v - d * t * 0.9])
            heads.append([o + v, o + v - d * t + side, o + v - d * t - side])
        return VGroup(segments(shafts, color, width), polygons(heads, color))

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.repeats)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(0.6)
        for k in range(p.repeats):
            scene.play(live.to(k + 1, 3.0 if p.repeats == 1 else max(4.6 / p.repeats, 0.55)))


def _meet(one, other):
    (a0, b0, a1, b1), (c0, d0, c1, d1) = frame_of(one), frame_of(other)
    return a0 < c1 + 0.05 and c0 < a1 + 0.05 and b0 < d1 + 0.05 and d0 < b1 + 0.05


def _with_length(name, length, color):
    """"pull: 4", never cut in the number."""
    return reading(name, fmt(length), 0.34, color, width=4.6)


class ArrowsAgree(Box):
    manifest = {
        "id": "arrows_agree",
        "title": {"en": "How far two arrows agree", "pl": "Na ile dwie strzałki są zgodne"},
        "says": {"en": "Two arrows agree by the shadow of one on the other, times the length of the other: large when both point one way, zero at a right angle.",
                 "pl": "Zgodność dwóch strzałek to cień jednej na drugiej razy długość tej drugiej: duża, gdy patrzą w tę samą stronę, zero przy kącie prostym."},
        "always": {"en": "two arrows from one point; only lengths and the angle between them count", "pl": "dwie strzałki z jednego punktu; liczą się tylko długości i kąt między nimi"},
        "regime": "under 90 degrees plus, over 90 minus; not for adding arrows",
        "good_for": ["dot product", "scalar product", "projection", "work of a force", "cosine similarity", "search by meaning", "similar tastes", "embeddings",
                     "iloczyn skalarny", "rzut", "praca siły", "podobieństwo", "wyszukiwanie według znaczenia", "zgodność"],
        "shape": ["projection", "angle", "sign flips at a right angle"],
        "params": {
            "title": TITLE,
            "first": number(0.5, 5, 4, "Length of {first_name}", "Długość: {first_name}", 0.1),
            "second": number(0.5, 5, 3, "Length of {second_name}", "Długość: {second_name}", 0.1),
            "angle": number(0, 180, 40, "Angle between them, degrees", "Kąt między nimi, stopnie", 1),
            "first_name": words("a", "Name of the first", "Nazwa pierwszej", max=20),
            "second_name": words("b", "Name of the second", "Nazwa drugiej", max=20),
            "shadow_name": words("shadow", "Name of the shadow", "Nazwa cienia", max=20),
            "product_name": words("agreement", "Name of the product", "Nazwa iloczynu", max=18),
        },
        "facts": {
            "product": fact("the product", "iloczyn"), "shadow": fact("length of the shadow, minus: backwards", "długość cienia, minus: do tyłu"),
            "cosine": fact("agreement without the lengths, -1 to 1", "zgodność bez długości, od -1 do 1"), "way": fact("which way they point", "jak są skierowane"),
        },
        "main": ["angle", "first", "second"], "ghost": [],
        "example": {"first": 5, "second": 4, "angle": 60, "first_name": "way of the sledge", "second_name": "pull on the rope", "shadow_name": "pull that helps", "product_name": "work"},
    }

    @staticmethod
    def shadow(p, angle):
        """The part of the second arrow along the first one: nothing at all at a right angle."""
        return 0.0 if abs(angle - 90) < 1e-9 else p.second * math.cos(math.radians(angle))

    def facts(self, p):
        s = self.shadow(p, p.angle)
        return {"product": round(p.first * s, 3) + 0.0, "shadow": round(s, 3) + 0.0, "cosine": round(s / p.second, 3) + 0.0,
                "way": "across" if not s else "the same way" if s > 0 else "against each other"}

    def _setup(self, p):
        whole = body(p)
        if narrow():
            field, side = whole.cut("left", whole.w - 2.35, 0.25)
        else:
            field, side = whole.cut("left", whole.w - 3.3, 0.5)
        self.sum, field = field.cut("bottom", 0.85, 0)
        below, above = field.cut("bottom", 1.35, 0)
        above, _ = above.cut("bottom", above.h - 0.55, 0)        # the name of the second arrow above its tip
        sides = same_scale(self, p)
        # In steps, so that a slider moves the arrows and not the ruler.
        longest = max(max(q.first, q.second) for q in sides)
        far = next(v for v in (1, 2, 3, 4, 5) if longest <= v + 1e-9)
        left, right, up = min(max(q.second for q in sides), far), far, max(q.second for q in sides)
        self.u = u = min((field.w - 0.7) / (left + right), above.h / up)
        self.o = np.array([field.cx - u * (right - left) / 2, below.y1 if u * up > above.h - 0.6 else field.cy - u * up / 2 + 0.3])
        self.field, self.rows = field, (self.o[1] - 0.42, self.o[1] - 1.0)
        o = self.o
        self.base = [title(p.title), line([(field.x0, o[1]), (field.x1, o[1])], FAINT, 2.5)]
        self.first = _with_length(p.first_name, p.first, BLUE)
        half = self.first.get_width() / 2 if len(self.first.submobjects) else 0
        x = min(max(o[0] + u * p.first / 2, field.x0 + half), field.x1 - half)
        self.first.shift(np.array([x, self.rows[0], 0]))
        # The bar: the product on a scale that holds the largest one that these two lengths can give.
        self.most = max(q.first * q.second for q in sides)
        head, gauge = side.cut("top", 1.15 if narrow() else 0.95, 0.2)
        self.gauge = gauge.inset(0, 0.12)
        g = self.gauge
        middle = g.cx - (0.4 if narrow() else 0)
        self.bar = Area(middle - 0.32, g.y0, middle + 0.32, g.y1)
        marks = [(g.y1, self.most), (g.cy, 0), (g.y0, -self.most)]
        self.base += [card(self.bar, FAINT, PANEL, 1, 2, 0.04), segments([[(self.bar.x0 - 0.1, y), (self.bar.x1 + 0.1, y)] for y, _ in marks], MUTED, 2.5),
                      *(label(fmt(v, 3), 0.28, MUTED, at=(self.bar.x1 + 0.18, y), align="left", width=side.x1 - self.bar.x1 - 0.1) for y, v in marks),
                      label(p.product_name, 0.34, INK, at=(self.bar.cx if not narrow() else side.cx, head.cy), width=side.w, height=head.h, weight="SemiBold")]

    def _draw(self, p, angle):
        o, u = self.o, self.u
        shadow = self.shadow(p, angle)
        t = math.radians(angle)
        way = np.array([math.cos(t), math.sin(t)])
        tip, foot, end = o + u * p.second * way, o + np.array([u * shadow, 0]), o + np.array([u * p.first, 0])
        color = GREEN if shadow > 0 else RED
        parts = []
        # Light falls straight onto the line of the first arrow.
        if tip[1] - o[1] > 0.05:
            parts.append(polygon([o, tip, foot], color, 0.12))
            for k in range(1, 7):
                x, y = o + (tip - o) * k / 6
                parts.append(dashed((x, y), (x, o[1]), MUTED, 3 if k == 6 else 1.5, opacity=0.95 if k == 6 else 0.45))
        parts.append(name_part("first arrow", arrow(o, end, BLUE, 7, tip=0.3)))
        if shadow:
            y = o[1] - 0.09
            parts.append(name_part("shadow", line([(o[0], y), (foot[0], y)], color, 13, 0.95)))
        parts.append(name_part("second arrow", arrow(o, tip, YELLOW, 7, tip=0.3)))
        r, second = min(0.8, 0.45 * u * min(p.first, p.second)), self._second(p, tip, way, min(0.8, 0.45 * u * min(p.first, p.second)) if 4 < angle else 0)
        if 4 < angle:
            arc = np.linspace(0, t, 24)
            parts.append(line(np.stack([o[0] + r * np.cos(arc), o[1] + r * np.sin(arc)], 1), INK, 3))
            degrees = self._degrees(p, t, r, angle)
            if not (degrees and second and _meet(degrees[-1], second[-1])):      # a long name over a flat arrow needs that place
                parts += degrees
        parts += [dot(o, 0.08, INK), self.first, *second, *self._shadow_name(p, foot, color, shadow)]
        # The product, on the bar.
        product, bar = p.first * shadow, self.bar
        y = bar.cy + bar.h / 2 * product / self.most
        if abs(y - bar.cy) > 0.01:
            parts.append(polygon([(bar.x0, bar.cy), (bar.x1, bar.cy), (bar.x1, y), (bar.x0, y)], color, 0.95))
        return [*parts, *self._sum(p, shadow, product, color if shadow else INK)]

    def _sum(self, p, shadow, product, color):
        """Shadow times length, each number in the color of what it measures and always at the same place."""
        a, b, c = fmt(shadow, 3), fmt(p.first), fmt(product, 3)
        exact = abs(round(shadow, 6) * p.first - product) < 1e-6 and abs(shadow - float(f"{shadow:.3g}")) < 1e-9 and abs(product - float(f"{product:.3g}")) < 1e-9
        # The length does not change in a film, so the signs stand close to it and nothing jumps.
        (x, y), k = self.sum.center, sized(1)
        near = text_width(b, 0.5, "SemiBold") / k / 2 + 0.28
        return [label(word, 0.5, tint, at=(x + k * at, y), align=align, weight="SemiBold") for word, tint, at, align in (
            (a, color, -near - 0.27, "right"), ("×", MUTED, -near, "center"), (b, BLUE, 0, "center"), ("=" if exact else "≈", MUTED, near, "center"), (c, color, near + 0.27, "left"))]

    def _degrees(self, p, t, r, angle):
        word = label(f"{fmt(round(angle))}°", 0.32, INK)
        w, h = word.get_width() / 2, word.get_height() / 2
        d = np.array([math.cos(t / 2), math.sin(t / 2)])
        reach = r + 0.12 + abs(d[0]) * w + abs(d[1]) * h
        if angle < 40:        # too narrow between the arrows: further out, where the word has room
            reach = max(reach, (h + 0.1) / max(math.tan(t / 2), 1e-3) + w)
            if reach + w > self.u * min(p.first, p.second * math.cos(t)) - 0.25:
                return []
        at = self.o + d * reach
        return plate(word.shift(np.array([*at, 0])))

    def _second(self, p, tip, way, r):
        word = _with_length(p.second_name, p.second, YELLOW)
        if not len(word.submobjects):
            return []
        f, w = self.field, word.get_width() / 2
        x = min(max(tip[0] + way[0] * 0.3, f.x0 + w), f.x1 - w)
        # Over the bow of the angle, never across it.
        over = self.o[1] + r + 0.1 + word.get_height() / 2 if r and x - w < self.o[0] + r and x + w > self.o[0] - r and tip[0] < self.o[0] else -math.inf
        return plate(word.shift(np.array([x, max(tip[1] + 0.36, over), 0])))

    def _shadow_name(self, p, foot, color, shadow):
        word = label(p.shadow_name, 0.34, color, width=3.9, weight="SemiBold")
        if not len(word.submobjects) or abs(shadow) * self.u < 0.12:
            return []
        f, w = self.field, word.get_width() / 2
        middle = (self.o[0] + foot[0]) / 2
        x = min(max(middle, f.x0 + w), f.x1 - w)
        # Backwards nothing else stands under the line, so the name comes nearer.
        clash = len(self.first.submobjects) and x + w > self.first.get_center()[0] - self.first.get_width() / 2 - 0.15
        y = self.rows[1] if clash else self.rows[0]
        return [word.shift(np.array([x, y, 0]))]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.angle)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda a: self._draw(p, a), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(180, 3.0))
        scene.play(live.to(p.angle, 0.8 + 1.0 * (180 - p.angle) / 180))
