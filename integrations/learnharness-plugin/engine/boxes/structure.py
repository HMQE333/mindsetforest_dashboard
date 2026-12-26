"""Boxes about how things are arranged: order, levels, membership, amounts side by side."""

import math

import numpy as np

from box import *


class Cycle(Box):
    manifest = {
        "id": "cycle",
        "title": {"en": "Cycle", "pl": "Cykl"},
        "says": {"en": "Each stage leads to the next, and the last one back to the first.",
                 "pl": "Każdy etap prowadzi do następnego, a ostatni z powrotem do pierwszego."},
        "good_for": ["cycle", "seasons", "cell cycle", "water cycle", "learning loop", "daily routine", "business cycle"],
        "shape": ["cycle", "sequence that repeats"],
        "params": {
            "title": TITLE,
            "stages": items(["plan", "do", "check", "adjust"], "Stages", "Etapy", 3, 8),
            "center": words("", "Word in the middle", "Słowo w środku"),
            "highlight": integer(0, 8, 0, "Stage to stress (0 = none)", "Wyróżniony etap (0 = żaden)"),
        },
        "example": {"stages": ["evaporation", "clouds", "rain", "rivers"], "center": "water"},
    }

    def _setup(self, p):
        area = body(p)
        n = len(p.stages)
        c, rx, ry = area.center, 4.9 if n > 4 else 4.0, area.h / 2 - 0.5
        w, h = (1.28 if n > 6 else 1.45), 0.42
        self.angles = [np.pi / 2 - 2 * np.pi * k / n for k in range(n)]
        self.at = lambda a: np.array([c[0] + rx * np.cos(a), c[1] + ry * np.sin(a)])
        self.arrows, self.cards = [], []
        for k in range(n):
            color = SERIES[k % len(SERIES)]
            arc = np.array([self.at(a) for a in np.linspace(self.angles[k], self.angles[k] - 2 * np.pi / n, 121)])
            free = np.ones(len(arc), bool)
            for spot in (self.at(self.angles[k]), self.at(self.angles[(k + 1) % n])):
                free &= (np.abs(arc[:, 0] - spot[0]) > w + 0.08) | (np.abs(arc[:, 1] - spot[1]) > h + 0.08)
            self.arrows.append(arc[free] if free.sum() > 3 else None)
            x, y = self.at(self.angles[k])
            strong = p.highlight == k + 1
            box = Area(x - w, y - h, x + w, y + h)
            self.cards.append(VGroup(card(box, color, color if strong else PANEL, 0.35 if strong else 1, 4 if strong else 2.5),
                                     label(p.stages[k], 0.36, INK, at=box.center, width=box.w - 0.24, lines=2)))
        self.base = [title(p.title), label(p.center, 0.55, INK, at=c, width=2 * rx - 2 * w - 0.8, lines=3, weight="SemiBold")]

    def build(self, p):
        self._setup(p)
        return [*self.base, *(arrow_on(a, MUTED, 4) for a in self.arrows if a is not None), *self.cards]

    def animate(self, scene, p):
        self._setup(p)
        n = len(self.cards)
        scene.add(*self.base)

        def draw(t):  # t counts stages; the second lap is only the travelling dot
            parts = []
            for k in range(n):
                path, s = self.arrows[k], min(max(t - k - 0.4, 0), 0.6) / 0.6
                if path is not None and s > 0.05:
                    m = max(3, int(len(path) * s))
                    parts.append(arrow_on(path[:m], MUTED, 4))
            shown = min(int(t) + 1, n)
            parts += self.cards[:shown]
            if t > n and t < 2 * n:
                turn = self.angles[0] - 2 * np.pi * (t - n) / n
                parts.insert(0, dot(self.at(turn), 0.16, YELLOW))
            return parts

        live = Live(draw, 0)
        scene.play(live.to(n, 2.6, linear))
        scene.play(live.to(2 * n, 2.2, linear))


class Timeline(Box):
    manifest = {
        "id": "timeline",
        "title": {"en": "Timeline", "pl": "Oś czasu"},
        "says": {"en": "What came after what, and how far apart the events are.",
                 "pl": "Co było po czym i jak daleko od siebie leżą wydarzenia."},
        "good_for": ["history", "order of events", "plan", "stages of a project", "biography", "evolution"],
        "shape": ["sequence", "time", "distance between events"],
        "params": {
            "title": TITLE,
            "dates": items(["1", "2", "3"], "Dates (numbers give true distances)", "Daty (liczby dają prawdziwe odległości)", 2, 8),
            "events": items(["first", "then", "finally"], "Events", "Wydarzenia", 2, 8),
            "to_scale": switch(True, "Keep true distances", "Zachowaj odległości"),
        },
        "example": {"dates": ["1687", "1865", "1905", "1915"],
                    "events": ["Newton: gravity", "Maxwell: light is a wave", "Einstein: special relativity", "general relativity"]},
    }

    def _setup(self, p):
        area = body(p)
        n = min(len(p.dates), len(p.events))
        x0, x1, y = area.x0 + 0.95, area.x1 - 0.95, area.cy
        even = np.linspace(x0, x1, n)
        spots = even
        values = [_year(d) for d in p.dates[:n]]
        if p.to_scale and all(v is not None for v in values) and max(values) > min(values):
            lo, hi = min(values), max(values)
            true = [x0 + (v - lo) / (hi - lo) * (x1 - x0) for v in values]
            spots = true
        self.y, self.spots = y, [float(v) for v in spots]
        self.order = sorted(range(n), key=lambda k: self.spots[k])
        # Labels alternate above and below, so neighbours on one side are two events apart.
        side_gap = 1.0 if n > 2 else 2.0
        self.marks, places = [None] * n, {}
        for side in (0, 1):
            group = self.order[side::2]
            room = (x1 - x0 + 1.7) / max(len(group), 1)
            wide = min(room - 0.2, 3.6)
            lo, hi = area.x0 + wide / 2, area.x1 - wide / 2
            for k, x in zip(group, spread([self.spots[k] for k in group], wide + 0.2, lo, hi)):
                places[k] = (x, side, wide)
        for k in range(n):
            x, side, wide = places[k]
            way = 1 if side == 0 else -1
            color = SERIES[self.order.index(k) % len(SERIES)]
            tall = area.h / 2 - side_gap - 1.0
            anchor = y + way * side_gap
            stem = line([(self.spots[k], y), (self.spots[k], y + way * 0.35), (x, anchor - way * 0.15), (x, anchor)], color, 2.5, 0.8)
            date = label(p.dates[k], 0.42, color, at=(x, anchor + way * 0.3), width=wide, weight="SemiBold")
            lines = max(1, int(tall / 0.42))
            text = label(p.events[k], 0.34, INK, at=(0, 0), width=wide, lines=min(lines, 4))
            top = text.get_height() if len(text.submobjects) else 0
            text.shift(np.array([x, anchor + way * (0.72 + top / 2), 0]) - np.array([0, text.get_center()[1] if top else 0, 0]))
            self.marks[k] = [stem, dot((self.spots[k], y), 0.15, color), date, text]
        self.axis = (area.x0, area.x1)

    def _axis(self, s):
        a, b = self.axis
        return arrow((a, self.y), (a + (b - a) * max(s, 0.02), self.y), MUTED, 5)

    def build(self, p):
        self._setup(p)
        return [title(p.title), self._axis(1), *(m for k in self.order for m in self.marks[k])]

    def animate(self, scene, p):
        self._setup(p)
        a, b = self.axis

        def draw(s):
            reach = a + (b - a) * s
            return [self._axis(s), *(m for k in self.order if self.spots[k] <= reach for m in self.marks[k])]

        scene.add(title(p.title))
        scene.play(Live(draw, 0).to(1, 1.6 + 0.4 * len(self.order), linear))


def _year(text):
    """The number in a date: 1905, 44 BC, 3.5 bn is left alone."""
    import re
    found = re.findall(r"\d+(?:[.,]\d+)?", str(text))
    if len(found) != 1:
        return None
    value = float(found[0].replace(",", "."))
    before = re.search(r"\b(bc|bce|p\.?\s?n\.?\s?e|pne|ago|temu)\b", str(text).lower()) or str(text).strip().startswith(("-", "−"))
    return -value if before else value


class Tree(Box):
    manifest = {
        "id": "tree",
        "title": {"en": "Hierarchy", "pl": "Hierarchia"},
        "says": {"en": "What belongs under what: a whole split into parts, and those into smaller parts.",
                 "pl": "Co należy do czego: całość dzieli się na części, a te na mniejsze."},
        "good_for": ["classification", "hierarchy", "decision tree", "breakdown of a goal", "taxonomy", "table of contents", "family"],
        "shape": ["tree", "part and whole", "branching"],
        "params": {
            "title": TITLE,
            "paths": items(["animals > birds > owl", "animals > birds > penguin", "animals > mammals > whale"],
                           "Paths, written as: whole > part > smaller part", "Ścieżki w postaci: całość > część > mniejsza część", 1, 12),
        },
        "example": {"paths": ["health > sleep > 8 hours", "health > sleep > no screens", "health > food > protein", "health > movement"]},
    }

    def _setup(self, p):
        nodes, children, roots = {}, {}, []
        for text in p.paths:
            names = [clean(t) for t in text.replace("→", ">").replace("/", ">").split(">")]
            path = ()
            for name in [t for t in names if t][:4]:
                parent, path = path, (*path, name)
                if path not in nodes:
                    nodes[path] = len(path) - 1
                    children[path] = []
                    (children[parent] if parent else roots).append(path)
        if not nodes:
            raise ValueError("the tree needs at least one path")
        area = body(p)
        deep = max(nodes.values()) + 1
        leaves = []

        def place(path):
            kids = [place(c) for c in children[path]]
            if not kids:
                leaves.append(path)
                self.ys[path] = len(leaves) - 1.0
            else:
                self.ys[path] = (kids[0] + kids[-1]) / 2
            return self.ys[path]

        self.ys = {}
        for root in roots:
            place(root)
        row = min(area.h / len(leaves), 1.5)
        top = area.cy + row * (len(leaves) - 1) / 2
        column = area.w / deep
        wide = min(column - 0.75, 3.6) if deep > 1 else 6.0
        high = min(row - 0.12, 0.85)
        self.levels = [[] for _ in range(deep)]
        self.links = [[] for _ in range(deep)]
        span = column if deep > 1 else 0
        left = area.cx - span * (deep - 1) / 2
        spots = {path: (left + span * depth, top - row * self.ys[path]) for path, depth in nodes.items()}
        for path, depth in nodes.items():
            x, y = spots[path]
            color = SERIES[depth % len(SERIES)]
            box = Area(x - wide / 2, y - high / 2, x + wide / 2, y + high / 2)
            self.levels[depth] += [card(box, color, PANEL, 1, 2.5, 0.12),
                                   label(path[-1], 0.36, INK, at=box.center, width=wide - 0.2, lines=2 if high > 0.7 else 1, smallest=0.22)]
            if depth:
                px, py = spots[path[:-1]]
                a, b = (px + wide / 2, py), (x - wide / 2, y)
                s = np.linspace(0, 1, 25)
                ease = s * s * (3 - 2 * s)
                self.links[depth].append(line(np.stack([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * ease], 1), MUTED, 3))

    def build(self, p):
        self._setup(p)
        return [title(p.title), *(m for level in self.links for m in level), *(m for level in self.levels for m in level)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(title(p.title))
        scene.play(FadeIn(Group(*self.levels[0])), run_time=0.6)
        for depth in range(1, len(self.levels)):
            scene.play(LaggedStart(*(ShowCreation(m) for m in self.links[depth]), lag_ratio=0.1), run_time=0.7)
            scene.play(FadeIn(Group(*self.levels[depth])), run_time=0.5)


class Bars(Box):
    manifest = {
        "id": "bars",
        "title": {"en": "Amounts compared", "pl": "Porównanie wielkości"},
        "says": {"en": "How much of each, side by side from the same line.",
                 "pl": "Ile czego, obok siebie od tej samej linii."},
        "good_for": ["comparison of amounts", "ranking", "budget", "survey results", "before and after"],
        "shape": ["amounts", "comparison", "ranking"],
        "params": {
            "title": TITLE,
            "names": items(["A", "B", "C"], "Names", "Nazwy", 1, 10),
            "values": items([3, 5, 2], "Values", "Wartości", 1, 10, item="number"),
            "unit": words("", "Unit", "Jednostka", max=12),
            "highlight": integer(0, 10, 0, "Bar to stress (0 = none)", "Wyróżniony słupek (0 = żaden)"),
            "sort": switch(False, "Largest first", "Od największego"),
        },
        "example": {"names": ["car", "train", "plane"], "values": [170, 35, 245], "unit": "g CO2/km", "highlight": 2},
    }

    def _setup(self, p):
        area = body(p)
        n = min(len(p.names), len(p["values"]))
        rows = [(p.names[k], float(p["values"][k]), k + 1 == p.highlight) for k in range(n)]
        if p.sort:
            rows.sort(key=lambda r: -r[1])
        names, field = area.cut("left", 3.5, 0.2)
        low, high = min(0.0, min(r[1] for r in rows)), max(0.0, max(r[1] for r in rows))
        room = 2.1  # for the number at the end of a bar
        width = field.w - room * (2 if low < 0 else 1)
        scale = width / max(high - low, 1e-12)
        zero = field.x0 + (room if low < 0 else 0) - low * scale
        strip = area.h / n
        thick = min(strip * 0.62, 0.95)
        self.rows = []
        for k, (name, value, strong) in enumerate(rows):
            y = area.y1 - strip * (k + 0.5)
            color = YELLOW if strong else BLUE if not p.highlight else "#3F7F92"
            self.rows.append((y, value, zero, scale, color, thick))
        self.unit = p.unit
        self.base = [title(p.title), line([(zero, area.y0), (zero, area.y1)], MUTED, 3),
                     *(label(r[0], 0.36, YELLOW if r[2] else INK, at=(names.x1, row[0]), width=names.w, lines=2 if strip > 0.75 else 1, align="right")
                       for r, row in zip(rows, self.rows))]

    def _draw(self, t):
        parts = []
        for k, (y, value, zero, scale, color, thick) in enumerate(self.rows):
            s = min(max(t * (1 + 0.12 * len(self.rows)) - 0.12 * k, 0), 1)
            s = s * s * (3 - 2 * s)
            end = zero + value * scale * s
            if abs(end - zero) > 0.01:
                parts.append(polygon([(zero, y - thick / 2), (end, y - thick / 2), (end, y + thick / 2), (zero, y + thick / 2)], color, 0.9))
            if s > 0:
                way = 1 if value >= 0 else -1
                parts.append(label(f"{fmt(value * s if s < 1 else value)} {self.unit}", 0.34, INK, at=(end + way * 0.15, y), width=1.9,
                                   align="left" if way > 0 else "right", smallest=0.22))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(self._draw, 0).to(1, 2.6, linear))


class Layers(Box):
    manifest = {
        "id": "layers",
        "title": {"en": "Signal through layers", "pl": "Sygnał przez warstwy"},
        "says": {"en": "Every layer reads the one before it and passes on something more digested.",
                 "pl": "Każda warstwa czyta poprzednią i przekazuje dalej coś bardziej przetworzonego."},
        "good_for": ["neural network", "layers of abstraction", "software stack", "from senses to decision", "chain of command"],
        "shape": ["layers", "transformation step by step", "many to many"],
        "params": {
            "title": TITLE,
            "names": items(["pixels", "edges", "shapes", "cat?"], "Layer names", "Nazwy warstw", 2, 6),
            "sizes": items([6, 5, 4, 2], "Nodes in each layer", "Węzły w każdej warstwie", 2, 6, item="number"),
            "strongest": switch(True, "Show the strongest path", "Pokaż najsilniejszą ścieżkę"),
        },
        "example": {"names": ["raw data", "signals", "patterns", "decision"], "sizes": [8, 6, 4, 1]},
    }

    def _setup(self, p):
        area = body(p)
        n = len(p.names)
        given = (list(p.sizes) + [p.sizes[-1]] * n)[:n]
        sizes = [min(max(int(round(abs(v))), 1), 8) for v in given]
        foot, field = area.cut("bottom", 0.95, 0.1)
        columns = field.columns(n)
        rng = np.random.default_rng(4)
        self.r = 0.24
        self.spots = [[(c.cx, field.cy + (m / 2 - 0.5 - k) * min(field.h / max(m, 1), 0.95)) for k in range(m)] for c, m in zip(columns, sizes)]
        self.weights = [rng.uniform(-1, 1, (sizes[k + 1], sizes[k])) for k in range(n - 1)]
        value = rng.uniform(0.15, 1, sizes[0])
        self.values = [value]
        for w in self.weights:
            value = 1 / (1 + np.exp(-2.2 * (w @ value)))
            self.values.append(value)
        self.names = [label(name, 0.34, INK, at=(c.cx, foot.cy), width=c.w - 0.3, lines=2) for name, c in zip(p.names, columns)]
        # The strongest path, traced back from the most active node at the end.
        k = int(np.argmax(self.values[-1]))
        path = [k]
        for level in range(n - 2, -1, -1):
            k = int(np.argmax(self.weights[level][k] * self.values[level]))
            path.append(k)
        self.path = path[::-1]
        self.base = [title(p.title), *self.names]
        for level, w in enumerate(self.weights):
            faint = [(a, b) for a in self.spots[level] for b in self.spots[level + 1]]
            self.base.append(segments(faint, FAINT, 1.5, 0.8))

    def _draw(self, p, t):
        parts, n = [], len(self.spots)
        for level, w in enumerate(self.weights):
            s = min(max(t - level, 0), 1)
            if s <= 0:
                continue
            strong = np.abs(w) * self.values[level]
            for color, sign in ((BLUE, 1), (RED, -1)):
                bundle = [(np.array(a), np.array(a) + (np.array(b) - np.array(a)) * s)
                          for i, a in enumerate(self.spots[level]) for j, b in enumerate(self.spots[level + 1])
                          if w[j, i] * sign > 0 and strong[j, i] > 0.35]
                parts.append(segments(bundle, color, 2.5, 0.55))
        if p.strongest and t >= n - 1:
            parts.append(line([self.spots[k][i] for k, i in enumerate(self.path)], YELLOW, 6))
        for level, column in enumerate(self.spots):
            glow = min(max(t - level + 1, 0), 1)
            for i, at in enumerate(column):
                on = float(self.values[level][i]) * glow
                chosen = p.strongest and t >= n - 1 and self.path[level] == i
                parts.append(ellipse(at, self.r, color=_mix(PANEL, YELLOW if chosen else INK, on), stroke=3, stroke_color=YELLOW if chosen else MUTED))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, len(self.spots) - 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        end = len(self.spots) - 1
        scene.play(live.to(end, min(0.9 * end + 0.6, 4.2), linear))


def _mix(a, b, s):
    pa, pb = (np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)]) for c in (a, b))
    return "#" + "".join(f"{int(round(v)):02X}" for v in pa + (pb - pa) * min(max(s, 0), 1))


class SetsOverlap(Box):
    manifest = {
        "id": "sets_overlap",
        "title": {"en": "What two things share", "pl": "Co łączy dwie rzeczy"},
        "says": {"en": "Two groups, what belongs only to one, and what they have in common.",
                 "pl": "Dwie grupy: co należy tylko do jednej, a co jest wspólne."},
        "good_for": ["Venn diagram", "similarities and differences", "conditional probability", "overlap", "definitions compared"],
        "shape": ["overlap", "membership", "comparison"],
        "params": {
            "title": TITLE,
            "left": words("cats", "Left set", "Lewy zbiór"), "right": words("dogs", "Right set", "Prawy zbiór"),
            "only_left": items(["purr", "climb"], "Only in the left", "Tylko w lewym", 0, 4),
            "both": items(["fur", "four legs"], "In both", "Wspólne", 0, 4),
            "only_right": items(["bark", "fetch"], "Only in the right", "Tylko w prawym", 0, 4),
            "overlap": number(0, 1, 0.4, "How much they overlap", "Jak bardzo się pokrywają", 0.02),
        },
        "example": {"left": "stress", "right": "excitement", "only_left": ["threat", "avoid"], "both": ["fast heart", "alertness"],
                    "only_right": ["chance", "approach"], "overlap": 0.6},
    }

    def _setup(self, p):
        area = body(p)
        # The words live in columns under the circles, so that any overlap leaves room for them.
        most = max(len(p.only_left), len(p.both), len(p.only_right), 1)
        self.lists, rest = area.cut("bottom", 0.42 * most + 0.15, 0.15)
        self.head, self.field = rest.cut("top", 0.55, 0.1)
        self.r = min(self.field.h / 2, 2.6)
        self.columns = self.lists.columns(3, 0.3)
        self.base = [title(p.title)]
        for names, column, color in ((p.only_left, self.columns[0], BLUE), (p.both, self.columns[1], GREEN), (p.only_right, self.columns[2], YELLOW)):
            for k, name in enumerate(names):
                self.base.append(label(name, 0.34, color, at=(column.cx, column.y1 - 0.25 - 0.42 * k), width=column.w))

    def _draw(self, p, overlap):
        r, c = self.r, self.field.center
        d = 2.1 * r * (1 - overlap)
        a, b = (c[0] - d / 2, c[1]), (c[0] + d / 2, c[1])
        parts = [ellipse(a, r, color=BLUE, opacity=0.25), ellipse(b, r, color=YELLOW, opacity=0.25)]
        if d < 2 * r - 1e-6:
            half = np.arccos(min(d / (2 * r), 1))
            right = np.linspace(-half, half, 60)
            lens = [(a[0] + r * np.cos(v), a[1] + r * np.sin(v)) for v in right] + [(b[0] - r * np.cos(v), b[1] - r * np.sin(v)) for v in right]
            parts.append(polygon(lens, GREEN, 0.55))
        parts += [ring(a, r, BLUE, 4), ring(b, r, YELLOW, 4)]
        width = self.head.w / 2 - 0.3
        gap = max(d / 2, 1.0) + 0.3
        for name, x, color, align in ((p.left, c[0] - gap + 0.8, BLUE, "right"), (p.right, c[0] + gap - 0.8, YELLOW, "left")):
            parts.append(label(name, 0.44, color, at=(x, self.head.cy), width=min(width, 6.7 - abs(x - c[0])), align=align, weight="SemiBold"))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.overlap)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(title(p.title))
        scene.play(FadeIn(live), run_time=0.7)
        scene.play(live.to(p.overlap, 1.8))
        rest = self.base[1:]
        if rest:
            scene.play(LaggedStart(*(FadeIn(m) for m in rest), lag_ratio=0.25), run_time=1.6)


class Sorting(Box):
    manifest = {
        "id": "sorting",
        "title": {"en": "Sorting step by step", "pl": "Sortowanie krok po kroku"},
        "says": {"en": "Order grows out of many small swaps, and the method decides how many are needed.",
                 "pl": "Porządek powstaje z wielu małych zamian, a metoda decyduje, ile ich trzeba."},
        "good_for": ["sorting algorithm", "bubble sort", "insertion sort", "selection sort", "complexity", "putting things in order"],
        "shape": ["algorithm", "order from disorder", "steps"],
        "params": {
            "title": TITLE,
            "values": items([5, 2, 8, 1, 9, 3, 7], "Values", "Wartości", 3, 14, item="number"),
            "method": choice(["bubble", "insertion", "selection"], "bubble", "Method", "Metoda"),
            "progress": number(0, 100, 100, "Progress, %", "Postęp, %", 1),
            "steps_name": words("comparisons", "Word for comparisons", "Słowo: porównania"),
        },
        "example": {"values": [6, 3, 9, 1, 4, 8, 2], "method": "selection", "steps_name": "comparisons"},
    }

    def _steps(self, values, method):
        """Every comparison as (places before, places after, pair looked at, how many are surely in place)."""
        order, out, n = list(range(len(values))), [], len(values)

        def look(i, j, swap, fixed):
            before = list(order)
            if swap:
                order[i], order[j] = order[j], order[i]
            out.append((before, list(order), (i, j), fixed))

        if method == "bubble":
            for end in range(n - 1, 0, -1):
                moved = False
                for i in range(end):
                    swap = values[order[i]] > values[order[i + 1]]
                    moved |= swap
                    look(i, i + 1, swap, set(range(end + 1, n)))
                if not moved:
                    break
        elif method == "insertion":
            for i in range(1, n):
                for j in range(i, 0, -1):
                    swap = values[order[j - 1]] > values[order[j]]
                    look(j - 1, j, swap, set())
                    if not swap:
                        break
        else:
            for i in range(n - 1):
                best = i
                for j in range(i + 1, n):
                    if values[order[j]] < values[order[best]]:
                        best = j
                    # The swap happens once, after the last look of the round.
                    look(i, best, j == n - 1 and best != i, set(range(i))) if j == n - 1 else out.append((list(order), list(order), (best, j), set(range(i))))
        return out

    def _setup(self, p):
        area = body(p)
        self.numbers = list(p["values"])
        self.steps = self._steps(self.numbers, p.method)
        self.foot, self.field = area.cut("bottom", 0.6, 0.6)
        n = len(self.numbers)
        self.gap = min(self.field.w / n, 1.4)
        self.x0 = self.field.cx - self.gap * (n - 1) / 2
        lo, hi = min(0.0, min(self.numbers)), max(max(self.numbers), 1e-9)
        self.height = lambda v: 0.15 + (self.field.h - 0.7) * (v - lo) / max(hi - lo, 1e-9)

    def _draw(self, p, t):
        total = len(self.steps)
        k = min(int(t), total - 1)
        before, after, pair, fixed = self.steps[k]
        s = min(max(t - k, 0), 1)
        done = t >= total
        s = s * s * (3 - 2 * s)
        parts = []
        for number_id, value in enumerate(self.numbers):
            i, j = before.index(number_id), after.index(number_id)
            x = self.x0 + (i + (j - i) * s) * self.gap
            looked = not done and i in pair
            color = GREEN if done or i in fixed else YELLOW if looked else BLUE
            w, h, y = self.gap * 0.36, self.height(value), self.field.y0
            parts += [polygon([(x - w, y), (x + w, y), (x + w, y + h), (x - w, y + h)], color, 0.85),
                      label(fmt(value), 0.32, INK, at=(x, y - 0.28), width=self.gap * 0.95, smallest=0.18)]
        parts.append(reading(p.steps_name, str(min(int(math.ceil(t - 1e-9)), total)), 0.36, YELLOW, at=self.foot.center, width=self.foot.w))
        return parts

    def build(self, p):
        self._setup(p)
        return [title(p.title), *self._draw(p, len(self.steps) * p.progress / 100)]

    def animate(self, scene, p):
        self._setup(p)
        end = len(self.steps) * p.progress / 100
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(title(p.title), live)
        scene.wait(0.4)
        if end > 0:
            scene.play(live.to(end, min(1 + 0.25 * end, 5.0), linear))


class StackOrQueue(Box):
    manifest = {
        "id": "stack_or_queue",
        "title": {"en": "Stack or queue", "pl": "Stos albo kolejka"},
        "says": {"en": "A stack gives back what came last; a queue serves whoever came first.",
                 "pl": "Stos oddaje to, co przyszło ostatnie; kolejka obsługuje tego, kto był pierwszy."},
        "good_for": ["stack", "queue", "LIFO", "FIFO", "order of service", "undo", "waiting line", "inbox"],
        "shape": ["order of handling", "in and out"],
        "params": {
            "title": TITLE,
            "kind": choice(["stack", "queue"], "stack", "Kind", "Rodzaj"),
            "items": items(["first", "second", "third", "fourth"], "Items in order of arrival", "Elementy w kolejności przybycia", 2, 7),
            "taken": integer(0, 7, 2, "How many were taken out", "Ile już wyjęto"),
            "in_name": words("waiting", "Word for what is inside", "Słowo na to, co w środku"),
            "out_name": words("taken out", "Word for what left", "Słowo na to, co wyszło"),
        },
        "example": {"kind": "queue", "items": ["Ann", "Bob", "Eve", "Tom"], "taken": 1, "in_name": "in line", "out_name": "served"},
    }

    def _setup(self, p):
        area = body(p)
        heads, field = area.cut("top", 0.6, 0.1)
        names = p["items"]
        n = len(names)
        left, right = field.columns(2, 1.4)
        high = min(field.h / n, 0.95)
        self.home = [(left.cx, field.y0 + high * (k + 0.5)) for k in range(n)]
        self.out = [(right.cx, field.y0 + high * (k + 0.5)) for k in range(n)]
        self.size = (min(left.w, 4.6) / 2, high / 2 - 0.05)
        self.count = min(p.taken, n)
        # A queue is served from the bottom, where the first one stands; a stack from the top.
        self.leaves = list(range(n)) if p.kind == "queue" else list(range(n - 1, -1, -1))
        self.start = (left.cx, field.y1 + 0.2)
        x, y0, y1 = left.cx, field.y0 - 0.08, field.y1
        wide = self.size[0] + 0.14
        walls = [[(x - wide, y1), (x - wide, y0), (x + wide, y0), (x + wide, y1)]] if p.kind == "stack" else [
            [(x - wide, y1), (x - wide, y0)], [(x + wide, y1), (x + wide, y0 + high + 0.05)]]
        self.base = [title(p.title), segments(walls, MUTED, 5),
                     label(p.in_name, 0.36, BLUE, at=(left.cx, heads.cy), width=left.w), label(p.out_name, 0.36, GREEN, at=(right.cx, heads.cy), width=right.w)]

    def _block(self, p, k, at, out):
        w, h = self.size
        box = Area(at[0] - w, at[1] - h, at[0] + w, at[1] + h)
        return [card(box, GREEN if out else BLUE, PANEL, 1, 3, 0.1),
                label(p["items"][k], 0.36, INK, at=box.center, width=box.w - 0.3, smallest=0.22)]

    def _draw(self, p, t):
        """t from 0 to n puts things in, then one unit for each taken out."""
        n, parts = len(self.home), []
        gone = max(t - n, 0)
        for k in range(n):
            into = min(max(t - k, 0), 1)
            if into <= 0:
                continue
            rank = self.leaves.index(k)
            s = min(max(gone - rank, 0), 1) if rank < self.count else 0
            home = np.array(self.home[k], dtype=float)
            if p.kind == "queue" and s == 0:  # everybody steps forward
                # Once the first one is out of the way.
                step = int(gone) + _ease(min(max((gone % 1 - 0.5) * 2, 0), 1))
                home[1] -= (self.home[1][1] - self.home[0][1]) * min(step, self.count)
                home[1] = max(home[1], self.home[0][1])
            if s > 0:
                goal = np.array(self.out[rank])
                lift = home if p.kind == "queue" else np.array([home[0], self.home[-1][1]])
                if p.kind == "queue":
                    at = home * 1.0
                    at[1] = self.home[0][1]
                    at = at + (goal - at) * _ease(s)
                else:
                    q = _ease(s)
                    at = home + (lift - home) * min(q * 3, 1) if q < 1 / 3 else lift + (goal - lift) * (q - 1 / 3) * 1.5
            else:
                drop = 1 - _ease(into)
                at = home + np.array([0, (self.start[1] - home[1]) * drop])
            parts += self._block(p, k, at, s > 0.5)
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, len(self.home) + self.count)]

    def animate(self, scene, p):
        self._setup(p)
        n = len(self.home)
        scene.add(*self.base)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.play(live.to(n, 0.8 + 0.25 * n, linear))
        if self.count:
            scene.play(live.to(n + self.count, 0.4 + 0.5 * self.count, linear))


def _ease(s):
    return s * s * (3 - 2 * s)


class Quadrants(Box):
    manifest = {
        "id": "quadrants",
        "title": {"en": "Map with two axes", "pl": "Mapa z dwiema osiami"},
        "says": {"en": "Two questions at once: where each thing lands, and what the four corners mean.",
                 "pl": "Dwa pytania naraz: gdzie ląduje każda rzecz i co znaczą cztery rogi."},
        "good_for": ["Eisenhower matrix", "effort and value", "positioning", "risk map", "personality axes", "prioritising"],
        "shape": ["two dimensions", "classification", "position"],
        "params": {
            "title": TITLE,
            "x_name": words("urgent", "Horizontal question", "Pytanie poziome"), "y_name": words("important", "Vertical question", "Pytanie pionowe"),
            "corners": items(["plan it", "do it now", "drop it", "delegate"], "Corners: top left, top right, bottom left, bottom right",
                             "Rogi: lewy górny, prawy górny, lewy dolny, prawy dolny", 4, 4),
            "things": items(["exam", "email"], "Things to place", "Rzeczy do umieszczenia", 0, 8),
            "x": items([8, 7], "Their horizontal values, 0 to 10", "Ich wartości poziome, 0 do 10", 0, 8, item="number"),
            "y": items([9, 3], "Their vertical values, 0 to 10", "Ich wartości pionowe, 0 do 10", 0, 8, item="number"),
        },
        "example": {"things": ["sleep", "tax form", "news feed", "phone call"], "x": [3, 8.5, 2, 7], "y": [9, 8, 1.5, 3]},
    }

    def _setup(self, p):
        area = body(p)
        foot, rest = area.cut("bottom", 0.5, 0.05)
        head, field = rest.cut("top", 0.5, 0.05)
        self.field = f = field
        spots = [(f.x0 + f.w / 4, f.y1 - 0.36), (f.x1 - f.w / 4, f.y1 - 0.36), (f.x0 + f.w / 4, f.y0 + 0.36), (f.x1 - f.w / 4, f.y0 + 0.36)]
        tints = (BLUE, GREEN, MUTED, ORANGE)
        quads = [Area(f.x0, f.cy, f.cx, f.y1), Area(f.cx, f.cy, f.x1, f.y1), Area(f.x0, f.y0, f.cx, f.cy), Area(f.cx, f.y0, f.x1, f.cy)]
        self.base = [title(p.title)]
        for q, color, text, at in zip(quads, tints, p.corners, spots):
            self.base += [card(q.inset(0.05), color, color, 0.12, 0), label(text, 0.36, color, at=at, width=f.w / 2 - 0.5)]
        self.base += [arrow((f.x0, f.cy), (f.x1, f.cy), MUTED, 4), arrow((f.cx, f.y0), (f.cx, f.y1), MUTED, 4),
                      label(p.x_name + " →", 0.32, INK, at=(f.x1, foot.cy), width=f.w, align="right"),
                      label("↑ " + p.y_name, 0.32, INK, at=(f.cx, head.cy), width=f.w)]
        n = min(len(p.things), len(p.x), len(p.y))
        # Values stay true; only the names step aside. Names in one corner are kept apart in height.
        inner = Area(f.x0 + 0.3, f.y0 + 0.75, f.x1 - 0.3, f.y1 - 0.75)
        self.points = [(inner.x0 + inner.w * min(max(float(p.x[k]), 0), 10) / 10, inner.y0 + inner.h * min(max(float(p.y[k]), 0), 10) / 10) for k in range(n)]
        self.marks = [None] * n
        for right, upper in ((False, False), (False, True), (True, False), (True, True)):
            half = [k for k in range(n) if (self.points[k][0] >= f.cx) == right and (self.points[k][1] >= f.cy) == upper]
            lo, hi = (f.cy + 0.25, inner.y1) if upper else (inner.y0, f.cy - 0.25)
            size = min(0.32, 0.85 * (hi - lo) / max(len(half) - 1, 1))
            heights = spread([self.points[k][1] for k in half], size * 1.3, lo, hi)
            for k, y in zip(half, heights):
                px, py = self.points[k]
                toward = -1 if px > (f.cx + f.x1) / 2 or (not right and px > f.cx - f.w / 4) else 1
                edge = (f.x1 - 0.1 if right else f.cx - 0.15) if toward > 0 else (f.cx + 0.15 if right else f.x0 + 0.1)
                text = label(p.things[k], size, INK, at=(px + toward * 0.28, y), width=max(abs(edge - px) - 0.28, 0.6), smallest=0.2,
                             align="left" if toward > 0 else "right")
                link = [line([(px, py), (px + toward * 0.24, y)], YELLOW, 2, 0.6)] if abs(y - py) > 0.08 else []
                self.marks[k] = [*link, dot((px, py), 0.13, YELLOW), text]

    def build(self, p):
        self._setup(p)
        return [*self.base, *(m for mark in self.marks for m in mark)]

    def animate(self, scene, p):
        self._setup(p)
        scene.play(reveal(self.base, 1.6, 0.1))
        if self.marks:
            scene.play(LaggedStart(*(FadeIn(Group(*mark), scale=1.6) for mark in self.marks), lag_ratio=0.5), run_time=0.8 + 0.35 * len(self.marks))


class ScaleLadder(Box):
    manifest = {
        "id": "scale_ladder",
        "title": {"en": "Orders of magnitude", "pl": "Rzędy wielkości"},
        "says": {"en": "Every step along the ladder is ten times more: how far apart things really are.",
                 "pl": "Każdy krok drabiny to dziesięć razy więcej: jak daleko od siebie są rzeczy naprawdę."},
        "good_for": ["orders of magnitude", "logarithmic scale", "sizes in nature", "decibels", "earthquakes", "money from wage to budget"],
        "shape": ["scale", "logarithm", "distance between amounts"],
        "params": {
            "title": TITLE,
            "names": items(["ant", "person", "mountain"], "Names", "Nazwy", 2, 8),
            "values": items([0.005, 1.7, 3000], "Sizes (above zero)", "Wielkości (większe od zera)", 2, 8, item="number"),
            "unit": words("m", "Unit", "Jednostka", max=12),
        },
        "example": {"names": ["atom", "virus", "hair", "person", "Earth"], "values": [1e-10, 1e-7, 7e-5, 1.7, 1.27e7], "unit": "m"},
    }

    def _setup(self, p):
        area = body(p)
        pairs = sorted(((float(v), name) for name, v in zip(p.names, p["values"]) if float(v) > 0))
        if not pairs:
            raise ValueError("the sizes must be above zero")
        logs = [math.log10(v) for v, _ in pairs]
        lo, hi = math.floor(logs[0] - 1e-9), math.ceil(logs[-1] + 1e-9)
        if hi - lo < 1:
            hi = lo + 1
        x0, x1, y = area.x0 + 0.5, area.x1 - 0.5, area.cy
        self.x = lambda e: x0 + (e - lo) / (hi - lo) * (x1 - x0)
        step = max(1, math.ceil((hi - lo) / 12))
        ticks = list(range(lo, hi + 1, step))
        self.base = [title(p.title), line([(x0, y), (x1, y)], MUTED, 4),
                     segments([[(self.x(e), y - 0.1), (self.x(e), y + 0.1)] for e in range(lo, hi + 1)], MUTED, 3)]
        for e in ticks:
            self.base.append(label("10" + _superscript(e), 0.26, MUTED, at=(self.x(e), y - 0.36), width=(x1 - x0) / len(ticks) - 0.05))
        self.marks, n = [], len(pairs)
        for side in (0, 1):
            group = list(range(n))[side::2]
            if not group:
                continue
            way = 1 if side == 0 else -1
            wide = min(area.w / len(group) - 0.2, 3.4)
            xs = spread([self.x(logs[k]) for k in group], wide + 0.2, area.x0 + wide / 2, area.x1 - wide / 2)
            for k, x in zip(group, xs):
                at, color = self.x(logs[k]), SERIES[k % len(SERIES)]
                base = y + way * 1.35 if way > 0 else y - 1.5
                self.marks.append((logs[k], [
                    segments([[(at, y), (at, y + 0.65), (x, base - 0.1)]] if way > 0 else  # downwards it steps over the tick number
                             [[(at, y), (at, y - 0.18)], [(at, y - 0.54), (at, y - 0.75), (x, base + 0.1)]], color, 2.5, 0.8),
                    dot((at, y), 0.14, color),
                    label(pairs[k][1], 0.4, color, at=(x, base + way * 0.3), width=wide, lines=1, weight="SemiBold"),
                    label(f"{_size(pairs[k][0])} {p.unit}", 0.3, INK, at=(x, base + way * 0.8), width=wide)]))
        self.marks.sort(key=lambda m: m[0])
        self.span = (lo, hi)

    def build(self, p):
        self._setup(p)
        return [*self.base, *(m for _, mark in self.marks for m in mark)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        y = self.base[1].get_center()[1]

        def draw(e):
            tip = [dot((self.x(e), y), 0.12, YELLOW)] if e < self.span[1] else []
            return [*tip, *(m for at, mark in self.marks if at <= e + 1e-9 for m in mark)]

        scene.play(Live(draw, self.span[0]).to(self.span[1], 1.8 + 0.4 * len(self.marks), linear))


def _superscript(n):
    return str(n).translate(str.maketrans("-0123456789", "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"))


def _size(v):
    if 1e-3 <= v < 1e6:
        return fmt(v)
    e = math.floor(math.log10(v))
    head = fmt(v / 10 ** e, 2)
    return (f"{head}·" if head != "1" else "") + "10" + _superscript(e)
