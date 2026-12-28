"""A valve that nobody has to turn: what it feels moves it."""

import math

import numpy as np

from box import *
from boxes.common import ease, same_scale
from boxes.placing import along


class ValveByItself(Box):
    # What flows is called by its color where its name says one.
    sides = {"flow_name": BLUE, None: (ORANGE, GREEN)}
    manifest = {
        "id": "valve_by_itself",
        "title": {"en": "A valve that turns itself", "pl": "Zawór, który sam się przymyka"},
        "says": {"en": "What the feeler feels pushes a pin, and the pin closes or opens the way: no hand, no battery.",
                 "pl": "To, co czuje czujnik, popycha trzpień, a trzpień zamyka albo otwiera drogę: bez ręki i bez baterii."},
        "always": {"en": "only the level AT the feeler counts; a spring pushes back",
                   "pl": "liczy się tylko to, co jest PRZY czujniku; gdy poziom opada, sprężyna cofa trzpień"},
        "regime": "opens=false: shut above set (radiator, cistern); true: shut below it (safety valve); not for swings round a target: feedback_loop",
        "good_for": ["thermostat", "radiator valve", "toilet cistern", "float valve", "pressure cooker", "safety valve", "carburettor", "iron", "sprinkler", "overflow", "stomach outlet",
                     "termostat", "głowica termostatyczna", "kaloryfer", "zawór", "spłuczka", "pływak", "szybkowar", "zawór bezpieczeństwa", "samo się zamyka", "skąd wie, kiedy"],
        "shape": ["level moves a gate", "regulation without a mind", "opening and closing"],
        "params": {
            "title": TITLE,
            "level": number(-1000, 10000, 22, "{level_name}", "{level_name}", 0.1, wide=True),
            "start": number(-1000, 10000, 12, "{level_name} at the start", "{level_name} na początku", 0.1, wide=True),
            "set": number(-1000, 10000, 20, "{set_name}", "{set_name}", 0.1, wide=True),
            "band": number(0.01, 5000, 4, "Moves little by little over", "Porusza się stopniowo na odcinku", 0.1, wide=True),
            "opens": switch(False, "Opens when the level rises", "Otwiera się, gdy poziom rośnie"),
            "unit": words("°C", "Unit", "Jednostka", max=6),
            "level_name": words("warmth at the feeler", "What is felt", "Co czuje czujnik", max=24),
            "set_name": words("set to", "Name of the mark", "Nazwa nastawy", max=16),
            "feeler_name": words("feeler", "Part that feels", "Część, która czuje", max=18),
            "flow_name": words("water", "What flows", "Co płynie", max=16),
            "open_name": words("flows", "Word: open", "Słowo: płynie", max=14, used_when={"opens": [True, False]}),
            "closed_name": words("shut", "Word: shut", "Słowo: zamknięte", max=14, used_when={"opens": [True, False]}),
        },
        "facts": {
            "open": fact("how far it is open at the end", "jak bardzo jest otwarty na końcu", unit="%"), "open_at_start": fact("at the start", "na początku", unit="%"),
            "flows": fact("something flows at the end", "na końcu coś płynie"), "does": fact("what the valve did", "co zrobił zawór"),
        },
        "main": ["level", "set", "opens"], "ghost": [],
        "example": {"level": 8, "start": 1, "set": 8, "band": 2, "unit": "l", "level_name": "water in the cistern", "set_name": "full", "feeler_name": "float", "flow_name": "fresh water"},
    }

    @staticmethod
    def opening(p, level):
        """0 to 1. One that closes is shut from the mark on, one that opens begins there."""
        way = (level - p.set) / p.band if p.opens else (p.set - level) / p.band
        return float(min(max(way, 0.0), 1.0))

    def facts(self, p):
        before, after = self.opening(p, p.start), self.opening(p, p.level)
        return {"open": round(100 * after, 1), "open_at_start": round(100 * before, 1), "flows": after > 0,
                "does": "opens" if after > before else "closes" if after < before else "stays open" if after else "stays shut"}

    def _setup(self, p):
        area = body(p)
        self.pic, side = area.cut("bottom", 2.0, 0.15)[::-1] if narrow() else area.cut("right", 4.1, 0.3)[::-1]
        a = self.pic
        values = [v for q in same_scale(self, p) for v in (q.level, q.start, q.set, q.set - q.band * (1 if not q.opens else 0), q.set + q.band * (1 if q.opens else 0))]
        self.low, self.high = one_axis(p.level_name, *steady_range(values))
        # From above: the feeler, its spring, the upper pipe, the wall with the hole, the lower pipe.
        u = a.h / 6.6
        self.u, self.x = u, a.x0 + 0.42 * a.w
        self.lift = 0.62 * u
        self.wall = a.y0 + 1.25 * u
        self.pipe = self.wall + 1.3 * u         # the roof of the upper pipe
        self.hole = 0.62 * u
        x, w = self.x, self.wall
        self.upper = [(a.x0, w), (x + 1.35 * u, w), (x + 1.35 * u, self.pipe), (a.x0, self.pipe)]
        self.lower = [(x - 1.35 * u, w - 1.15 * u), (a.x1, w - 1.15 * u), (a.x1, w), (x - 1.35 * u, w)]
        thick = 7
        self.walls = [segments([[(a.x0, w), (x - self.hole, w)], [(x + self.hole, w), (a.x1, w)], [(a.x0, self.pipe), (x - 0.1 * u, self.pipe)], [(x + 0.1 * u, self.pipe), (x + 1.35 * u, self.pipe), (x + 1.35 * u, w)],
                                [(x - 1.35 * u, w), (x - 1.35 * u, w - 1.15 * u), (a.x1, w - 1.15 * u)]], MUTED, thick)]
        # Round the plug: over it where it hangs under the hole, under it where it stands above.
        way = [(-0.6, 0.72), (0.1, 0.42), (0.36, 0.05), (0.62, -0.28), (1.1, -0.5)] if p.opens else [(-1.3, 0.62), (-0.95, 0.36), (-0.4, 0.16), (-0.22, -0.4), (0.25, -0.62)]
        self.path = np.array([(a.x0 + 0.1, w + 0.72 * u), *((x + dx * u, w + dy * u) for dx, dy in way), (a.x1 - 0.1, w - 0.6 * u)])
        self.base = [title(p.title)]
        # The gauge.
        if narrow():
            self.tube, self.told = side.cut("left", 1.6, 0.3)
            self.tube = Area(self.tube.x0 + 0.5, self.tube.y0 + 0.1, self.tube.x0 + 1.05, self.tube.y1 - 0.1)
        else:
            self.tube = Area(side.x0 + 0.75, side.y0 + 2.3, side.x0 + 1.4, side.y1 - 0.4)
            self.told = Area(side.x0, side.y0, side.x1, side.y0 + 2.1)
        t = self.tube
        mark = self._y(p.set)
        self.base += [card(t, MUTED, PANEL, 1, 3, 0.2)]
        self.mark = [line([(t.x0 - 0.22, mark), (t.x1 + 0.22, mark)], GREEN, 6)]
        # The film: how far the stream has come at every moment, so that it slows as the way closes.
        ts = np.linspace(0, 1, 201)
        self.run = np.concatenate([[0], np.cumsum([self.opening(p, self._level(p, s)) for s in ts[:-1]])]) / 200 * 16 * u

    def _y(self, level):
        t = self.tube.inset(0.06)
        return t.y0 + t.h * min(max((level - self.low) / (self.high - self.low), 0), 1)

    @staticmethod
    def _level(p, s):
        return p.start + (p.level - p.start) * ease(s)

    def _draw(self, p, s):
        level = self._level(p, s)
        u, x, a, w = self.u, self.x, self.pic, self.wall
        gate = self.opening(p, level)
        down = self.lift * (gate if p.opens else 1 - gate)          # both ways the feeler grows and pushes the pin down
        parts = [polygon(self.upper, BLUE, 0.5), polygon(self.lower, BLUE, 0.06 + 0.44 * gate)]
        # What flows, as many drops as there are, only the slower.
        ahead = float(np.interp(s, np.linspace(0, 1, 201), self.run))
        size = float(np.hypot(*np.diff(self.path, axis=0).T).sum())
        gap = 0.62 * u
        places = [point_along(self.path, ((k * gap + ahead) % size) / size) for k in range(int(size / gap))]
        if gate < 1e-3:             # nothing gets through any more: what is behind the wall has run off
            places = [at for at in places if at[1] > w + 0.3 * u and at[0] < x - 0.95 * u]
        parts += [dots(places, 0.085 * u + 0.02, INK, 0.85), *self.walls]
        # The feeler: a case, in it a body that swells; its foot pushes the pin.
        top, half = a.y1 - 0.1 * u, 1.05 * u
        foot = self.pipe + 1.8 * u - down
        case = Area(x - half, self.pipe + 1.08 * u, x + half, top)
        warm = mix(BG, ORANGE, 0.35 + 0.5 * min(max((level - self.low) / (self.high - self.low), 0), 1))
        swollen = Area(x - half + 0.14 * u, foot, x + half - 0.14 * u, top - 0.12 * u)
        folds = [(swollen.x0 + (0.0 if k % 2 else 0.16 * u), swollen.y0 + swollen.h * k / 10) for k in range(11)] + [(swollen.x1 - (0.0 if k % 2 else 0.16 * u), swollen.y0 + swollen.h * k / 10) for k in range(10, -1, -1)]
        # The spring stands on the roof of the pipe and presses a collar up.
        collar = foot - 0.78 * u
        turns = [(x + (0.36 if k % 2 else -0.36) * u, self.pipe + (collar - self.pipe) * k / 9) for k in range(10)]
        seat = w - down - 0.09 * u if p.opens else w + self.lift - down + 0.09 * u
        plug = Area(x - self.hole - 0.14 * u, seat - 0.09 * u, x + self.hole + 0.14 * u, seat + 0.09 * u)
        parts += [card(case, MUTED, PANEL, 1, 3, 0.18), name_part("feeler", polygon(folds, warm, 1, 3, ORANGE)), line(turns, MUTED, 4),
                  name_part("pin", line([(x, foot), (x, seat)], INK, 9), line([(x - 0.42 * u, collar), (x + 0.42 * u, collar)], INK, 7), card(plug, INK, INK, 1, 0, 0.05)), touching("feeler", "pin")]
        if gate <= 0:
            parts += [name_part("wall", line([(x - 1.35 * u, w), (x - self.hole, w)], MUTED, 7)), touching("pin", "wall")]
        parts += [label(p.feeler_name, 0.36, ORANGE, at=(x + half + 0.25, case.cy), width=a.x1 - x - half - 0.25, align="left", lines=2, weight="SemiBold"),
                  *along([(p.flow_name, BLUE, (a.x0 + 0.6 * u, self.pipe))], Area(a.x0, self.pipe + 0.12, x - half - 0.15 if x - half - a.x0 > 2.2 else x - 0.5 * u, self.pipe + 0.12 + sized(0.36) * 1.5), 0.36)]
        word, color = (p.open_name, INK) if gate > 0 else (p.closed_name, RED)
        parts.append(label(f"{word}: {fmt(round(100 * gate))}%" if 0 < gate < 0.995 else word, 0.38, color, at=(a.x1 - 0.1, w + 0.45 * u), width=a.x1 - x - 1.6 * u, align="right", weight="SemiBold"))
        # The gauge and what it says.
        t, high = self.tube.inset(0.06), self._y(level)
        if high > t.y0 + 0.03:
            parts.append(polygon([(t.x0, t.y0), (t.x1, t.y0), (t.x1, high), (t.x0, high)], ORANGE, 0.9))
        parts += self.mark
        d = self.told
        now, mark = d.rows(2, 0.08)
        digits = max(3, len(fmt(p.level).strip("−").replace(".", "").replace(",", "")))
        said = float(f"{level:.{digits}g}")
        parts += [reading(p.level_name, amount(said, p.unit), 0.38, ORANGE, at=(now.x0, now.cy), width=now.w, height=now.h, align="left"),
                  reading(p.set_name, amount(p.set, p.unit), 0.38, GREEN, at=(mark.x0, mark.cy), width=mark.w, height=mark.h, align="left")]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        scene.play(live.to(1, 4.4, linear))
