"""Boxes about how things are arranged: order, levels, membership, amounts side by side."""

import calendar
import math
import re

import numpy as np

from box import *
from units import after_number
from boxes.common import SKETCH, colors_of, ease, no_unit, said_a_sketch, same_scale, scale_head, two_words


class Cycle(Box):
    manifest = {
        "id": "cycle",
        "title": {"en": "Cycle", "pl": "Cykl"},
        "says": {"en": "Each stage leads to the next, round and round.",
                 "pl": "Każdy etap prowadzi do następnego, a ostatni z powrotem do pierwszego."},
        "always": {"en": "the last leads back to the first",
                   "pl": "etapy następują po sobie w tej kolejności bez końca, każdy obieg jest taki sam, a ostatni prowadzi do pierwszego"},
        "good_for": ["cycle", "seasons", "cell cycle", "water cycle", "learning loop", "daily routine", "business cycle",
                     "cykl", "pory roku", "obieg wody", "cykl komórkowy", "krążenie", "rutyna dnia"],
        "shape": ["cycle", "sequence that repeats"],
        "params": {
            "title": TITLE,
            "stages": items(["plan", "do", "check", "adjust"], "Stages", "Etapy", 3, 8, max=18),
            "center": words("", "Center", "Słowo w środku", max=32),
            "highlight": integer(0, 8, 0, "Stage to stress (0 = none)", "Wyróżniony etap (0 = żaden)"),
        },
        "facts": {"stages": fact("stages in a round", "etapy w obiegu"), "stressed": fact("the stage that stands out", "wyróżniony etap")},
        "main": ["highlight"], "ghost": [],
        "example": {"stages": ["evaporation", "clouds", "rain", "rivers"], "center": "water", "highlight": 1},
    }

    def facts(self, p):
        n = len(p.stages)
        return {"stages": n, "stressed": p.stages[p.highlight - 1] if 0 < p.highlight <= n else None}

    def _setup(self, p):
        area = body(p)
        n = len(p.stages)
        w, h = (1.12 if n > 6 else 1.5) if narrow() else (1.28 if n > 6 else 1.6), 0.62 if max(map(len, p.stages)) > 14 else 0.48 if narrow() else 0.42
        c, rx, ry = area.center, min(4.9 if n > 4 else 4.0, area.w / 2 - w - 0.05), area.h / 2 - 0.5
        turn = lambda a: np.array([c[0] + rx * np.cos(a), c[1] + ry * np.sin(a)])        # noqa: E731
        if narrow() and n > 6:      # seven or eight do not stand on so narrow a ring: three above, three below, one at each side
            ry = area.h / 2 - h - 0.05
            below = [(rx, -ry), (0, -ry), (-rx, -ry)] if n == 8 else [(0.55 * rx, -ry), (-0.55 * rx, -ry)]
            spots = [np.array(c) + at for at in [(-rx, ry), (0, ry), (rx, ry), (rx, 0), *below, (-rx, 0)]]
            self.paths = [np.linspace(a, b, 121) for a, b in zip(spots, [*spots[1:], spots[0]])]
        else:
            angles = [np.pi / 2 - 2 * np.pi * k / n for k in range(n)]
            self.paths = [np.array([turn(a) for a in np.linspace(at, at - 2 * np.pi / n, 121)]) for at in angles]
        self.arrows, self.cards = [], []
        tints = colors_of(self, p, "stages")
        for k in range(n):
            color = seen_tone(tints[k])
            arc = self.paths[k]
            free = np.ones(len(arc), bool)
            for spot in (arc[0], arc[-1]):
                free &= (np.abs(arc[:, 0] - spot[0]) > w + 0.08) | (np.abs(arc[:, 1] - spot[1]) > h + 0.08)
            self.arrows.append(arc[free] if free.sum() > 3 else None)
            x, y = arc[0]
            strong = p.highlight == k + 1
            box = Area(x - w, y - h, x + w, y + h)
            self.cards.append(VGroup(card(box, color, color if strong else PANEL, 0.35 if strong else 1, 4 if strong else 2.5),
                                     label(p.stages[k], 0.36, INK, at=box.center, width=box.w - 0.12, height=box.h - 0.06)))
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
                k = min(int(t - n), n - 1)
                parts.insert(0, dot(self.paths[k][int(round(120 * min(t - n - k, 1)))], 0.16, YELLOW))
            return parts

        live = Live(draw, 0)
        scene.play(live.to(n, 2.6, linear))
        scene.play(live.to(2 * n, 2.2, linear))


class Timeline(Box):
    manifest = {
        "id": "timeline",
        "title": {"en": "Timeline", "pl": "Oś czasu"},
        "says": {"en": "What came after what.",
                 "pl": "Co było po czym."},
        "always": {"en": "with years or days as dates the gaps are true",
                   "pl": "wydarzenia stoją w kolejności; gdy daty to lata, dni albo inne liczby, odstępy są prawdziwe"},
        "good_for": ["history", "order of events", "plan", "stages of a project", "biography", "evolution",
                     "historia", "kolejność wydarzeń", "oś czasu", "biografia", "ewolucja", "harmonogram", "daty"],
        "shape": ["sequence", "time", "distance between events"],
        "params": {
            "title": TITLE,
            "dates": items(["1", "2", "3"], "Dates", "Daty (liczby dają prawdziwe odległości)", 2, 8, max=14),
            "events": items(["first", "then", "finally"], "Events", "Wydarzenia", 2, 8, max=34),
            "to_scale": switch(True, "To scale", "Zachowaj odległości"),
        },
        "facts": {"events": fact("events", "wydarzenia"), "to_scale": fact("the gaps are true", "odstępy są prawdziwe"),
                  "span": fact("from the first to the last", "od pierwszego do ostatniego"), "longest_gap": fact("longest gap between neighbours", "najdłuższa przerwa między sąsiadami")},
        "main": ["to_scale"], "ghost": [],
        "example": {"dates": ["1687", "1865", "1905", "1915"],
                    "events": ["Newton: gravity", "Maxwell: light is a wave", "Einstein: special relativity", "general relativity"]},
    }

    def sentence(self, p):
        return {"en": "What came after what, and how far apart.", "pl": "Co było po czym i jak daleko od siebie."} if p.to_scale else super().sentence(p)

    def _when(self, p):
        """(how many events, their dates as numbers or None when the gaps cannot be true)."""
        n = min(len(p.dates), len(p.events))
        values = date_numbers(p.dates[:n])
        return n, values if p.to_scale and all(v is not None for v in values) and max(values) > min(values) else None

    def facts(self, p):
        n, values = self._when(p)
        if values is None:
            return {"events": n, "to_scale": False, "span": None, "longest_gap": None}
        return {"events": n, "to_scale": True, "span": round(max(values) - min(values), 4), "longest_gap": round(float(np.diff(sorted(values)).max()), 4)}

    def _setup(self, p):
        area = body(p)
        n, values = self._when(p)
        first, last = one_axis("dates", min(values), max(values)) if values else (0, 1)
        share = np.linspace(0, 1, n) if values is None else [(v - first) / (last - first) for v in values]
        self.down = narrow()
        if self.down:                       # time runs down the left edge, so that every event has a whole line
            x, y0, y1 = area.x0 + 0.3, area.y1 - 0.35, area.y0 + 0.45
            self.line_at, self.axis = x, (area.y1, area.y0)
            self.spots = [float(y0 + (y1 - y0) * s) for s in share]
            self.order = sorted(range(n), key=lambda k: -self.spots[k])
            gap = min((y0 - y1) / max(n - 1, 1), 1.0)
            rows = spread(self.spots, gap, y1, y0)
            size = 0.36 if gap > 0.7 else 0.32
            dates = min(max(text_width(clean(d), 0.36) for d in p.dates[:n]) * 1.07 + 0.1, 3.0)
            self.marks = [None] * n
            for k in range(n):
                y, row, color = self.spots[k], rows[k], SERIES[self.order.index(k) % len(SERIES)]
                left = x + 0.75
                self.marks[k] = [line([(x, y), (x + 0.3, y), (left - 0.25, row), (left - 0.08, row)], color, 2.5, 0.8), dot((x, y), 0.15, color),
                                 label(p.dates[k], 0.36, color, at=(left, row), width=dates, align="left", weight="SemiBold"),
                                 label(p.events[k], size, INK, at=(left + dates + 0.15, row), width=area.x1 - left - dates - 0.15, height=max(gap, 0.4), align="left")]
            return
        x0, x1, y = area.x0 + 0.95, area.x1 - 0.95, area.cy
        self.y, self.spots = y, [float(x0 + (x1 - x0) * s) for s in share]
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
            text = label(p.events[k], 0.34, INK, at=(0, 0), width=wide, height=max(tall + 0.25, 0.42))
            top = text.get_height() if len(text.submobjects) else 0
            text.shift(np.array([x, anchor + way * (0.72 + top / 2), 0]) - np.array([0, text.get_center()[1] if top else 0, 0]))
            self.marks[k] = [stem, dot((self.spots[k], y), 0.15, color), date, text]
        self.axis = (area.x0, area.x1)

    def _axis(self, s):
        a, b = self.axis
        if self.down:
            return arrow((self.line_at, a), (self.line_at, a + (b - a) * max(s, 0.02)), MUTED, 5)
        return arrow((a, self.y), (a + (b - a) * max(s, 0.02), self.y), MUTED, 5)

    def build(self, p):
        self._setup(p)
        return [title(p.title), self._axis(1), *(m for k in self.order for m in self.marks[k])]

    def animate(self, scene, p):
        self._setup(p)
        a, b = self.axis

        def draw(s):
            reach = a + (b - a) * s
            return [self._axis(s), *(m for k in self.order if (self.spots[k] - reach) * (b - a) <= 1e-9 for m in self.marks[k])]

        scene.add(title(p.title))
        scene.play(Live(draw, 0).to(1, 1.6 + 0.4 * len(self.order), linear))


MONTHS = ("sty jan", "lut feb", "mar", "kwi apr", "maj may", "cze jun", "lip jul", "sie aug", "wrz sep", "paź paz oct", "lis nov", "gru dec")
# Words beside a number that do not change what it counts, and the ways to write one unit.
ASIDE = {"r", "rok", "roku", "lat", "lata", "year", "years", "ad", "ce", "n", "e", "ne", "ok", "około", "c", "ca", "circa", "about", "around", "in", "w"}
BEFORE = r"\b(?:bc|bce|p\.?\s?n\.?\s?e|pne|ago|temu)\b"
UNITS = {"day": "dzień dzien dnia dni day days doba doby dób", "week": "tydzień tygodnia tygodnie tygodni tyg week weeks", "month": "miesiąc miesiąca miesiące miesięcy mies month months",
         "hour": "h godz godzina godziny godzin hour hours", "minute": "min minuta minuty minut minute minutes", "second": "s sek sekunda sekundy sekund sec second seconds"}
UNIT_OF = {word: unit for unit, words in UNITS.items() for word in words.split()}


def _month(word):
    """1..12 for the name of a month in either language, whole or cut."""
    full = {"march": 3, "marzec": 3, "marca": 3, "mar": 3, "maj": 5, "maja": 5, "maju": 5, "may": 5}
    if word in full:
        return full[word]
    tail = r"(?:\w*(?:nia|nie|eń|en|ego|ty|tym|iec|ca|cu|ień|iu|ik|ika|iku|pad|pada|padzie|ary|il|e|y|st|ber|zień)|t)?"
    return next((k + 1 for k, stems in enumerate(MONTHS) if k not in (2, 4) for stem in stems.split() if re.fullmatch(stem + tail, word)), None)


def _read_date(text):
    """(year, month, day, plain number, what it counts) of one date, or None when something in it is not understood."""
    low = str(text).strip().lower().replace("−", "-")
    dotted = re.fullmatch(r"(\d{1,2})\.(\d{1,2})\.(\d{4})\s*r?\.?", low)
    if dotted:
        day, month, year = map(int, dotted.groups())
        return (year, month, day, None, "") if 1 <= month <= 12 and 1 <= day <= 31 else None
    before = bool(re.search(BEFORE, low)) or low.startswith("-")
    low = re.sub(BEFORE, " ", low)
    numbers, words = re.findall(r"\d+(?:[.,]\d+)?", low), re.findall(r"[^\W\d_]+", low)
    months = [m for m in map(_month, words) if m]
    if months:
        rest = [w for w in words if not _month(w) and w not in ASIDE and w not in ("st", "nd", "rd", "th")]
        if len(months) > 1 or rest or before or len(numbers) > 2 or any(not n.isdigit() for n in numbers):
            return None
        days, years = [int(n) for n in numbers if int(n) <= 31], [int(n) for n in numbers if int(n) > 31]
        if len(days) > 1 or len(years) > 1:
            return None
        return years[0] if years else None, months[0], days[0] if days else None, None, ""
    if len(numbers) != 1 or re.fullmatch(r"\d{1,2}\.(?:0[1-9]|1[0-2])\.?", low):      # "22.04" may be a day in April
        return None
    value = float(numbers[0].replace(",", "."))
    return None, None, None, -value if before else value, " ".join(sorted(UNIT_OF.get(w, w) for w in words if w not in ASIDE))


def date_numbers(texts):
    """Dates as numbers whose differences are true, or None for every one of them. A day of a month is never a bare number: "22 April" to "29 May" is 37 days, not 7."""
    read, none = [_read_date(t) for t in texts], [None] * len(texts)
    if any(r is None for r in read):
        return none
    if not any(month for _, month, *_ in read):
        return [r[3] for r in read] if len({r[4] for r in read}) == 1 else none
    if any(r[4] for r in read):
        return none
    years, days = {r[0] for r in read if r[0]}, {bool(r[2]) for r in read if r[1]}
    if len(days) > 1:                    # "April" and "29 May": nobody knows how far apart
        return none
    def in_year(month, day, year):
        return sum(calendar.monthrange(year, m)[1] for m in range(1, month)) + (day or 1)
    if len(years) < 2 and all(r[1] for r in read):
        out = [float(in_year(month, day, next(iter(years), 2001))) for _, month, day, *_ in read]
        return out if years and all(r[0] for r in read) or out == sorted(out) else none      # without a year, a step back is another year
    if not all(r[0] or r[3] is not None for r in read):
        return none
    return [r[3] if r[1] is None else r[0] + (in_year(r[1], r[2], r[0]) - 1) / 365.25 for r in read]


class Tree(Box):
    manifest = {
        "id": "tree",
        "title": {"en": "Hierarchy", "pl": "Hierarchia"},
        "says": {"en": "A whole split into parts, and those into smaller parts.",
                 "pl": "Co należy do czego: całość dzieli się na części, a te na mniejsze."},
        "always": {"en": "each branch comes from or is part of the one before; the unrelated need a root each",
                   "pl": "każda gałąź pochodzi od poprzedniej albo jest jej częścią; co nie jest spokrewnione, ma własny korzeń"},
        "good_for": ["classification", "hierarchy", "decision tree", "breakdown of a goal", "taxonomy", "table of contents", "family",
                     "hierarchia", "podział", "klasyfikacja", "drzewo", "rozbicie celu", "taksonomia", "rodzina"],
        "shape": ["tree", "part and whole", "branching"],
        "params": {
            "title": TITLE,
            "paths": items(["animals > birds > owl", "animals > birds > penguin", "animals > mammals > whale"],
                           "Whole > part > smaller part, at most 16 characters each", "Ścieżki: całość > część > mniejsza część, każda do 16 znaków", 1, 8, max=90),
        },
        "facts": {"levels": fact("levels", "poziomy"), "ends": fact("last branches", "końcowe gałęzie"), "items": fact("things in all", "wszystkie pozycje")},
        "main": [], "ghost": [],
        "example": {"paths": ["health > sleep > 8 hours", "health > sleep > no screens", "health > food > protein", "health > movement"]},
    }

    def _nodes(self, p):
        """(depth of every path, children of every path, roots)."""
        nodes, children, roots = {}, {}, []
        for text in p.paths:
            path = ()
            for name in [t for t in (clean(t) for t in text.replace("→", ">").replace("/", ">").split(">")) if t][:4]:
                parent, path = path, (*path, name)
                if path not in nodes:
                    nodes[path] = len(path) - 1
                    children[path] = []
                    (children[parent] if parent else roots).append(path)
        if not nodes:
            raise ValueError("the tree needs at least one path")
        return nodes, children, roots

    def facts(self, p):
        nodes, children, _ = self._nodes(p)
        return {"levels": max(nodes.values()) + 1, "ends": sum(not c for c in children.values()), "items": len(nodes)}

    @staticmethod
    def _need(text, tall):
        """How wide a card must be for this text: its longest word whole, and all of it in the lines that stand there."""
        size = sized(0.28)
        lines = max(int((tall + 0.28 * size) / (1.28 * size) + 1e-6), 1)
        each = [text_width(w, 0.28) for w in clean(text).split()]
        return max(max(each, default=0), text_width(clean(text), 0.28) / lines * (1.15 if lines > 1 else 1)) * 1.03 + 0.24

    def _setup(self, p):
        nodes, children, roots = self._nodes(p)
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
        gap = (0.24 if deep > 3 else 0.34) if narrow() else 0.6
        wide = [min(column - gap, 3.8)] * deep if deep > 1 else [6.0]
        high = min(row - 0.06, 1.15 if narrow() else 0.95)
        self.levels = [[] for _ in range(deep)]
        self.links = [[] for _ in range(deep)]
        span = column if deep > 1 else 0
        left = area.cx - span * (deep - 1) / 2
        rows = {path: [k for k, leaf in enumerate(leaves) if leaf[:len(path)] == path] for path in nodes}      # a parent has the rows of its children
        room = lambda path: min(row * (2 * min(self.ys[path] - rows[path][0], rows[path][-1] - self.ys[path]) + 1) - 0.06, 1.5)      # noqa: E731
        # A level with longer words gets a wider column, from levels that need less: before a word is cut or broken.
        needs = [max(self._need(path[-1], room(path)) for path, d in nodes.items() if d == depth) for depth in range(deep)]
        columns = [left + span * depth for depth in range(deep)]
        if deep > 1 and any(need > w for need, w in zip(needs, wide)):
            free = area.w - gap * (deep - 1)
            spare = free - sum(needs)
            if spare >= 0:
                wide = [min(need + spare / deep, 4.6) for need in needs]
            else:           # those that need little keep it, the others share the rest
                order, wide = sorted(range(deep), key=lambda k: needs[k]), [0.0] * deep
                for j, k in enumerate(order):
                    wide[k] = min(needs[k], free / (deep - j))
                    free -= wide[k]
            columns = [area.cx - (sum(wide) + gap * (deep - 1)) / 2 + sum(wide[:k]) + gap * k + wide[k] / 2 for k in range(deep)]
        spots = {path: (columns[depth], top - row * self.ys[path]) for path, depth in nodes.items()}
        for path, depth in nodes.items():
            x, y = spots[path]
            color = SERIES[depth % len(SERIES)]
            tall, w = max(room(path), high), wide[depth]
            text = label(path[-1], 0.36, INK, at=(x, y), width=w - 0.16, height=tall)
            tall = min(max(high, text.get_height() + 0.3), tall)
            box = Area(x - w / 2, y - tall / 2, x + w / 2, y + tall / 2)
            self.levels[depth] += [card(box, color, PANEL, 1, 2.5, 0.12), text]
            if depth:
                px, py = spots[path[:-1]]
                a, b = (px + wide[depth - 1] / 2, py), (x - w / 2, y)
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
        "says": {"en": "How much of each, side by side.",
                 "pl": "Ile czego, obok siebie od tej samej linii."},
        "always": {"en": "one unit, from zero",
                   "pl": "wszystkie wielkości są w jednej jednostce i zaczynają się od zera; porcje mogą być różne, jeśli mówią o tym nazwy"},
        "good_for": ["comparison of amounts", "ranking", "budget", "survey results", "before and after", "average of a few amounts",
                     "porównanie wielkości", "budżet", "wydatki", "wyniki ankiety", "ile czego", "przed i po"],
        "shape": ["amounts", "comparison", "ranking"],
        "params": {
            "title": TITLE,
            "names": items(["A", "B", "C"], "Names", "Nazwy", 1, 10, max=26),
            "values": items([3, 5, 2], "Values", "Wartości", 1, 10, item="number"),
            "unit": words("", "Unit", "Jednostka", max=10),
            "highlight": integer(0, 10, 0, "Bar to stress (0 = none)", "Wyróżniony słupek (0 = żaden)"),
            "against": integer(0, 10, 0, "Measures the others (0 = none)", "Słupek, którym mierzymy pozostałe (0 = żaden)"),
            "sort": switch(False, "Largest first", "Od największego"),
            **SKETCH,
            "zoom_name": words("ends, magnified", "Words over nearly equal ends, magnified", "Napis nad powiększeniem prawie równych końców", max=30, used_when={"sketch": [False]}),
            "marks": choice(["none", "mean", "median", "both"], "none", "Lines across the bars", "Linie przez słupki"),
            "mean_name": words("mean", "Word for the mean", "Słowo: średnia", max=24, used_when={"marks": ["mean", "both"]}),
            "median_name": words("median", "Word for the median", "Słowo: mediana", max=24, used_when={"marks": ["median", "both"]}),
        },
        "facts": {
            "largest": fact("largest", "największe"), "smallest": fact("smallest", "najmniejsze"), "total": fact("all together", "razem"),
            "mean": fact("mean", "średnia"), "median": fact("median", "mediana"), "stressed_share": fact("the stressed bar, part of all together", "wyróżniony słupek, część całości", unit="%"),
            "times": fact("each bar as a multiple of one of them", "każdy słupek jako wielokrotność jednego z nich"),
            "apart": fact("the largest above the smallest", "o ile największe przewyższa najmniejsze", unit="%"),
        },
        "main": ["highlight", "sort", "marks"], "ghost": [],
        "example": {"names": ["car", "train", "plane"], "values": [170, 35, 245], "unit": "g CO2/km", "highlight": 2},
    }

    def sentence(self, p):
        en, pl = "How much of each, side by side.", "Ile czego, obok siebie od tej samej linii."
        lines = {"mean": ("the mean", "średnią"), "median": ("the median", "medianę"), "both": ("the mean and the median", "średnią i medianę")}.get(p.marks)
        if lines and not p.sketch:
            en, pl = f"{en} The line{'s show' if p.marks == 'both' else ' shows'} {lines[0]}.", f"{pl} {'Linie pokazują' if p.marks == 'both' else 'Linia pokazuje'} {lines[1]}."
        return {"en": en, "pl": pl}

    def _rows(self, p):
        """(name, value, stressed) of every bar, from the top."""
        n = min(len(p.names), len(p["values"]))
        rows = [(p.names[k], float(p["values"][k]), k + 1 == p.highlight) for k in range(n)]
        return sorted(rows, key=lambda r: -r[1]) if p.sort else rows

    def _by(self, p):
        """(name, value) of the bar that measures the others, or None."""
        n = min(len(p.names), len(p["values"]))
        return (p.names[p.against - 1], float(p["values"][p.against - 1])) if 0 < p.against <= n and n > 1 and p["values"][p.against - 1] > 0 else None

    def facts(self, p):
        rows = self._rows(p)
        values = [r[1] for r in rows]
        stressed, together = next((r[1] for r in rows if r[2]), None), sum(values)
        # All that are the same size are named; where all are, none is the largest.
        big, small = (None if max(values) == min(values) and len(values) > 1 else ", ".join(r[0] for r in rows if r[1] == end) for end in (max(values), min(values)))
        # The measure: the bar named for it, else the stressed one, else the largest.
        by = self._by(p) or next(((r[0], r[1]) for r in rows if r[2]), None) or max(((r[0], r[1]) for r in rows), key=lambda r: r[1])
        times = f"{by[0]} = 1: " + ", ".join(f"{r[0]} {float(f'{r[1] / by[1]:.3g}'):g}" for r in rows if r[0] != by[0]) if by[1] > 0 and len(rows) > 1 else None
        apart = float(f"{100 * (max(values) / min(values) - 1):.3g}") if min(values) > 0 and len(values) > 1 else None
        return {"apart": apart, "times": times, "largest": big, "smallest": small, "total": round(sum(values), 4), "mean": round(sum(values) / len(values), 4),
                "median": round(float(np.median(values)), 4), "stressed_share": round(100 * stressed / together, 1) if stressed is not None and together > 0 and min(values) >= 0 else None}

    def remarks(self, p):
        return no_unit(p, p.names, self.manifest["params"]["names"]["default"])

    def _zoom(self, p, rows, area):
        """Bars that nobody can tell apart: their ends once more, as if through a magnifier. (picture, the rest of the area)."""
        seen = [v for q in same_scale(self, p) for _, v, _ in self._rows(q)]
        low, high = min(seen), max(seen)
        if p.sketch or not 2 <= len(rows) <= 4 or low <= 0 or not 0 < (high - low) / high < 0.05:
            return [], area
        each = sized(0.34) * 1.45
        share = (area.w - 0.3) * (0.5 if narrow() else 0.4)
        words_ = [label(name, 0.34, YELLOW if strong else INK, width=share, lines=2) for name, _, strong in rows]
        each_row = max([each, *(w.get_height() + 0.14 for w in words_)])
        strip, rest = area.cut("bottom", each + each_row * len(rows) + 0.25, 0.2)
        inner = strip.inset(0.15, 0.08)
        head, inner = inner.cut("top", each, 0.02)
        names, field = inner.cut("left", max(min(share, max(w.get_width() for w in words_) + 0.05), 0.5), 0.15)
        wide = text_width(p.zoom_name, 0.34)
        least, most = min(r[1] for r in rows), max(r[1] for r in rows)
        parts = [card(strip, MUTED, PANEL, 1, 2, 0.12), label(p.zoom_name, 0.34, MUTED, at=(head.x0, head.cy), width=head.w * 0.62, align="left")]
        if most > least:
            parts.append(label(f"+{amount(float(f'{most - least:.4g}'), p.unit)} ({fmt(100 * (most / least - 1), 2)}%)", 0.34, RED,
                               at=(head.x1, head.cy), width=min(head.w * 0.38, head.w - min(wide, head.w * 0.62) - 0.1), align="right", weight="SemiBold"))
        scale = field.w * 0.92 / (1.5 * (high - low))
        at = lambda v: field.x0 + field.w * 0.92 + (v - high) * scale        # noqa: E731
        for (_, value, strong), word, row in zip(rows, words_, inner.rows(len(rows))):
            y0, y1, x = row.cy - each * 0.3, row.cy + each * 0.3, at(value)
            tooth = 0.1         # a torn left edge: the beginning of the bar is not here
            edge = [(field.x0 + (tooth if k % 2 else 0), y0 + (y1 - y0) * k / 4) for k in range(5)]
            parts += [word.shift(np.array([names.x1 - word.get_width() / 2, row.cy, 0.0])),
                      polygon([(x, y0), (x, y1), *reversed(edge)], YELLOW if strong else BLUE, 0.9)]
            if value == least and most > least:
                parts.append(line([(x, row.cy), (at(most), row.cy)], RED, 5))
        if most > least:
            parts.append(dashed((at(most), inner.y0), (at(most), inner.y1), RED, 2.5))
        return parts, rest

    def _setup(self, p):
        rows = self._rows(p)
        area, n = body(p), len(rows)
        self.zoom, area = self._zoom(p, rows, area)
        self.values = [r[1] for r in rows]
        self.means = p.marks in ("mean", "both")
        self.medians = p.marks in ("median", "both")
        self.by = self._by(p)
        foot = area
        self.sketch, area = said_a_sketch(p, area)
        strip = sized(0.34) * 1.4
        if self.medians:
            self.median_row, area = area.cut("top", strip, 0.05)
        if self.means:
            self.mean_row, area = area.cut("bottom", strip, 0.05)
        self.area = area
        seen = [v for q in same_scale(self, p) for _, v, _ in self._rows(q)]
        low, high = min(0.0, min(seen)), max(0.0, max(seen))
        strip = area.h / n
        # Names stand beside the bars in the wide view, above them in the compact one.
        above = narrow()
        names, field = (area, area) if above else area.cut("left", 4.7, 0.2)
        most = [min(area.w * 0.5, max(area.w - text_width(name, 0.34) - 0.3, 2.0)) if above else 4.1 for name, *_ in rows]
        numbers = [self._number(p, value, room, True) for (_, value, _), room in zip(rows, most)]
        if self.by and any(text_width(t, 0.34) > room for t, room in zip(numbers, most)):      # the amounts and the names come first
            numbers = [self._number(p, value, room, False) for (_, value, _), room in zip(rows, most)]
        room = 0.0 if above else max(2.8, *(text_width(t, 0.34) + 0.25 for t in numbers))  # for the number at the end of a bar
        scale = (field.w - room * (2 if low < 0 else 1)) / max(high - low, 1e-12)
        self.zero = zero = field.x0 + (room if low < 0 else 0) - low * scale
        self.scale, self.unit, self.field = scale, p.unit, field
        self.rows, self.names = [], (words_ := [])
        # A bar named after a color has that color; the others share one, and the stressed one stands out by its words too.
        called = [r[0] for r in rows]
        own = self.own = said_colors(called)
        lines = [zero + value * scale for on, value in ((self.medians, float(np.median(self.values))), (self.means, sum(self.values) / n), (self.by, self.by and self.by[1])) if on]
        plain, stressed = free_color(called, BLUE, TEAL, PURPLE), free_color(called, YELLOW)
        for k, (name, value, strong) in enumerate(rows):
            color = own[k] if own[k] else stressed if strong else plain if not p.highlight else "#3F7F92"
            ink = stressed if strong else INK
            number_ = numbers[k]
            top = area.y1 - strip * k
            if above:
                line_ = min(strip * 0.6, 0.5)
                block = min(strip, 1.25)
                top -= (strip - block) / 2
                y, thick = top - line_ - (block - line_) * 0.42, (block - line_) * 0.72
                wide = min(text_width(number_, 0.34) + 0.1, area.w * 0.5)
                words_.append(label(name, 0.34, ink, at=(area.x0, top - line_ * 0.52), width=area.w - wide - 0.2, align="left"))
                word = label(number_, 0.34, ink, at=(self._free(area.x1, wide, lines, area.x0 + text_width(name, 0.34) + 0.2, area.x1, -1), top - line_ * 0.52), width=wide, align="right")
            else:
                y, thick = top - strip / 2, min(strip * 0.62, 0.95)
                words_.append(label(name, 0.36, ink, at=(names.x1, y), width=names.w, height=max(strip - 0.06, 0.4), align="right"))
                way = 1 if value >= 0 else -1
                at = self._free(zero + value * scale + way * 0.15, text_width(number_, 0.34), lines, field.x0, field.x1, way)
                word = label(number_, 0.34, INK, at=(at, y), width=room - 0.2, align="left" if way > 0 else "right")
            words_[-1].stands_for = color
            self.rows.append((y, value, color, thick, word))
        # In the compact view the line of zero stands only beside the bars: it would cross the names.
        zero_line = [[(zero, y - t / 2 - 0.04), (zero, y + t / 2 + 0.04)] for y, _, _, t, _ in self.rows] if above else [[(zero, area.y0), (zero, area.y1)]]
        self.base = [title(p.title), segments(zero_line, MUTED, 3), *words_, *self.sketch, *scale_head(p, zero, foot)]

    @staticmethod
    def _free(at, wide, lines, low, high, way):
        """The edge of a number, `way` 1 the left one and -1 the right one, moved beside every line that would run through it, where there is room for that."""
        crossed = lambda edge: any(min(edge, edge + way * wide) - 0.1 < x < max(edge, edge + way * wide) + 0.1 for x in lines)      # noqa: E731
        beside = [x + side * 0.15 + (0 if side == way else side * wide) for x in lines for side in (1, -1)]
        fits = [e for e in beside if not crossed(e) and low <= min(e, e + way * wide) and max(e, e + way * wide) <= high + 1e-6]
        return min(fits, key=lambda e: (way * (e - at) < 0, abs(e - at))) if crossed(at) and fits else at

    def _number(self, p, value, room, measured):
        """What stands at the end of a bar: its value with its unit, and when `measured` how many times the measuring bar it is; that one is 1×."""
        if p.sketch:
            return ""
        times = f" ({fmt(value / self.by[1], 2)}×)" if self.by and measured else ""
        return amount(value, p.unit, room - text_width(times, 0.34)) + times

    def _draw(self, p, t):
        """0 to 1: the bars grow, one after another. 1 to 2: the lines find their places."""
        parts, n = [*(self.zoom if t >= 0.999 else [])], len(self.rows)
        for k, (y, value, color, thick, word) in enumerate(self.rows):
            s = ease(min(t, 1) * (1 + 0.12 * n) - 0.12 * k)
            end = self.zero + value * self.scale * s
            if abs(end - self.zero) > 0.01:
                parts.append(part_fill([(self.zero, y - thick / 2), (end, y - thick / 2), (end, y + thick / 2), (self.zero, y + thick / 2)], color, 0.5 if p.sketch and color not in self.own else 0.9))
            if s >= 0.999:      # a number only when it is true: 4.47 people never existed
                parts.append(word)
        a = self.area
        if t > 1:
            s = ease(t - 1)
            for on, value, name, color, row, y0, y1 in (
                    (self.medians, float(np.median(self.values)), p.median_name, GREEN, "median_row", a.y0, a.y1 + 0.05),
                    (self.means, sum(self.values) / n, p.mean_name, ORANGE, "mean_row", a.y0 - 0.05, a.y1),
                    (self.by is not None, self.by[1] if self.by else 0, "", INK, None, a.y0, a.y1)):
                if not on:
                    continue
                x = self.zero + value * self.scale * s
                # The line stops at every number and name it would run through.
                blocks = sorted((w.get_center()[1] - w.get_height() / 2 - 0.06, w.get_center()[1] + w.get_height() / 2 + 0.06) for w in [*(r[-1] for r in self.rows), *self.names]
                                if len(w.submobjects) and w.get_center()[0] - w.get_width() / 2 - 0.08 < x < w.get_center()[0] + w.get_width() / 2 + 0.08)
                low = y0
                for under, over in [*blocks, (y1, y1)]:
                    if under - low > 0.1:
                        parts.append(dashed((x, low), (x, under), color, 4))
                    low = over
                if s >= 0.999 and row and p.sketch:
                    half = min(text_width(clean(name), 0.36) / 2 + 0.05, a.w / 2)
                    parts.append(label(name, 0.36, color, at=(min(max(x, a.x0 + half), a.x1 - half), getattr(self, row).cy), width=2 * half))
                elif s >= 0.999 and row:
                    text = amount(value, self.unit, a.w * 0.5, 0.36)
                    half = min((text_width(f"{clean(name)}: {text}", 0.36) + 0.1) / 2, a.w / 2)
                    parts.append(reading(name, text, 0.36, color, at=(min(max(x, a.x0 + half), a.x1 - half), getattr(self, row).cy), width=2 * half))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 2)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.play(live.to(1, 2.6, linear))
        if self.means or self.medians or self.by:
            scene.play(live.to(2, 1.4, linear))
        elif self.zoom:         # time to look through the magnifier
            scene.wait(1.2)


class Layers(Box):
    manifest = {
        "id": "layers",
        "title": {"en": "Signal through layers", "pl": "Sygnał przez warstwy"},
        "says": {"en": "Every layer passes on something more digested.",
                 "pl": "Każda warstwa czyta poprzednią i przekazuje dalej coś bardziej przetworzonego."},
        "always": {"en": "every node reads the whole layer before; brightness means nothing",
                   "pl": "każdy węzeł czyta całą poprzednią warstwę i nic nie wraca; jasność węzłów nic nie znaczy"},
        "regime": "not for real weights and numbers: neural_votes",
        "good_for": ["neural network", "layers of abstraction", "from senses to decision",
                     "sieć neuronowa", "warstwy", "warstwy abstrakcji", "od zmysłów do decyzji", "sztuczna inteligencja"],
        "shape": ["layers", "transformation step by step", "many to many"],
        "params": {
            "title": TITLE,
            "names": items(["pixels", "edges", "shapes", "cat?"], "Names", "Nazwy warstw", 2, 6, max=18),
            "sizes": items([6, 5, 4, 2], "Nodes in each layer", "Węzły w każdej warstwie", 2, 6, item="number"),
            "strongest": switch(True, "Strongest path", "Pokaż najsilniejszą ścieżkę"),
        },
        "facts": {"layers": fact("layers", "warstwy"), "nodes": fact("nodes in all", "wszystkie węzły"), "links": fact("links in all", "wszystkie połączenia")},
        "main": ["strongest"], "ghost": [],
        "example": {"names": ["raw data", "signals", "patterns", "decision"], "sizes": [8, 6, 4, 1]},
    }

    def _sizes(self, p):
        given = (list(p.sizes) + [p.sizes[-1]] * len(p.names))[:len(p.names)]
        return [min(max(int(round(abs(v))), 1), 8) for v in given]

    def facts(self, p):
        sizes = self._sizes(p)
        return {"layers": len(sizes), "nodes": sum(sizes), "links": sum(a * b for a, b in zip(sizes, sizes[1:]))}

    def _setup(self, p):
        area = body(p)
        n = len(p.names)
        sizes = self._sizes(p)
        foot, field = area.cut("bottom", 1.7 if max(map(len, p.names)) > 9 else 0.95, 0.1)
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
        self.names = [label(name, 0.34, INK, at=(c.cx, foot.cy), width=c.w - 0.08, height=foot.h) for name, c in zip(p.names, columns)]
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
                parts.append(ellipse(at, self.r, color=mix(PANEL, YELLOW if chosen else INK, on), stroke=3, stroke_color=YELLOW if chosen else MUTED))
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


class SetsOverlap(Box):
    sides = {"left": BLUE, "right": YELLOW, None: (GREEN,)}
    manifest = {
        "id": "sets_overlap",
        "title": {"en": "What two things share", "pl": "Co łączy dwie rzeczy"},
        "says": {"en": "Two groups, what is only in one, and what they share.",
                 "pl": "Dwie grupy: co należy tylko do jednej, a co jest wspólne."},
        "always": {"en": "the middle belongs to both in the same sense; circles say no sizes",
                   "pl": "to, co w środku, należy do obu grup w tym samym sensie; koła są równe i nie mówią o wielkości"},
        "good_for": ["Venn diagram", "similarities and differences", "conditional probability", "overlap", "definitions compared",
                     "diagram Venna", "część wspólna", "podobieństwa i różnice", "co łączy", "czym się różni"],
        "shape": ["overlap", "membership", "comparison"],
        "params": {
            "title": TITLE,
            "left": words("cats", "Left", "Lewy zbiór", max=28), "right": words("dogs", "Right", "Prawy zbiór", max=28),
            "only_left": items(["purr", "climb"], "Only in the left", "Tylko w lewym", 0, 4, max=20),
            "both": items(["fur", "four legs"], "In both", "Wspólne", 0, 4, max=20),
            "only_right": items(["bark", "fetch"], "Only in the right", "Tylko w prawym", 0, 4, max=20),
            "overlap": number(0, 1, 0.4, "Overlap", "Jak bardzo się pokrywają", 0.02),
        },
        "facts": {"shared": fact("things in both", "rzeczy wspólne"), "only_one": fact("things in one group only", "rzeczy tylko w jednej"),
                  "covered": fact("part of each circle that is shared", "wspólna część każdego koła", unit="%")},
        "main": ["overlap"], "ghost": [],
        "example": {"left": "stress", "right": "excitement", "only_left": ["threat", "avoid"], "both": ["fast heart", "alertness"],
                    "only_right": ["chance", "approach"], "overlap": 0.6},
    }

    @staticmethod
    def _share(p):
        """How much the circles overlap: where words stand for what both have, there is a place that both have."""
        return max(p.overlap, 0.15) if p.both else p.overlap

    def facts(self, p):
        half = 2.1 * (1 - self._share(p)) / 2        # half of the distance between the centres, in radii
        share = 0 if half >= 1 else 2 / math.pi * (math.acos(half) - half * math.sqrt(1 - half * half))
        return {"shared": len(p.both), "only_one": len(p.only_left) + len(p.only_right), "covered": round(100 * share, 1)}

    def _setup(self, p):
        area = body(p)
        # The words live in columns under the circles, so that any overlap leaves room for them.
        most = max(len(p.only_left), len(p.both), len(p.only_right), 1)
        width = (area.w - (0.3 if narrow() else 0.6)) / 3
        two = any(text_width(clean(t), 0.32) > width for names in (p.only_left, p.both, p.only_right) for t in names)
        row = 0.9 if two else 0.42 if not narrow() else 0.5
        self.lists, rest = area.cut("bottom", row * most + 0.05, 0.12)
        self.head_at, self.field = two_words(rest, p.left, p.right, 0.44, smallest=0.34, ends=False)
        self.r = min(self.field.h / 2, 2.6, area.w / 4.25)
        self.columns = self.lists.columns(3, 0.15 if narrow() else 0.3)
        self.base = [title(p.title)]
        for names, column, color in ((p.only_left, self.columns[0], BLUE), (p.both, self.columns[1], GREEN), (p.only_right, self.columns[2], YELLOW)):
            for k, name in enumerate(names):
                self.base.append(label(name, 0.34, color, at=(column.cx, column.y1 - row * (k + 0.5)), width=column.w, lines=2 if two else 1))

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
        for name, where, color in ((p.left, self.head_at[0], BLUE), (p.right, self.head_at[1], YELLOW)):
            parts.append(label(name, 0.44, color, weight="SemiBold", **where))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self._share(p))]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(title(p.title))
        scene.play(FadeIn(live), run_time=0.7)
        scene.play(live.to(self._share(p), 1.8))
        rest = self.base[1:]
        if rest:
            scene.play(LaggedStart(*(FadeIn(m) for m in rest), lag_ratio=0.25), run_time=1.6)


class Sorting(Box):
    manifest = {
        "id": "sorting",
        "title": {"en": "Sorting step by step", "pl": "Sortowanie krok po kroku"},
        "says": {"en": "Order out of many small swaps; the method decides how many.",
                 "pl": "Porządek powstaje z wielu małych zamian, a metoda decyduje, ile ich trzeba."},
        "always": {"en": "two are compared at a time",
                   "pl": "naraz porównywane są tylko dwie rzeczy; zamiana przenosi dokładnie dwie"},
        "good_for": ["sorting algorithm", "bubble sort", "insertion sort", "selection sort", "complexity", "putting things in order",
                     "sortowanie", "algorytm", "sortowanie bąbelkowe", "porządkowanie", "złożoność"],
        "shape": ["algorithm", "order from disorder", "steps"],
        "params": {
            "title": TITLE,
            "values": items([5, 2, 8, 1, 9, 3, 7], "Values", "Wartości", 3, 14, item="number"),
            "method": choice(["bubble", "insertion", "selection"], "bubble", "Method", "Metoda"),
            "progress": number(0, 100, 100, "Progress, %", "Postęp, %", 1),
            "steps_name": words("comparisons", "Word for comparisons", "Słowo: porównania"),
        },
        "facts": {
            "comparisons": fact("comparisons so far", "porównania do tej chwili"), "all_comparisons": fact("comparisons it takes in all", "ile porównań trzeba razem"),
            "swaps": fact("swaps it takes in all", "ile zamian trzeba razem"), "sorted": fact("it is finished", "jest skończone"),
        },
        "main": ["progress", "method"], "ghost": [],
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

    def facts(self, p):
        steps = self._steps(list(p["values"]), p.method)
        done = min(int(math.ceil(len(steps) * p.progress / 100 - 1e-9)), len(steps))
        return {"comparisons": done, "all_comparisons": len(steps), "swaps": sum(before != after for before, after, *_ in steps), "sorted": done == len(steps)}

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
                      label(fmt(value, within=self.gap * 0.97, size=0.32), 0.32, INK, at=(x, y - 0.3), width=self.gap * 0.97)]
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
        "says": {"en": "What came last leaves first, or what came first.",
                 "pl": "Stos oddaje to, co przyszło ostatnie; kolejka obsługuje tego, kto był pierwszy."},
        "always": {"en": "one leaves at a time",
                   "pl": "naraz wychodzi jedna rzecz; stos oddaje najnowszą, kolejka najstarszą"},
        "good_for": ["stack", "queue", "LIFO", "FIFO", "order of service", "undo", "waiting line", "inbox",
                     "stos", "kolejka", "kolejność obsługi", "cofnij", "poczekalnia", "skrzynka"],
        "shape": ["order of handling", "in and out"],
        "params": {
            "title": TITLE,
            "kind": choice(["stack", "queue"], "stack", "Kind", "Rodzaj"),
            "items": items(["first", "second", "third", "fourth"], "Items in order of arrival", "Elementy w kolejności przybycia", 2, 6, max=20),
            "taken": integer(0, 6, 2, "Taken out", "Ile już wyjęto"),
            "in_name": words("waiting", "Word for what is inside", "Słowo na to, co w środku", max=30),
            "out_name": words("taken out", "Word for what left", "Słowo na to, co wyszło", max=30),
            "results": items([], "What each becomes", "Czym staje się każdy po wyjściu", 0, 6, max=14),
        },
        "facts": {"inside": fact("still inside", "nadal w środku"), "out": fact("taken out", "już wyszło"), "next_out": fact("next to leave", "następny do wyjścia")},
        "main": ["taken", "kind"], "ghost": [],
        "example": {"kind": "queue", "items": ["Ann", "Bob", "Eve", "Tom"], "taken": 1, "in_name": "in line", "out_name": "served"},
    }

    def sentence(self, p):
        return {"en": "What came last leaves first.", "pl": "To, co przyszło ostatnie, wychodzi pierwsze."} if p.kind == "stack" else {"en": "What came first leaves first.", "pl": "Kto przyszedł pierwszy, ten pierwszy wychodzi."}

    def facts(self, p):
        n = len(p["items"])
        out = min(p.taken, n)
        return {"inside": n - out, "out": out, "next_out": None if out == n else p["items"][out if p.kind == "queue" else n - 1 - out]}

    def _setup(self, p):
        area = body(p)
        heads, field = area.cut("top", 0.95 if narrow() else 0.6, 0.3)
        names = p["items"]
        n = len(names)
        left, right = field.columns(2, 0.45 if narrow() else 1.4)
        high = min(field.h / n, 0.95)
        self.home = [(left.cx, field.y0 + high * (k + 0.5)) for k in range(n)]
        self.out = [(right.cx, field.y0 + high * (k + 0.5)) for k in range(n)]
        self.size = (min(left.w - (0.24 if narrow() else 0.3), 4.6 if narrow() else 5.4) / 2, high / 2 - 0.04)
        self.count = min(p.taken, n)
        # A queue is served from the bottom, where the first one stands; a stack from the top.
        self.leaves = list(range(n)) if p.kind == "queue" else list(range(n - 1, -1, -1))
        self.start = (left.cx, field.y1 - high / 2 + 0.3)
        x, y0, y1 = left.cx, field.y0 - 0.08, field.y1
        wide = self.size[0] + 0.14
        walls = [[(x - wide, y1), (x - wide, y0), (x + wide, y0), (x + wide, y1)]] if p.kind == "stack" else [
            [(x - wide, y1), (x - wide, y0)], [(x + wide, y1), (x + wide, y0 + high + 0.05)]]
        self.base = [title(p.title), segments(walls, MUTED, 5),
                     label(p.in_name, 0.36, BLUE, at=(left.cx, heads.cy), width=left.w, height=heads.h), label(p.out_name, 0.36, GREEN, at=(right.cx, heads.cy), width=right.w, height=heads.h)]

    def _block(self, p, k, at, out):
        w, h = self.size
        box = Area(at[0] - w, at[1] - h, at[0] + w, at[1] + h)
        text = p["items"][k]
        if out and k < len(p.results):      # what came of it is what leaves
            text = f"{text} → {p.results[k]}"
        return [card(box, GREEN if out else BLUE, PANEL, 1, 3, 0.1), label(text, 0.36, INK, at=box.center, width=box.w - 0.16, height=box.h)]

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
                step = int(gone) + ease(min(max((gone % 1 - 0.5) * 2, 0), 1))
                home[1] -= (self.home[1][1] - self.home[0][1]) * min(step, self.count)
                home[1] = max(home[1], self.home[0][1])
            if s > 0:
                goal = np.array(self.out[rank])
                lift = home if p.kind == "queue" else np.array([home[0], self.home[-1][1]])
                if p.kind == "queue":
                    at = home * 1.0
                    at[1] = self.home[0][1]
                    at = at + (goal - at) * ease(s)
                else:
                    q = ease(s)
                    at = home + (lift - home) * min(q * 3, 1) if q < 1 / 3 else lift + (goal - lift) * (q - 1 / 3) * 1.5
            else:
                drop = 1 - ease(into)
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


class Quadrants(Box):
    manifest = {
        "id": "quadrants",
        "title": {"en": "Map with two axes", "pl": "Mapa z dwiema osiami"},
        "says": {"en": "Two questions at once: where each thing lands.",
                 "pl": "Dwa pytania naraz: gdzie ląduje każda rzecz i co znaczą cztery rogi."},
        "always": {"en": "two separate questions, each from little to much",
                   "pl": "dwa osobne pytania, każde od mało do dużo; miejsca na obrazie są prawdziwe"},
        "good_for": ["Eisenhower matrix", "effort and value", "positioning", "risk map", "personality axes", "prioritising",
                     "macierz Eisenhowera", "pilne i ważne", "priorytety", "wysiłek i korzyść", "mapa ryzyka", "dwie osie"],
        "shape": ["two dimensions", "classification", "position"],
        "params": {
            "title": TITLE,
            "x_name": words("urgent", "Horizontal question", "Pytanie poziome"), "y_name": words("important", "Vertical question", "Pytanie pionowe"),
            "corners": items(["plan it", "do it now", "drop it", "delegate"], "Top left, top right, bottom left, bottom right",
                             "Rogi: lewy górny, prawy górny, lewy dolny, prawy dolny", 4, 4, max=22),
            "things": items(["exam", "email"], "Things", "Rzeczy do umieszczenia", 0, 6, max=20),
            "x": items([8, 7], "Horizontal, 0 to 10", "Ich wartości poziome, 0 do 10", 0, 6, item="number"),
            "y": items([9, 3], "Vertical, 0 to 10", "Ich wartości pionowe, 0 do 10", 0, 6, item="number"),
        },
        "facts": {"top_left": fact("in the top left corner", "w lewym górnym rogu"), "top_right": fact("in the top right corner", "w prawym górnym rogu"),
                  "bottom_left": fact("in the bottom left corner", "w lewym dolnym rogu"), "bottom_right": fact("in the bottom right corner", "w prawym dolnym rogu")},
        "main": [], "ghost": [],
        "example": {"things": ["sleep", "tax form", "news feed", "phone call"], "x": [3, 8.5, 2, 7], "y": [9, 8, 1.5, 3]},
    }

    def facts(self, p):
        found = {"top_left": [], "top_right": [], "bottom_left": [], "bottom_right": []}
        for name, x, y in zip(p.things, p.x, p.y):
            if x != 5 and y != 5:           # on a line it is in no corner
                found[("top" if y > 5 else "bottom") + ("_right" if x > 5 else "_left")].append(name)
        return {k: ", ".join(v) or None for k, v in found.items()}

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
            self.base += [card(q.inset(0.05), color, color, 0.12, 0), label(text, 0.36, color, at=at, width=f.w / 2 - 0.35)]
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
            # A name stands beside its point, on the side with room. One that fits on neither goes under it, or over it at the edge.
            edge = (f.cx + 0.2, f.x1 - 0.1) if right else (f.x0 + 0.1, f.cx - 0.2)
            plan = []
            for k in half:
                (px, py), need = self.points[k], text_width(clean(p.things[k]), 0.32) + 0.02
                rooms = {1: edge[1] - px - 0.28, -1: px - edge[0] - 0.28}
                toward = -1 if px > (edge[0] + edge[1]) / 2 else 1
                side = toward if rooms[toward] >= need else -toward if rooms[-toward] >= need else 0
                plan.append((k, side, need, py if side else py - 0.42 if py - 0.6 > lo else py + 0.42))
            for (k, side, need, _), y in zip(plan, spread([v[3] for v in plan], sized(0.32) * 1.25, lo, hi)):
                px, py = self.points[k]
                if side:
                    at, link = (px + side * 0.28, y), (px + side * 0.24, y)
                    text = label(p.things[k], 0.32, INK, at=at, width=need, align="left" if side > 0 else "right")
                else:
                    wide = min(need, edge[1] - edge[0])
                    at = (min(max(px, edge[0] + wide / 2), edge[1] - wide / 2), y)
                    link = (px, y + (0.2 if y < py else -0.2))
                    text = label(p.things[k], 0.32, INK, at=at, width=wide)
                lead = [line([(px, py), link], YELLOW, 2, 0.6)] if abs(y - py) > 0.08 else []
                self.marks[k] = [*lead, dot((px, py), 0.13, YELLOW), text]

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
        "says": {"en": "How far apart sizes really are.",
                 "pl": "Każdy krok drabiny to dziesięć razy więcej: jak daleko od siebie są rzeczy naprawdę."},
        "always": {"en": "every step of the ruler is ten times more",
                   "pl": "każdy krok miarki to dziesięć razy więcej; miejsca na tej skali są prawdziwe"},
        "good_for": ["orders of magnitude", "logarithmic scale", "sizes in nature", "decibels", "earthquakes", "money from wage to budget",
                     "rzędy wielkości", "skala logarytmiczna", "jak wielkie", "jak małe", "decybele", "porównanie rozmiarów"],
        "shape": ["scale", "logarithm", "distance between amounts"],
        "params": {
            "title": TITLE,
            "names": items(["ant", "person", "mountain"], "Names", "Nazwy", 2, 8, max=28),
            "values": items([0.005, 1.7, 3000], "Sizes (above zero)", "Wielkości (większe od zera)", 2, 8, item="number"),
            "unit": words("m", "Unit", "Jednostka", max=8),
        },
        "facts": {"times": fact("largest against smallest", "największe względem najmniejszego", unit="×"), "steps_of_ten": fact("steps of ten between them", "kroków po dziesięć między nimi")},
        "main": [], "ghost": [],
        "example": {"names": ["atom", "virus", "hair", "person", "Earth"], "values": [1e-10, 1e-7, 7e-5, 1.7, 1.27e7], "unit": "m"},
    }

    def _pairs(self, p):
        """(size, name) from the smallest."""
        pairs = sorted((float(v), name) for name, v in zip(p.names, p["values"]) if float(v) > 0)
        if not pairs:
            raise ValueError("the sizes must be above zero")
        return pairs

    def facts(self, p):
        pairs = self._pairs(p)
        times = pairs[-1][0] / pairs[0][0]
        return {"times": float(f"{times:.4g}"), "steps_of_ten": round(math.log10(times), 1)}

    def _setup(self, p):
        area = body(p)
        pairs = self._pairs(p)
        tints = [seen_tone(c) for c in named_colors([name for _, name in pairs], [name for _, name in self._pairs(self.versus.p)] if self.versus and self.versus.halves else ())]
        logs = [math.log10(v) for v, _ in pairs]
        lo, hi = math.floor(logs[0] - 1e-9), math.ceil(logs[-1] + 1e-9)
        if hi - lo < 1:
            hi = lo + 1
        lo, hi = (int(v) for v in one_axis(p.unit, lo, hi))
        self.span, self.down = (lo, hi), narrow()
        if self.down:                       # the ruler stands up, and every thing has a line of its own
            x, y0, y1, n = area.x0 + 1.35, area.y0 + 0.4, area.y1 - 0.45, len(pairs)
            self.at = lambda e: (x, y0 + (e - lo) / (hi - lo) * (y1 - y0))
            step = max(1, math.ceil((hi - lo) / 11))
            self.base = [title(p.title), line([(x, y0), (x, y1)], MUTED, 4), segments([[(x - 0.1, self.at(e)[1]), (x + 0.1, self.at(e)[1])] for e in range(lo, hi + 1)], MUTED, 3)]
            self.base += [label("10" + _superscript(e), 0.3, MUTED, at=(x - 0.25, self.at(e)[1]), width=1.05, align="right") for e in range(lo, hi + 1, step)]
            rows = spread([self.at(v)[1] for v in logs], min(1.0, (y1 - y0) / max(n - 1, 1)), y0, y1)
            self.marks = []
            for k, ((value, name), row) in enumerate(zip(pairs, rows)):
                (_, y), color, left = self.at(logs[k]), tints[k], x + 0.95
                self.marks.append((logs[k], [
                    line([(x, y), (x + 0.35, y), (left - 0.25, row), (left - 0.08, row)], color, 2.5, 0.8), dot((x, y), 0.14, color),
                    label(name, 0.38, readable(color), at=(left, row), width=(area.x1 - left) * 0.56, align="left", weight="SemiBold", height=min(1.0, (y1 - y0) / max(n - 1, 1))),
                    label(_with_unit(value, p.unit), 0.32, INK, at=(area.x1, row), width=(area.x1 - left) * 0.42, align="right")]))
            return
        x0, x1, y = area.x0 + 0.5, area.x1 - 0.5, area.cy
        self.x = lambda e: x0 + (e - lo) / (hi - lo) * (x1 - x0)
        self.at = lambda e: (self.x(e), y)
        step = max(1, math.ceil((hi - lo) / 12))
        ticks = list(range(lo, hi + 1, step))
        self.base = [title(p.title), line([(x0, y), (x1, y)], MUTED, 4),
                     segments([[(self.x(e), y - 0.1), (self.x(e), y + 0.1)] for e in range(lo, hi + 1)], MUTED, 3)]
        for e in ticks:
            self.base.append(label("10" + _superscript(e), 0.3, MUTED, at=(self.x(e), y - 0.36), width=(x1 - x0) / len(ticks) - 0.05))
        self.marks, n = [], len(pairs)
        for side in (0, 1):
            group = list(range(n))[side::2]
            if not group:
                continue
            way = 1 if side == 0 else -1
            wide = min(area.w / len(group) - 0.2, 3.4)
            xs = spread([self.x(logs[k]) for k in group], wide + 0.2, area.x0 + wide / 2, area.x1 - wide / 2)
            for k, x in zip(group, xs):
                at, color = self.x(logs[k]), tints[k]
                base = y + way * 1.35 if way > 0 else y - 1.5
                self.marks.append((logs[k], [
                    segments([[(at, y), (at, y + 0.65), (x, base - 0.1)]] if way > 0 else  # downwards it steps over the tick number
                             [[(at, y), (at, y - 0.18)], [(at, y - 0.54), (at, y - 0.75), (x, base + 0.1)]], color, 2.5, 0.8),
                    dot((at, y), 0.14, color),
                    self._under(label(pairs[k][1], 0.4, readable(color), width=wide, lines=3, weight="SemiBold"), x, base + way * 0.56, way),
                    label(_with_unit(pairs[k][0], p.unit), 0.3, INK, at=(x, base + way * 0.25), width=wide)]))
        self.marks.sort(key=lambda m: m[0])

    @staticmethod
    def _under(word, x, y, way):
        """A name of one to three lines that grows away from the ruler."""
        return word.shift(np.array([x, y + way * word.get_height() / 2, 0.0])) if len(word.submobjects) else word

    def build(self, p):
        self._setup(p)
        return [*self.base, *(m for _, mark in self.marks for m in mark)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        def draw(e):
            tip = [dot(self.at(e), 0.12, YELLOW)] if e < self.span[1] else []
            return [*tip, *(m for at, mark in self.marks if at <= e + 1e-9 for m in mark)]

        scene.play(Live(draw, self.span[0]).to(self.span[1], 1.8 + 0.4 * len(self.marks), linear))


def _superscript(n):
    return str(n).translate(str.maketrans("-0123456789", "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"))


def _size(v):
    if 1e-3 <= v < 1e6:
        return fmt(v)
    e = math.floor(math.log10(v))
    head = fmt(v / 10 ** e)
    return (f"{head}·" if head != "1" else "") + "10" + _superscript(e)


def _with_unit(value, unit):
    written = _size(value)
    return f"{written} {after_number(written, clean(unit), language())}".strip()
