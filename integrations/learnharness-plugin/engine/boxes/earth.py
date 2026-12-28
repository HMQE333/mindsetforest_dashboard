"""Boxes about the Earth: places reached one after another on a real map, and how high the sun stands over one of them."""

import json
import math
import os

import numpy as np

from box import *
from boxes.common import ease, plate
from boxes.seaways import by_sea

NIGHT = real("#0B0F1C")


def _coast():
    """Outlines of the lands and of today's countries: degrees, one array of points each. Read once."""
    if not _coast.read:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "coast.json"), encoding="utf-8") as file:
            data = json.load(file)
        for key in ("land", "borders"):
            _coast.read[key] = [np.cumsum(np.array(path, dtype=float).reshape(-1, 2), axis=0) / 100 for path in data[key]]
    return _coast.read


_coast.read = {}


def _lands():
    return _coast()["land"]


def _inside(points, a):
    """A closed shape cut off at the edges of an area (Sutherland and Hodgman)."""
    for axis, limit, sign in ((0, a.x0, 1), (0, a.x1, -1), (1, a.y0, 1), (1, a.y1, -1)):
        if len(points) < 3:
            return points[:0]
        far = sign * (points[:, axis] - limit)
        if (far >= 0).all():
            continue
        out = []
        for p, q, u, v in zip(np.roll(points, 1, 0), points, np.roll(far, 1), far):
            if (u < 0) != (v < 0):
                out.append(p + (q - p) * u / (u - v))
            if v >= 0:
                out.append(q)
        points = np.array(out).reshape(-1, 2)
    return points


def _pieces(points, a):
    """The bits of an open line that lie in an area."""
    low, high = np.minimum(points[:-1], points[1:]), np.maximum(points[:-1], points[1:])
    near = (high[:, 0] > a.x0) & (low[:, 0] < a.x1) & (high[:, 1] > a.y0) & (low[:, 1] < a.y1)
    out, run = [], []
    for i in np.nonzero(near)[0]:
        got = clip_segment(points[i], points[i + 1], a)
        if got is None:
            continue
        if run and np.hypot(*(np.array(run[-1]) - got[0])) < 1e-6:
            run.append(got[1])
        else:
            if len(run) > 1:
                out.append(run)
            run = [got[0], got[1]]
    return [*out, run] if len(run) > 1 else out


def _dashes(way, dash=0.17, gap=0.12):
    """The way in pieces: over the sea."""
    way = np.asarray(way, dtype=float)
    size = float(np.hypot(*np.diff(way, axis=0).T).sum())
    return [trim(way, start, max(size - start - dash, 0)) for start in np.arange(0, max(size - 0.1, 0.01), dash + gap)]


class PlacesOnMap(Box):
    manifest = {
        "id": "places_on_map",
        "title": {"en": "From place to place on a map", "pl": "Z miejsca na miejsce na mapie"},
        "says": {"en": "Which way it went over the map; what was reached first and last.",
                 "pl": "Którędy to szło po mapie, co było pierwsze, a co ostatnie."},
        "always": {"en": "true spots, straight lines, not roads; by sea dashed, round the capes",
                   "pl": "każde miejsce tam, gdzie leży naprawdę; linie są proste i mówią skąd dokąd, a nie którą drogą; morzem: przerywane, po wodzie, dookoła lądów"},
        "regime": "earth=false: your own plan, 0..100 from bottom left",
        "good_for": ["spread of an epidemic", "voyage", "trade route", "migration", "campaign", "expansion", "where a word or a food came from", "history on a map", "geography",
                     "mapa", "którędy szło", "podróż", "wyprawa", "szlak handlowy", "wędrówka", "rozprzestrzenianie", "skąd przyszło", "epidemia", "marsz wojska", "gdzie leży", "plan mieszkania"],
        "shape": ["places in space", "path on a map", "order of arrival"],
        "params": {
            "title": TITLE,
            "places": items(["Venice", "Acre", "Hormuz", "Kashgar", "Beijing"], "In order", "Miejsca, w kolejności", 2, 9, max=16),
            "east": items([12.3, 35.1, 56.5, 76.0, 116.4], "Longitudes, west below 0", "Długość geograficzna, zachodnia ujemna", 2, 9, item="number"),
            "north": items([45.4, 32.9, 27.1, 39.5, 39.9], "Latitudes, south below 0", "Szerokość geograficzna, południowa ujemna", 2, 9, item="number"),
            "when": items([], "When reached", "Kiedy dotarło do każdego", 0, 9, max=14),
            "came_from": items([], "Place it came from (empty = previous, 0 = none)", "Numer miejsca, z którego przyszło (puste = z poprzedniego, 0 = nowy początek)", 0, 9, item="number"),
            "sea": items([], "Places reached by sea, by number", "Numery miejsc, do których dotarło morzem", 0, 9, item="number"),
            "canals": switch(False, "Suez and Panama open", "Kanały Sueski i Panamski otwarte"),
            "sea_name": words("by sea", "Word: by sea", "Słowo: morzem", max=16, used_when={"earth": [True]}),
            "earth": switch(True, "Real coastlines", "Prawdziwe wybrzeża"),
            "borders": switch(False, "Today's borders", "Dzisiejsze granice"),
            "moment": integer(0, 9, 9, "Places reached", "Ile miejsc już osiągnięto"),
        },
        "facts": {
            "reached": fact("places reached", "ile miejsc osiągnięto"), "last": fact("the last one reached", "ostatnie osiągnięte"),
            "heads": fact("where the last one lies from the first", "gdzie leży ostatnie, patrząc z pierwszego"),
            "straight_km": fact("the drawn lines together, straight ones as the crow flies", "narysowane linie razem, proste w linii prostej", unit="km"),
            "longest_leg": fact("the longest line", "najdłuższa linia"),
            "without_spot": fact("places without a longitude or a latitude", "miejsca bez współrzędnych", max=0, why="give every place its own number in east and in north"),
        },
        "main": ["moment", "borders"], "ghost": [],
        "example": {"places": ["Lisbon", "Cape Verde", "Good Hope", "Malindi", "Calicut"], "east": [-9.1, -23.5, 18.5, 40.1, 75.8], "north": [38.7, 14.9, -34.4, -3.2, 11.3], "sea": [2, 3, 4, 5],
                    "when": ["July 1497", "July", "November", "April 1498", "May 1498"]},
    }

    def _spots(self, p):
        """(number of places that have a spot, [(x, y)]) in degrees, or 0..100 on a plan of one's own."""
        n = min(len(p.places), len(p.east), len(p.north))
        x, y = (np.array([float(v) for v in values[:n]]) for values in (p.east, p.north))
        if not p.earth:
            return n, np.stack([np.clip(x, 0, 100), np.clip(y, 0, 100)], 1)
        x, y = (np.clip(x, -180, 360) + 180) % 360 - 180, np.clip(y, -80, 80)
        if np.ptp(x) > 180:         # over the Pacific the short way: 170 west is 190 east
            round_ = np.where(x < 0, x + 360, x)
            x = round_ if np.ptp(round_) < np.ptp(x) else x
        return n, np.stack([x, y], 1)

    def _from(self, p, n):
        """For every place the one it was reached from, or None for a start."""
        out = [None]
        for k in range(1, n):
            given = int(round(min(max(float(p.came_from[k]), -1), 99))) if k < len(p.came_from) else k
            out.append(None if given == 0 else given - 1 if 0 < given <= k else k - 1)
        return out

    def _ways(self, p, n, spots):
        """{place k: its leg in degrees (or on the plan), from the place it was reached from}, and which of them go by sea."""
        by, ways, sea = {int(round(v)) for v in p.sea if abs(v) < 99}, {}, set()
        for k, a in enumerate(self._from(p, n)):
            if a is None:
                continue
            ways[k] = np.array([spots[a], spots[k]])
            if p.earth and k + 1 in by and self._km(spots[a], spots[k]) > 1:
                sea.add(k)
                if self._km(spots[a], spots[k]) > 250:
                    ends = int(round((spots[:, 0].min() + spots[:, 0].max()) / 20)) * 10 + 180       # the far side of the globe is not in the picture
                    ways[k] = np.array(by_sea(_lands, tuple(np.round(spots[a], 2)), tuple(np.round(spots[k], 2)), p.canals, ends))
        return ways, sea

    @staticmethod
    def _km(a, b):
        """Along the surface of the Earth."""
        (x1, y1), (x2, y2) = np.radians(a), np.radians(b)
        h = math.sin((y2 - y1) / 2) ** 2 + math.cos(y1) * math.cos(y2) * math.sin((x2 - x1) / 2) ** 2
        return 2 * 6371 * math.asin(min(math.sqrt(h), 1))

    def facts(self, p):
        n, spots = self._spots(p)
        now = min(p.moment, n)
        ways, _ = self._ways(p, n, spots)
        size = lambda way: sum(self._km(a, b) if p.earth else float(np.hypot(*(a - b))) for a, b in zip(way, way[1:]))        # noqa: E731
        legs = [(size(ways[k]), a, k) for k, a in enumerate(self._from(p, n)[:now]) if a is not None]
        longest = max(legs, default=None)
        heads = None
        if now > 1:
            middle = math.cos(math.radians(float(spots[[0, now - 1], 1].mean()))) if p.earth else 1
            dx, dy = (spots[now - 1] - spots[0]) * (middle, 1)
            if math.hypot(dx, dy) > 1e-6:
                heads = ("east", "northeast", "north", "northwest", "west", "southwest", "south", "southeast")[round(math.degrees(math.atan2(dy, dx)) / 45) % 8]
        return {"reached": now, "last": p.places[now - 1] if now else None, "heads": heads, "straight_km": float(f"{sum(leg[0] for leg in legs):.3g}") if p.earth else None,
                "longest_leg": f"{p.places[longest[1]]} - {p.places[longest[2]]}" if longest and longest[0] > 0 else None, "without_spot": len(p.places) - n}

    def remarks(self, p):
        n, spots = self._spots(p)
        if not p.sea:
            return []
        if not p.earth:
            return ["sea is for the real map (earth): on a plan of your own every line is straight"]
        reached = {k + 1 for k, a in enumerate(self._from(p, n)) if a is not None}
        lost = [f"{v:g}" for v in p.sea if round(v) not in reached]
        return [f"sea names place {', '.join(lost)}, to which no line leads: give the numbers of places that were reached by ship, counted from 1; the first one is a start"] if lost else []

    def _setup(self, p):
        self.n, spots = self._spots(p)
        self.now, self.origin = min(p.moment, self.n), self._from(p, self.n)
        self.ways, self.sea = self._ways(p, self.n, spots)
        listed = []
        for _ in range(self.n + 1):          # a name that cannot stand near its place goes under the map, with a number
            self._place(p, spots, listed)
            far = [k for k in range(self.n) if self.names[k] is None]
            if not far:
                break
            listed = sorted({*listed, *far})

    def _place(self, p, spots, listed):
        area = body(p)
        self.listed = {k: i + 1 for i, k in enumerate(listed)}
        if listed:
            longest = max(text_width(f"9 = {clean(p.places[k])}" + (f", {clean(p.when[k])}" if k < len(p.when) and clean(p.when[k]) else ""), 0.32) for k in listed)
            across, high = min(max(int((area.w + 0.15) / (longest + 0.2)), 1), 3), sized(0.32) * 1.35
            foot, area = area.cut("bottom", high * -(-len(listed) // across), 0.1)
            rows = foot.rows(-(-len(listed) // across))
            self.key = {k: rows[i // across].columns(across, 0.15)[i % across] for k, i in zip(listed, range(len(listed)))}
        self.field = area
        self.base = [title(p.title)]
        inner = area.inset(0.5, 0.45)
        if p.earth:
            every = np.concatenate([spots, *self.ways.values()])
            low, high = every.min(0), every.max(0)
            middle = (low + high) / 2
            flat = max(math.cos(math.radians(middle[1])), 0.2)          # a degree of longitude is that much shorter there
            need = np.maximum((high - low) * (flat, 1) * 1.12, (4 * flat, 2.4))
            scale = min(inner.w / need[0], inner.h / need[1])
            place = lambda points: (points - middle) * (flat * scale, scale) + area.center         # noqa: E731
            sea, land = mix(BG, BLUE, 0.16), mix(PANEL, MUTED, 0.22)
            shapes, shores, lines_ = [], [], []
            for turn in (-360, 0, 360):
                for key, paths in _coast().items():
                    if key == "borders" and not p.borders:
                        continue
                    for path in paths:
                        path = place(path + (turn, 0))
                        (x0, y0), (x1, y1) = path.min(0), path.max(0)
                        if x1 < area.x0 or x0 > area.x1 or y1 < area.y0 or y0 > area.y1:
                            continue
                        if key == "land":
                            shapes.append(_inside(path[:-1], area))
                        (shores if key == "land" else lines_).extend(_pieces(path, area))
            self.base += [card(area, FAINT, sea, 1, 0, 0.02), *(polygon(s, land, 1) for s in shapes if len(s) > 2),
                          segments(lines_, MUTED, 1.5, 0.55), segments(shores, MUTED, 2), card(area, FAINT, sea, 0, 2.5, 0.02)]
        else:
            place = lambda points: np.stack([inner.x0 + points[:, 0] / 100 * inner.w, inner.y0 + points[:, 1] / 100 * inner.h], 1)     # noqa: E731
            grid = [[(x, area.y0), (x, area.y1)] for x in np.linspace(inner.x0, inner.x1, 11)] + [[(area.x0, y), (area.x1, y)] for y in np.linspace(inner.y0, inner.y1, 6)]
            self.base += [card(area, MUTED, PANEL, 1, 2.5, 0.06), segments(grid, FAINT, 1.5, 0.6)]
        self.at = place(spots)
        self.legs = {k: place(way) for k, way in self.ways.items()}
        if self.sea and len(self.sea) < len(self.legs) and clean(p.sea_name):        # what the dashes mean, where some lines have none
            word = label(p.sea_name, 0.32, INK, width=3)
            wide = word.get_width() + 1.1
            corners = [Area(x, y, x + wide, y + sized(0.32) * 1.5) for y in (area.y0 + 0.1, area.y1 - 0.1 - sized(0.32) * 1.5) for x in (area.x0 + 0.1, area.x1 - 0.1 - wide)]
            ways = np.concatenate([self.at, *(point_along(way, s)[None] for way in self.legs.values() for s in np.linspace(0, 1, 60))])
            free = min(corners, key=lambda c: int(((np.abs(ways - c.center) < (c.w / 2 + 0.25, c.h / 2 + 0.25)).all(1)).sum()))
            self.base += [card(free, BG, BG, 0.78, 0, 0.06), segments(_dashes([(free.x0 + 0.12, free.cy), (free.x0 + 0.85, free.cy)]), INK, 5),
                          word.shift(np.array([free.x0 + 0.97 + word.get_width() / 2, free.cy, 0.0]))]
            self.taken = [(np.array(free.center), np.array([free.w / 2, free.h / 2]))]
        else:
            self.taken = []
        self.color = [mix(YELLOW, RED, k / max(self.n - 1, 1)) for k in range(self.n)]
        self.names = self._names(p, area.inset(0.08))

    def _path(self, k):
        """The leg to place k in the picture. Straight; only where two would lie on each other, there and back or over the same ground, they part a little."""
        way = self.legs[k]
        a, b = way[0], way[-1]
        far = float(np.hypot(*np.diff(way, axis=0).T).sum())
        if far <= 0.05:
            return None
        if len(way) == 2 and any(self._along(way, other, j < k) for j, other in self.legs.items() if j != k and j < self.now):
            way = bend_path(a, b, 0.07)
        return trim(way, min(0.16, far * 0.3), min(0.2, far * 0.3))

    @staticmethod
    def _along(way, other, earlier) -> bool:
        """Whether a leg lies on another one: on one that was there before, or on its own way back."""
        a, b = way[0], way[-1]
        if min(np.hypot(*(a - other[-1])), np.hypot(*(b - other[0]))) < 0.05 and np.hypot(*(a - other[-1])) + np.hypot(*(b - other[0])) < 0.1:
            return True
        if not earlier:
            return False
        c, d = other[0], other[-1]
        size = float((d - c) @ (d - c))
        if size < 1e-6:
            return False
        points = a + (b - a) * np.linspace(0.05, 0.95, 40)[:, None]
        s = (points - c) @ (d - c) / size
        off = np.hypot(*(points - c - np.clip(s, 0, 1)[:, None] * (d - c)).T)
        return float((off < 0.07).mean()) > 0.35

    def _names(self, p, area):
        """The words of every place near its dot: clear of the other words and dots, and of the lines where that can be."""
        lines_ = [self._path(k) for k in range(1, self.n) if self.origin[k] is not None]
        lines_ = np.concatenate([way for way in lines_ if way is not None] or [np.zeros((0, 2))])
        taken = [*self.taken, *((at, np.array([0.16, 0.16])) for at in self.at)]
        near_enough = 0.7
        out = []
        around = [(r, np.array([math.cos(a), math.sin(a)])) for r in (0.0, 0.35, 0.7, 1.4, 2.2) for a in np.radians([0, 180, 45, 135, -45, -135, 90, -90, 20, 160, -20, -160])]
        for k in range(self.n):
            said, row = clean(p.when[k]) if k < len(p.when) else "", []
            if not said and any(p.places[j] == p.places[k] and np.hypot(*(self.at[j] - self.at[k])) < 0.05 for j in range(k)):     # back where it was: the name stands there
                out.append([])
                continue
            if k in self.listed:
                row = [label(f"{self.listed[k]} = {clean(p.places[k])}" + (f", {said}" if said else ""), 0.32, INK, at=(self.key[k].x0, self.key[k].cy), width=self.key[k].w, align="left")]
            name = label(str(self.listed[k]) if row else p.places[k], 0.34, INK, weight="SemiBold")
            when = label("" if row else said, 0.32, self.color[k], weight="SemiBold")
            high = [m.get_height() if len(m.submobjects) else 0.0 for m in (name, when)]
            half = np.array([max(m.get_width() if len(m.submobjects) else 0.0 for m in (name, when)) / 2 + 0.05, (sum(high) + 0.1 * bool(high[1])) / 2 + 0.05])
            low, top = np.array([area.x0, area.y0]) + half, np.array([area.x1, area.y1]) - half
            near = [(r, self.at[k] + way * (half + 0.17 + r)) for r, way in around if r <= near_enough or k in self.listed]
            best = None
            for r, spot in near:
                if (spot < low - 1e-9).any() or (spot > top + 1e-9).any() or any((np.abs(spot - o) < half + h).all() for o, h in taken):
                    continue
                cost = r + 0.12 * float((np.abs(lines_ - spot) < half).all(1).sum())
                if best is None or cost < best[0]:
                    best = cost, np.array(spot), r
                if cost == 0:
                    break
            if best is None:
                out.append(None if not row else row)
                continue
            _, spot, r = best
            taken.append((spot, half))
            parts = []
            if r > 0.1:         # too far off to belong to the dot by itself
                edge = np.clip(self.at[k], spot - half, spot + half)
                parts.append(line([self.at[k], edge], MUTED, 2))
            parts.append(card(Area(*(spot - half), *(spot + half)), BG, BG, 0.78, 0, 0.06))
            y = spot[1] + half[1] - 0.05
            for m, h in zip((name, when), high):
                if h:
                    parts.append(m.shift(np.array([spot[0], y - h / 2, 0.0])))
                    y -= h + 0.1
            out.append([*parts, *row])
        return out

    def _draw(self, p, t):
        """Place k is reached at t = k + 1; before that its line is on the way."""
        parts, over = [], []
        for k in range(self.now):
            s = min(max(t - k, 0.0), 1.0)
            if s <= 0:
                break
            if self.origin[k] is not None and (way := self._path(k)) is not None:
                far = float(np.hypot(*np.diff(way, axis=0).T).sum())
                there = trim(way, 0, far * (1 - max(ease(s / 0.75), 0.03)))
                parts += [segments(_dashes(there), self.color[k], 5), arrow_on(trim(there, max(far * max(ease(s / 0.75), 0.03) - 0.24, 0), 0), self.color[k], 5, 0.24)] if k in self.sea else [arrow_on(there, self.color[k], 5, 0.24)]
            if s > 0.75 or self.origin[k] is None:
                here = s if self.origin[k] is None else (s - 0.75) / 0.25
                over += [dot(self.at[k], 0.13, self.color[k]), ring(self.at[k], 0.13, BG, 2)]
                if here < 1:
                    over.append(ring(self.at[k], 0.13 + 0.7 * here, self.color[k], 4, 1 - here))
                over += self.names[k]
        waiting = [self.at[k] for k in range(self.n) if t < k + 0.75]
        return [*([dots(waiting, 0.08, MUTED)] if waiting else []), *parts, *over]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.now)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        if self.now:
            scene.play(live.to(self.now, min(1.0 + 0.8 * self.now, 5.6), linear))
        if self.now < 3:
            scene.wait(1.6)


class SunHeight(Box):
    manifest = {
        "id": "sun_height",
        "title": {"en": "How high the sun stands", "pl": "Jak wysoko stoi słońce"},
        "says": {"en": "A tilted Earth in sunlight: how high the sun stands at noon, over how much ground its light spreads, and how long the day is.",
                 "pl": "Pochylona Ziemia w słońcu: jak wysoko stoi ono w południe, na ile ziemi rozkłada się jego światło i jak długi jest dzień."},
        "always": {"en": "noon; the axis keeps its tilt",
                   "pl": "światło pada z jednej strony; oś ma stałe pochylenie; w ciągu roku zmienia się tylko to, czy chyli się do słońca"},
        "regime": "two seasons or places: compare",
        "good_for": ["seasons", "why winter is cold", "length of day", "polar night", "latitude and climate", "angle of sunlight", "solar panel", "tilt of the axis", "equator and pole", "solstice", "shadow at noon",
                     "pory roku", "dlaczego zimą jest zimno", "długość dnia", "noc polarna", "wysokość słońca", "kąt padania", "nachylenie osi", "równik", "biegun", "przesilenie", "cień w południe", "klimat"],
        "shape": ["angle", "same light on more ground", "tilt"],
        "params": {
            "title": TITLE,
            "latitude": number(-90, 90, 52, "{place_name}: latitude, south below 0", "{place_name}: szerokość geograficzna, południowa ujemna", 1),
            "day": integer(1, 365, 172, "Day of the year (172 = 21 June)", "Dzień roku (172 = 21 czerwca, 355 = 21 grudnia)"),
            "tilt": number(0, 90, 23.4, "Tilt of the axis", "Pochylenie osi, stopnie", 0.1),
            "place_name": words("here", "The place", "Miejsce", max=16),
            "light_name": words("light at noon", "Word for the light", "Słowo na światło", max=26),
            "day_name": words("day", "Word for the length of the day", "Słowo na długość dnia", max=16),
        },
        "facts": {
            "noon_height": fact("height of the sun at noon (below 0: it does not rise)", "wysokość słońca w południe (poniżej 0: nie wschodzi)", unit="°"),
            "light": fact("light on flat ground at noon, of what straight from above gives", "światło na płaskiej ziemi w południe, część tego, co daje słońce prosto z góry", unit="%"),
            "spread_times": fact("the same light lies on so many times more ground", "to samo światło leży na tylu razy większej ziemi"),
            "daylight": fact("from sunrise to sunset", "od wschodu do zachodu", unit="h"),
        },
        "main": ["day", "latitude", "tilt"], "ghost": [],
        "example": {"latitude": 60, "day": 355, "place_name": "Oslo"},
    }

    @staticmethod
    def _lean(p, day):
        """How far the axis leans to the sun on that day: the latitude over which the sun stands straight above."""
        return math.asin(math.sin(math.radians(p.tilt)) * math.sin(2 * math.pi * (day - 80.75) / 365.25))

    def _sky(self, p, day):
        """(height of the sun at noon in radians, hours of day)."""
        lean, at = self._lean(p, day), math.radians(min(max(p.latitude, -89.99), 89.99))
        turn = math.acos(min(max(-math.tan(at) * math.tan(min(max(lean, -1.5707), 1.5707)), -1), 1))
        return math.pi / 2 - abs(math.radians(p.latitude) - lean), 24 * turn / math.pi

    def facts(self, p):
        height, hours = self._sky(p, p.day)
        light = max(math.sin(height), 0)
        return {"noon_height": round(math.degrees(height), 1), "light": round(100 * light, 1), "spread_times": round(1 / light, 2) if light > 0.01 else None, "daylight": round(hours, 1)}

    def _setup(self, p):
        area = body(p)
        plan, view = area.split(0.5 if not narrow() else 0.47, 0.35 if not narrow() else 0.15)
        self.view = view
        self.r = min(plan.h * 0.36, plan.w * 0.26)
        self.c = np.array([plan.x0 + plan.w * 0.6, plan.cy])
        rays = [arrow((plan.x0 + 0.1, y), (self.c[0] - math.sqrt(max(self.r ** 2 - (y - self.c[1]) ** 2, 0)) - 0.12, y), YELLOW, 3.5, tip=0.18)
                for y in self.c[1] + self.r * np.array([-0.8, -0.4, 0, 0.4, 0.8])]
        a = np.linspace(-np.pi / 2, np.pi / 2, 41)
        half = np.stack([self.c[0] + self.r * np.cos(a), self.c[1] + self.r * np.sin(a)], 1)
        edge = np.stack([np.full(41, self.c[0]), half[:, 1]], 1)
        day_side, night_side = real("#4C8FC0"), real("#16233F")
        self.base = [title(p.title), card(plan, YELLOW, YELLOW, 0.05, 0, 0.1), *rays, dot(self.c, self.r, day_side), band(half[::-1], edge[::-1], night_side, 1), ring(self.c, self.r, MUTED, 2.5)]
        self.plan = plan
        strip = sized(0.34) * 1.45
        self.hours, rest = view.cut("bottom", 0.4, 0.1)
        self.hours_word, rest = rest.cut("bottom", strip, 0.08)
        self.light_word, self.scene = rest.cut("bottom", strip, 0.05)

    def _globe(self, p, day):
        c, r, lean, at = self.c, self.r, self._lean(p, day), math.radians(p.latitude)
        pole, noon = np.array([-math.sin(lean), math.cos(lean)]), np.array([-math.cos(lean), -math.sin(lean)])
        here, midnight = (r * (way * math.cos(at) * noon + math.sin(at) * pole) for way in (1, -1))
        up = here / r
        along = np.array([-up[1], up[0]])
        parts = [line([c - noon * r, c + noon * r], real("#9FC6E2"), 2, 0.6), dashed(c - pole * r * 1.28, c + pole * r * 1.28, INK, 3)]
        if math.cos(at) > 0.02:         # the way round of this place in a day: bright by day, dark by night
            cross = here[0] / (here[0] - midnight[0]) if here[0] * midnight[0] < 0 else 1.0 if here[0] < 0 else 0.0
            middle = here + (midnight - here) * cross
            parts += [line([c + here, c + middle], real("#FFE9A8"), 6), line([c + middle, c + midnight], real("#6F7FA6"), 6)]
        parts += [line([c + here + along * 0.55, c + here - along * 0.55], GREEN, 7), dot(c + here, 0.11, ORANGE), arrow(c + here, c + here + up * 0.62, ORANGE, 4, tip=0.18)]
        word = label(p.place_name, 0.34, ORANGE, weight="SemiBold")
        if len(word.submobjects):
            half = np.array([word.get_width(), word.get_height()]) / 2
            spot = c + here + up * (0.75 + half[0] * abs(up[0]) + half[1] * abs(up[1]))
            low, high = np.array([self.plan.x0, self.plan.y0]) + half + 0.08, np.array([self.plan.x1, self.plan.y1]) - half - 0.08
            if not low[1] <= spot[1] <= high[1]:        # no room at the tip of the arrow: beside it, on the night side
                spot = c + here + up * 0.4 + (half[0] + 0.3, 0)
            parts += plate(word.shift(np.array([*np.minimum(np.maximum(spot, low), high), 0.0])))
        return parts

    def _ground(self, p, day):
        height, hours = self._sky(p, day)
        a, shine = self.scene, max(math.sin(height), 0.0)
        ground = a.y0 + 0.3
        parts = [card(Area(a.x0, ground, a.x1, a.y1), FAINT, mix(NIGHT, real("#2C5C86"), 0.25 + 0.6 * shine) if shine else NIGHT, 1, 0, 0.06),
                 polygon([(a.x0, ground), (a.x1, ground), (a.x1, a.y0), (a.x0, a.y0)], real("#4A5A3A"), 1)]
        foot = np.array([a.x0 + a.w * 0.52, ground])
        way = np.array([-math.cos(height), math.sin(height)])
        if shine > 0.005:
            reach = min((foot[0] - a.x0 - 0.45) / max(math.cos(height), 1e-6), (a.y1 - ground - 0.4) / shine)
            beam = 0.55 if narrow() else 0.8
            wide = beam / shine
            end = min(foot[0] + wide, a.x1 - 0.05)
            lit = [foot + way * reach, foot, (end, ground)]
            across = np.array([math.sin(height), math.cos(height)]) * beam            # from one edge of the beam straight over to the other
            field = Area(a.x0, ground, a.x1, a.y1 - 0.02)
            shape = _inside(np.array([lit[0], lit[1], lit[2], *([(a.x1 - 0.05, ground + (foot[0] + wide - end) * math.tan(height))] if wide > end - foot[0] + 1e-6 and height < 1.5 else []), lit[0] + across]), field)
            if len(shape) > 2:
                parts.append(polygon(shape, real("#FFD35C"), 0.3))
            parts += [line(piece, real("#FFD35C"), 2.5) for piece in _pieces(np.array([foot + across + way * reach, foot + (wide, 0)]), field)]
            parts += [line([lit[0], foot], real("#FFD35C"), 2.5), line([(foot[0], ground - 0.09), (end, ground - 0.09)], mix(real("#5A4A20"), real("#FFE27A"), shine), 13),
                      dot(foot + way * reach, 0.3 if not narrow() else 0.22, real("#FFD35C"))]
            turn = np.linspace(math.pi - height, math.pi, 24)
            r = min(1.0, a.h * 0.3)
            parts.append(line(np.stack([foot[0] + r * np.cos(turn), ground + r * np.sin(turn)], 1), real("#FFFFFF"), 3))
            text = label(f"{fmt(round(math.degrees(height), 1), 3)}°", 0.4, real("#FFFFFF"), weight="SemiBold")
            half = text.get_width() / 2
            spot = np.array([max(foot[0] - r - 0.14 - half, a.x0 + half + 0.1), ground + 0.32])
            if height < 0.62:        # no room under a low sun: above the beam
                spot = np.array([foot[0] - 0.2, ground + min(1.15 + beam, a.h - 0.65)])
            parts.append(text.shift(np.array([*spot, 0.0])))
        else:
            parts.append(label(f"{fmt(round(math.degrees(height), 1), 3)}°", 0.4, real("#B9C4DA"), at=(foot[0], (ground + a.y1) / 2), weight="SemiBold"))
        w, h = self.light_word, self.hours_word
        parts += [reading(p.light_name, f"{fmt(round(100 * shine))}%", 0.36, YELLOW, at=w.center, width=w.w), reading(p.day_name, f"{fmt(round(hours, 1), 3)} h", 0.36, BLUE, at=h.center, width=h.w)]
        b, part = self.hours, hours / 24 * self.hours.w / 2
        parts.append(polygon([(b.x0, b.y0), (b.x1, b.y0), (b.x1, b.y1), (b.x0, b.y1)], real("#16233F"), 1))
        if part > 0.01:
            parts.append(polygon([(b.cx - part, b.y0), (b.cx + part, b.y0), (b.cx + part, b.y1), (b.cx - part, b.y1)], real("#FFD35C"), 1))
        return [*parts, segments([[(x, b.y0), (x, b.y1)] for x in np.linspace(b.x0, b.x1, 25)], MUTED, 1.2, 0.6)]

    def _draw(self, p, day):
        return [*self._globe(p, day), *self._ground(p, day)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.day)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        # From the day when nothing leans to the sun, or from midwinter to such a day.
        start = 80.75 if p.day < 245 else 263.4
        live = Live(lambda day: self._draw(p, day), start if abs(p.day - start) > 25 else -10 if p.day < 245 else 172)
        scene.add(live)
        scene.wait(0.5)
        scene.play(live.to(p.day, 3.6))
