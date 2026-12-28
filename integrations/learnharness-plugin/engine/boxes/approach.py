"""A box about building something closer and closer: a curve out of powers."""

import math
from fractions import Fraction

import numpy as np

from box import *
from boxes.common import same_scale

NEAR = 0.1          # a miss that small counts as holding
KINDS = ["sin", "cos", "exp", "log(1+x)", "1/(1-x)", "sqrt(1+x)"]


def curve_of(kind, x):
    """The exact curve; nothing where it has no value."""
    x = np.asarray(x, dtype=float)
    with np.errstate(all="ignore"):
        if kind == "sin":
            return np.sin(x)
        if kind == "cos":
            return np.cos(x)
        if kind == "exp":
            return np.exp(x)
        if kind == "log(1+x)":
            return np.where(x > -1, np.log(np.where(x > -1, 1 + x, 1)), np.nan)
        if kind == "1/(1-x)":
            return np.where(np.abs(1 - x) > 1e-9, 1 / np.where(np.abs(1 - x) > 1e-9, 1 - x, 1), np.nan)
        return np.where(x >= -1, np.sqrt(np.maximum(1 + x, 0)), np.nan)


def powers_of(kind, c, most):
    """The numbers in front of (x - c)^0, (x - c)^1 ... of the Taylor polynomial, from the closed formulas."""
    k = np.arange(most + 1)
    fact_ = np.array([math.factorial(int(n)) for n in k], dtype=float)
    if kind in ("sin", "cos"):
        out = np.sin(c + (k + (kind == "cos")) * np.pi / 2) / fact_
        return np.where(np.abs(out * fact_) < 1e-12, 0, out)
    if kind == "exp":
        return math.exp(c) / fact_
    if kind == "log(1+x)":
        return np.array([math.log(1 + c), *((-1.0) ** (n + 1) / (n * (1 + c) ** n) for n in k[1:])])
    if kind == "1/(1-x)":
        return 1 / (1 - c) ** (k + 1.0)
    out = [math.sqrt(1 + c)]
    for n in k[1:]:
        out.append(out[-1] * (1.5 - n) / n / (1 + c))
    return np.array(out)


def middle_of(kind, around):
    """The nearest place to `around` where the curve has a value and a slope."""
    if kind in ("log(1+x)", "sqrt(1+x)"):
        return max(around, -0.9)
    if kind == "1/(1-x)" and abs(around - 1) < 0.1:
        return 0.9 if around <= 1 else 1.1
    return around


class SeriesFit(Box):
    manifest = {
        "id": "series_fit",
        "title": {"en": "A curve built from powers", "pl": "Krzywa złożona z potęg"},
        "says": {"en": "A polynomial hugs a curve further and further out: it is built from the slope, the bend and so on at a single point.",
                 "pl": "Zbudowany z nachylenia, zgięcia i dalszych w jednym punkcie, wielomian trzyma się krzywej coraz dalej."},
        "always": {"en": "its formula is written above; it knows the curve at one point only", "pl": "nad wykresem stoi wzór; wielomian zna krzywą tylko w jednym punkcie"},
        "regime": "log, 1/(1-x), sqrt: only within 1 of 0; not for one tangent: tangent_slope",
        "good_for": ["Taylor series", "Maclaurin series", "approximation", "small angle", "how calculators compute sine", "radius of convergence", "linearization",
                     "szereg Taylora", "przybliżenie", "wielomian", "promień zbieżności", "jak kalkulator liczy sinus"],
        "shape": ["approximation gets better", "curve", "limit of validity"],
        "params": {
            "title": TITLE,
            "function": choice(KINDS, "sin", "Function", "Funkcja"),
            "degree": integer(0, 15, 5, "Highest power", "Najwyższa potęga"),
            "around": number(-3, 3, 0, "Point it is built at", "Punkt, z którego powstaje", 0.1),
            "look_at": number(-8, 8, 3, "Look at x", "Sprawdź w x", 0.1),
            "curve_name": words("curve", "Name of the curve", "Nazwa krzywej", max=20),
            "fit_name": words("polynomial", "Name of the fit", "Nazwa przybliżenia", max=20),
        },
        "facts": {
            "curve_there": fact("value of the curve at look_at", "wartość krzywej w badanym x"), "fit_there": fact("value of the polynomial at look_at", "wartość wielomianu w badanym x"),
            "miss_there": fact("how far apart they are there", "jak daleko są tam od siebie"),
            "holds_from": fact("within 0.1 of the curve from x", "nie dalej niż 0,1 od krzywej od x"), "holds_to": fact("within 0.1 of the curve to x", "nie dalej niż 0,1 od krzywej do x"),
            "reach": fact("how far from the point more powers can help", "jak daleko od punktu pomagają kolejne potęgi"),
        },
        "main": ["degree", "around", "look_at"], "ghost": [],
        "example": {"function": "cos", "degree": 6, "look_at": 2, "curve_name": "cosine", "fit_name": "sum of powers"},
    }

    def remarks(self, p):
        c = middle_of(p.function, p.around)
        out = [] if c == p.around else [f"{p.function} cannot be built at {p.around:g}: {c:g} is taken, the nearest place that is allowed"]
        if not np.isfinite(curve_of(p.function, p.look_at)):
            out.append(f"{p.function} has no value at look_at {p.look_at:g}: choose another place")
        return out

    def _work(self, p):
        self.c = middle_of(p.function, p.around)
        self.k = powers_of(p.function, self.c, p.degree)
        self.reach = {"sin": None, "cos": None, "exp": None, "1/(1-x)": abs(1 - self.c)}.get(p.function, 1 + self.c)

    def fit(self, x, upto, share=1.0):
        """The polynomial with the powers up to `upto`, the last of them only in part."""
        k = np.array(self.k[:upto + 1])
        k[-1] *= share
        out = np.zeros_like(np.asarray(x, dtype=float))
        for one in k[::-1]:
            out = out * (np.asarray(x, dtype=float) - self.c) + one
        return out

    def holds(self, p, way, upto=None):
        """How far from the point, that way, polynomial and curve stay together; at most 20."""
        steps = np.linspace(0, 20, 20001)
        x = self.c + way * steps
        off = np.abs(self.fit(x, p.degree if upto is None else upto) - curve_of(p.function, x))
        bad = np.nonzero(~(off <= NEAR))[0]
        return float(x[max(bad[0] - 1, 0)] if len(bad) else x[-1])

    def facts(self, p):
        self._work(p)
        there, got = float(curve_of(p.function, p.look_at)), float(self.fit(p.look_at, p.degree))
        known = math.isfinite(there)
        lo, hi = self.holds(p, -1), self.holds(p, 1)
        return {"curve_there": round(there, 4) + 0.0 if known else None, "fit_there": round(got, 4) + 0.0, "miss_there": round(abs(got - there), 4) if known else None,
                "holds_from": round(lo, 2) + 0.0, "holds_to": round(hi, 2) + 0.0, "reach": "everywhere" if self.reach is None else round(self.reach, 2)}

    def written(self, p, upto):
        """The polynomial as it is written by hand: the first powers and the last one."""
        terms = [(n, self.k[n]) for n in range(upto + 1) if self.k[n]]
        most = (2 if self.c else 3) if narrow() else 3 if self.c else 5
        shown_ = terms if len(terms) <= most + 1 else [*terms[:most], None, terms[-1]]
        out = "y = "
        for i, term in enumerate(shown_):
            if term is None:
                out += r" + \cdots "
                continue
            n, value = term
            out += (" - " if i else "-") if value < 0 else " + " if i else ""
            out += self._term(p, n, abs(value))
        return out if terms else "y = 0"

    def _term(self, p, n, value):
        x = "x" if not self.c else f"(x {'-' if self.c > 0 else '+'} {abs(self.c):g})"
        power = "" if not n else x if n == 1 else f"{x}^{{{n}}}"
        if self.c:
            digits, ten = f"{value:.2g}", math.floor(math.log10(value))
            if not 0.001 <= value < 1000:
                return rf"{value / 10.0 ** ten:.2g} \cdot 10^{{{ten}}}" + power
            return (f"{float(digits):g}" if value < 100 else f"{value:.0f}") + power
        if n < 2:
            return power or "1" if value == 1 else rf"\frac{{{power or 1}}}{{2}}"
        if p.function in ("sin", "cos", "exp"):
            return rf"\frac{{{power}}}{{{n}!}}"
        part = Fraction(value).limit_denominator(10 ** 6)
        top = ("" if part.numerator == 1 else str(part.numerator)) + power
        return top if part.denominator == 1 else rf"\frac{{{top}}}{{{part.denominator}}}"

    WINDOWS = {"sin": (-8, 8, -2.6, 2.6), "cos": (-8, 8, -2.6, 2.6), "exp": (-4, 4, -4, 16), "log(1+x)": (-1.5, 4, -3, 3), "1/(1-x)": (-2.5, 3.5, -5, 7), "sqrt(1+x)": (-1.5, 5, -1, 3.5)}

    def _setup(self, p):
        self._work(p)
        lo, hi, low, high = self.WINDOWS[p.function]
        for q in same_scale(self, p):           # the window holds the point and the place that is looked at
            for v in (middle_of(q.function, q.around), q.look_at):
                lo, hi = min(lo, math.floor(v - 0.5)), max(hi, math.ceil(v + 0.5))
                y = float(curve_of(q.function, v))
                if math.isfinite(y):
                    low, high = min(low, 1.25 * y), max(high, 1.15 * y)
        head, area = body(p).cut("top", 1.5 if narrow() else 1.35, 0.08)
        head, self.sum = head.rows(2)
        self.head = head
        self.plot = plot = Plot(area, (lo, hi), (low, high))
        self.x = np.linspace(lo, hi, 900)
        self.exact = curve_of(p.function, self.x)
        self.base = [title(p.title), plot.mob, plot.curve(self.x, self.exact, BLUE, 11, 0.6).set_joint_type("bevel")]
        # Every power that adds something is a step of the film: an even one adds nothing to a sine built at 0.
        self.steps = [n for n in range(1, p.degree + 1) if self.k[n]]
        left, right = head.columns(2, 0.3)
        self.names = [label(p.curve_name, 0.36, BLUE, at=(left.x0, left.cy), width=left.w, align="left", weight="SemiBold")]
        self.names.append(label(p.fit_name, 0.36, YELLOW, at=(right.x1, right.cy), width=right.w, align="right", weight="SemiBold"))

    def _draw(self, p, step):
        """`step`: how many powers have been added, the last one in part."""
        plot, whole = self.plot, int(math.floor(step + 1e-9))
        rest = step - whole
        upto = 0 if not whole else self.steps[whole - 1]
        ys = self.fit(self.x, upto)
        if rest > 1e-9:
            upto_now = self.steps[whole]
            ys = self.fit(self.x, upto_now, rest)
        else:
            upto_now = upto if step < len(self.steps) else p.degree
        parts = []
        # Where the two are together: from the point outwards, both ways, as far as they are.
        off = np.abs(ys - self.exact)
        near = off <= NEAR
        at = int(np.argmin(np.abs(self.x - self.c)))
        a, b = at, at
        while a > 0 and near[a - 1]:
            a -= 1
        while b < len(near) - 1 and near[b + 1]:
            b += 1
        box_, x0, x1 = plot.area, float(plot.px(self.x[a])), float(plot.px(self.x[b]))
        if x1 - x0 > 0.03:
            parts.append(polygon([(x0, box_.y0), (x1, box_.y0), (x1, box_.y1), (x0, box_.y1)], GREEN, 0.16))
            parts.append(segments([[(x0, box_.y0), (x0, box_.y1)], [(x1, box_.y0), (x1, box_.y1)]], GREEN, 2, 0.7))
        parts.append(plot.curve(self.x, ys, YELLOW, 5))
        parts.append(name_part("point it is built at", dot(plot.at(self.c, float(curve_of(p.function, self.c))), 0.14, INK)))
        parts += self._look(p, ys)
        parts.append(formula(self.written(p, upto_now), 0.5, YELLOW, at=self.sum.center, width=self.sum.w, height=self.sum.h))
        return [*parts, *self.names]

    def _look(self, p, ys):
        """At the place that is looked at: the gap between the two."""
        there = float(curve_of(p.function, p.look_at))
        if not math.isfinite(there):
            return []
        plot, got = self.plot, float(np.interp(p.look_at, self.x, ys))
        one, two = plot.at(p.look_at, there), plot.at(p.look_at, got)
        parts = [dashed((one[0], plot.area.y0), (one[0], plot.area.y1), MUTED, 2, opacity=0.7)]
        if abs(one[1] - two[1]) > 0.05:
            parts.append(line([one, two], RED, 6))
        parts.append(dot(one, 0.11, BLUE))
        if plot.y[0] <= got <= plot.y[1]:
            parts.append(dot(two, 0.11, YELLOW))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, len(self.steps))]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        many = len(self.steps)
        for k in range(many):
            scene.play(live.to(k + 1, min(1.4, 4.6 / many)))
        if many < 3:
            scene.wait(1.6 - 0.4 * many)
