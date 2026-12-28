"""Boxes about how a thing works in space: a profile that lifts parts to one line, two ways to nearly the same end, two texts
put through one mill and laid over each other."""

import math

import numpy as np

from box import *
from boxes.common import ease, plate


class LiftedParts(Box):
    TALL = 10.0             # the scale of heights
    NEAR = 0.21             # so far from the line a joint still counts as standing on it

    manifest = {
        "id": "lifted_parts",
        "title": {"en": "A profile lifts parts to one line", "pl": "Profil unosi części do jednej linii"},
        "says": {"en": "A key lifts split pins: each is lifted as high as the key is there, and only when every split stands on the line does it turn.",
                 "pl": "Klucz wsuwa się pod przecięte kołki: każdy unosi się tak wysoko, jak wysoki jest pod nim klucz, i dopiero gdy każde przecięcie stoi na linii, całość się obraca."},
        "always": {"en": "each part rests on the profile; free only when every split is on the line",
                   "pl": "każda część leży na profilu i jest przecięta na dwoje; całość jest wolna dopiero, gdy każde przecięcie stoi na linii"},
        "regime": "right key: both lists equal",
        "good_for": ["pin tumbler lock", "key", "why a similar key does not fit", "lock picking", "master key", "combination lock", "selector", "all conditions at once",
                     "zamek", "klucz", "wkładka", "zapadki", "kołki", "szpilki", "ząbki klucza", "wytrych", "zamek szyfrowy", "dlaczego podobny klucz nie pasuje"],
        "shape": ["profile and parts", "all or nothing", "alignment"],
        "params": {
            "title": TITLE,
            "profile": items([3, 7, 5, 2, 6], "Heights 0 to 10", "Wysokość profilu pod każdą częścią, 0 do 10", 2, 7, item="number"),
            "needed": items([3, 7, 5, 2, 6], "Heights the parts need", "Wysokość, której potrzebuje każda część, 0 do 10", 2, 7, item="number"),
            "odd": integer(0, 7, 0, "Tooth cut differently (0 = none)", "Ząb wycięty inaczej (0 = żaden)"),
            "off_by": number(-4, 4, 1.5, "That tooth higher by", "O ile ten ząb jest wyższy", 0.5),
            "pushed": number(0, 100, 100, "{profile_name}: pushed in, %", "{profile_name}: wsunięty, %", 1),
            "profile_name": words("key", "The profile", "Profil", max=18), "part_name": words("pins", "The parts", "Części", max=18),
            "line_name": words("line", "The line", "Linia", max=18),
            "free_name": words("turns", "When all fit", "Gdy wszystko pasuje", max=22), "stuck_name": words("stuck", "When one does not", "Gdy coś nie pasuje", max=22),
        },
        "facts": {
            "on_line": fact("parts that stand on the line", "ile części stoi na linii"), "parts": fact("parts in all", "ile jest części"),
            "too_high": fact("parts pushed above it", "części za wysoko"), "too_low": fact("parts that stay below it", "części za nisko"), "free": fact("it is free to turn", "może się obrócić"),
        },
        "main": ["odd", "off_by", "pushed"], "ghost": [],
        "example": {"profile": [6, 3, 8, 4, 5], "needed": [6, 3, 8, 4, 5], "odd": 3, "off_by": 2, "profile_name": "neighbour's key", "part_name": "pins",
                    "line_name": "shear line", "free_name": "the lock turns", "stuck_name": "the lock is stuck"},
    }

    def _heights(self, p):
        """(height of the profile under each part when it is all in, height each part needs)."""
        n = min(len(p.profile), len(p.needed))
        has, needs = (np.clip(np.array([float(v) for v in values[:n]]), 0, self.TALL) for values in (p.profile, p.needed))
        if 0 < p.odd <= n:
            has[p.odd - 1] = min(max(has[p.odd - 1] + p.off_by, 0), self.TALL)
        return has, needs

    def _under(self, has, pushed):
        """The height under each part while the profile comes in from the left; before it is there, nothing."""
        n = len(has)
        x, y = self._edge(has)
        return np.interp(np.arange(n) + (1 - pushed / 100) * (n + 0.4), x, y, right=0.0)

    @staticmethod
    def _edge(has):
        """The upper edge of the profile, one part apart = 1: a small flat under each part, slopes between them, a slanted tip."""
        n = len(has)
        x = [-1.0, *(v for k in range(n) for v in (k - 0.14, k + 0.14)), n - 0.75, n - 0.55]
        return np.array(x), np.array([has[0], *np.repeat(has, 2), min(has[-1], 2.0), 0.0])

    def _state(self, p):
        has, needs = self._heights(p)
        off = self._under(has, p.pushed) - needs
        return off, bool((np.abs(off) <= self.NEAR).all() and p.pushed >= 99.5)

    def facts(self, p):
        off, free = self._state(p)
        named = lambda which: ", ".join(str(k + 1) for k in np.nonzero(which)[0]) or None       # noqa: E731
        return {"on_line": int((np.abs(off) <= self.NEAR).sum()), "parts": len(off), "too_high": named(off > self.NEAR), "too_low": named(off < -self.NEAR), "free": free}

    def _setup(self, p):
        area = body(p)
        self.has, self.needs = self._heights(p)
        n = len(self.has)
        strip = sized(0.4) * 1.5
        self.foot, area = area.cut("bottom", strip, 0.1)
        head, area = area.cut("top", sized(0.36) * 1.45, 0.02)
        handle = 1.75 if narrow() else 3.0
        lock = Area(area.x0 + handle, area.y0, area.x1, area.y1)
        self.lock = lock
        self.unit = u = lock.h * 0.27 / self.TALL                    # one step of height
        self.floor = lock.y0 + lock.h * 0.1                          # where the lowest part of the profile lies
        self.line = lock.y0 + lock.h * 0.58
        self.step = (lock.w - 0.5) / n
        self.x = np.array([lock.x0 + 0.25 + self.step * (k + 0.5) for k in range(n)])
        self.wide = min(self.step * 0.52, 0.8)
        house, plug = mix(PANEL, MUTED, 0.2), mix(PANEL, BLUE, 0.22)
        self.base = [title(p.title), card(lock, MUTED, house, 1, 2.5, 0.1), card(Area(lock.x0, lock.y0, lock.x1, self.line), MUTED, plug, 1, 2.5, 0.05)]
        top = lock.y1 - 0.14
        for x in self.x:            # the shafts the parts slide in
            self.base.append(polygon([(x - self.wide / 2 - 0.05, self.floor), (x + self.wide / 2 + 0.05, self.floor), (x + self.wide / 2 + 0.05, top), (x - self.wide / 2 - 0.05, top)], BG, 1))
        self.base.append(polygon([(lock.x0, self.floor - 0.06), (lock.x1 - 0.12, self.floor - 0.06), (lock.x1 - 0.12, self.floor + self.TALL * u * 0.18), (lock.x0, self.floor + self.TALL * u * 0.18)], BG, 1))
        # What the numbers below the parts are, and the line at its own height.
        self.base += [label(p.part_name, 0.36, TEAL, at=(lock.cx, head.cy), width=lock.w, weight="SemiBold")]
        self.line_word = label(p.line_name, 0.34, INK, at=(area.x0, self.line + 0.32), width=handle - 0.15, height=1.6, align="left", weight="SemiBold")
        self.line_word.shift(np.array([0, self.line + 0.12 + self.line_word.get_height() / 2 - self.line_word.get_center()[1], 0]) if len(self.line_word.submobjects) else np.zeros(3))
        self.left = area.x0

    def _pin(self, x, low, high, color):
        w = self.wide / 2
        return card(Area(x - w, low, x + w, max(high, low + 0.03)), color, color, 0.95, 0, min(0.1, w))

    def _spring(self, x, low, high):
        n = 9
        w = self.wide * 0.32
        return line([(x + (0 if k in (0, n) else w if k % 2 else -w), low + (high - low) * k / n) for k in range(n + 1)], MUTED, 3)

    def _draw(self, p, pushed, turned=1.0):
        a, u, n = self.lock, self.unit, len(self.has)
        under = self._under(self.has, pushed)
        off = under - self.needs
        fits = np.abs(off) <= self.NEAR
        done = pushed >= p.pushed - 1e-6
        free = bool(fits.all()) and pushed >= 99.5
        parts = []
        # The profile: its upper edge is what the parts feel.
        x, y = self._edge(self.has)
        shift = -(1 - pushed / 100) * (n + 0.4)
        px, py = self.x[0] + (x + shift) * self.step, self.floor + y * u
        px[0] = min(a.x0 - 0.25, px[1] - 0.1) if px[1] > a.x0 else px[1] - 0.1
        bow = max(px[0], self.left + 0.1)
        seen = px > bow
        edge = [(bow, float(np.interp(bow, px, py))), *zip(px[seen], py[seen])]
        metal = real("#D9A441")
        if len(edge) > 1:
            parts.append(polygon([*edge, (edge[-1][0], self.floor - 0.04), (bow, self.floor - 0.04)], metal, 1))
        r = min(a.h * 0.16, 0.62 if narrow() else 0.95)
        grip = np.array([max(bow - r * 0.4, self.left + r), self.floor + 0.55 * u * self.TALL * 0.5])
        parts += [dot(grip, r, metal), dot(grip + (-r * 0.35, 0), r * 0.28, BG)]
        for k, spot in enumerate(self.x):
            low = self.floor + under[k] * u
            joint = self.line + off[k] * u
            good = bool(fits[k])
            color = GREEN if good else RED if done else TEAL
            upper = joint + 0.1 * a.h
            parts += [self._pin(spot, low, joint - 0.025, TEAL if not done else mix(TEAL, color, 0.75)), self._pin(spot, joint + 0.025, upper, MUTED), self._spring(spot, upper, a.y1 - 0.14)]
            parts.append(line([(spot - self.wide * 0.62, joint), (spot + self.wide * 0.62, joint)], color, 6))
        color = GREEN if free else INK
        parts.append(dashed((self.left, self.line), (a.x1, self.line), color, 4 if free else 3))
        parts.append(self.line_word)
        f = self.foot
        parts.append(label(p.profile_name, 0.36, YELLOW, at=(f.x0, f.cy), width=f.w * 0.48, align="left", weight="SemiBold"))
        if done and turned > 0:
            parts.append(label(p.free_name if free else p.stuck_name, 0.4, GREEN if free else RED, at=(f.x1, f.cy), width=f.w * 0.48, align="right", weight="SemiBold"))
            if free:                # the hand turns it
                angle = np.linspace(math.radians(215), math.radians(215 - 250 * turned), 40)
                parts.append(arrow_on(np.stack([grip[0] + (r + 0.0) * 0.72 * np.cos(angle), grip[1] + (r + 0.0) * 0.72 * np.sin(angle)], 1), BG, 6, 0.26))
            else:                   # what stands across the line
                for k in np.nonzero(~fits)[0]:
                    parts.append(ring((self.x[k], self.line + off[k] * u), self.wide * 0.8, RED, 4, turned))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.pushed)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda v: self._draw(p, min(v, 1) * p.pushed, max(v - 1, 0)), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(1, 1.4 + 2.4 * p.pushed / 100, linear))
        scene.play(live.to(2, 1.0))


_RAISED = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")


class TwoWays(Box):
    manifest = {
        "id": "two_ways",
        "title": {"en": "Two ways to nearly the same end", "pl": "Dwie drogi do prawie tego samego końca"},
        "says": {"en": "Two ways of equal steps from one start: where each of them ends, and how far apart the ends are.",
                 "pl": "Dwie drogi równych kroków od jednego początku: gdzie kończy każda z nich i o ile ich końce się mijają."},
        "always": {"en": "all steps of a way are equal",
                   "pl": "obie drogi zaczynają się w jednym miejscu; wszystkie kroki jednej drogi są równe"},
        "regime": "ends under a magnifier when close",
        "good_for": ["calendar", "leap year", "lunar and solar year", "musical tuning", "least common multiple", "gear teeth", "two rhythms", "conversion of units", "rounding error", "coincidence of periods",
                     "kalendarz", "rok przestępny", "rok księżycowy", "strojenie", "kwinty i oktawy", "najmniejsza wspólna wielokrotność", "wspólna wielokrotność", "kiedy się spotkają", "błąd zaokrąglenia", "prawie to samo"],
        "shape": ["steps", "two ways", "small difference", "meeting again"],
        "params": {
            "title": TITLE,
            "times": switch(False, "Steps multiply, not add", "Każdy krok mnoży (inaczej dodaje)"),
            "start": number(0, 100000, 0, "Start", "Początek obu", 1, wide=True),
            "first_step": number(0.01, 100000, 365, "{first_name}: one step", "{first_name}: jeden krok", 0.01, wide=True),
            "first_count": integer(1, 40, 4, "{first_name}: steps", "{first_name}: ile kroków"),
            "second_step": number(0.01, 100000, 365.25, "{second_name}: one step", "{second_name}: jeden krok", 0.01, wide=True),
            "second_count": integer(1, 40, 4, "{second_name}: steps", "{second_name}: ile kroków"),
            "first_name": words("first way", "First way", "Pierwsza droga", max=22), "second_name": words("second way", "Second way", "Druga droga", max=22),
            "gap_name": words("gap", "Word for the gap", "Słowo na różnicę", max=20), "unit": words("", "Unit", "Jednostka", max=8),
        },
        "facts": {
            "first_end": fact("where the first way ends", "gdzie kończy pierwsza droga"), "second_end": fact("where the second way ends", "gdzie kończy druga droga"),
            "gap": fact("distance between the ends", "odległość między końcami"), "gap_share": fact("the gap, part of the smaller end", "różnica jako część mniejszego wyniku", unit="%"),
            "further": fact("the way that goes further", "droga, która sięga dalej"), "meet": fact("they end on the same spot", "kończą w tym samym miejscu"),
        },
        "main": ["first_count", "second_count"], "ghost": [],
        "example": {"start": 0, "first_step": 354.37, "first_count": 8, "second_step": 365.24, "second_count": 8, "first_name": "years of 12 moons", "second_name": "years of the sun", "gap_name": "behind by", "unit": "days"},
    }

    def _ways(self, p):
        """The places of both ways after each step."""
        start = max(p.start, 0.001) if p.times and p.start > 0 else 1.0 if p.times else p.start
        out = []
        for step, count in ((p.first_step, p.first_count), (p.second_step, p.second_count)):
            k = np.arange(count + 1)
            out.append(start * float(step) ** k if p.times else start + step * k)
        return out

    def facts(self, p):
        a, b = (float(way[-1]) for way in self._ways(p))
        gap, small = abs(a - b), min(a, b)
        meet = gap <= 1e-9 * max(a, b)
        size = lambda v: float(f"{v:.8g}")      # noqa: E731
        return {"first_end": size(a), "second_end": size(b), "gap": 0 if meet else float(f"{gap:.4g}"), "gap_share": round(100 * gap / small, 3) if small > 0 else None,
                "further": None if meet else p.first_name if a > b else p.second_name, "meet": meet}

    def _sum(self, p, step, count):
        """How one way is counted, with its end: "8 × 354.37 = 2834.96" or "2⁷ = 128"."""
        start = max(p.start, 0.001) if p.times and p.start > 0 else 1.0 if p.times else p.start
        begins = start != (1 if p.times else 0)
        if p.times:
            many = str(count).translate(_RAISED)
            return written_sum(("{} × " if begins else "") + "{}" + many, ((start,) if begins else ()) + (step,), lambda *v: (v[0] if begins else 1) * v[-1] ** count, p.unit)
        return written_sum(("{} + " if begins else "") + f"{count} × " + "{}", ((start,) if begins else ()) + (step,), lambda *v: (v[0] if begins else 0) + count * v[-1], p.unit)

    def _setup(self, p):
        area = body(p)
        ways = self._ways(p)
        self.ends = [float(w[-1]) for w in ways]
        scale = (lambda v: np.log(np.maximum(v, 1e-300))) if p.times else (lambda v: np.asarray(v, dtype=float))
        low = min(float(scale(w).min()) for w in ways)
        high = max(float(scale(w).max()) for w in ways)
        low, high = one_axis(f"{p.unit} {p.times}", low, high)
        row = sized(0.36) * 1.45
        self.near = abs(float(scale(self.ends[0]) - scale(self.ends[1]))) < 0.2 * (high - low)
        lens, track = area.cut("bottom", area.h * 0.32 if self.near else row, 0.25)
        place = lambda v: track.x0 + 0.25 + (scale(v) - low) / max(high - low, 1e-12) * (track.w - 0.5)          # noqa: E731
        self.track, self.colors = track, (BLUE, YELLOW)
        self.points = [place(w) for w in ways]
        above, rest = track.cut("top", row, 0.0)
        below, rest = rest.cut("bottom", row, 0.0)
        self.y = rest.cy
        self.high = rest.h / 2 - 0.12
        self.base = [title(p.title), segments([[(track.x0, self.y), (track.x1, self.y)]], MUTED, 5), dot((float(self.points[0][0]), self.y), 0.14, GREEN)]
        self.words = []
        for name, step, count, end, color, spot in zip((p.first_name, p.second_name), (p.first_step, p.second_step), (p.first_count, p.second_count), self.ends, self.colors, (above, below)):
            text = self._sum(p, step, count)
            if text_width(f"{clean(name)}: {text}", 0.36) > spot.w * 1.1:
                text = amount(end, p.unit)
            self.words.append(reading(name, text, 0.36, color, at=spot.center, width=spot.w))
        a, b = self.ends
        self.gap, self.meet = abs(a - b), abs(a - b) <= 1e-9 * max(a, b)
        ends = [float(self.points[0][-1]), float(self.points[1][-1])]
        gap_text = f"{amount(float(f'{self.gap:.4g}'), p.unit)}" + (f" ({fmt(100 * self.gap / min(a, b), 3)}%)" if min(a, b) > 0 and 0.001 < self.gap / min(a, b) < 10 else "") if not self.meet else "0"
        foot, room = lens.cut("bottom", min(row, lens.h), 0.05)
        self.after = [reading(p.gap_name, gap_text, 0.38, GREEN if self.meet else RED, at=foot.center, width=foot.w)]
        if self.near:           # a round window on the last bit of the way: the rim, two rays from the track, the ends far apart
            middle = sum(ends) / 2
            self.after += [polygon([(middle - 0.12, self.y), (room.x0, room.y1), (room.x1, room.y1), (middle + 0.12, self.y)], INK, 0.07), segments([[(middle - 0.12, self.y), (room.x0, room.y1)], [(middle + 0.12, self.y), (room.x1, room.y1)]], MUTED, 1.5, 0.6),
                           card(room, INK, PANEL, 1, 3, 0.2)]
            y = room.cy
            half = room.w * (0 if self.meet else 0.22)
            spots = [room.cx + (half if a > b else -half), room.cx + (half if b > a else -half)]
            self.after.append(line([(room.x0 + 0.2, y), (room.x1 - 0.2, y)], MUTED, 4))
            if not self.meet:
                self.after.append(line([(spots[0], y), (spots[1], y)], RED, 10))
            tall = room.h / 2 - 0.12
            for spot, end, color, way in zip(spots, self.ends, self.colors, (1, -1)):
                self.after.append(line([(spot, y), (spot, y + way * tall)], color, 6))
                word = label(fmt(end), 0.38, color, weight="SemiBold")
                self.after.append(word.shift(np.array([spot + (1 if spot <= room.cx else -1) * (word.get_width() / 2 + 0.15) * (1 if self.meet or spot < room.cx else -1), y + way * tall * 0.62, 0.0])))
        elif not self.meet:
            self.after.append(line([(ends[0], self.y), (ends[1], self.y)], RED, 10))

    def _draw(self, p, t):
        """0 to 1 the first way, 1 to 2 the second, 2 to 3 the look at the ends."""
        parts = []
        for k, (points, color, way) in enumerate(zip(self.points, self.colors, (1, -1))):
            s = min(max(t - k, 0), 1) * (len(points) - 1)
            arcs = []
            for j in range(int(math.ceil(s - 1e-9))):
                x0, x1 = float(points[j]), float(points[j + 1])
                reach = min(s - j, 1)
                u = np.linspace(0, reach, max(int(22 * reach), 2))
                high = self.high * (0.45 + 0.55 * min(abs(x1 - x0) / 1.5, 1))
                arcs.append(np.stack([x0 + (x1 - x0) * u, self.y + way * high * 4 * u * (1 - u)], 1))
            if arcs:
                parts += [segments(arcs, color, 4), dots([(float(x), self.y) for x in points[:int(s + 1e-9) + 1]], 0.07, color), dot(arcs[-1][-1], 0.12, color)]
            if s >= len(points) - 1 - 1e-9:
                parts.append(self.words[k])
        return parts + (self.after if t >= 2.4 else [])

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 3)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.3)
        scene.play(live.to(2, 4.2, linear))
        scene.play(live.to(3, 1.0, linear))
        scene.wait(0.6)


class SameRecipe(Box):
    WIDE, HIGH = 6, 4

    manifest = {
        "id": "same_recipe",
        "title": {"en": "Made the same way and compared", "pl": "Zrobione tak samo i porównane"},
        "says": {"en": "Two texts through one mill, only the results are compared: the same pattern lets in, another one does not.",
                 "pl": "Dwa teksty idą przez ten sam młynek i porównuje się tylko to, co wyszło: taki sam wzór wpuszcza, inny nie."},
        "always": {"en": "equal texts give equal patterns, one other letter changes about half",
                   "pl": "jeden przepis dla obu; równe teksty dają równe wzory, a jedna inna litera zmienia około połowy wzoru"},
        "regime": "nobody gets the text back",
        "good_for": ["password check", "login", "hash", "checksum", "digital signature", "integrity of a download", "salted hash", "fingerprint of a file", "forgery",
                     "hasło", "logowanie", "skrót", "suma kontrolna", "podpis elektroniczny", "czy plik jest cały", "sól", "odcisk pliku", "skąd wie, że hasło jest dobre"],
        "shape": ["same procedure twice", "comparison of results", "one way only"],
        "params": {
            "title": TITLE,
            "first_text": words("blue horse 7", "What went in then", "Co weszło wtedy", max=20), "second_text": words("blue horse 7", "What goes in now", "Co wchodzi teraz", max=20),
            "typo": integer(0, 20, 0, "Wrong letter (0 = none)", "Litera z pomyłką teraz (0 = żadna)"),
            "added": words("", "Added to both", "Dodane do obu, na przykład sól", max=12),
            "forgotten": switch(False, "The first text is not kept", "Pierwszego tekstu się nie przechowuje"),
            "then_name": words("then", "Row of the first", "Wiersz pierwszego", max=18), "now_name": words("now", "Row of the second", "Wiersz drugiego", max=18),
            "recipe_name": words("recipe", "The mill", "Młynek", max=12),
            "same_name": words("the same", "When they match", "Gdy się zgadzają", max=20), "other_name": words("different", "When they do not", "Gdy się nie zgadzają", max=20),
        },
        "facts": {
            "same": fact("the two patterns are the same", "oba wzory są takie same"), "other_cells": fact("fields of the pattern that differ, of 24", "pola wzoru, które się różnią, z 24"),
            "other_letters": fact("letters in which the texts differ", "litery, którymi różnią się teksty"), "text_kept": fact("the first text is still kept", "pierwszy tekst jest nadal przechowywany"),
        },
        "main": ["typo", "forgotten"], "ghost": [],
        "example": {"first_text": "invoice: 900", "second_text": "invoice: 900", "typo": 10, "then_name": "as it was sent", "now_name": "as it arrived", "recipe_name": "checksum",
                    "same_name": "untouched", "other_name": "it was changed"},
    }

    def _texts(self, p):
        now = p.second_text
        if 0 < p.typo <= len(now):
            k, old = p.typo - 1, now[p.typo - 1]
            new = str((int(old) - 1) % 10) if old in "0123456789" else "x" if old.lower() != "x" else "z"
            now = now[:k] + new + now[k + 1:]
        return p.first_text, now

    def _pattern(self, text, added):
        """24 fields, filled or empty, from every letter of the text: a small real hash, the same every time."""
        value, out = 2166136261, []
        for ch in f"{text}|{added}":
            value = ((value ^ ord(ch)) * 16777619) % 2 ** 32
        for k in range(self.WIDE * self.HIGH):
            value = (value + 2654435769) % 2 ** 32
            mixed = (value ^ value >> 16) * 2246822519 % 2 ** 32
            mixed = (mixed ^ mixed >> 13) * 3266489917 % 2 ** 32
            out.append((mixed ^ mixed >> 16) % 2)
        return np.array(out)

    def facts(self, p):
        a, b = self._texts(p)
        other = int((self._pattern(a, p.added) != self._pattern(b, p.added)).sum())
        letters = sum(x != y for x, y in zip(a, b)) + abs(len(a) - len(b))
        return {"same": a == b, "other_cells": other, "other_letters": letters, "text_kept": not p.forgotten}

    def _setup(self, p):
        area = body(p)
        self.texts = self._texts(p)
        self.bits = [self._pattern(t, p.added) for t in self.texts]
        self.differ = self.bits[0] != self.bits[1]
        self.base = [title(p.title)]
        self.lanes = []
        if narrow():
            foot, top = area.cut("bottom", area.h * 0.3, 0.15)
            rows = top.rows(2, 0.2)
        else:
            foot, top = area.cut("right", area.w * 0.27, 0.45)
            rows = top.rows(2, 0.3)
        self.foot = foot
        for row, name, color in zip(rows, (p.then_name, p.now_name), (BLUE, ORANGE)):
            head, room = row.cut("top", sized(0.36) * 1.4, 0.02)
            self.base.append(label(name, 0.36, color, at=(head.x0, head.cy), width=head.w, align="left", weight="SemiBold"))
            cell = min((room.h - 0.1) / self.HIGH, room.w * 0.25 / self.WIDE)
            grid = Area(room.x1 - cell * self.WIDE, room.cy - cell * self.HIGH / 2, room.x1, room.cy + cell * self.HIGH / 2)
            r = min(room.h * 0.36, room.w * 0.11)
            mill = np.array([grid.x0 - 0.55 - r - (0 if narrow() else 0.2), room.cy + 0.18])
            text = Area(room.x0, room.cy - min(room.h * 0.4, 0.75), mill[0] - r - (0.55 if narrow() else 0.8), room.cy + min(room.h * 0.4, 0.75))
            self.lanes.append((text, mill, r, grid, cell, color))
        # What stands still lies under all that moves: the camera draws it once.
        for k, (box, mill, r, grid, _, _) in enumerate(self.lanes):
            self.base += [arrow((box.x1 + 0.08, mill[1]), (mill[0] - r - 0.08, mill[1]), MUTED, 4, tip=0.2), arrow((mill[0] + r + 0.08, mill[1]), (grid.x0 - 0.1, mill[1]), MUTED, 4, tip=0.2),
                          card(Area(grid.x0 - 0.05, grid.y0 - 0.05, grid.x1 + 0.05, grid.y1 + 0.05), FAINT, BG, 1, 2, 0.05)]
            if k or not p.forgotten:
                self.base += self._entry(p, k)
        self.sheet = self._place(foot)

    def _entry(self, p, k, gone=False):
        """The text of a lane in its frame; a forgotten one leaves a question mark."""
        box, *_, color = self.lanes[k]
        text = "?" if gone else self.texts[k]
        return [card(box, FAINT if gone else color, PANEL, 1, 2.5, 0.1),
                label(f"{text} + {p.added}" if p.added else text, 0.36, MUTED if gone else INK, at=box.center, width=box.w - 0.16, height=box.h - 0.1)]

    def _place(self, foot):
        """Where the two patterns are laid over each other, and the words under or beside it."""
        if narrow():
            left, right = foot.cut("left", foot.w * 0.36, 0.3)
            cell = min(left.h / self.HIGH, left.w / self.WIDE)
            return Area(left.x1 - cell * self.WIDE, left.cy - cell * self.HIGH / 2, left.x1, left.cy + cell * self.HIGH / 2), right, cell
        under = 1.2
        cell = min((foot.h - under - 0.25) / self.HIGH, foot.w / self.WIDE)
        top = foot.cy + (cell * self.HIGH + under + 0.25) / 2
        sheet = Area(foot.cx - cell * self.WIDE / 2, top - cell * self.HIGH, foot.cx + cell * self.WIDE / 2, top)
        return sheet, Area(foot.x0, sheet.y0 - 0.25 - under, foot.x1, sheet.y0 - 0.25), cell

    def _cells(self, a, cell, bits, color, upto=None):
        spots = [(a.x0 + cell * (k % self.WIDE), a.y1 - cell * (k // self.WIDE + 1)) for k in range(len(bits) if upto is None else upto)]
        square = lambda x, y, g: [(x + g, y + g), (x + cell - g, y + g), (x + cell - g, y + cell - g), (x + g, y + cell - g)]     # noqa: E731
        on, off = [square(x, y, cell * 0.06) for (x, y), b in zip(spots, bits) if b], [square(x, y, cell * 0.06) for (x, y), b in zip(spots, bits) if not b]
        return [*([polygons(on, color, 1)] if on else []), *([polygons(off, FAINT, 1)] if off else [])]

    def _mill(self, at, r, turn, color, name):
        teeth = 10
        shape = []
        for k in range(teeth):
            a = 2 * math.pi * (k + turn) / teeth
            shape += [(at[0] + q * r * math.cos(a + d), at[1] + q * r * math.sin(a + d)) for d, q in ((-0.2, 0.8), (-0.13, 1), (0.13, 1), (0.2, 0.8))]
        return [polygon(shape, mix(PANEL, MUTED, 0.45), 1, 2.5, MUTED), dot(at, r * 0.3, BG), label(name, 0.32, MUTED, at=(at[0], at[1] - r - 0.24), width=2 * r + 1.15, smallest=0.28)]

    def _draw(self, p, t):
        """0 to 1 the first text through the mill, 1 to 2 the second, 2 to 3 one pattern over the other."""
        parts = []
        for k, (box, mill, r, grid, cell, color) in enumerate(self.lanes):
            s = min(max(t - k, 0), 1)
            parts += self._mill(mill, r, s * 3, color, p.recipe_name)
            if k == 0 and p.forgotten:
                parts += self._entry(p, k, t >= 1)
            shown = int(round(ease((s - 0.45) / 0.55) * len(self.bits[k])))
            parts += self._cells(grid, cell, self.bits[k], color, shown)
            if k == 1 and s > 0 and 0 < p.typo <= len(p.second_text):
                parts.append(line([(box.x0 + 0.1, box.y0 + 0.1), (box.x1 - 0.1, box.y0 + 0.1)], RED, 4))
        a, words_, cell = self.sheet
        s = t - 2
        parts.append(card(Area(a.x0 - 0.07, a.y0 - 0.07, a.x1 + 0.07, a.y1 + 0.07), GREEN if s >= 0.999 and not self.differ.any() else RED if s >= 0.999 else FAINT, BG, 1, 5 if s >= 0.999 else 2, 0.05))
        if s > 0:
            go = ease(s / 0.6)
            for bits, color, lane, inset in zip(self.bits, (BLUE, ORANGE), self.lanes, (0.0, 0.24)):
                small, grid = lane[4], lane[3]
                x0, y1, c = grid.x0 + (a.x0 - grid.x0) * go, grid.y1 + (a.y1 - grid.y1) * go, small + (cell - small) * go
                shapes = [[(x + inset * c, y + inset * c), (x + (0.94 - inset) * c, y + inset * c), (x + (0.94 - inset) * c, y + (0.94 - inset) * c), (x + inset * c, y + (0.94 - inset) * c)]
                          for x, y in ((x0 + c * (j % self.WIDE), y1 - c * (j // self.WIDE + 1)) for j in np.nonzero(bits)[0])]
                if shapes:
                    parts.append(polygons(shapes, color, 1))
        if s >= 0.75 and self.differ.any():
            crosses = []
            for j in np.nonzero(self.differ)[0]:
                x, y = a.x0 + cell * (j % self.WIDE), a.y1 - cell * (j // self.WIDE + 1)
                crosses += [[(x + 0.2 * cell, y + 0.2 * cell), (x + 0.8 * cell, y + 0.8 * cell)], [(x + 0.2 * cell, y + 0.8 * cell), (x + 0.8 * cell, y + 0.2 * cell)]]
            parts.append(segments(crosses, RED, 5))
        if s >= 0.999:
            good = not self.differ.any()
            parts.append(label(p.same_name if good else p.other_name, 0.44, GREEN if good else RED, at=words_.center, width=words_.w, height=words_.h, weight="SemiBold"))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 3)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.3)
        scene.play(live.to(2, 3.8, linear))
        scene.play(live.to(3, 1.6, linear))
        scene.wait(0.4)
