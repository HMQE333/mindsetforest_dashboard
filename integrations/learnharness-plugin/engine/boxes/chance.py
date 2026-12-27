"""Boxes about chance."""

import math

import numpy as np

from box import *
from boxes.common import CurveNames, ghost_curve, other_side, same_scale


def bell(x, mean, spread):
    return np.exp(-0.5 * ((x - mean) / spread) ** 2) / (spread * math.sqrt(2 * math.pi))


def share_below(x, mean, spread):
    return 0.5 * (1 + math.erf((x - mean) / (spread * math.sqrt(2))))


class BellCurve(Box):
    manifest = {
        "id": "bell_curve",
        "title": {"en": "Bell curve: average and spread", "pl": "Krzywa dzwonowa: średnia i rozrzut"},
        "says": {"en": "How far cases stray from the middle, and what share lies in the shaded part.",
                 "pl": "Jak daleko przypadki odbiegają od środka i jaka ich część leży w zacieniowanym polu."},
        "always": {"en": "an even bell: as many below the average as above, extremes very rare",
                   "pl": "idealnie równy dzwon: tyle samo przypadków poniżej średniej co powyżej, skrajne bardzo rzadkie"},
        "regime": "68, 95, 99.7% lie within 1, 2, 3 spreads; not for lopsided things (incomes, waiting times)",
        "good_for": ["normal distribution", "standard deviation", "percentile", "risk of extreme values", "test scores", "tolerance",
                     "rozkład normalny", "odchylenie standardowe", "krzywa Gaussa", "centyl", "średnia i rozrzut", "wyniki testu"],
        "shape": ["distribution", "spread", "tail"],
        "params": {
            "title": TITLE,
            "mean": number(0, 100000, 100, "Average", "Średnia", 1, wide=True), "spread": number(0.1, 100000, 15, "Spread (SD)", "Rozrzut (SD)", 0.5, wide=True),
            "limit": number(0, 100000, 130, "Limit", "Granica", 1, wide=True),
            "side": choice(["above", "below", "within"], "above", "Shaded", "Którą część zacieniować"),
            "axis_from": number(0, 100000, 40, "Axis from", "Oś od", 5, wide=True), "axis_to": number(0, 100000, 160, "Axis to", "Oś do", 5, wide=True),
            "x_label": words("", "What is measured", "Co mierzymy"),
            "share_name": words("share", "Word before the %", "Słowo przed procentem"),
        },
        "facts": {
            "share": fact("part that is shaded", "zacieniowana część", unit="%"), "limit_in_spreads": fact("distance of the limit from the average, in spreads", "odległość granicy od średniej, w rozrzutach"),
            "limit_shown": fact("the limit lies on the axis", "granica leży na osi", is_=True, why="the limit is outside the axis; move axis_from or axis_to"),
        },
        "main": ["limit", "mean", "spread"], "ghost": ["mean", "spread"],
        "example": {"mean": 100, "spread": 15, "limit": 120, "x_label": "test score", "share_name": "better than 120"},
    }

    def _axis(self, p):
        lo, hi = sorted((float(p.axis_from), float(p.axis_to)))
        return (lo, hi) if hi - lo >= 0.5 else (lo - 5, hi + 5)

    def _share(self, p):
        """(from, to, part of all cases between them)."""
        below, far = share_below(p.limit, p.mean, p.spread), abs(p.limit - p.mean)
        return {"above": (p.limit, math.inf, 1 - below), "below": (-math.inf, p.limit, below),
                "within": (p.mean - far, p.mean + far, 2 * share_below(p.mean + far, p.mean, p.spread) - 1)}[p.side]

    def facts(self, p):
        lo, hi = self._axis(p)
        return {"share": float(f"{100 * self._share(p)[2]:.4g}"), "limit_in_spreads": round((p.limit - p.mean) / p.spread, 2), "limit_shown": lo <= p.limit <= hi}

    def _setup(self, p):
        lo, hi = self._axis(p)
        top, rest = body(p).cut("top", 0.65, 0.05)
        # Height is measured against a spread of an eighth of the axis, so a narrow bell visibly grows.
        own = max(bell(0, 0, q.spread) for q in same_scale(self, p))
        peak = max(own, min(bell(0, 0, (hi - lo) / 8), 4 * own)) * 1.12
        self.plot = Plot(rest, (lo, hi), (0, peak), p.x_label, y_ticks=False)
        self.xs = np.linspace(lo, hi, 401)
        self.top = top
        self.base = [title(p.title), self.plot.mob]
        q = other_side(self)
        other = (self.xs, bell(self.xs, q.mean, q.spread)) if q else None
        self.names = CurveNames(self, self.plot, (self.xs, bell(self.xs, p.mean, p.spread)), other, BLUE)
        if q:
            self.base += [ghost_curve(self.plot, *other), *self.names.still]

    def _draw(self, p, spread, shade):
        plot, xs = self.plot, self.xs
        ys = bell(xs, p.mean, spread)
        lo, hi = plot.x
        a = plot.area
        parts = []
        far = abs(p.limit - p.mean)
        x0, x1, share = self._share(p)
        x0, x1 = max(x0, lo), min(x1, hi)
        if x1 > x0 and shade > 0:
            part = np.linspace(x0, x0 + (x1 - x0) * shade, 200)
            parts.append(plot.under(part, bell(part, p.mean, spread), YELLOW, 0.5))
        parts.append(plot.curve(xs, ys, BLUE))
        if lo <= p.mean <= hi:
            m = plot.at(p.mean, bell(0, 0, spread))
            parts.append(dashed((m[0], a.y0), m, INK, 2.5))
            reach = [plot.at(np.clip(p.mean + s * spread, lo, hi), bell(spread, 0, spread)) for s in (-1, 1)]
            parts.append(segments([reach], INK, 2.5, 0.8))
        for x in ([p.limit] if p.side != "within" else [p.mean - far, p.mean + far]):
            if lo <= x <= hi:
                at = plot.at(x, 0)[0]
                parts.append(line([(at, a.y0), (at, plot.at(x, bell(x, p.mean, spread))[1])], YELLOW, 4))
        if shade >= 0.999:  # not while the part is still being filled: a number in between would mean nothing
            parts += self.names.own()
            text = "<0.1" if 0 < share < 0.001 else ">99.9" if 0.9995 < share else fmt(100 * share)        # a bell never ends
            parts.append(reading(p.share_name, f"{text}%", 0.4, YELLOW, at=self.top.center, width=self.top.w))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.spread, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        wide = Live(lambda s: self._draw(p, s, 0), p.spread * 2.4)
        scene.play(wide.to(p.spread, 2.2))
        scene.remove(wide)
        scene.play(Live(lambda s: self._draw(p, p.spread, s), 0.001).to(1, 1.6))


class SamplingBell(Box):
    manifest = {
        "id": "sampling_bell",
        "title": {"en": "Averages make a bell", "pl": "Średnie układają się w dzwon"},
        "says": {"en": "Average some random draws, repeat many times: the more draws in each average, the closer the averages come to a bell.",
                 "pl": "Uśrednij kilka losowań i powtórz wiele razy: im więcej losowań w średniej, tym bliżej dzwonu układają się średnie, niezależnie od źródła."},
        "always": {"en": "every draw is independent, from the same fixed source",
                   "pl": "każde losowanie jest niezależne i pochodzi z tego samego, stałego źródła"},
        "regime": "averages of n draws spread sqrt(n) times less: 4 halve it",
        "good_for": ["central limit theorem", "sampling", "why averages are stable", "polling", "law of large numbers",
                     "centralne twierdzenie graniczne", "próba", "sondaż", "średnie", "prawo wielkich liczb", "kostka"],
        "shape": ["accumulation of samples", "distribution", "order from randomness"],
        "params": {
            "title": TITLE,
            "source": choice(["even", "skewed", "two_peaks", "dice"], "skewed", "Source", "Skąd losujemy"),
            "sample_size": integer(1, 50, 5, "Draws in one average", "Losowań w jednej średniej"),
            "samples": integer(20, 2000, 600, "Samples", "Liczba średnich"),
            "source_name": words("single draws", "Name of the source", "Nazwa źródła"),
            "result_name": words("averages", "Name of the averages", "Nazwa średnich"),
        },
        "facts": {
            "average": fact("middle of the averages", "środek średnich"), "spread_single": fact("spread of single draws", "rozrzut pojedynczych losowań"),
            "spread_of_averages": fact("spread of the averages", "rozrzut średnich"), "narrower_times": fact("how many times narrower", "ile razy węziej", unit="×"),
        },
        "main": ["sample_size", "samples", "source"], "ghost": [],
        "example": {"source": "two_peaks", "sample_size": 10, "source_name": "one voter", "result_name": "average of 10 voters"},
    }

    MEAN_SD = {"even": (5, 10 / math.sqrt(12)), "skewed": (10 / 3, 10 / math.sqrt(18)), "two_peaks": (5, math.sqrt(3.5 ** 2 + 4 / 12)), "dice": (3.5, math.sqrt(35 / 12))}

    def facts(self, p):
        mean, sd = self.MEAN_SD[p.source]
        root = math.sqrt(p.sample_size)
        return {"average": round(mean, 2), "spread_single": round(sd, 2), "spread_of_averages": round(sd / root, 2), "narrower_times": round(root, 2)}

    def _setup(self, p):
        rng = np.random.default_rng(5)
        mean, sd = self.MEAN_SD[p.source]
        shape = (p.samples, p.sample_size)
        if p.source == "even":
            draws, dens = rng.uniform(0, 10, shape), lambda x: np.full_like(x, 0.1)
        elif p.source == "skewed":  # triangle falling from 0 to 10
            draws = 10 * (1 - np.sqrt(rng.uniform(0, 1, shape)))
            dens = lambda x: (10 - x) / 50
        elif p.source == "two_peaks":
            pick = rng.uniform(0, 1, shape) < 0.5
            draws = np.where(pick, rng.uniform(0.5, 2.5, shape), rng.uniform(7.5, 9.5, shape))
            dens = lambda x: np.where(((x >= 0.5) & (x <= 2.5)) | ((x >= 7.5) & (x <= 9.5)), 0.25, 0.0)
        else:
            draws = rng.integers(1, 7, shape).astype(float)
            dens = None
        self.mean, self.sd = mean, sd / math.sqrt(p.sample_size)
        self.values = draws.mean(1)
        lo, hi = (0.5, 6.5) if dens is None else (0, 10)
        upper, lower = body(p).cut("top", 2.0, 0.1)
        small = Plot(upper, (lo, hi), (0, 0.3), "", p.source_name, x_ticks=False, y_ticks=False, grid=False)
        if dens is None:
            shapes = [[small.at(v - 0.4, 0), small.at(v + 0.4, 0), small.at(v + 0.4, 1 / 6), small.at(v - 0.4, 1 / 6)] for v in range(1, 7)]
            source = [polygons(shapes, BLUE, 0.6)]
        else:
            x = np.linspace(lo, hi, 401)
            source = [small.under(x, dens(x), BLUE, 0.45), small.curve(x, dens(x), BLUE, 3)]
        # Bins follow the spread; for dice they follow the possible averages.
        step = 1 / p.sample_size if dens is None else (hi - lo) / 50
        while step < self.sd / (2 if p.source == "two_peaks" else 4):
            step *= 2
        start = lo + 0.5 - step / 2 if dens is None else lo
        self.edges = np.arange(start, hi + step, step)
        top = 1.35 * bell(0, 0, max(self.sd, step / 2.5))
        self.big = Plot(lower, (lo, hi), (0, top), "", " ", y_ticks=False)
        self.count_y = lower.y1 - sized(0.3) * 0.67
        self.step = step
        self.base = [title(p.title), small.mob, *source, self.big.mob,
                     label(p.result_name, 0.3, MUTED, at=(self.big.area.x0, self.count_y), width=self.big.area.w - 1.4, align="left")]

    def _draw(self, p, n):
        n = max(1, int(round(n)))
        counts, _ = np.histogram(self.values[:n], self.edges)
        heights = counts / (n * self.step)
        lo, hi = self.big.x
        shapes = []
        for left, h in zip(self.edges, heights):
            if h > 0 and left + self.step > lo and left < hi:
                x0, x1 = self.big.at(left, 0)[0], self.big.at(left + self.step, 0)[0]
                y0, y1 = self.big.at(0, 0)[1], self.big.at(0, h)[1]
                shapes.append([(x0 + 0.02, y0), (x1 - 0.02, y0), (x1 - 0.02, y1), (x0 + 0.02, y1)])
        x = np.linspace(lo, hi, 301)
        fade = min(1.0, n / max(p.samples, 1) * 1.2)
        return [polygons(shapes, YELLOW, 0.7), self.big.curve(x, bell(x, self.mean, self.sd), INK, 3.5, 0.15 + 0.85 * fade),
                label(str(n), 0.36, YELLOW, at=(self.big.area.x1, self.count_y), width=1.2, align="right")]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.samples)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        # Slow at first, when every single average matters.
        live = Live(lambda u: self._draw(p, 1 + (p.samples - 1) * u ** 3), 0)
        scene.play(live.to(1, 4.4, linear))
