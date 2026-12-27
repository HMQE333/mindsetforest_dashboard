"""Boxes about how one quantity depends on another."""

import math

import numpy as np

from box import *
from boxes.common import CurveNames, ghost_curve, other_side, plate, same_scale


def _span(p):
    lo, hi = float(p.x_min), float(p.x_max)
    if lo > hi:
        lo, hi = hi, lo
    return (lo, hi) if hi - lo > 1e-6 else (lo - 1, hi + 1)


def _x_from(default):
    """The ends of an axis have no natural limit: pieces sold, years of our era, metres."""
    return number(-100000, 100000, default, "From x", "Od x", 0.5, wide=True)


def _x_to(default):
    return number(-100, 100000, default, "To x", "Do x", 0.5, wide=True)


def _nice_over(x):
    """A round end of an axis that leaves room behind x."""
    size = 10.0 ** math.floor(math.log10(max(abs(x), 1e-9)))
    return next(n * size for n in (1, 1.5, 2, 3, 5, 8, 10, 15) if n * size >= 1.25 * x) if x > 0 else 1.0


def _too_fast(f, xs, ys):
    """Whether the curve swings between the points it is drawn from: then the picture is only a pattern of the drawing."""
    at = 0.382          # not half way: a wave that fits between two points just so would look steady there too
    with np.errstate(all="ignore"):
        between = np.asarray(f(xs[:-1] + at * (xs[1:] - xs[:-1])), dtype=float) * np.ones(len(xs) - 1)
        off = np.abs(between - ((1 - at) * ys[:-1] + at * ys[1:]))
    off, seen = off[np.isfinite(off)], ys[np.isfinite(ys)]
    return len(off) > 20 and np.ptp(seen) > 0 and float(np.mean(off)) > 0.08 * float(np.ptp(seen))


FAST = "swings too often to be drawn between these x: bring x_min and x_max closer, to a few swings"


def _known(value, places=4):
    """A number for facts, or None where the formula has none."""
    return round(float(value), places) if np.isfinite(value) else None


def _meets(f, a, b):
    """Does f really pass zero between a and b, where it has different signs? At a pole (1/x) it does not: it grows on the way."""
    at_a, at_b = (float(f(np.array([v]))[0]) for v in (a, b))
    if not (np.isfinite(at_a) and np.isfinite(at_b)):
        return False
    start = max(abs(at_a), abs(at_b))
    for _ in range(40):
        middle = (a + b) / 2
        here = float(f(np.array([middle]))[0])
        if not np.isfinite(here):
            return False
        if here == 0:
            return True
        a, b, at_a, at_b = (middle, b, here, at_b) if here * at_a > 0 else (a, middle, at_a, here)
    return max(abs(at_a), abs(at_b)) <= start * (1 + 1e-9)


def _row(area):
    """A strip above the plot for two readings, and the rest: side by side when wide, one under the other when compact."""
    top, rest = area.cut("top", sized(0.34) * (2.8 if narrow() else 1.75), 0.05)
    return (top.rows(2) if narrow() else top.columns(2, 0.4)), rest


class FunctionPlot(Box):
    manifest = {
        "id": "function_plot",
        "title": {"en": "Function with movable parameters", "pl": "Funkcja z ruchomymi parametrami"},
        "says": {"en": "How the output follows the input, and what each parameter does to the shape.",
                 "pl": "Jak wynik zależy od wejścia i co każdy parametr robi z kształtem."},
        "always": {"en": "one curve of one formula, true at every x; in the film a sways to show what it does",
                   "pl": "jedna krzywa jednego wzoru, prawdziwa w każdym x; w filmie a się waha, by pokazać, co robi"},
        "good_for": ["function", "graph of an equation", "effect of a coefficient", "sine", "parabola", "exponential",
                     "funkcja", "wykres", "równanie", "współczynnik", "funkcja kwadratowa", "sinus", "wzór"],
        "shape": ["curve", "input-output", "parameter"],
        "params": {
            "title": TITLE,
            "expression": words("a*sin(b*x) + c", "Formula in x, with a, b, c", "Wzór w x, z a, b, c", max=120),
            "a": number(-5, 5, 2, "a", "a", 0.05), "b": number(-5, 5, 1, "b", "b", 0.05),
            "c": number(-5, 5, 0, "c", "c", 0.05), "x_min": _x_from(-6), "x_max": _x_to(6),
            "x_label": words("x", "Horizontal axis", "Oś pozioma"), "y_label": words("y", "Vertical axis", "Oś pionowa"),
        },
        "facts": {
            "lowest": fact("lowest value (never = it runs out of the picture below)", "najmniejsza wartość (nigdy = ucieka z obrazu dołem)"),
            "highest": fact("highest value (never = it runs out of the picture above)", "największa wartość (nigdy = ucieka z obrazu górą)"),
            "lowest_at": fact("x of the lowest value", "x najmniejszej wartości"), "highest_at": fact("x of the highest value", "x największej wartości"),
            "zeros": fact("how many times it crosses zero", "ile razy przecina zero"),
        },
        "main": ["a", "b", "c"], "ghost": ["a", "b", "c"],
        "example": {"expression": "a*x^2 + b*x + c", "a": 0.5, "b": 1, "c": -2, "x_min": -5, "x_max": 4},
    }

    def _formula(self, p):
        self.f = compile_expression(p.expression, ("x", "a", "b", "c"))
        self.xs = np.linspace(*_span(p), 401)
        return self.values(p.a, p)

    def facts(self, p):
        ys = np.asarray(self._formula(p), dtype=float)
        seen = np.where(np.isfinite(ys), ys, np.nan)
        if np.isnan(seen).all():
            return dict.fromkeys(self.manifest["facts"])
        low, high = int(np.nanargmin(seen)), int(np.nanargmax(seen))
        # The place of every value that is not zero: a crossing lies between two neighbours of different sign.
        at = np.nonzero(np.abs(np.nan_to_num(seen)) > 1e-9)[0]
        turns = [(i, j) for i, j in zip(at, at[1:]) if seen[i] * seen[j] < 0 and np.isfinite(ys[i:j + 1]).all()]
        here = lambda x: self.f(x=x, a=float(p.a), b=float(p.b), c=float(p.c)) * np.ones(len(x))        # noqa: E731
        zeros = int(sum(j > i + 1 or _meets(here, self.xs[i], self.xs[j]) for i, j in turns))
        bottom, top = self._range([p])
        inside = lambda k: bottom <= seen[k] <= top                                                     # noqa: E731
        return {"lowest": _known(seen[low]) if inside(low) else None, "highest": _known(seen[high]) if inside(high) else None,
                "lowest_at": _known(self.xs[low], 3) if inside(low) else None, "highest_at": _known(self.xs[high], 3) if inside(high) else None, "zeros": zeros}

    def remarks(self, p):
        ys = np.asarray(self._formula(p), dtype=float)
        return [f"{p.expression} {FAST}"] if _too_fast(lambda x: self.f(x=x, a=float(p.a), b=float(p.b), c=float(p.c)), self.xs, ys) else []

    def _range(self, sides):
        """Lowest and highest place of the picture, with room for the sway of a."""
        return steady_range(np.concatenate([v for q in sides for v in (self.values(q.a, q), self.values(1.6 * q.a, q))]), zero=True)

    def _setup(self, p):
        ys = self._formula(p)
        lo, hi = _span(p)
        if not np.isfinite(ys).any():
            raise ValueError("the formula has no value anywhere between these x")
        y = self._range(same_scale(self, p))
        top, rest = body(p).cut("top", 1.2 if narrow() else 0.65, 0.05)
        self.plot = Plot(rest, (lo, hi), y, p.x_label, p.y_label)
        used = [n for n in "abc" if any(ch == n for ch in _names(p.expression))]
        self.used = used
        if narrow():
            left, right = top.rows(2) if used else (top, top)
        else:
            left, right = top.cut("left", top.w * (0.6 if used else 1.0), 0.3)
        self.base = [title(p.title), self.plot.mob,
                     formula("y = " + to_tex(p.expression, ("x", "a", "b", "c")), 0.42, BLUE, at=(self.plot.area.x0, left.cy),
                             width=left.w - 1, height=0.62, align="left")]
        q = other_side(self)
        other = (self.xs, self.values(q.a, q)) if q else None
        self.names = CurveNames(self, self.plot, (self.xs, ys), other, BLUE)
        if q:
            self.base += [ghost_curve(self.plot, *other), *self.names.still]
        self.spot = ((self.plot.area.x0, right.cy) if narrow() else (self.plot.area.x1, right.cy)), right.w - (1 if narrow() else 0)

    def _readout(self, p, a):
        """The parameters the formula uses, with a moving value of a."""
        text = ("; " if language() == "pl" else ",  ").join(f"{n} = {fmt(a if n == 'a' else p[n])}" for n in self.used)
        return [label(text, 0.36, YELLOW, at=self.spot[0], width=self.spot[1], align="left" if narrow() else "right")] if text else []

    def values(self, a, p):
        return self.f(x=self.xs, a=float(a), b=float(p.b), c=float(p.c)) * np.ones(len(self.xs))

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._readout(p, p.a), self.plot.curve(self.xs, self.values(p.a, p)), *self.names.own()]

    def animate(self, scene, p):
        self._setup(p)
        ys = self.values(p.a, p)
        numbers = self._readout(p, p.a)
        scene.add(*self.base, *numbers)

        def trace(u):
            n = max(2, int(u * 400) + 1)
            y = ys[n - 1]
            tip = [dot(self.plot.at(self.xs[n - 1], y), 0.11, YELLOW)] if np.isfinite(y) and u < 1 else []
            return [self.plot.curve(self.xs[:n], ys[:n]), *self.names.own(self.xs[n - 1]), *tip]

        live = Live(trace, 0)
        scene.play(live.to(1, 2.4))
        if "a" in self.used and p.a and not other_side(self):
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
        "always": {"en": "two formulas of the same x on the same axes; every ring is a place where they are equal",
                   "pl": "dwa wzory tego samego x na tych samych osiach; każde kółko to miejsce, gdzie są równe"},
        "good_for": ["comparison", "linear against exponential", "crossover point", "break-even", "gap between two trends",
                     "porównanie", "próg opłacalności", "przecięcie", "różnica", "co się bardziej opłaca", "dwie krzywe"],
        "shape": ["two curves", "crossing", "gap"],
        "params": {
            "title": TITLE,
            "first": words("0.5*x", "First formula", "Pierwszy wzór", max=120),
            "second": words("0.2*x^2", "Second formula", "Drugi wzór", max=120),
            "first_name": words("first", "First name", "Nazwa pierwszej"),
            "second_name": words("second", "Second name", "Nazwa drugiej"),
            "x_min": _x_from(0), "x_max": _x_to(5),
            "x_label": words("x", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"),
            "show_gap": switch(True, "Shade the gap", "Zacieniuj różnicę"),
            "sketch": switch(False, "Made-up curves: no numbers", "Szkic: krzywe zmyślone, bez liczb"),
            "sketch_name": words("sketch", "Word for a sketch", "Słowo: szkic", max=16, used_when={"sketch": [True]}),
            "floor_zero": switch(False, "Cut at 0: light, amounts, debt", "Utnij na zerze: światło, ilości, dług"),
            "mark_x": items([], "x where both values are written", "x, przy którym zapisać obie wartości", 0, 1, item="number"),
        },
        "facts": {
            "first_crossing": fact("where they are first equal", "gdzie są pierwszy raz równe"), "crossings": fact("how many times they are equal", "ile razy są równe"),
            "first_end": fact("the first one at the end", "pierwsza na końcu"), "second_end": fact("the second one at the end", "druga na końcu"),
            "first_marked": fact("the first one at the marked x", "pierwsza przy zaznaczonym x"), "second_marked": fact("the second one at the marked x", "druga przy zaznaczonym x"),
        },
        "main": ["x_max"], "ghost": [],
        "example": {"first": "20*x", "second": "8*1.5^x", "first_name": "steady work", "second_name": "compounding",
                    "x_min": 0, "x_max": 10, "x_label": "years", "y_label": "result"},
    }

    @staticmethod
    def _curves(p):
        """Both formulas as functions; with `floor_zero` what cannot be negative stops at nothing."""
        def held(f):
            return lambda x: np.maximum(f(x), 0.0) if p.floor_zero else f(x)

        return held(curve_function(p.first)), held(curve_function(p.second))

    def _both(self, p):
        """(x, first, second, places where they meet)."""
        xs = np.linspace(*_span(p), 401)
        f, g = self._curves(p)
        first, second = f(xs), g(xs)
        size = np.nan_to_num(np.abs(first) + np.abs(second))
        d, cross = np.where(np.abs(first - second) <= 1e-12 * size, 0.0, first - second), []
        gap = lambda x: f(x) - g(x)        # noqa: E731
        for i in range(400):
            if np.isfinite(d[i]) and np.isfinite(d[i + 1]) and d[i] != d[i + 1] and (d[i] == 0 or d[i] * d[i + 1] < 0 and _meets(gap, xs[i], xs[i + 1])):
                t = d[i] / (d[i] - d[i + 1])
                cross.append((xs[i] + t * (xs[i + 1] - xs[i]), first[i] + t * (first[i + 1] - first[i])))
        if d[-1] == 0 and d[-2] != 0:
            cross.append((xs[-1], first[-1]))
        if p.floor_zero:        # where both are gone nobody overtakes anybody
            cross = [(x, y) for x, y in cross if y > 1e-9 * (1 + np.nanmax(np.abs(first)))]
        return xs, first, second, cross

    def facts(self, p):
        xs, first, second, cross = self._both(p)
        marked = self._marked(p) or (None, np.nan, np.nan)
        there = np.isfinite(first) & np.isfinite(second)
        same = there.any() and not (np.abs(first - second)[there] > 1e-9 * (1 + np.abs(first[there]))).any()
        return {"first_crossing": "equal everywhere" if same else _known(cross[0][0], 3) if cross else None, "crossings": "equal everywhere" if same else len(cross),
                "first_end": _known(first[-1]), "second_end": _known(second[-1]), "first_marked": _known(marked[1]), "second_marked": _known(marked[2])}

    def remarks(self, p):
        xs = np.linspace(*_span(p), 401)
        out = [f"{e} {FAST}" for e in (p.first, p.second) if _too_fast(curve_function(e), xs, curve_function(e)(xs))]
        if p.mark_x and self._marked(p) is None:
            lo, hi = _span(p)
            side = f"x_max = {_nice_over(p.mark_x[0]):g}" if p.mark_x[0] > hi else f"x_min = {p.mark_x[0]:g} or less"
            out.append(f"mark_x {p.mark_x[0]:g} lies outside the axis from {lo:g} to {hi:g}, so nothing is marked: set {side}")
        return out

    def _marked(self, p):
        """(x, first, second) at the marked place, or None: nothing marked, or a place outside the picture."""
        lo, hi = _span(p)
        if not p.mark_x or not lo <= p.mark_x[0] <= hi:
            return None
        x = np.array([float(p.mark_x[0])])
        f, g = self._curves(p)
        return float(x[0]), float(f(x)[0]), float(g(x)[0])

    def _mark(self, p):
        """A line up from the marked x, and beside it what each curve is worth there."""
        got, a = self._marked(p), self.plot.area
        if got is None:
            return []
        parts, here = [], []
        for value, color in zip(got[1:], (BLUE, YELLOW)):
            if np.isfinite(value) and self.plot.y[0] <= value <= self.plot.y[1]:
                here.append((self.plot.at(got[0], value), value, color))
        if not here:
            return []
        parts.append(dashed((here[0][0][0], a.y0), max((at for at, _, _ in here), key=lambda at: at[1]), INK, 2.5, opacity=0.8))
        parts += [dot(at, 0.13, color) for at, _, color in here]
        words_ = [] if p.sketch else [label(fmt(value, within=2.6, size=0.36), 0.36, color, weight="SemiBold") for _, value, color in here]
        # Each number goes where the fewest lines run: around its dot, clear of the other one.
        lines = np.concatenate([np.stack([self.plot.px(self.xs), np.nan_to_num(self.plot.py(ys), nan=1e6)], 1) for ys in (self.a, self.b)]
                               + [[(here[0][0][0], y) for y in np.linspace(a.y0, max(at[1] for at, _, _ in here), 30)]])
        taken = list(self.taken)
        for (at, _, _), word in zip(here, words_):
            half = np.array([word.get_width() / 2, word.get_height() / 2])
            best = None
            for across in (1, -1):
                for up in (0.55, -0.55, 0, 0.95, -0.95, 1.35, -1.35, 1.75):
                    spot = np.array(at) + (across * (0.3 + half[0]), up)
                    if (spot - half < (a.x0, a.y0)).any() or (spot + half > (a.x1, a.y1)).any():
                        continue
                    cost = (np.abs(lines - spot) < half + 0.05).all(1).sum() + abs(up) + 100 * sum((np.abs(spot - o) < half + h + 0.08).all() for o, h in taken) + 100 * sum(
                        (np.abs(np.array(dot_[0]) - spot) < half + 0.15).all() for dot_ in here)
                    if best is None or cost < best[0]:
                        best = cost, spot
            if best:
                taken.append((best[1], half))
                parts += plate(word.shift(np.array([*best[1], 0.0])))
        return parts

    def _setup(self, p):
        self.xs, self.a, self.b, cross = self._both(p)
        top, rest = body(p).cut("top", 1.1 if narrow() else 0.6, 0.05)
        everything = np.concatenate([v for q in same_scale(self, p) for v in self._both(q)[1:3]])
        self.plot = Plot(rest, _span(p), steady_range(everything, zero=True), p.x_label, p.y_label, y_ticks=not p.sketch)
        self.base = [title(p.title), legend([(p.first_name, BLUE), (p.second_name, YELLOW)], top, 0.32), self.plot.mob]
        if p.sketch:
            a = self.plot.area
            self.base.append(label(p.sketch_name, 0.32, MUTED, at=(a.x1, rest.y1 - 0.2), width=a.w * 0.4, align="right"))
        self.cross_names, self.taken = [], []
        # The x of the first places where they meet, at the foot of the dashed line.
        for x, y in [] if p.sketch else cross[:2]:
            word, at = label(fmt(x), 0.34, INK, weight="SemiBold"), self.plot.at(x, y)
            half, a = np.array([word.get_width() / 2, word.get_height() / 2]), self.plot.area
            for spot in (np.array([at[0] + way * (half[0] + 0.14), a.y0 + 0.3]) for way in (1, -1)):
                if a.x0 < spot[0] - half[0] and spot[0] + half[0] < a.x1 and at[1] > a.y0 + 0.75 and not any((np.abs(spot - o) < half + h + 0.08).all() for o, h in self.taken):
                    self.taken.append((spot, half))
                    self.cross_names.append((x, plate(word.shift(np.array([*spot, 0.0])))))
                    break
        self.cross, self.mark, self.mark_from = cross[:24], self._mark(p), (self._marked(p) or (np.inf,))[0]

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
        parts += [m for x, name in self.cross_names if x <= xs[-1] for m in name]
        return parts + (self.mark if xs[-1] >= self.mark_from else [])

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
        "always": {"en": "the lower curve is the exact slope of the upper one at the same x",
                   "pl": "dolna krzywa to dokładne nachylenie górnej w tym samym x"},
        "good_for": ["derivative", "rate of change", "velocity from position", "marginal cost", "speeding up and slowing down",
                     "pochodna", "styczna", "nachylenie", "tempo zmian", "prędkość", "przyspieszenie", "różniczka"],
        "shape": ["curve", "slope", "two linked graphs"],
        "params": {
            "title": TITLE,
            "expression": words("sin(x) + x/3", "Formula in x", "Wzór w x", max=120),
            "at": number(-100, 100000, 4, "{x_label}: where to stop", "{x_label}: gdzie się zatrzymać", 0.05, wide=True),
            "x_min": _x_from(0), "x_max": _x_to(8),
            "x_label": words("x", "Horizontal axis", "Oś pozioma"),
            "value_name": words("value", "Name of the curve", "Nazwa krzywej"),
            "slope_name": words("slope", "Name of the slope", "Nazwa nachylenia", max=30),
        },
        "facts": {
            "value_there": fact("value where it stops", "wartość tam, gdzie się zatrzymuje"), "slope_there": fact("slope where it stops", "nachylenie tam, gdzie się zatrzymuje"),
            "steepest": fact("greatest slope shown", "największe nachylenie na obrazie"), "steepest_at": fact("x of the greatest slope", "x największego nachylenia"),
        },
        "main": ["at"], "ghost": [],
        "example": {"expression": "x^2/4", "at": 3, "x_min": -4, "x_max": 4, "value_name": "position",
                    "slope_name": "speed", "x_label": "time"},
    }

    def remarks(self, p):
        lo, hi = _span(p)
        return [] if lo <= p.at <= hi else [f"at {p.at:g} lies outside the axis from {lo:g} to {hi:g}, so it stops at the edge: move x_min or x_max"]

    def _formula(self, p):
        lo, hi = _span(p)
        self.f = curve_function(p.expression)
        self.lo, self.hi, self.stop = lo, hi, min(max(float(p.at), lo), hi)
        self.xs = np.linspace(lo, hi, 401)
        self.ys, self.h = self.f(self.xs), (hi - lo) * 1e-5
        self.ds = self.slope(self.xs)
        return lo, hi

    def facts(self, p):
        self._formula(p)
        there = np.array([self.stop])
        ds = np.where(np.isfinite(self.ds), self.ds, np.nan)
        top = None if np.isnan(ds).all() else int(np.nanargmax(ds))
        return {"value_there": _known(self.f(there)[0]), "slope_there": _known(self.slope(there)[0], 3),
                "steepest": None if top is None else _known(ds[top], 3), "steepest_at": None if top is None else _known(self.xs[top], 2)}

    def _setup(self, p):
        lo, hi = self._formula(p)
        upper, lower = body(p).rows(2, 0.12)
        margin = 0.0
        for _ in range(2):  # the second time both have the wider margin, so their x axes line up
            self.top = Plot(upper, (lo, hi), steady_range(self.ys), "", p.value_name, x_ticks=False, margin=margin)
            self.low = Plot(lower, (lo, hi), steady_range(self.ds, zero=True), p.x_label, " ", margin=margin)
            margin = max(self.top.margin, self.low.margin)
        self.name_at = (self.low.area.x0, lower.y1 - 0.22)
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
        "always": {"en": "equal strips, each as high as the curve in its middle; parts below zero count as minus",
                   "pl": "równe paski, każdy tak wysoki jak krzywa w jego środku; części poniżej zera liczą się na minus"},
        "good_for": ["integral", "accumulation", "distance from speed", "total from a rate", "Riemann sum",
                     "całka", "pole pod krzywą", "droga z prędkości", "suma", "zużycie", "sumowanie"],
        "shape": ["accumulation", "approximation", "area"],
        "params": {
            "title": TITLE,
            "expression": words("4 - (x-2)^2/2", "Formula in x", "Wzór w x", max=120),
            "start": number(-100000, 100000, 0, "Start of the area", "Początek pola", 0.1, wide=True),
            "end": number(-100, 100000, 4, "End of the area", "Koniec pola", 0.1, wide=True),
            "strips": integer(1, 60, 12, "Number of strips", "Liczba pasków"),
            "x_label": words("x", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"),
            "sum_name": words("strips", "Name of the sum", "Nazwa sumy", max=26),
            "area_name": words("exact", "Name of the area", "Nazwa pola", max=30),
        },
        "facts": {
            "strips_sum": fact("sum of the strips", "suma pasków"), "exact": fact("exact area", "dokładne pole"),
            "off_by": fact("how far the strips are off", "o ile mylą się paski", unit="%"),
        },
        "main": ["strips", "end"], "ghost": [],
        "example": {"expression": "1 + x^2/6", "start": 0, "end": 6, "strips": 10, "x_label": "hours",
                    "y_label": "km/h", "sum_name": "distance from strips", "area_name": "true distance"},
    }

    def _formula(self, p):
        a, b = sorted((float(p.start), float(p.end)))
        if b - a < 1e-6:
            b = a + 1
        self.a, self.b, self.f = a, b, curve_function(p.expression)
        values = self.f(np.linspace(a, b, 4001))
        self.exact = float(np.sum((values[1:] + values[:-1]) / 2) * (b - a) / 4000)

    def _heights(self, n):
        edges = np.linspace(self.a, self.b, n + 1)
        heights = np.nan_to_num(self.f((edges[1:] + edges[:-1]) / 2))
        return edges, heights, float(heights.sum() * (self.b - self.a) / n)

    def facts(self, p):
        self._formula(p)
        total = self._heights(p.strips)[2]
        off = 100 * abs(total - self.exact) / abs(self.exact) if np.isfinite(self.exact) and abs(self.exact) > 1e-9 else np.nan
        return {"strips_sum": _known(total), "exact": _known(self.exact), "off_by": _known(off, 3)}

    def _setup(self, p):
        self._formula(p)
        a, b = self.a, self.b
        pad = (b - a) * 0.12
        self.xs = np.linspace(a - pad, b + pad, 401)
        self.ys = self.f(self.xs)
        self.slots, rest = _row(body(p))
        self.plot = Plot(rest, (a - pad, b + pad), steady_range(self.ys, zero=True), p.x_label, p.y_label)
        self.base = [title(p.title), self.plot.mob]
        self.curve = self.plot.curve(self.xs, self.ys, BLUE)

    def _strips(self, p, n):
        edges, heights, total = self._heights(n)
        plot, up, down = self.plot, [], []
        for i, h in enumerate(heights):
            x0, x1 = float(plot.px(edges[i])), float(plot.px(edges[i + 1]))
            y0, y1 = plot.at(0, 0)[1], plot.at(0, h)[1]
            gap = min(0.02, (x1 - x0) * 0.1)
            (up if h >= 0 else down).append([(x0 + gap, y0), (x1 - gap, y0), (x1 - gap, y1), (x0 + gap, y1)])
        left, right = self.slots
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
        "always": {"en": "both waves are at the same place at the same time",
                   "pl": "obie fale są w tym samym miejscu w tym samym czasie, a ich suma jest zawsze narysowana"},
        "regime": "equal waves: phase 0 doubles, 180 cancels; nearly equal ones beat as often as they differ",
        "good_for": ["interference", "superposition", "beats", "noise cancelling", "sound", "cycles in and out of phase", "guitar tuning",
                     "interferencja", "dudnienia", "dźwięk", "fale", "strojenie gitary", "wygłuszanie hałasu", "faza"],
        "shape": ["wave", "sum", "phase"],
        "params": {
            "title": TITLE,
            "first_name": words("wave A", "First name", "Nazwa pierwszej"),
            "second_name": words("wave B", "Second name", "Nazwa drugiej"),
            "sum_name": words("A + B", "Name of the sum", "Nazwa sumy"),
            "height_a": number(0, 2, 1, "{first_name}: height", "{first_name}: wysokość", 0.05),
            "height_b": number(0, 2, 1, "{second_name}: height", "{second_name}: wysokość", 0.05),
            "waves_a": number(0.5, 40, 4, "{first_name}: waves", "{first_name}: ile fal na ekranie", 0.1),
            "waves_b": number(0.5, 40, 4, "{second_name}: waves", "{second_name}: ile fal na ekranie", 0.1),
            "phase": number(0, 360, 90, "{second_name}: shift, degrees", "{second_name}: przesunięcie, stopnie", 5),
        },
        "facts": {
            "beats": fact("times it swells on screen (two nearly equal rhythms)", "ile razy wzbiera na ekranie (dwa prawie równe rytmy)"), "strongest": fact("greatest height of the sum", "największa wysokość sumy"),
            "weakest": fact("height of the sum where it swells least", "wysokość sumy tam, gdzie wzbiera najmniej"), "cancels": fact("somewhere they cancel out", "gdzieś się znoszą"),
        },
        "main": ["waves_b", "phase", "height_b"], "ghost": [],
        "example": {"waves_a": 20, "waves_b": 23, "phase": 0, "sum_name": "what you hear"},
    }

    @staticmethod
    def _beating(p):
        """Two rhythms are heard as one that swells only when they are nearly equal and there is time for several waves in each swell."""
        near = 0.05 < abs(p.waves_a - p.waves_b) <= 0.3 * min(p.waves_a, p.waves_b)
        return bool(near and p.height_a and p.height_b and min(p.waves_a, p.waves_b) >= 3)

    def _swell(self, p, u, travel=0.0):
        """Height of the sum of two waves around each place: exact for any two waves."""
        turn = 2 * np.pi * ((p.waves_b - p.waves_a) * u + travel * (1 - p.waves_b / p.waves_a)) + np.radians(p.phase)
        return np.sqrt(np.maximum(p.height_a ** 2 + p.height_b ** 2 + 2 * p.height_a * p.height_b * np.cos(turn), 0))

    def facts(self, p):
        u = np.linspace(0, 1, 12001)
        height = self._swell(p, u)
        both = np.abs(p.height_a * np.sin(2 * np.pi * p.waves_a * u) + p.height_b * np.sin(2 * np.pi * p.waves_b * u + np.radians(p.phase)))
        low, high = float(height.min()), float(both.max())
        # They cancel where the sum lies still for a whole wave, not where it only passes the middle.
        near = np.abs(u - u[int(np.argmin(height))]) <= 0.5 / max(p.waves_a, p.waves_b)
        still = both[near].max() < 0.35 * high
        beats = round(abs(p.waves_a - p.waves_b), 2) if p.height_a and p.height_b else 0
        return {"beats": beats if not beats or self._beating(p) else None, "strongest": round(high, 3), "weakest": round(low, 3),
                "cancels": bool(low < 0.05 * max(p.height_a, p.height_b) and (still or high < 0.05))}

    def _setup(self, p):
        area = body(p)
        waves = (p.first_name, BLUE, 2, 4), (p.second_name, YELLOW, 2, 4), (p.sum_name, GREEN, 4, 5)
        self.rows, self.still = [], [title(p.title)]
        if narrow():
            word = sized(0.34) * 1.35
            unit = (area.h - 3 * word - 0.2) / 16
            y = area.y1
            for name, color, half, width in waves:
                self.still.append(label(name, 0.34, color, at=(area.x0, y - word / 2), width=area.w, align="left"))
                y -= word
                self.rows.append((y - half * unit, color, width))
                y -= 2 * half * unit + 0.1
            self.field, self.unit = area, unit
        else:
            names, self.field = area.cut("left", 2.4, 0.2)
            self.unit = unit = area.h / 17
            y = area.y1
            for name, color, half, width in waves:
                self.still.append(label(name, 0.36, color, at=(names.x1, y - half * unit), width=names.w, lines=3, align="right"))
                self.rows.append((y - half * unit, color, width))
                y -= (2 * half + 0.5) * unit
        f = self.field
        self.still.append(segments([[(f.x0, mid), (f.x1, mid)] for mid, _, _ in self.rows], FAINT, 2))

    def _draw(self, p, travel):
        f = self.field
        u = np.linspace(0, 1, int(min(max(361, 26 * max(p.waves_a, p.waves_b)), 1041)))
        a = p.height_a * np.sin(2 * np.pi * (p.waves_a * u - travel))
        # Both travel at the same speed, so the pattern moves without changing.
        b = p.height_b * np.sin(2 * np.pi * (p.waves_b * u - travel * p.waves_b / p.waves_a) + np.radians(p.phase))
        parts = [line(np.stack([f.x0 + u * f.w, mid + wave * self.unit], 1), color, width) for (mid, color, width), wave in zip(self.rows, (a, b, a + b))]
        if self._beating(p):
            # What the ear follows when two tones beat.
            x, mid = np.linspace(0, 1, 241), self.rows[2][0]
            swell = self._swell(p, x, travel) * self.unit
            dash = [slice(k, k + 4) for k in range(0, 240, 5)]
            parts.append(segments([np.stack([f.x0 + x[d] * f.w, mid + way * swell[d]], 1) for way in (1, -1) for d in dash], INK, 2.5, 0.8))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.still, *self._draw(p, 0)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.still)
        # About two waves pass, however many there are.
        scene.play(Live(lambda s: self._draw(p, s), -min(p.waves_a * 0.35, 2.0)).to(0, 4.2, linear))
