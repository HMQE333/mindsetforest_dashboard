"""Boxes about what is passed on: a stream that goes from place to place, and generations that each make the next one."""

import math

import numpy as np

from box import *
from boxes.common import SKETCH, CurveNames, ease, ghost_curve, other_side, same_scale, with_unit


class FlowPath(Box):
    manifest = {
        "id": "flow_path",
        "title": {"en": "Flow through places", "pl": "Przepływ przez miejsca"},
        "says": {"en": "A stream goes from place to place; at each one it takes something up or gives it off, and nothing vanishes on the way.",
                 "pl": "Strumień płynie z miejsca na miejsce; w każdym coś zabiera albo oddaje i nic po drodze nie znika."},
        "always": {"en": "one stream in this order; what it carries changes only at the places",
                   "pl": "jeden strumień przez miejsca w tej kolejności; to, co niesie, zmienia się tylko w nich; gdy zamknięty, krąży to samo"},
        "regime": "exchange adds up to 0 when closed",
        "good_for": ["fridge", "heat pump", "blood circulation", "water in a plant", "sap", "electric circuit", "central heating", "where the energy goes", "energy losses", "river", "money flow", "what drives it",
                     "lodówka", "pompa ciepła", "krążenie krwi", "woda w roślinie", "obwód elektryczny", "ogrzewanie", "gdzie idzie energia", "straty", "rzeka", "przepływ pieniędzy", "co to napędza"],
        "shape": ["flow", "path through places", "carrying", "closed circuit"],
        "params": {
            "title": TITLE,
            "places": items(["pump", "boiler", "radiator"], "Places", "Miejsca, po kolei", 2, 6, max=20),
            "closed": switch(True, "Closed", "Obieg zamknięty"),
            "upwards": switch(False, "Upwards", "Otwarta droga prowadzi w górę"),
            "exchange": items([0, 100, -100], "Taken up (+) or given off (-) there", "Zabrane (+) lub oddane (-) w każdym miejscu", 0, 6, item="number"),
            "at_start": number(0, 100000, 0, "{carried_name} at the start", "{carried_name}: ile na początku", 1, wide=True),
            "speed": number(0, 2, 1, "Speed", "Jak szybko płynie", 0.05),
            "driven_at": integer(0, 6, 1, "Place that drives it (0 = none)", "Miejsce, które napędza (0 = żadne)"),
            "drive_name": words("drives it", "What that place does", "Co robi to miejsce", max=20, used_when={"driven_at": [1, 2, 3, 4, 5, 6]}),
            "carried_name": words("amount", "What is carried", "Co jest niesione", max=28),
            "unit": words("", "Unit", "Jednostka", max=6), **SKETCH,
        },
        "facts": {
            "taken_up": fact("taken up on the way", "zabrane po drodze"), "given_off": fact("given off on the way", "oddane po drodze"),
            "carries_most_after": fact("the place after which it carries most", "miejsce, za którym niesie najwięcej"),
            "left_at_end": fact("still carried at the end of an open path", "ile niesie na końcu otwartej drogi"),
            "flows": fact("it flows", "płynie"),
            "from_nowhere": fact("given off or kept without having been taken up", "oddane lub zatrzymane, choć nikt tego nie wziął", unit="%", max=2,
                                 why="nothing may come from nowhere: in a closed circuit `exchange` adds up to 0, on an open path `at_start` and what is taken up cover what is given off"),
        },
        "main": ["speed"], "ghost": [],
        "example": {"places": ["heart", "lungs", "heart", "muscles"], "closed": True, "exchange": [0, 250, 0, -250], "driven_at": 1, "drive_name": "pushes",
                    "carried_name": "oxygen", "unit": "ml/min"},
    }

    def _amounts(self, p):
        """(what is exchanged at every place, what is carried before the first place and after each one), at this speed."""
        n = len(p.places)
        change = np.array([p.exchange[k] if k < len(p.exchange) else 0.0 for k in range(n)], dtype=float) * p.speed
        carried = np.concatenate([[0.0], np.cumsum(change)]) + p.at_start * p.speed
        if p.closed:            # somewhere on its way round it carries least; it never carries less than nothing
            carried = carried - min(float(carried.min()), 0.0)
        return change, carried

    def facts(self, p):
        change, carried = self._amounts(p)
        up, off = float(change[change > 0].sum()), float(-change[change < 0].sum())
        size = max(up, off, 1e-12) if p.closed else max(up, off, float(carried[0]), 1e-12)
        wrong = abs(up - off) if p.closed else max(-float(carried.min()), 0.0)
        after = carried[1:]
        most = p.places[int(np.argmax(after))] if after.max() > max(after.min(), 0) + 1e-9 else None
        return {"taken_up": round(up, 3), "given_off": round(off, 3), "carries_most_after": most, "left_at_end": None if p.closed else round(max(float(carried[-1]), 0), 3),
                "flows": p.speed > 0, "from_nowhere": round(100 * wrong / size, 1)}

    def _setup(self, p):
        area = body(p)
        n = len(p.places)
        self.change, self.carried = self._amounts(p)
        self.most = max(max(float(np.abs(v).max()) for q in same_scale(self, p) for v in self._amounts(q)), 1e-9)
        foot, area = area.cut("bottom", 0.5, 0.05)
        self.base = [title(p.title)]
        if p.sketch:
            word, foot = foot.cut("right", min(text_width(p.sketch_name, 0.32) + 0.05, foot.w * 0.3), 0.1)
            self.base.append(label(p.sketch_name, 0.32, MUTED, at=(word.x1, word.cy), width=word.w, align="right"))
        if self.carried.max() > 1e-9:
            self.base.append(legend([(with_unit(p.carried_name, p.unit) if p.sketch else p.carried_name, ORANGE)], foot, 0.34))
        self.places, self.arrows = [], []
        if p.closed:
            self._ring(p, area, n)
        elif narrow() or p.upwards:
            self._column(p, area, n)
        else:
            self._row(p, area, n)
        self.way = np.array(self.way, dtype=float)
        steps = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(self.way, axis=0).T))])
        self.long = float(steps[-1])
        self.at = []                          # how far along the way every place is, as a share of it
        for (x, y), *_ in self.stops:
            k = int(np.argmin(np.abs(self.way - (x, y)).sum(1)))
            self.at.append(float(steps[k]) / self.long)
        self.base += [line(self.way, PANEL, 30), line(self.way, FAINT, 34, 0.55)][::-1]

    def _stop(self, p, k, spot, out, name_at, note_at):
        """One place: its name (with what it does, when it drives), and where its arrow stands and which way is out."""
        drives = p.driven_at == k + 1 and bool(clean(p.drive_name))
        align, x = name_at[1], {"left": name_at[0].x0, "center": name_at[0].cx, "right": name_at[0].x1}[name_at[1]]
        size, room = 0.36, name_at[0]
        drive = label(p.drive_name, 0.32, YELLOW, width=room.w, height=min(room.h * 0.5, 1.0), align=align, weight="SemiBold") if drives else None
        low = drive.get_height() + 0.08 if drives else 0
        name = label(p.places[k], size, INK, width=room.w, height=max(room.h - low, 0.42), align=align, weight="SemiBold")
        high = name.get_height()
        top = {"top": room.y1, "bottom": room.y0 + high + low, "middle": room.cy + (high + low) / 2}[name_at[2]]
        words_ = [name.shift(np.array([x, top - high / 2, 0.0]))]
        if drives:
            words_.append(drive.shift(np.array([x, top - high - 0.08 - (low - 0.08) / 2, 0.0])))
        self.stops.append((spot, out, note_at))
        self.places.append([*words_, *([ring(spot, 0.4, YELLOW, 5)] if p.driven_at == k + 1 else []), dot(spot, 0.27, INK), dot(spot, 0.2, BLUE)])

    def _ring(self, p, area, n):
        """There along the top, back along the bottom: names inside, what is exchanged outside."""
        over = -(-n // 2)
        out = 1.22
        top, low = area.y1 - out, area.y0 + out
        x0, x1 = area.x0 + 0.35, area.x1 - 0.35
        wide = x1 - x0
        # The row with the place that drives has two texts to hold: it gets more of the inside.
        drives = p.driven_at if p.driven_at <= n and clean(p.drive_name) else 0
        middle = area.cy + (0 if not drives else -0.36 if drives <= over else 0.36)
        self.stops = []
        for row, count in ((1, over), (-1, n - over)):
            y = top if row > 0 else low
            for j in range(count):
                k = j if row > 0 else over + j
                cell = wide / count
                x = x0 + cell * (j + 0.5) if row > 0 else x1 - cell * (j + 0.5)
                half = min(cell / 2 - 0.1, x - x0 - 0.35, x1 - x - 0.35, 2.1)
                room = Area(x - half, middle + 0.05, x + half, y - 0.42) if row > 0 else Area(x - half, y + 0.42, x + half, middle - 0.05)
                self._stop(p, k, (x, y), (0, row), (room, "center", "top" if row > 0 else "bottom"), Area(x + 0.42, y + 0.45 if row > 0 else y - out, min(x + min(cell / 2, 2.4) + 0.2, area.x1), y + out if row > 0 else y - 0.45))
        r = 0.7
        corner = lambda cx, cy, a: [(cx + r * math.cos(v), cy + r * math.sin(v)) for v in np.linspace(a, a - np.pi / 2, 9)]     # noqa: E731
        first, back = [s[0] for s in self.stops[:over]], [s[0] for s in self.stops[over:]]
        self.way = [first[0], *first, *corner(x1 - r, top - r, np.pi / 2), *corner(x1 - r, low + r, 0), *back,
                    *corner(x0 + r, low + r, -np.pi / 2), *corner(x0 + r, top - r, np.pi), first[0]][1:]

    def _row(self, p, area, n):
        cells = area.columns(n, 0.2)
        y = area.cy + 0.1
        self.stops = []
        for k, c in enumerate(cells):
            self._stop(p, k, (c.cx, y), (0, -1), (Area(c.x0, y + 0.6, c.x1, area.y1), "center", "bottom"), Area(c.x0, area.y0, c.x1, y - 1.5))
        self.way = [(area.x0, y), *(s[0] for s in self.stops), (area.x1, y)]

    def _column(self, p, area, n):
        cells = area.rows(n)[::-1 if p.upwards else 1]
        x = area.x0 + area.w * (0.4 if narrow() else 0.45)
        self.stops = []
        for k, c in enumerate(cells):
            self._stop(p, k, (x, c.cy), (-1, 0), (Area(x + 0.65, c.y0 + 0.02, area.x1, c.y1 - 0.02), "left", "middle"), Area(area.x0, c.y0, x - 1.65, c.y1))
        ends = (area.y0, area.y1) if p.upwards else (area.y1, area.y0)
        self.way = [(x, ends[0]), *(s[0] for s in self.stops), (x, ends[1])]

    def _arrow(self, p, k, s):
        """What goes in or out at a place: as wide as the amount, with its number."""
        change = float(self.change[k])
        if abs(change) < 1e-9 or s <= 0:
            return []
        (x, y), out, note = self.stops[k]
        out, side = np.array(out, dtype=float), np.array([-out[1], out[0]], dtype=float)
        half = 0.05 + 0.22 * abs(change) / self.most
        near, far, tip = 0.47, 0.47 + 0.8 * s, 0.3
        a, b = np.array([x, y]) + out * near, np.array([x, y]) + out * far
        if change > 0:
            a, b = np.array([x, y]) + out * 1.27, np.array([x, y]) + out * (1.27 - 0.8 * s)
        way = (b - a) / max(np.hypot(*(b - a)), 1e-9)
        neck = b - way * min(tip, 0.8 * s * 0.6)
        color = GREEN if change > 0 else ORANGE
        parts = [polygon([a + side * half, neck + side * half, neck + side * (half + 0.13), b, neck - side * (half + 0.13), neck - side * half, a - side * half], color, 0.9)]
        if s >= 1 and not p.sketch:
            text = ('+' if change > 0 else '−') + amount(whole_things(abs(change), p.unit), p.unit)
            if p.closed:
                shift = half + 0.13
                parts.append(label(text, 0.34 if narrow() else 0.36, color, at=(x + shift + 0.1, (note.y0 + note.y1) / 2), width=note.x1 - x - shift - 0.1, align="left", weight="SemiBold", height=0.95))
            elif out[0]:
                parts.append(label(text, 0.36, color, at=(note.x1, note.cy), width=note.w, align="right", weight="SemiBold", height=0.95))
            else:
                parts.append(label(text, 0.36, color, at=(note.cx, note.y1 - 0.3), width=note.w, weight="SemiBold", height=0.6))
        return parts

    def _part(self, a, b):
        """The way between two shares of it."""
        return trim(self.way, a * self.long, max((1 - b) * self.long, 0.0)) if b - a > 1e-4 else None

    def _draw(self, p, u):
        """u counts rounds: in the first one the front of the stream comes to every place, then it all simply flows on."""
        front, parts = min(u, 1.0), []
        # Inside the pipe: how much it carries, as wide as it is.
        spans = [(a, b, k) for k, (a, b) in enumerate(zip([0.0, *self.at], [*self.at, 1.0]))]
        for a, b, k in spans:
            amount = float(self.carried[k if not (p.closed and k == len(self.at)) else -1])
            b = min(b, front)
            if amount > 1e-9 and b > a + 1e-4:
                parts.append(line(self._part(a, b), ORANGE, 5 + 21 * min(amount / self.most, 1), 0.85))
        # The stuff itself, evenly spread, whether it carries anything or not.
        count = max(int(self.long / 0.62), 4)
        run = 2.6 * p.speed * u / self.long * 6
        shares = (np.arange(count) / count + run) % 1.0
        steps = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(self.way, axis=0).T))]) / self.long
        spots = np.stack([np.interp(shares, steps, self.way[:, j]) for j in (0, 1)], 1)
        parts.append(dots(spots, 0.085, BLUE))
        for k, place in enumerate(self.places):
            parts += place
            parts += self._arrow(p, k, ease((front - self.at[k]) / 0.08) if front < 1 else 1.0)
        for share in np.linspace(0.5 / max(len(self.at), 3), 1 - 0.5 / max(len(self.at), 3), max(len(self.at), 3)):      # which way it goes
            if min(abs(share - v) for v in [*self.at, *([1.0 + self.at[0]] if p.closed else [])]) * self.long > 0.65:
                here, ahead = point_along(self.way, share), point_along(self.way, min(share + 0.004, 1.0))
                d = (ahead - here) / max(np.hypot(*(ahead - here)), 1e-9)
                side = np.array([-d[1], d[0]])
                parts.append(segments([[here - d * 0.1 + side * 0.17, here + d * 0.1, here - d * 0.1 - side * 0.17]], INK, 5))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1.4)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda u: self._draw(p, u), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(1.4, 5.0, linear))


class Generations(Box):
    manifest = {
        "id": "generations",
        "title": {"en": "Each one makes the next ones", "pl": "Każdy tworzy następnych"},
        "says": {"en": "Each one makes so many in the next step: above one it grows faster and faster, at one it stands still, below one it dies out.",
                 "pl": "Każdy daje tylu następnych: powyżej jednego rośnie coraz szybciej, przy jednym stoi w miejscu, poniżej gaśnie."},
        "always": {"en": "each makes the same number on average; nothing runs out",
                   "pl": "w każdym kroku każdy daje średnio tylu samo następnych; nic się nie wyczerpuje"},
        "regime": "each x (1 - blocked/100) > 1 grows, < 1 dies out",
        "good_for": ["epidemic", "herd immunity", "vaccination", "reproduction number", "chain reaction", "rumour", "chain letter", "pyramid scheme", "cell division", "rabbits", "referrals",
                     "epidemia", "odporność zbiorowa", "szczepienia", "współczynnik R", "reakcja łańcuchowa", "plotka", "łańcuszek", "piramida finansowa", "podział komórek", "króliki", "polecenia"],
        "shape": ["generations", "multiplication", "threshold at one"],
        "params": {
            "title": TITLE,
            "each": number(0, 20, 3, "{one_name}: how many each could make", "{one_name}: ilu każdy mógłby dać", 0.1),
            "blocked": number(0, 100, 0, "{blocked_name}: % that come to nothing", "{blocked_name}: część, z której nic nie wychodzi, %", 1),
            "start": integer(1, 100, 1, "At the start", "Ilu na początku"),
            "steps": integer(2, 15, 5, "Steps", "Kroki"),
            "one_name": words("new ones", "Word for what is counted", "Słowo na to, co liczymy", max=24),
            "blocked_name": words("blocked", "Word for those that come to nothing", "Słowo na tych, z których nic nie wychodzi", max=24),
            "x_label": words("steps", "Horizontal axis", "Oś pozioma"),
        },
        "facts": {
            "each_makes": fact("how many each one really makes", "ilu naprawdę daje każdy"),
            "course": fact("what the number does", "co robi liczba"),
            "last": fact("how many in the last step", "ilu w ostatnim kroku"), "together": fact("all steps together", "wszystkie kroki razem"),
            "blocked_to_stop": fact("share that must be blocked for the number to stand still", "jaka część musi odpaść, żeby liczba stała w miejscu", unit="%"),
            "gone_at": fact("step in which less than half a one is left", "krok, w którym zostaje mniej niż pół"),
        },
        "main": ["each", "blocked"], "ghost": ["each", "blocked"],
        "example": {"each": 4, "blocked": 50, "start": 1, "steps": 5, "one_name": "people who heard it", "blocked_name": "did not pass it on", "x_label": "retellings"},
    }

    def _counts(self, p):
        """(what each one really makes, how many there are in every step, the start included)."""
        real = p.each * (1 - p.blocked / 100)
        return real, p.start * real ** np.arange(p.steps + 1)

    def facts(self, p):
        real, counts = self._counts(p)
        change = float(counts[-1] / counts[0])
        gone = np.nonzero(counts < 0.5)[0]
        return {"each_makes": round(real, 3), "course": "grows" if change > 1.05 else "dies out" if change < 0.95 else "stays the same",
                "last": float(f"{counts[-1]:.4g}"), "together": float(f"{counts.sum():.4g}"),
                "blocked_to_stop": round(100 * (1 - 1 / p.each), 1) if p.each > 1 else None, "gone_at": int(gone[0]) if len(gone) else None}

    def _setup(self, p):
        area = body(p)
        self.real, self.counts = self._counts(p)
        self.x = np.arange(p.steps + 1, dtype=float)
        entries = [(p.one_name, ORANGE)] + ([(p.blocked_name, MUTED)] if p.blocked > 0 and p.each > 0 else [])
        long = sum(text_width(clean(t), 0.34) + 0.75 for t, _ in entries) > area.w
        words_row, area = area.cut("top", sized(0.34) * (2.6 if long else 1.5), 0.04)
        crowd, chart = area.cut("top", area.h * 0.54, 0.1)
        self.base = [title(p.title), legend(entries, words_row, 0.34)]
        sides = same_scale(self, p)
        most = max(float(self._counts(q)[1].max()) for q in sides)
        unit = 10.0 ** math.floor(math.log10(most))
        self.top = max(next(k * unit for k in (1, 1.5, 2, 3, 5, 7.5, 10) if k * unit >= most * 1.02 or k == 10), 2)
        self.plot = Plot(chart, (0, p.steps), (0, self.top), p.x_label, " " if other_side(self) else "")
        self.base.append(self.plot.mob)
        q = other_side(self)
        other = (self.x, self._counts(q)[1]) if q else None
        self.names = CurveNames(self, self.plot, (self.x, self.counts), other, ORANGE)
        if q:
            self.base += [ghost_curve(self.plot, *other), *self.names.still]
        self._crowd(p, crowd)

    def _crowd(self, p, area):
        """One dot for each one, step after step, as long as they can be told apart: (spots, who made each, is it one that counts)."""
        self.cells = area.columns(5 if narrow() else 7)
        foot = sized(0.32) * 1.35
        whole = [int(math.floor(v + 0.5)) for v in self.counts]
        self.crowds, before = [], None
        for k, cell in enumerate(self.cells[:p.steps + 1]):
            # As many tries as the ones before made, so that the lost ones are seen too.
            tries = whole[0] if k == 0 else max(int(round(whole[k - 1] * p.each)), whole[k])
            if tries > (60 if narrow() else 90) or (k and not whole[k - 1]):
                break
            room = Area(cell.x0 + 0.12, cell.y0 + foot, cell.x1 - (0.3 if narrow() else 0.45), cell.y1 - 0.05)
            columns = 1
            while tries / columns * min(room.w / columns, 0.5) > room.h:
                columns += 1
            rows = max(-(-tries // columns), 1)
            gap = min(room.w / columns, room.h / rows, 0.5)
            # Filled row by row, as those who made them are, so that few links cross.
            lines_ = -(-tries // columns)
            spots = np.array([(room.cx + (j % columns - (min(columns, tries) - 1) / 2) * gap, room.cy + ((lines_ - 1) / 2 - j // columns) * gap) for j in range(tries)]).reshape(-1, 2)
            counts = np.zeros(tries, bool)
            counts[((np.arange(whole[k]) + 0.5) * tries / max(whole[k], 1)).astype(int)] = True       # spread evenly among the tries
            parents = before[0][before[1]] if before else None
            made_by = np.minimum(np.arange(tries) * len(parents) // max(tries, 1), len(parents) - 1) if before else None
            links = [(parents[i], spot) for i, spot in zip(made_by, spots)] if before else []
            self.crowds.append((spots, counts, links, min(gap * 0.36, 0.17), label(fmt(self.counts[k], within=cell.w - 0.1, size=0.32), 0.32, ORANGE, at=(room.cx, cell.y0 + foot / 2), width=cell.w - 0.1, weight="SemiBold")))
            before = (spots, counts)

    def _draw(self, p, t):
        """t counts steps."""
        parts, late = [], []
        for k, (spots, counts, links, r, word) in enumerate(self.crowds):
            s = ease((t - k + 1) / 0.9) if k else 1.0
            if s <= 0:
                break
            if links:
                parts.append(segments([(a, a + (b - a) * s) for (a, b), yes in zip(links, counts) if not yes], FAINT, 1.5, 0.7))
                parts.append(segments([(a, a + (b - a) * s) for (a, b), yes in zip(links, counts) if yes], ORANGE, 2.5 if len(links) < 30 else 1.5, 0.8))
            if s >= 1:
                for spot in spots[~counts]:
                    late.append(ring(spot, r, MUTED, 2))
                if counts.any():
                    late.append(dots(spots[counts], r, ORANGE))
                late.append(word)
        n = int(t + 1e-9)
        xs, ys = self.x[:n + 1], self.counts[:n + 1]
        if t > n + 1e-9:
            xs, ys = np.append(xs, t), np.append(ys, ys[-1] + (self.counts[n + 1] - ys[-1]) * (t - n))
        chart = [self.plot.curve(xs, ys, ORANGE), dots([self.plot.at(x, y) for x, y in zip(self.x[:n + 1], self.counts[:n + 1])], 0.1, ORANGE)]
        if t >= p.steps and len(self.crowds) <= p.steps and not other_side(self):       # the last number, when no crowd shows it
            x, y = self.plot.at(self.x[-1], self.counts[-1])
            chart.append(label(fmt(self.counts[-1], within=2.4), 0.34, ORANGE, at=(x - 0.3, min(y + 0.36, self.plot.area.y1 - 0.15)), width=2.4, align="right", weight="SemiBold"))
        return [*parts, *late, *chart, *self.names.own(t)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.steps)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.6)
        scene.play(live.to(p.steps, min(2.0 + 0.5 * p.steps, 5.0), linear))
