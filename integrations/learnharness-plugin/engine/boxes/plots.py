"""Boxes about how one quantity depends on another."""

import numpy as np

from box import *


def _span(p):
    lo, hi = float(p.x_min), float(p.x_max)
    if lo > hi:
        lo, hi = hi, lo
    return (lo, hi) if hi - lo > 1e-6 else (lo - 1, hi + 1)


X_MIN = number(-100, 100, -6, "From x", "Od x", 0.5)
X_MAX = number(-100, 100, 6, "To x", "Do x", 0.5)


class FunctionPlot(Box):
    manifest = {
        "id": "function_plot",
        "title": {"en": "Function with movable parameters", "pl": "Funkcja z ruchomymi parametrami"},
        "says": {"en": "How the output follows the input, and what each parameter does to the shape.",
                 "pl": "Jak wynik zależy od wejścia i co każdy parametr robi z kształtem."},
        "good_for": ["function", "graph of an equation", "effect of a coefficient", "sine", "parabola", "exponential"],
        "shape": ["curve", "input-output", "parameter"],
        "params": {
            "title": TITLE,
            "expression": words("a*sin(b*x) + c", "Formula in x, with a, b, c", "Wzór w x, z a, b, c", max=120),
            "a": number(-5, 5, 2, "a", "a", 0.05), "b": number(-5, 5, 1, "b", "b", 0.05),
            "c": number(-5, 5, 0, "c", "c", 0.05), "x_min": X_MIN, "x_max": X_MAX,
            "x_label": words("x", "Horizontal axis", "Oś pozioma"), "y_label": words("y", "Vertical axis", "Oś pionowa"),
        },
        "example": {"expression": "a*x^2 + b*x + c", "a": 0.5, "b": 1, "c": -2, "x_min": -5, "x_max": 4},
    }

    def _setup(self, p):
        self.f = compile_expression(p.expression, ("x", "a", "b", "c"))
        lo, hi = _span(p)
        self.xs = np.linspace(lo, hi, 401)
        ys = self.values(p.a, p)
        if not np.isfinite(ys).any():
            raise ValueError("the formula has no value anywhere between these x")
        y = steady_range(np.concatenate([ys, self.values(1.6 * p.a, p)]), zero=True)
        top, rest = body(p).cut("top", 0.6, 0.05)
        self.plot = Plot(rest, (lo, hi), y, p.x_label, p.y_label)
        used = [n for n in "abc" if any(ch == n for ch in _names(p.expression))]
        self.used = used
        left, right = top.cut("left", top.w * (0.6 if used else 1.0), 0.3)
        self.base = [title(p.title), self.plot.mob,
                     formula("y = " + to_tex(p.expression, ("x", "a", "b", "c")), 0.42, BLUE, at=(self.plot.area.x0, top.cy),
                             width=left.w - 1, height=0.62, align="left")]
        self.spot = (self.plot.area.x1, top.cy), right.w

    def _readout(self, p, a):
        """The parameters the formula uses, with a moving value of a."""
        text = ",  ".join(f"{n} = {fmt(a if n == 'a' else p[n])}" for n in self.used)
        return [label(text, 0.36, YELLOW, at=self.spot[0], width=self.spot[1], align="right")] if text else []

    def values(self, a, p):
        return self.f(x=self.xs, a=float(a), b=float(p.b), c=float(p.c)) * np.ones(len(self.xs))

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._readout(p, p.a), self.plot.curve(self.xs, self.values(p.a, p))]

    def animate(self, scene, p):
        self._setup(p)
        ys = self.values(p.a, p)
        numbers = self._readout(p, p.a)
        scene.add(*self.base, *numbers)

        def trace(u):
            n = max(2, int(u * 400) + 1)
            y = ys[n - 1]
            tip = [dot(self.plot.at(self.xs[n - 1], y), 0.11, YELLOW)] if np.isfinite(y) and u < 1 else []
            return [self.plot.curve(self.xs[:n], ys[:n]), *tip]

        live = Live(trace, 0)
        scene.play(live.to(1, 2.4))
        if "a" in self.used and p.a:
            ghost = self.plot.curve(self.xs, ys, FAINT, 3)

            def sway(u):
                a = round(p.a * (1 + 0.6 * np.sin(2 * np.pi * u)), 2)
                return [*self._readout(p, a), self.plot.curve(self.xs, self.values(a, p))]

            swing = Live(sway, 0)
            scene.remove(live, *numbers)
            scene.add(ghost, swing)
            scene.play(swing.to(1, 2.2, linear))
            scene.remove(ghost)


def _names(expression):
    word, out = "", []
    for ch in expression + " ":
        if ch.isalnum() or ch == "_":
            word += ch
        elif word:
            out.append(word.lstrip("0123456789."))
            word = ""
    return out


class CompareCurves(Box):
    manifest = {
        "id": "compare_curves",
        "title": {"en": "Two curves compared", "pl": "Porównanie dwóch krzywych"},
        "says": {"en": "Which of two dependencies is larger, where they cross, and how the gap grows.",
                 "pl": "Która z dwóch zależności jest większa, gdzie się przecinają i jak rośnie różnica."},
        "good_for": ["comparison", "linear against exponential", "crossover point", "break-even", "gap between two trends"],
        "shape": ["two curves", "crossing", "gap"],
        "params": {
            "title": TITLE,
            "first": words("0.5*x", "First formula", "Pierwszy wzór", max=120),
            "second": words("0.2*x^2", "Second formula", "Drugi wzór", max=120),
            "first_name": words("first", "First name", "Nazwa pierwszej"),
            "second_name": words("second", "Second name", "Nazwa drugiej"),
            "x_min": number(-100, 100, 0, "From x", "Od x", 0.5), "x_max": number(-100, 100, 5, "To x", "Do x", 0.5),
            "x_label": words("x", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"),
            "show_gap": switch(True, "Shade the gap", "Zacieniuj różnicę"),
        },
        "example": {"first": "20*x", "second": "8*1.5^x", "first_name": "steady work", "second_name": "compounding",
                    "x_min": 0, "x_max": 10, "x_label": "years", "y_label": "result"},
    }

    def _setup(self, p):
        lo, hi = _span(p)
        xs = np.linspace(lo, hi, 401)
        self.xs, self.a, self.b = xs, curve_function(p.first)(xs), curve_function(p.second)(xs)
        top, rest = body(p).cut("top", 0.6, 0.05)
        self.plot = Plot(rest, (lo, hi), steady_range(np.concatenate([self.a, self.b]), zero=True), p.x_label, p.y_label)
        self.base = [title(p.title), legend([(p.first_name, BLUE), (p.second_name, YELLOW)], top), self.plot.mob]
        d = self.a - self.b
        cross = []
        for i in range(400):
            if np.isfinite(d[i]) and np.isfinite(d[i + 1]) and (d[i] == 0 or d[i] * d[i + 1] < 0) and d[i] != d[i + 1]:
                t = d[i] / (d[i] - d[i + 1])
                cross.append((xs[i] + t * (xs[i + 1] - xs[i]), self.a[i] + t * (self.a[i + 1] - self.a[i])))
        self.cross = cross[:6]

    def _draw(self, p, u):
        n = max(2, int(u * 400) + 1)
        xs, a, b = self.xs[:n], self.a[:n], self.b[:n]
        parts = []
        if p.show_gap:
            both = np.isfinite(a) & np.isfinite(b)
            for color, over in ((BLUE, a > b), (YELLOW, b > a)):
                parts.append(self.plot.under(xs, np.where(both & over, a if color == BLUE else b, np.where(both, b if color == BLUE else a, 0)),
                                             color, 0.18, base=np.where(both, b if color == BLUE else a, 0)))
        parts += [self.plot.curve(xs, a, BLUE), self.plot.curve(xs, b, YELLOW)]
        for x, y in self.cross:
            if x <= xs[-1]:
                at = self.plot.at(x, y)
                parts += [dashed(at, (at[0], self.plot.area.y0), MUTED), ring(at, 0.16, INK, 3.5)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 3.6))


class TangentSlope(Box):
    manifest = {
        "id": "tangent_slope",
        "title": {"en": "Slope as a sliding tangent", "pl": "Nachylenie jako sunąca styczna"},
        "says": {"en": "The rate of change at a moment: the tangent slides along the curve and its slope draws the derivative.",
                 "pl": "Tempo zmiany w danej chwili: styczna sunie po krzywej, a jej nachylenie rysuje pochodną."},
        "good_for": ["derivative", "rate of change", "velocity from position", "marginal cost", "speeding up and slowing down"],
        "shape": ["curve", "slope", "two linked graphs"],
        "params": {
            "title": TITLE,
            "expression": words("sin(x) + x/3", "Formula in x", "Wzór w x", max=120),
            "at": number(-100, 100, 4, "Where to stop", "Gdzie się zatrzymać", 0.05),
            "x_min": number(-100, 100, 0, "From x", "Od x", 0.5), "x_max": number(-100, 100, 8, "To x", "Do x", 0.5),
            "x_label": words("x", "Horizontal axis", "Oś pozioma"),
            "value_name": words("value", "Name of the curve", "Nazwa krzywej"),
            "slope_name": words("slope", "Name of the slope", "Nazwa nachylenia"),
        },
        "example": {"expression": "x^2/4", "at": 3, "x_min": -4, "x_max": 4, "value_name": "position",
                    "slope_name": "speed", "x_label": "time"},
    }

    def _setup(self, p):
        lo, hi = _span(p)
        self.f = curve_function(p.expression)
        self.lo, self.hi, self.stop = lo, hi, min(max(float(p.at), lo), hi)
        self.xs = np.linspace(lo, hi, 401)
        self.ys, self.h = self.f(self.xs), (hi - lo) * 1e-5
        self.ds = self.slope(self.xs)
        upper, lower = body(p).rows(2, 0.12)
        margin = 0.0
        for _ in range(2):  # the second time both have the wider margin, so their x axes line up
            self.top = Plot(upper, (lo, hi), steady_range(self.ys), "", p.value_name, x_ticks=False, margin=margin)
            self.low = Plot(lower, (lo, hi), steady_range(self.ds, zero=True), p.x_label, " ", margin=margin)
            margin = max(self.top.margin, self.low.margin)
        self.name_at = (self.low.area.x0, lower.y1 - 0.2)
        self.base = [title(p.title), self.top.mob, self.low.mob, self.top.curve(self.xs, self.ys, BLUE)]

    def slope(self, x):
        return (self.f(np.asarray(x) + self.h) - self.f(np.asarray(x) - self.h)) / (2 * self.h)

    def _draw(self, p, x):
        y, d = float(self.f(np.array([x]))[0]), float(self.slope(np.array([x]))[0])
        n = max(2, int((x - self.lo) / (self.hi - self.lo) * 400) + 1)
        parts = [self.low.curve(self.xs[:n], self.ds[:n], YELLOW)]
        if not (np.isfinite(y) and np.isfinite(d)):
            return parts
        top, low = self.top, self.low
        # The tangent has a fixed length on screen, so it turns instead of growing.
        ux, uy = top.area.w / (top.x[1] - top.x[0]), top.area.h / (top.y[1] - top.y[0])
        half = 1.7 / np.hypot(ux, d * uy)
        px, py = top.at(x, y)
        foot = low.at(x, d)
        parts += [top.curve([x - half, x + half], [y - half * d, y + half * d], YELLOW, 5),
                  dashed((px, py), (px, top.area.y0), MUTED, 2, opacity=0.8),
                  dashed((px, low.area.y1), foot, MUTED, 2, opacity=0.8), dot((px, py), 0.1, INK), dot(foot, 0.1, YELLOW),
                  reading(p.slope_name, fmt(d), 0.34, YELLOW, at=self.name_at, width=low.area.w, align="left", join=" = ")]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.stop)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        live = Live(lambda x: self._draw(p, x), self.lo)
        if self.stop < self.hi - 1e-9:
            scene.play(live.to(self.hi, 3.0))
            scene.play(live.to(self.stop, 1.2))
        else:
            scene.play(live.to(self.stop, 3.6))


class AreaUnderCurve(Box):
    manifest = {
        "id": "area_under_curve",
        "title": {"en": "Area as many thin strips", "pl": "Pole jako wiele cienkich pasków"},
        "says": {"en": "A total built from small pieces: thinner strips come closer to the exact area.",
                 "pl": "Suma z małych kawałków: im cieńsze paski, tym bliżej dokładnego pola."},
        "good_for": ["integral", "accumulation", "distance from speed", "total from a rate", "Riemann sum"],
        "shape": ["accumulation", "approximation", "area"],
        "params": {
            "title": TITLE,
            "expression": words("4 - (x-2)^2/2", "Formula in x", "Wzór w x", max=120),
            "start": number(-100, 100, 0, "Start of the area", "Początek pola", 0.1),
            "end": number(-100, 100, 4, "End of the area", "Koniec pola", 0.1),
            "strips": integer(1, 60, 12, "Number of strips", "Liczba pasków"),
            "x_label": words("x", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"),
            "sum_name": words("strips", "Name of the sum", "Nazwa sumy"),
            "area_name": words("exact", "Name of the area", "Nazwa pola"),
        },
        "example": {"expression": "3 + 2*sin(x)", "start": 0, "end": 6, "strips": 10, "x_label": "hours",
                    "y_label": "km/h", "sum_name": "distance from strips", "area_name": "true distance"},
    }

    def _setup(self, p):
        a, b = sorted((float(p.start), float(p.end)))
        if b - a < 1e-6:
            b = a + 1
        self.a, self.b, self.f = a, b, curve_function(p.expression)
        pad = (b - a) * 0.12
        self.xs = np.linspace(a - pad, b + pad, 401)
        self.ys = self.f(self.xs)
        inside = np.linspace(a, b, 4001)
        values = self.f(inside)
        self.exact = float(np.sum((values[1:] + values[:-1]) / 2) * (inside[1] - inside[0]))
        self.top, rest = body(p).cut("top", 0.6, 0.05)
        self.plot = Plot(rest, (a - pad, b + pad), steady_range(self.ys, zero=True), p.x_label, p.y_label)
        self.base = [title(p.title), self.plot.mob]
        self.curve = self.plot.curve(self.xs, self.ys, BLUE)

    def _strips(self, p, n):
        edges = np.linspace(self.a, self.b, n + 1)
        heights = np.nan_to_num(self.f((edges[1:] + edges[:-1]) / 2))
        plot, up, down = self.plot, [], []
        for i, h in enumerate(heights):
            x0, x1 = float(plot.px(edges[i])), float(plot.px(edges[i + 1]))
            y0, y1 = plot.at(0, 0)[1], plot.at(0, h)[1]
            gap = min(0.02, (x1 - x0) * 0.1)
            (up if h >= 0 else down).append([(x0 + gap, y0), (x1 - gap, y0), (x1 - gap, y1), (x0 + gap, y1)])
        total = float(heights.sum() * (self.b - self.a) / n)
        left, right = self.top.columns(2, 0.4)
        return [polygons(up, YELLOW, 0.6), polygons(down, RED, 0.6), self.curve,
                reading(p.sum_name, f"{fmt(total, 4)} ({n})", 0.34, YELLOW, at=left.center, width=left.w),
                reading(p.area_name, fmt(self.exact, 4), 0.34, BLUE, at=right.center, width=right.w)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._strips(p, p.strips)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(ShowCreation(self.curve), run_time=0.9)
        scene.remove(self.curve)
        first = min(2, p.strips)
        live = Live(lambda n: self._strips(p, max(1, int(round(n)))), first)
        scene.add(live)
        scene.wait(0.5)
        scene.play(live.to(p.strips, 2.6))


class WaveSum(Box):
    manifest = {
        "id": "wave_sum",
        "title": {"en": "Two waves added", "pl": "Suma dwóch fal"},
        "says": {"en": "Two rhythms add up point by point: they strengthen, cancel or beat against each other.",
                 "pl": "Dwa rytmy dodają się punkt po punkcie: wzmacniają się, znoszą albo dudnią."},
        "good_for": ["interference", "superposition", "beats", "noise cancelling", "sound", "cycles in and out of phase"],
        "shape": ["wave", "sum", "phase"],
        "params": {
            "title": TITLE,
            "first_name": words("wave A", "First name", "Nazwa pierwszej"),
            "second_name": words("wave B", "Second name", "Nazwa drugiej"),
            "sum_name": words("A + B", "Name of the sum", "Nazwa sumy"),
            "height_a": number(0, 2, 1, "Height of A", "Wysokość A", 0.05),
            "height_b": number(0, 2, 1, "Height of B", "Wysokość B", 0.05),
            "waves_a": number(0.5, 12, 4, "Waves of A on screen", "Ile fal A na ekranie", 0.1),
            "waves_b": number(0.5, 12, 4, "Waves of B on screen", "Ile fal B na ekranie", 0.1),
            "phase": number(0, 360, 90, "Shift of B, degrees", "Przesunięcie B, stopnie", 5),
        },
        "example": {"waves_a": 8, "waves_b": 9, "phase": 0, "sum_name": "what you hear"},
    }

    def _draw(self, p, travel):
        names, field = body(p).cut("left", 2.4, 0.2)
        unit = field.h / 17
        rows = ((2 * unit, p.first_name, BLUE, 3), (2 * unit, p.second_name, YELLOW, 3), (4 * unit, p.sum_name, GREEN, 6))
        u = np.linspace(0, 1, 361)
        a = p.height_a * np.sin(2 * np.pi * (p.waves_a * u - travel))
        # Both travel at the same speed, so the pattern moves without changing.
        b = p.height_b * np.sin(2 * np.pi * (p.waves_b * u - travel * p.waves_b / p.waves_a) + np.radians(p.phase))
        parts, y = [], field.y1
        for (half, name, color, width), wave in zip(rows, (a, b, a + b)):
            mid = y - half
            parts += [line([(field.x0, mid), (field.x1, mid)], FAINT, 2),
                      line(np.stack([field.x0 + u * field.w, mid + wave * unit], 1), color, width + 1),
                      label(name, 0.36, color, at=(names.x1, mid), width=names.w, lines=3, align="right")]
            y -= 2 * half + unit / 2
        return parts

    def build(self, p):
        return [title(p.title), *self._draw(p, 0)]

    def animate(self, scene, p):
        scene.add(title(p.title))
        scene.play(Live(lambda s: self._draw(p, s), -min(p.waves_a * 0.35, 2.0)).to(0, 4.2, linear))
