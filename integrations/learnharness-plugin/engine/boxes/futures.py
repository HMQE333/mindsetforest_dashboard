"""Boxes about what follows from an exact law: two starts almost alike, and rings that meet."""

import math
from functools import lru_cache

import numpy as np

from box import *
from boxes.common import ease, same_scale
from boxes.shading import Sheet

# --- Almost the same start ---

# `_bend` and `_step` are ported from Math in Motion, double_pendulum.py, `deriv` and `rk4` (MIT, Copyright (c) 2026 Håkon Størholt),
# commit 0649d9a68e3820e73141ac93d6d746e839f81870. Changed: equal rods and weights put into the formula, the sines worked out once, any law in the same step.
# The pendulum and the warm air (Lorenz 1963) are written from their equations. The licence text is in THIRD_PARTY.md.
G, TICK = 9.81, 0.005


def _bend(s):
    """Double pendulum, both rods 1 m, both weights the same: how angle, speed, angle, speed change."""
    one, fast, two, quick = s
    d = one - two
    sin, cos = np.sin(d), np.cos(d)
    den = 4 - 2 * cos * cos             # 3 - cos(2d)
    spin, whirl = fast * fast, quick * quick
    return np.array([fast, (-3 * G * np.sin(one) - G * np.sin(d - two) - 2 * sin * (whirl + spin * cos)) / den,
                     quick, 2 * sin * (2 * spin + 2 * G * np.cos(one) + whirl * cos) / den])


def _swing(s):
    """A plain pendulum of 2 m."""
    return np.array([s[1], -G / 2 * np.sin(s[0])])


def _air(s):
    """Lorenz's three equations of warm air that rises."""
    x, y, z = s
    return np.array([10 * (y - x), x * (28 - z) - y, x * y - 8 / 3 * z])


def _step(law, s, dt):
    a = law(s)
    b = law(s + 0.5 * dt * a)
    c = law(s + 0.5 * dt * b)
    return s + dt / 6 * (a + 2 * b + 2 * c + law(s + dt * c))


AIR = (-7.0, -9.0, 22.0)            # on the wings of the butterfly, just before it changes sides


@lru_cache(maxsize=12)
def _run(kind, start, gap, copies, seconds):
    """States of all copies, one row every second tick: (moments, numbers of the law, copies)."""
    aside = np.linspace(-0.5, 0.5, copies) * gap
    if kind == "weather":
        law, s = _air, np.array([AIR[0] + aside, np.full(copies, AIR[1]), np.full(copies, AIR[2])])
    else:
        angle, still = np.radians(start + aside), np.zeros(copies)
        law, s = (_swing, np.array([angle, still])) if kind == "pendulum" else (_bend, np.array([angle, still, np.full(copies, math.radians(start)), still]))
    out = [s]
    for _ in range(int(round(seconds / TICK / 2))):
        s = _step(law, _step(law, s, TICK), TICK)
        out.append(s)
    return np.array(out)


class CloseStarts(Box):
    manifest = {
        "id": "close_starts",
        "title": {"en": "Almost the same start", "pl": "Prawie taki sam początek"},
        "says": {"en": "Copies set off almost alike under one exact law: some stay together, others end up anywhere.",
                 "pl": "Kopie ruszają prawie tak samo i słuchają jednego prawa: jedne zostają razem, inne kończą gdziekolwiek."},
        "always": {"en": "no chance at all: they differ only by the gap at the start", "pl": "żadnego przypadku: różni je tylko odstęp na początku"},
        "regime": "double_pendulum from 100 degrees and weather (a model, not a forecast) part; pendulum hardly parts; not for chance: samples",
        "good_for": ["chaos", "butterfly effect", "why the weather cannot be forecast far ahead", "sensitive dependence", "double pendulum", "deterministic but unpredictable", "Lorenz",
                     "chaos", "efekt motyla", "dlaczego nie da się przewidzieć pogody", "podwójne wahadło", "wrażliwość na początek", "nieprzewidywalność"],
        "shape": ["small cause, large effect", "paths that part", "limits of prediction"],
        "params": {
            "title": TITLE,
            "kind": choice(["double_pendulum", "weather", "pendulum"], "double_pendulum", "What moves", "Co się porusza"),
            "start": {**number(10, 170, 120, "Start angle, degrees", "Kąt na początku, stopnie", 1), "used_when": {"kind": ["double_pendulum", "pendulum"]}},
            "gap": number(0.01, 5, 0.1, "Gap at the start, degrees (weather: units)", "Odstęp na początku, stopnie (pogoda: jednostki)", 0.01),
            "copies": integer(2, 40, 12, "Copies", "Kopie"), "seconds": number(1, 16, 10, "Seconds", "Sekundy", 0.5),
            "gap_name": words("how far apart", "Name of the distance", "Nazwa odległości", max=24), "x_label": words("seconds", "Horizontal axis", "Oś pozioma", max=28),
        },
        "facts": {
            "ends": fact("at the end they are", "na końcu są"), "grew": fact("times the distance grew", "ile razy urosła odległość"),
            "parts_after": fact("first moment when two are a rod's length apart (weather: 10 units)", "pierwsza chwila, gdy dwie dzieli długość pręta (pogoda: 10 jednostek)", unit="s"),
            "apart": fact("largest distance at the end, rods (weather: units)", "największa odległość na końcu, w prętach (pogoda: w jednostkach)"),
        },
        "main": ["seconds", "gap", "kind"], "ghost": [],
        "example": {"kind": "weather", "gap": 0.05, "copies": 20, "seconds": 14, "gap_name": "forecasts apart", "x_label": "model time"},
    }

    def _spots(self, p):
        """(moments, ends of the rods or places of the air: (moments, copies, joints, 2), distance of the two that are furthest apart)."""
        s = _run(p.kind, p.start if p.kind != "weather" else 0, p.gap, p.copies, p.seconds)
        t = np.arange(len(s)) * 2 * TICK
        if p.kind == "weather":
            spots, full = np.stack([s[:, 0], s[:, 2]], -1)[:, :, None], np.moveaxis(s, 1, 2)
        elif p.kind == "pendulum":
            spots = 2 * np.stack([np.sin(s[:, 0]), -np.cos(s[:, 0])], -1)[:, :, None]
            full = spots[:, :, -1]
        else:
            elbow = np.stack([np.sin(s[:, 0]), -np.cos(s[:, 0])], -1)
            spots = np.stack([elbow, elbow + np.stack([np.sin(s[:, 2]), -np.cos(s[:, 2])], -1)], 2)
            full = spots[:, :, -1]
        some = full[:, np.unique(np.linspace(0, p.copies - 1, min(p.copies, 12)).astype(int))]       # twelve of them tell how wide the swarm is
        far = np.sqrt(((some[:, :, None] - some[:, None]) ** 2).sum(-1)).max((1, 2))
        return t, spots, far

    @staticmethod
    def _wide(p):
        return 10.0 if p.kind == "weather" else 1.0

    def facts(self, p):
        t, _, far = self._spots(p)
        out = np.nonzero(far > self._wide(p))[0]
        return {"ends": "apart" if far[-1] > self._wide(p) else "together" if far.max() < 0.25 * self._wide(p) else "a little apart", "grew": round(float(far[-1] / far[0]), 2),
                "parts_after": round(float(t[out[0]]), 2) if len(out) else None, "apart": round(float(far[-1]), 4)}

    def _setup(self, p):
        area = body(p)
        if narrow():
            right, left = area.cut("bottom", 2.85, 0.3)
        else:
            left, right = area.split(0.5, 0.35)
        self.t, spots, self.far = self._spots(p)
        self.field = left
        if p.kind == "weather":         # the whole butterfly, always at the same place
            unit = min(left.w / 44, left.h / 50)
            self.spots = np.stack([left.cx + spots[..., 0] * unit, left.cy + (spots[..., 1] - 25) * unit], -1)
            self.hang = None
        else:
            unit = min(left.w, left.h) / 4.15
            self.spots = np.array(left.center) + spots * unit
            self.hang = np.array(left.center)
        n = p.copies
        self.colors = [mix(BLUE, ORANGE, k / (n - 1)) for k in range(n)]
        self.plot = Plot(right, (0, max(q.seconds for q in same_scale(self, p))), (0, 60 if p.kind == "weather" else 4.05), p.x_label, p.gap_name, y_ticks=False)
        self.base = [title(p.title), self.plot.mob]
        if self.hang is not None:
            self.base.append(ring(self.hang, 2 * unit, FAINT, 2))

    def _draw(self, p, t):
        k = min(int(round(t / (2 * TICK))), len(self.t) - 1)
        now, n = self.spots[k], p.copies
        first = 0 if p.kind == "weather" and n <= 6 else max(k - int(((2.2 if n <= 20 else 1.0) if p.kind == "weather" else 0.8) / (2 * TICK)), 0)
        parts = []
        order = [*range(1, n - 1), 0, n - 1]        # the first and the last on top
        # The way each has just come.
        for j in order if p.kind == "weather" else (0, n - 1):
            way = self.spots[first:k + 1:2, j, -1]
            if len(way) > 1:
                parts.append(line(way, self.colors[j], 3.5 if j in (0, n - 1) else 2, 0.75 if j in (0, n - 1) else 0.4))
        if self.hang is not None:
            for j in order:
                rods = np.concatenate([[self.hang], now[j]])
                main = j in (0, n - 1)
                parts.append(line(rods, self.colors[j], 5 if main else 2.5, 1 if main else 0.5))
            parts.append(dot(self.hang, 0.09, INK))
        for j in order:
            main = j in (0, n - 1)
            if self.hang is not None and now.shape[1] > 1 and main:
                parts.append(dot(now[j, 0], 0.09, self.colors[j]))
            parts.append(dot(now[j, -1], 0.17 if main else 0.1, self.colors[j]))
        upto = slice(0, k + 1, max(len(self.t) // 400, 1))
        xs, ys = np.append(self.t[upto], self.t[k]), np.append(self.far[upto], self.far[k])
        parts.append(self.plot.curve(xs, ys, YELLOW, 5))
        parts.append(dot(self.plot.at(self.t[k], self.far[k]), 0.12, YELLOW))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.seconds)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        scene.play(live.to(p.seconds, min(max(p.seconds, 2.6), 5.0), linear))


# --- Rings that meet ---

# The height is ported from manim-physics, manim_physics/wave.py, `RadialWave._wave_z` (MIT, Copyright (c) 2021 Matheart and manim-physics contributors),
# commit d37580e07ac67d06c8dfbb78804b8a0256d1502b. Changed: a whole grid at once, rings that have not arrived yet, divided by the number of sources, no surface in
# space. The screen, the still lines and the counting are ours. The licence text is in THIRD_PARTY.md.
def height(x, y, sources, period):
    """How high the water stands at each place, -1 to 1, after so many periods; places in lengths of a wave."""
    total = 0.0
    for at in sources:
        way = np.hypot(x, y - at)
        total = total + np.where(way < period, np.sin(2 * np.pi * (period - way)), 0.0)
    return total / len(sources)


class RipplesMeet(Box):
    manifest = {
        "id": "ripples_meet",
        "title": {"en": "Rings from several sources meet", "pl": "Kręgi z kilku źródeł spotykają się"},
        "says": {"en": "Where crest meets crest it is strong, where crest meets trough still: fixed stripes appear.",
                 "pl": "Gdzie grzbiet trafia na grzbiet, jest mocno, gdzie na dolinę, cisza: powstają stałe pasy."},
        "always": {"en": "all sources beat in step, equally strong; rings do not weaken on the way", "pl": "wszystkie źródła biją równo i tak samo mocno; kręgi nie słabną po drodze"},
        "regime": "two: still where the ways differ by 0.5, 1.5, 2.5 waves; apart under 0.5: no still stripe; not for one place over time: wave_sum",
        "good_for": ["interference", "double slit", "two loudspeakers", "ripples on a pond", "wave optics", "diffraction grating", "directional antenna", "noise that cancels",
                     "interferencja", "doświadczenie Younga", "dwie szczeliny", "dwa głośniki", "kręgi na wodzie", "siatka dyfrakcyjna", "wygaszanie fal"],
        "shape": ["waves that meet", "stripes of strong and still", "adding and cancelling in space"],
        "params": {
            "title": TITLE,
            "sources": integer(1, 5, 2, "Sources", "Źródła"), "apart": number(0.2, 4, 3, "Distance from one to the next, in lengths of a wave", "Odstęp między sąsiednimi, w długościach fali", 0.1),
            "source_name": words("source", "Name of a source", "Nazwa źródła", max=16), "strong_name": words("strong", "Name of the strong places", "Nazwa mocnych miejsc", max=12),
            "still_name": words("still", "Name of the still places", "Nazwa cichych miejsc", max=12),
        },
        "facts": {
            "strong_ways": fact("strong directions in all, far away", "ile jest mocnych kierunków, daleko od źródeł"),
            "first_still": fact("first still direction, away from straight ahead", "pierwszy cichy kierunek, od kierunku na wprost", unit="°"),
            "still_ways": fact("still directions on one side", "ile cichych kierunków po jednej stronie"), "stripes": fact("there are still stripes", "są ciche pasy"),
        },
        "main": ["apart", "sources"], "ghost": [],
        "example": {"sources": 2, "apart": 2, "source_name": "loudspeaker", "strong_name": "loud", "still_name": "silent"},
    }

    @staticmethod
    def _strength(p, ahead, up):
        """How strong it is over a whole beat, 0 to 1, at places in lengths of a wave: the arrows of all waves added, squared."""
        turn = [2 * np.pi * np.hypot(ahead, up - at) for at in RipplesMeet._sources(p)]
        return (sum(np.cos(a) for a in turn) ** 2 + sum(np.sin(a) for a in turn) ** 2) / p.sources ** 2

    @staticmethod
    def _sources(p):
        return [(k - (p.sources - 1) / 2) * p.apart for k in range(p.sources)]

    def _still(self, p):
        """Sines of the still directions on one side, far away: the waves cancel where neighbours differ by m / n of a wave, except where all agree."""
        n = p.sources
        return [m / n / p.apart for m in range(1, int(n * p.apart + 1e-9) + 1) if m % n] if n > 1 else []

    def facts(self, p):
        still = self._still(p)
        return {"strong_ways": (1 + 2 * int(p.apart + 1e-9)) if p.sources > 1 else None, "first_still": round(math.degrees(math.asin(min(still[0], 1))), 1) if still else None,
                "still_ways": len(still), "stripes": bool(still)}

    def _setup(self, p):
        area = body(p)
        aside = max([text_width(clean(t), 0.36, "SemiBold") for t in (p.strong_name, p.still_name)])
        words_, rest = area.cut("right", min(aside, 3.0) + 0.05, 0.15)
        self.screen, field = rest.cut("right", 1.5, 0.0)
        name = sized(0.34) * 1.5 if clean(p.source_name) else 0.0
        foot, field = field.cut("bottom", name, 0.0) if name else (None, field)
        self.screen = Area(self.screen.x0, field.y0, self.screen.x1, field.y1)
        self.field = f = field
        spans = [(q.sources - 1) * q.apart for q in same_scale(self, p)]
        self.wave = min(0.95, 0.86 * f.h / max(max(spans), 1e-9))          # so long that all sources stand in the picture
        self.left = f.x0 + 0.35
        cell = max(self.wave / 9, 0.075)
        self.px, self.py = np.linspace(f.x0, f.x1, int(f.w / cell) + 1), np.linspace(f.y0, f.y1, int(f.h / cell) + 1)
        self.grid = np.meshgrid((self.px - self.left) / self.wave, (self.py - f.cy) / self.wave)
        self.far = float(max(np.hypot(self.grid[0], np.abs(self.grid[1]) + max(spans) / 2).max(), 1))
        self.spots = [(self.left, f.cy + at * self.wave) for at in self._sources(p)]
        ys = np.linspace(f.y0, f.y1, 361)
        self.hit = ys, self._strength(p, (f.x1 - self.left) / self.wave, (ys - f.cy) / self.wave)
        # A crest is bright, a trough dark, and where the water stands still it keeps the tone between them.
        self.sheet = Sheet(self.px, self.py, BG, mix(BG, BLUE, 0.34), mix(BLUE, INK, 0.25))
        self.base = [title(p.title)]
        self.sources = [dot(at, 0.13, YELLOW) for at in self.spots]
        if foot:
            self.base.append(label(p.source_name, 0.34, YELLOW, at=(f.x0, foot.cy - 0.04), width=f.w, align="left", weight="SemiBold"))
            self.sources.insert(0, line([self.spots[0], (self.left, f.y0 - 0.02)], YELLOW, 2.5))
        self.words = self._names(p, words_)

    def _names(self, p, column):
        """The two words, each at the height of the screen that it speaks of."""
        ys, hit = self.hit
        most = np.nonzero(hit > 0.97 * hit.max())[0]
        middle = float(ys[most[np.argmin(np.abs(ys[most] - self.field.cy))]])
        out = [(p.strong_name, GREEN, middle)]
        if self._still(p):
            low = [i for i in range(1, len(ys) - 1) if hit[i] <= hit[i - 1] and hit[i] < hit[i + 1] and hit[i] < 0.03 and 0.45 < ys[i] - middle and ys[i] < ys[-1] - 0.2]
            if low:
                out.append((p.still_name, RED, float(ys[low[0]])))
        x, parts = self.screen.x1 + 0.12, []
        for text, color, y in out:
            parts.append(label(text, 0.36, color, at=(x, y), width=column.x1 - x, align="left", weight="SemiBold"))
            if clean(text):
                reach = self.screen.x0 + 0.08 + float(np.interp(y, ys, hit)) * (self.screen.w - 0.35)
                parts.append(dashed((reach + 0.08, y), (x - 0.08, y), color, 2))
        return parts

    def _lines(self, p, share):
        """Two sources: the places where the ways differ by half a wave, one and a half, ... : hyperbolas."""
        if p.sources != 2 or share <= 0:
            return []
        f, half, out = self.field, p.apart / 2, []
        for m in range(int(p.apart + 0.5 - 1e-9)):
            a = (m + 0.5) / 2           # half the difference of the ways
            if a >= half:
                continue
            x = np.linspace(0, (f.x1 - self.left) / self.wave, 120)
            y = a * np.sqrt(1 + x ** 2 / (half ** 2 - a ** 2))
            for side in (1, -1):
                path = np.stack([self.left + x * self.wave, f.cy + side * y * self.wave], 1)
                path = path[np.abs(path[:, 1] - f.cy) <= f.h / 2]
                if len(path) > 2:
                    path = first_share(path, share)
                    steps_ = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(path, axis=0).T))])
                    at = np.arange(0, steps_[-1], 0.32)
                    cut = lambda d: np.array([np.interp(d, steps_, path[:, 0]), np.interp(d, steps_, path[:, 1])])       # noqa: E731
                    out += [(cut(d), cut(min(d + 0.18, steps_[-1]))) for d in at]
        return [segments(out, RED, 4)] if out else []

    def _draw(self, p, t, shown):
        """t in beats of the sources; shown: how much of the stripes and of the screen has been marked."""
        parts = [self.sheet.paint(height(*self.grid, self._sources(p), t))]
        parts += self._lines(p, shown)
        s, (ys, hit) = self.screen, self.hit
        x0, deep = s.x0 + 0.08, (s.w - 0.35) * shown
        if shown > 0:
            parts.append(band(np.stack([x0 + hit * deep, ys], 1), np.stack([np.full(len(ys), x0), ys], 1), GREEN, 0.75))
        parts.append(line([(x0, s.y0), (x0, s.y1)], INK, 5))
        return parts + self.sources + (self.words if shown >= 1 else [])

    def _end(self):
        return math.ceil(self.far) + 2.25        # a crest has just left the sources

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self._end(), 1)]

    def animate(self, scene, p):
        self._setup(p)
        end, there = self._end(), (self.field.x1 - self.left) / self.wave
        # The rings spread; once they have come to the screen the stripes are marked. Very short waves are already on their way when it begins.
        live = Live(lambda t: self._draw(p, t, ease((t - there) / (0.75 * (end - there)))), max(end - 16.0, 0.0))
        scene.add(*self.base, live)
        scene.play(live.to(end, 5.0, linear))
