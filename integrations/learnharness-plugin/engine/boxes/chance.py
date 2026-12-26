"""Boxes about chance."""

import math

import numpy as np

from box import *


def bell(x, mean, spread):
    return np.exp(-0.5 * ((x - mean) / spread) ** 2) / (spread * math.sqrt(2 * math.pi))


def share_below(x, mean, spread):
    return 0.5 * (1 + math.erf((x - mean) / (spread * math.sqrt(2))))


class BellCurve(Box):
    manifest = {
        "id": "bell_curve",
        "title": {"en": "Bell curve: average and spread", "pl": "Krzywa dzwonowa: średnia i rozrzut"},
        "says": {"en": "Where the middle is, how far cases stray from it, and what share lies beyond a limit.",
                 "pl": "Gdzie jest środek, jak daleko odbiegają przypadki i jaka część leży za granicą."},
        "good_for": ["normal distribution", "standard deviation", "percentile", "risk of extreme values", "test scores", "tolerance"],
        "shape": ["distribution", "spread", "tail"],
        "params": {
            "title": TITLE,
            "mean": number(0, 200, 100, "Average", "Średnia", 1), "spread": number(1, 60, 15, "Spread (SD)", "Rozrzut (SD)", 0.5),
            "limit": number(0, 200, 130, "Limit", "Granica", 1),
            "side": choice(["above", "below", "within"], "above", "Which part to shade", "Którą część zacieniować"),
            "axis_from": number(0, 200, 40, "Axis from", "Oś od", 5), "axis_to": number(0, 200, 160, "Axis to", "Oś do", 5),
            "x_label": words("", "What is measured", "Co mierzymy"),
            "share_name": words("share", "Word before the percentage", "Słowo przed procentem"),
        },
        "example": {"mean": 100, "spread": 15, "limit": 120, "x_label": "test score", "share_name": "better than 120"},
    }

    def _setup(self, p):
        lo, hi = sorted((float(p.axis_from), float(p.axis_to)))
        if hi - lo < 5:
            lo, hi = lo - 5, hi + 5
        top, rest = body(p).cut("top", 0.65, 0.05)
        # Height is measured against a spread of an eighth of the axis, so a narrow bell visibly grows.
        own = bell(0, 0, p.spread)
        peak = max(own, min(bell(0, 0, (hi - lo) / 8), 4 * own)) * 1.12
        self.plot = Plot(rest, (lo, hi), (0, peak), p.x_label, y_ticks=False)
        self.xs = np.linspace(lo, hi, 401)
        self.top = top
        self.base = [title(p.title), self.plot.mob]

    def _draw(self, p, spread, shade):
        plot, xs = self.plot, self.xs
        ys = bell(xs, p.mean, spread)
        lo, hi = plot.x
        a = plot.area
        parts = []
        below = share_below(p.limit, p.mean, spread)
        far = abs(p.limit - p.mean)
        x0, x1, share = {"above": (p.limit, hi, 1 - below), "below": (lo, p.limit, below),
                         "within": (p.mean - far, p.mean + far, 2 * share_below(p.mean + far, p.mean, spread) - 1)}[p.side]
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
        if shade > 0:
            text = "<0.1" if 0 < share < 0.001 else fmt(100 * share * shade)
            parts.append(reading(p.share_name, f"{text}%", 0.4, YELLOW, at=self.top.center, width=self.top.w))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.spread, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        wide = Live(lambda s: self._draw(p, s, 0), min(p.spread * 2.4, 90))
        scene.play(wide.to(p.spread, 2.2))
        scene.remove(wide)
        scene.play(Live(lambda s: self._draw(p, p.spread, s), 0.001).to(1, 1.6))


class SamplingBell(Box):
    manifest = {
        "id": "sampling_bell",
        "title": {"en": "Averages make a bell", "pl": "Średnie układają się w dzwon"},
        "says": {"en": "Average a few random draws, repeat many times: the averages gather in a bell, whatever the source looks like.",
                 "pl": "Uśrednij kilka losowań i powtórz wiele razy: średnie zbiorą się w dzwon, niezależnie od źródła."},
        "good_for": ["central limit theorem", "sampling", "why averages are stable", "polling", "law of large numbers"],
        "shape": ["accumulation of samples", "distribution", "order from randomness"],
        "params": {
            "title": TITLE,
            "source": choice(["even", "skewed", "two_peaks", "dice"], "skewed", "What is drawn from", "Skąd losujemy"),
            "sample_size": integer(1, 50, 5, "Draws in one average", "Losowań w jednej średniej"),
            "samples": integer(20, 2000, 600, "Number of averages", "Liczba średnich"),
            "source_name": words("single draws", "Name of the source", "Nazwa źródła"),
            "result_name": words("averages", "Name of the averages", "Nazwa średnich"),
        },
        "example": {"source": "two_peaks", "sample_size": 10, "source_name": "one voter", "result_name": "average of 10 voters"},
    }

    def _setup(self, p):
        rng = np.random.default_rng(5)
        shape = (p.samples, p.sample_size)
        if p.source == "even":
            draws, mean, sd, dens = rng.uniform(0, 10, shape), 5, 10 / math.sqrt(12), lambda x: np.full_like(x, 0.1)
        elif p.source == "skewed":  # triangle falling from 0 to 10
            draws = 10 * (1 - np.sqrt(rng.uniform(0, 1, shape)))
            mean, sd, dens = 10 / 3, 10 / math.sqrt(18), lambda x: (10 - x) / 50
        elif p.source == "two_peaks":
            pick = rng.uniform(0, 1, shape) < 0.5
            draws = np.where(pick, rng.uniform(0.5, 2.5, shape), rng.uniform(7.5, 9.5, shape))
            mean, sd = 5, math.sqrt(3.5 ** 2 + 4 / 12)
            dens = lambda x: np.where(((x >= 0.5) & (x <= 2.5)) | ((x >= 7.5) & (x <= 9.5)), 0.25, 0.0)
        else:
            draws, mean, sd = rng.integers(1, 7, shape).astype(float), 3.5, math.sqrt(35 / 12)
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
        self.big = Plot(lower, (lo, hi), (0, top), "", p.result_name, y_ticks=False)
        self.step = step
        self.base = [title(p.title), small.mob, *source, self.big.mob]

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
                label(str(n), 0.4, YELLOW, at=(self.big.area.x1, self.big.area.y1 + 0.25), width=2, align="right")]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.samples)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        # Slow at first, when every single average matters.
        live = Live(lambda u: self._draw(p, 1 + (p.samples - 1) * u ** 3), 0)
        scene.play(live.to(1, 4.4, linear))
