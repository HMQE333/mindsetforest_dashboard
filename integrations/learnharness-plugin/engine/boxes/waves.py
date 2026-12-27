"""Boxes about waves in space."""

import numpy as np

from box import *


def _arcs(center, r, area, n=96):
    """The parts of a circle that lie inside the area."""
    angle = np.linspace(0, 2 * np.pi, n + 1)
    pts = np.stack([center[0] + r * np.cos(angle), center[1] + r * np.sin(angle)], 1)
    runs, run = [], []
    for a, b in zip(pts, pts[1:]):
        part = clip_segment(a, b, area)
        if part is None:
            if len(run) > 1:
                runs.append(run)
            run = []
            continue
        if not run or np.hypot(run[-1][0] - part[0][0], run[-1][1] - part[0][1]) > 1e-6:
            if len(run) > 1:
                runs.append(run)
            run = [part[0]]
        run.append(part[1])
    if len(run) > 1:
        runs.append(run)
    return runs


class MovingSource(Box):
    manifest = {
        "id": "moving_source",
        "title": {"en": "Waves from a moving source", "pl": "Fale z poruszającego się źródła"},
        "says": {"en": "The source chases its own waves: they crowd together ahead of it and stretch out behind it.",
                 "pl": "Źródło goni własne fale: przed nim się zagęszczają, a za nim rozciągają."},
        "always": {"en": "one source moves at a steady speed; its waves all spread equally fast from where they were sent out",
                   "pl": "jedno źródło porusza się stałą prędkością; wszystkie fale rozchodzą się jednakowo szybko z miejsca, w którym powstały"},
        "regime": "speed is a share of the wave speed: under 1 pitch is higher ahead, lower behind; from 1 up a shock front, nothing is heard ahead",
        "good_for": ["Doppler effect", "ambulance siren", "sonic boom", "shock wave", "redshift", "wake of a boat", "pitch of a passing car",
                     "efekt Dopplera", "karetka", "syrena", "dźwięk", "fala uderzeniowa", "przesunięcie ku czerwieni"],
        "shape": ["wave", "moving source", "crowding and stretching"],
        "params": {
            "title": TITLE,
            "speed": number(0, 2, 0.5, "{source_name}: speed (1 = as fast as the waves)", "{source_name}: prędkość (1 = tak szybko jak fale)", 0.05),
            "waves": integer(4, 16, 9, "Waves sent out", "Ile fal wysłano"),
            "source_name": words("ambulance", "Name of the source", "Nazwa źródła", max=24),
            "front_name": words("ahead: closer together", "Words for the side ahead", "Słowa na stronę z przodu", max=30),
            "behind_name": words("behind: further apart", "Words for the side behind", "Słowa na stronę z tyłu", max=30),
        },
        "facts": {
            "ahead_times": fact("waves per second ahead, against a source at rest", "fal na sekundę z przodu, względem stojącego źródła", unit="×"),
            "behind_times": fact("waves per second behind, against a source at rest", "fal na sekundę z tyłu, względem stojącego źródła", unit="×"),
            "shock": fact("the source is at least as fast as its waves", "źródło co najmniej tak szybkie jak fale"),
        },
        "main": ["speed"], "ghost": [],
        "example": {"speed": 0.5, "waves": 9, "source_name": "ambulance", "front_name": "higher pitch ahead", "behind_name": "lower pitch behind"},
    }

    def facts(self, p):
        v = p.speed
        return {"ahead_times": round(1 / (1 - v), 3) if v < 1 else None, "behind_times": round(1 / (1 + v), 3), "shock": bool(v >= 1)}

    def _setup(self, p):
        area = body(p)
        shown = [text for text, there in ((p.behind_name, p.speed > 0), (p.front_name, 0 < p.speed < 1)) if there]
        long = narrow() and any(text_width(text, 0.32) > area.w / 2 - 0.15 for text in shown)
        words_row, rest = area.cut("bottom", 1.5 if long else 1.1 if narrow() else 0.65, 0.08)
        strip, self.field = rest.cut("bottom", 0.95, 0.1)
        f, n, v = self.field, p.waves, p.speed
        self.n = n
        ahead = max(1.0, v)
        # The length of a wave from a source at rest, so that the first wave just fits from left to right.
        self.wave = (f.w - 0.6) / (n * (1 + ahead))
        self.start = f.x0 + 0.3 + n * self.wave
        self.y = f.cy
        left, right = words_row.columns(2, 0.3)
        lines = 2 if narrow() else 1
        # A sentence about higher and lower is written only where it holds: not for a source at rest, and
        # not ahead of one that outruns its waves, where nothing arrives before the source itself.
        self.words = [self._word(p.behind_name if v > 0 else "", fmt(1 / (1 + v), 2), BLUE, left, "left", lines)]
        if v < 1:
            self.words.append(self._word(p.front_name if v > 0 else "", fmt(1 / (1 - v), 2), ORANGE, right, "right", lines))
        self.strip = strip
        self.base = [title(p.title), card(f, FAINT, BG, 1, 2, 0.1), *self.words]

    def _word(self, text, times, color, slot, align, lines):
        x = slot.x0 if align == "left" else slot.x1
        if lines == 1:
            return reading(text, "×" + times, 0.34, color, at=(x, slot.cy), width=slot.w, align=align)
        lower, upper = slot.cut("bottom", 0.55, 0)
        return VGroup(label(text, 0.32, color, at=(x, upper.cy), width=slot.w, align=align, height=max(upper.h, 0.45)),
                      label("×" + times, 0.4, color, at=(x, lower.cy), width=slot.w, align=align, weight="SemiBold"))

    def _draw(self, p, t):
        """t in periods of the source: wave k leaves at t = k."""
        f, w, v = self.field, self.wave, p.speed
        here = self.start + v * t * w
        parts = []
        for k in range(min(int(np.floor(t + 1e-9)) + 1, self.n)):
            r = (t - k) * w
            if r > 0.02:
                # Fading with age keeps the newest rings in front of the eye.
                parts.append(segments(_arcs((self.start + v * k * w, self.y), r, f), INK, 3, max(0.35, 1 - 0.65 * (t - k) / self.n)))
        if t > 0.02:
            parts.append(segments([[(self.start, self.y), (here, self.y)]], MUTED, 2, 0.7))
        if v > 1 and t > 0.3:
            # The front all waves share: tangents from the source to the first wave.
            reach, r = v * t * w, t * w
            sin = 1 / v
            cos = np.sqrt(1 - sin * sin)
            for side in (1, -1):
                touch = (self.start + r * sin, self.y + side * r * cos)
                got = clip_segment((here, self.y), touch, f)
                if got:
                    parts.append(line(got, RED, 6))
        elif v == 1 and t > 0.3:
            half = min(t * w, f.h / 2)
            parts.append(line([(here, self.y - half), (here, self.y + half)], RED, 6))
        if f.x0 <= here <= f.x1:
            parts += [dot((here, self.y), 0.2, YELLOW)]
            wide = 4.6
            x = min(max(here, f.x0 + wide / 2 + 0.1), f.x1 - wide / 2 - 0.1)
            align, x = ("center", here) if abs(x - here) < 1e-9 else ("right", f.x1 - 0.12) if x < here else ("left", f.x0 + 0.12)
            name = label(p.source_name, 0.34, YELLOW, at=(x, self.y - 0.52), width=wide, align=align)
            if len(name.submobjects):  # a dark plate, so that no ring runs through the letters
                (x0, y0), (x1, y1) = name.get_corner((-1, -1, 0))[:2], name.get_corner((1, 1, 0))[:2]
                parts.append(card(Area(x0 - 0.1, y0 - 0.08, x1 + 0.1, y1 + 0.08), BG, BG, 0.85, 0, 0.08))
            parts.append(name)
        parts += self._heard(p, t)
        return parts

    def _heard(self, p, t):
        """The same waves cut along the road: the true shape of the air on both sides, crest under ring."""
        w, v, strip = self.wave, p.speed, self.strip
        here = self.start + v * t * w
        parts = [line([(strip.x0, strip.cy), (strip.x1, strip.cy)], FAINT, 2)]
        # A place x carries what the source sent out at the moment `sent`.
        sides = [(self.start - t * w, here, lambda x: (x - self.start + t * w) / (w * (1 + v)), BLUE)]
        if v < 1:
            sides.append((here, self.start + t * w, lambda x: (t * w - x + self.start) / (w * (1 - v)), ORANGE))
        for x0, x1, sent, color in sides:
            x0, x1 = max(x0, strip.x0), min(x1, strip.x1)
            if x1 - x0 > 0.05:
                x = np.linspace(x0, x1, int((x1 - x0) / 0.02) + 2)
                parts.append(line(np.stack([x, strip.cy + strip.h * 0.42 * np.cos(2 * np.pi * sent(x))], 1), color, 3.5))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.n)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda t: self._draw(p, t), 0).to(self.n, 5.0, linear))
