"""Boxes in which something turns: a wave out of circles, arrows that draw, multiplying as turning, a signal wound round a circle."""

import math

import numpy as np

from box import *
from boxes.common import plate, same_scale

TURN = 2 * np.pi


def _inside_runs(points, area):
    """The pieces of a polyline that lie in an area."""
    runs, run = [], []
    for a, b in zip(points, points[1:]):
        part = clip_segment(a, b, area)
        if part is None:
            if len(run) > 1:
                runs.append(run)
            run = []
            continue
        if not run or math.hypot(run[-1][0] - part[0][0], run[-1][1] - part[0][1]) > 1e-6:
            if len(run) > 1:
                runs.append(run)
            run = [part[0]]
        run.append(part[1])
    if len(run) > 1:
        runs.append(run)
    return runs


def _round(at, r, n=48):
    a = np.linspace(0, TURN, n + 1)
    return np.stack([at[0] + r * np.cos(a), at[1] + r * np.sin(a)], 1)


# Ported from awesome-skills/manim-skill examples/circle_to_wave.py (MIT, Copyright (c) awesome-skills), commit f8479fa475aace157f12a161519e4bb497a35fbf:
# the point on the circle, the pen at the same height, the level line between them and the trace taken from the formula. Changed: several circles and
# their sums, places, words, motion. See THIRD_PARTY.md.
class CircleToWave(Box):
    manifest = {
        "id": "circle_to_wave",
        "title": {"en": "A wave out of circles", "pl": "Fala z okręgów"},
        "says": {"en": "The height of a point that goes round, drawn out in time, is a wave.", "pl": "Wysokość krążącego punktu, rozciągnięta w czasie, to fala."},
        "always": {"en": "each circle turns evenly and sits on the end of the one before", "pl": "każdy okrąg obraca się równo i siedzi na końcu poprzedniego"},
        "regime": "circle: one only; square, saw, triangle: the more circles, the nearer; not for two sources: wave_sum",
        "good_for": ["sine", "circular motion", "Fourier series", "square wave", "overtones", "alternating current", "why sine is a circle",
                     "sinus", "ruch po okręgu", "szereg Fouriera", "fala prostokątna", "prąd zmienny", "składowe harmoniczne", "koło i fala"],
        "shape": ["rotation becomes a wave", "sum of circles", "approximation"],
        "params": {
            "title": TITLE,
            "shape": choice(["circle", "square", "saw", "triangle"], "circle", "Wave", "Kształt fali"),
            "circles": integer(1, 12, 1, "Circles", "Okręgi"),
            "turns": number(0.5, 3, 2.25, "Turns", "Obroty", 0.25),
            "height": number(0.1, 100, 1, "Height", "Wysokość", 0.1),
            "point_name": words("point", "Name of the point", "Nazwa punktu", max=20),
            "x_label": words("time", "Horizontal axis", "Oś pozioma", max=16),
        },
        "facts": {
            "circles_drawn": fact("circles in the picture", "okręgi na obrazie"), "highest": fact("highest point of the whole wave", "najwyższy punkt całej fali"),
            "miss": fact("largest miss from the ideal wave, away from its jumps", "największe odchylenie od idealnej fali, z dala od skoków", unit="%"),
            "overshoot": fact("how far it shoots past at a jump, in % of the jump", "o ile przestrzela przy skoku, w % skoku", unit="%"),
        },
        "main": ["circles", "turns", "shape"], "ghost": [],
        "example": {"shape": "square", "circles": 4, "turns": 2.25, "point_name": "the last tip", "x_label": "time"},
    }

    def remarks(self, p):
        return ["shape circle has one circle only: for more choose square, saw or triangle"] if p.shape == "circle" and p.circles > 1 else []

    @staticmethod
    def parts_of(p):
        """(how many times faster each circle turns, its size with a sign), the ideal wave being 1 high."""
        k = np.arange(1 if p.shape == "circle" else p.circles)
        if p.shape == "square":
            return 2 * k + 1, 4 / np.pi / (2 * k + 1)
        if p.shape == "saw":
            return k + 1, 2 / np.pi * (-1.0) ** k / (k + 1)
        if p.shape == "triangle":
            return 2 * k + 1, 8 / np.pi ** 2 * (-1.0) ** k / (2 * k + 1) ** 2
        return np.array([1]), np.array([1.0])

    @staticmethod
    def ideal(shape, turn):
        """The wave that the circles make for, at a place counted in turns."""
        if shape == "square":
            return np.sign(np.round(np.sin(TURN * turn), 12))
        if shape == "saw":
            return 2 * ((turn + 0.5) % 1) - 1
        if shape == "triangle":
            return 2 / np.pi * np.arcsin(np.sin(TURN * turn))
        return np.sin(TURN * turn)

    def wave(self, p, turn):
        n, a = self.parts_of(p)
        return np.sin(TURN * np.multiply.outer(np.asarray(turn, float), n)) @ a

    def chain(self, p, turn):
        """The middle of the first circle and the end of each, one sitting on the other."""
        n, a = self.parts_of(p)
        steps = np.stack([a * np.cos(TURN * n * turn), a * np.sin(TURN * n * turn)], 1)
        return np.concatenate([np.zeros((1, 2)), np.cumsum(steps, 0)])

    def facts(self, p):
        at = np.linspace(0, 1, 7201)
        got, want = self.wave(p, at), self.ideal(p.shape, at)
        jump = {"square": np.minimum(at % 0.5, 0.5 - at % 0.5), "saw": np.abs(at - 0.5)}.get(p.shape, np.ones_like(at))
        past = 50 * (float(got.max()) - 1)
        return {"circles_drawn": len(self.parts_of(p)[0]), "highest": round(p.height * float(got.max()), 3), "miss": round(100 * float(np.abs(got - want)[jump > 0.05].max()), 1),
                "overshoot": round(past, 1) if p.shape in ("square", "saw") and past > 0 else None}

    def _reach(self, p):
        """How far the circles go to the left, to the right, and up or down, over a whole turn."""
        r = np.abs(self.parts_of(p)[1])
        middles = np.array([self.chain(p, t)[:-1] for t in np.linspace(0, 1, 121)])
        return -(middles[..., 0] - r).min(), (middles[..., 0] + r).max(), np.abs(middles[..., 1]).__add__(r).max()

    def _setup(self, p):
        foot, area = body(p).cut("bottom", 0.5, 0.12)
        sides = same_scale(self, p)
        left, right, up = np.max([self._reach(q) for q in sides], 0)
        self.u = u = min((0.44 if narrow() else 0.4) * (1 if p.shape == "circle" else 1.12) * area.w / (left + right), (area.h / 2 - 0.05) / max(up, 1.15))
        self.o = np.array([area.x0 + left * u + 0.03, area.cy])
        marks = [fmt(p.height), fmt(-p.height)]
        self.x0, self.x1 = area.x0 + (left + right) * u + 0.45, area.x1 - max(text_width(m, 0.3) for m in marks) - 0.3
        self.most = max(q.turns for q in sides)
        self.at = np.linspace(0, p.turns, int(p.turns * 16 * self.parts_of(p)[0].max()) + 160)
        self.path = np.stack([self.px(self.at), self.o[1] + u * self.wave(p, self.at)], 1)
        base = [title(p.title), segments([[(area.x0, area.cy), (self.x1, area.cy)], *([(self.x0, area.cy + s * u), (self.x1, area.cy + s * u)] for s in (1, -1))], FAINT, 2),
                segments([[(self.px(k), area.cy - 0.12), (self.px(k), area.cy + 0.12)] for k in range(1, int(self.most + 1e-9) + 1)], MUTED, 2)]
        base += [label(m, 0.3, MUTED, at=(self.x1 + 0.22, area.cy + s * u), width=area.x1 - self.x1 - 0.2, align="left") for m, s in zip(marks, (1, -1))]
        if p.shape != "circle":
            steps = np.linspace(0, p.turns, int(p.turns * 400) + 1)
            base.append(line(np.stack([self.px(steps), area.cy + u * self.ideal(p.shape, steps)], 1), MUTED, 2.5, 0.75))
        # The name stands under the circles beside a dot like the one that it names; in the middle of them it would run into the arms.
        room = self.x0 - 0.3 - area.x0
        name = label(p.point_name, 0.34, YELLOW, at=(self.o[0] + 0.14, foot.cy), width=room - 0.4)
        if len(name.submobjects):
            wide = name.get_width()
            x = min(max(self.o[0], foot.x0 + wide / 2 + 0.3), max(self.x0 - 0.3 - wide / 2, foot.x0 + wide / 2 + 0.3))
            name.shift(np.array([x + 0.14 - name.get_center()[0], 0, 0]))
            base += [dot((x - wide / 2 - 0.1, foot.cy), 0.09, YELLOW), name]
        base.append(label(p.x_label, 0.32, MUTED, at=(self.x1, foot.cy), width=self.x1 - self.x0, align="right"))
        self.base = base

    def px(self, turn):
        return self.x0 + np.asarray(turn, float) / self.most * (self.x1 - self.x0)

    def _draw(self, p, turn):
        ends = self.o + self.u * self.chain(p, turn)
        r = self.u * np.abs(self.parts_of(p)[1])
        tip, pen = ends[-1], np.array([float(self.px(turn)), ends[-1][1]])
        parts = [ring(m, one, BLUE, 3 if k == 0 else 2, 0.9 if k == 0 else 0.6) for k, (m, one) in enumerate(zip(ends, r)) if one > 0.03]
        parts += [line([tip, pen], YELLOW, 2.5, 0.75), line(ends, INK, 4), dot(ends[0], 0.06, INK)]
        done = self.path[self.at < turn - 1e-9]
        if turn > 0:
            parts.append(line([*done, pen], YELLOW, 5))
        return [*parts, name_part("pen", dot(pen, 0.08, YELLOW)), name_part("point", dot(tip, 0.13, YELLOW))]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.turns)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.3)
        scene.play(live.to(p.turns, 3.6 + 0.6 * p.turns / 3, lambda s: 0.85 * s + 0.15 * smooth(s)))


SAMPLES = 512
START = {"heart": 0.12, "star": 0.07, "square": 0.06, "note": 0.62}      # where on the outline the drawing begins


def _bow(a, b, c, n=12):
    """From a to c, pulled towards b."""
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * np.array(a, float) + 2 * t * (1 - t) * np.array(b, float) + t ** 2 * np.array(c, float)


def _outline_of(p):
    """The corners of the closed line that is to be drawn."""
    if p.shape == "own":
        n = min(len(p.xs), len(p.ys))
        return np.stack([p.xs[:n], p.ys[:n]], 1).astype(float)
    if p.shape == "square":
        return np.array([(1, 1), (-1, 1), (-1, -1), (1, -1)], float)
    if p.shape == "star":
        a = np.pi / 2 + np.arange(10) * np.pi / 5
        return np.stack([np.cos(a), np.sin(a)], 1) * np.where(np.arange(10) % 2, 0.42, 1)[:, None]
    if p.shape == "heart":
        a = np.linspace(0, TURN, 240, endpoint=False)
        return np.stack([16 * np.sin(a) ** 3, 13 * np.cos(a) - 5 * np.cos(2 * a) - 2 * np.cos(3 * a) - np.cos(4 * a)], 1)
    # A quaver: an oval head, leaning, with a stem and a flag.
    a, lean = np.linspace(math.radians(25), math.radians(345), 40), math.radians(22)
    x, y = 1.35 * np.cos(a), 0.92 * np.sin(a)
    head = np.stack([x * math.cos(lean) - y * math.sin(lean), x * math.sin(lean) + y * math.cos(lean)], 1)
    right = head[-1][0] + 0.02
    left = right - 0.3
    flag = [*_bow((right, 3.9), (3.3, 3.2), (2.7, 1.5)), *_bow((2.7, 1.5), (4.3, 3.6), (right, 5.6))]
    return np.array([(left, 5.6), (left, head[0][1]), *head[1:], *flag])


# Ported from hakonstoerholt/math-in-motion fourier_epicycles.py (MIT, Copyright (c) 2026 Håkon Størholt), commit 0649d9a68e3820e73141ac93d6d746e839f81870:
# the transform of the outline, its parts from the largest on, their ends added up. Changed: the outlines, even steps along the line, the still part left out,
# places, words, motion. See THIRD_PARTY.md.
class CircleDrawing(Box):
    manifest = {
        "id": "circle_drawing",
        "title": {"en": "Turning arrows draw a shape", "pl": "Obracające się strzałki rysują kształt"},
        "says": {"en": "Arrows on arrows, each turning steadily, draw any outline with their last tip.", "pl": "Strzałki na strzałkach, z których każda obraca się równo, rysują ostatnim czubkiem dowolny obrys."},
        "always": {"en": "sizes and speeds are worked out from the outline; the largest come first", "pl": "wielkości i prędkości są wyliczone z obrysu; największe idą pierwsze"},
        "regime": "few arrows: rounded, more: sharp corners; not for open lines, nor a wave in time: circle_to_wave",
        "good_for": ["Fourier series", "epicycles", "drawing with circles", "Fourier transform of a shape", "simple parts make anything",
                     "szereg Fouriera", "epicykle", "rysowanie okręgami", "transformata Fouriera", "z prostych ruchów złożony kształt"],
        "shape": ["sum of rotations", "approximation gets better", "outline"],
        "params": {
            "title": TITLE,
            "shape": choice(["heart", "star", "square", "note", "own"], "heart", "Outline", "Obrys"),
            "xs": items([0, 4, 1], "Own outline: x", "Własny obrys: x", 3, 40, item="number"),
            "ys": items([4, -3, -1], "Own outline: y", "Własny obrys: y", 3, 40, item="number"),
            "arrows": integer(1, 60, 12, "Arrows", "Strzałki"),
            "show_circles": switch(True, "Circles", "Okręgi"),
            "arrows_name": words("arrows", "Name of the arrows", "Nazwa strzałek", max=24),
        },
        "facts": {
            "miss": fact("largest miss from the outline, in % of its size", "największe odchylenie od obrysu, w % jego wielkości", unit="%"),
            "first_turns": fact("turns of the largest arrow while the shape is drawn once, minus: clockwise", "obroty największej strzałki przy jednym narysowaniu, minus: zgodnie z zegarem"),
            "first_size": fact("length of the largest arrow, in % of the size of the shape", "długość największej strzałki, w % wielkości kształtu", unit="%"),
            "fastest_turns": fact("turns of the fastest arrow", "obroty najszybszej strzałki"),
        },
        "main": ["arrows", "shape"], "ghost": [],
        "example": {"shape": "star", "arrows": 20, "arrows_name": "turning arrows"},
    }

    def remarks(self, p):
        if p.shape != "own":
            return []
        out = [] if len(p.xs) == len(p.ys) else [f"xs has {len(p.xs)} numbers and ys {len(p.ys)}: only the first {min(len(p.xs), len(p.ys))} points are drawn, give both the same number"]
        flat = np.ptp(_outline_of(p), axis=0).max() < 1e-9
        return out + (["all points of the own outline are the same: there is nothing to draw"] if flat else [])

    def _work(self, p):
        """The outline as numbers with a direction, one across and round 0, and the arrows that make it."""
        corners = _outline_of(p)
        closed = np.concatenate([corners, corners[:1]])
        way = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(closed, axis=0).T))])
        steps = (np.arange(SAMPLES) / SAMPLES + START.get(p.shape, 0)) % 1 * way[-1]        # not at a corner, where the arrows would lie on each other
        z = np.interp(steps, way, closed[:, 0]) + 1j * np.interp(steps, way, closed[:, 1])
        self.z = (z - z.mean()) / max(np.ptp(z.real), np.ptp(z.imag), 1e-9)
        sizes, speeds = np.fft.fft(self.z) / SAMPLES, np.fft.fftfreq(SAMPLES, 1 / SAMPLES).round().astype(int)
        order = [k for k in np.argsort(-np.round(np.abs(sizes), 12), kind="stable") if speeds[k]][:p.arrows]
        self.sizes, self.speeds = sizes[order], speeds[order]
        self.drawn = self.tips(np.arange(SAMPLES + 1) / SAMPLES)[:, -1]

    def tips(self, share):
        """The tips of all arrows, one row for each share of the drawing that is done."""
        return np.cumsum(self.sizes * np.exp(1j * TURN * np.multiply.outer(np.atleast_1d(share), self.speeds)), axis=1)

    def facts(self, p):
        self._work(p)
        return {"miss": round(100 * float(np.abs(self.drawn[:-1] - self.z).max()), 1), "first_turns": int(self.speeds[0]), "first_size": round(100 * float(abs(self.sizes[0])), 1),
                "fastest_turns": int(self.speeds[np.argmax(np.abs(self.speeds))])}

    def _setup(self, p):
        self._work(p)
        foot, area = body(p).cut("bottom", 0.5, 0.12)
        # Everything stays in the picture: the shape and every circle on its way.
        many = np.concatenate([np.zeros((96, 1)), self.tips(np.arange(96) / 96)], 1)
        r = np.abs(self.sizes)
        every = [self.z, *(many[:, :-1] + way * r for way in (1, -1, 1j, -1j))]
        x, y = (np.concatenate([np.ravel(e) for e in part]) for part in ([e.real for e in every], [e.imag for e in every]))
        area = area.inset(0.08)
        self.u = min(area.w / max(np.ptp(x), 1e-9), area.h / max(np.ptp(y), 1e-9), 40)
        self.o = np.array([area.cx - self.u * (x.min() + x.max()) / 2, area.cy - self.u * (y.min() + y.max()) / 2])
        self.path = self.place(self.drawn)
        pale = self.place(np.append(self.z, self.z[0]))
        self.base = [title(p.title), line(pale, MUTED, 9, 0.45), reading(p.arrows_name, fmt(p.arrows), 0.34, INK, at=(foot.cx, foot.cy), width=foot.w)]

    def place(self, z):
        return np.stack([self.o[0] + self.u * np.real(z), self.o[1] + self.u * np.imag(z)], -1)

    def _draw(self, p, share):
        ends = self.place(np.concatenate([[0], self.tips(share)[0]]))
        r = self.u * np.abs(self.sizes)
        parts = []
        if p.show_circles:
            big = [k for k in range(len(r)) if r[k] > 0.05]
            parts += [ring(ends[k], r[k], BLUE, 2.5, 0.65) for k in big[:8]]
            parts.append(segments([_round(ends[k], r[k], 20) for k in big[8:]], BLUE, 1.5, 0.5))
        done = self.path[:int(share * SAMPLES + 1e-9) + 1]
        if share > 0:
            parts.append(line([*done, ends[-1]], YELLOW, 6))
        heads = []
        for a, b, one in zip(ends, ends[1:], r):
            if one > 0.12:
                d = (b - a) / one
                size = min(0.24, 0.5 * one)
                side = np.array([-d[1], d[0]]) * size * 0.45
                heads.append([b, b - d * size + side, b - d * size - side])
        parts += [line(ends, INK, 3.5), polygons(heads, INK), dot(ends[0], 0.06, INK), name_part("pen", dot(ends[-1], 0.1, YELLOW))]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(0.3)
        scene.play(live.to(1, 5.0, linear))


class ComplexTurn(Box):
    manifest = {
        "id": "complex_turn",
        "title": {"en": "Multiplying turns and stretches", "pl": "Mnożenie obraca i rozciąga"},
        "says": {"en": "A number with a direction is multiplied again and again: it turns and grows by equal shares.", "pl": "Liczba z kierunkiem, mnożona raz za razem, obraca się i rośnie o tę samą część."},
        "always": {"en": "each step turns by the same angle and stretches by the same factor", "pl": "każdy krok obraca o ten sam kąt i rozciąga tyle samo razy"},
        "regime": "stretch 1 circles, under 1 winds in, over 1 out; turn 90, stretch 1 is i, 180 is -1; not for the whole plane: matrix_transform",
        "good_for": ["complex numbers", "imaginary unit", "i squared is -1", "Euler's formula", "rotation by multiplying", "logarithmic spiral", "phase",
                     "liczby zespolone", "jednostka urojona", "i do kwadratu", "wzór Eulera", "minus razy minus", "spirala"],
        "shape": ["rotation", "repeated multiplication", "spiral"],
        "params": {
            "title": TITLE,
            "stretch": number(0.5, 1.5, 1, "Stretch at each step", "Rozciągnięcie w każdym kroku", 0.01),
            "turn": number(-180, 180, 90, "Turn at each step, degrees", "Obrót w każdym kroku, stopnie", 1),
            "steps": integer(1, 24, 2, "Steps", "Kroki"),
            "start_length": number(0.5, 3, 1, "Length at the start", "Długość na początku", 0.1),
            "start_name": words("1", "Name of the start", "Nazwa początku", max=16),
            "end_name": words("result", "Name of the end", "Nazwa wyniku", max=16),
        },
        "facts": {
            "length": fact("length at the end", "długość na końcu"), "angle": fact("direction at the end", "kierunek na końcu", unit="°"),
            "across": fact("real part at the end", "część rzeczywista na końcu"), "up": fact("imaginary part at the end", "część urojona na końcu"),
            "turned": fact("turns made in all", "wykonane obroty, łącznie"), "course": fact("what the tips do", "co robią czubki"),
        },
        "main": ["turn", "stretch", "steps"], "ghost": [],
        "example": {"turn": 30, "stretch": 1.1, "steps": 10, "start_name": "start", "end_name": "after 10 steps"},
    }

    @staticmethod
    def at(p, step):
        """The number after so many steps; between two of them it turns and stretches evenly."""
        step = np.asarray(step, float)
        return p.start_length * p.stretch ** step * np.exp(1j * math.radians(p.turn) * step)

    def facts(self, p):
        z = complex(self.at(p, p.steps))
        clean_ = lambda v: round(v, 4) + 0.0        # noqa: E731
        angle = clean_(math.degrees(math.atan2(round(z.imag, 9), round(z.real, 9))))
        course = "winds in" if p.stretch < 1 else "winds out" if p.stretch > 1 else "circles"
        if not p.turn:
            course = {"winds in": "only shrinks", "winds out": "only grows", "circles": "stands still"}[course]
        return {"length": round(abs(z), 4), "angle": round(angle, 1) + 0.0, "across": clean_(z.real), "up": clean_(z.imag), "turned": round(abs(p.turn) * p.steps / 360, 2), "course": course}

    def remarks(self, p):
        ends = sorted([p.start_length, float(abs(self.at(p, p.steps)))])
        return [f"the longest arrow is {ends[1] / ends[0]:.0f} times the shortest, so the short ones cannot be seen: fewer steps or a stretch nearer to 1"] if ends[1] > 60 * ends[0] else []

    def _setup(self, p):
        self.area = area = body(p)
        self.fine = np.linspace(0, p.steps, min(max(int(p.steps * max(abs(p.turn) / 5, 4)), 60), 700) + 1)
        reach = np.concatenate([[0], *(self.at(q, np.linspace(0, q.steps, 721)) for q in same_scale(self, p))])
        longest = np.abs(reach).max()
        # What lies on one line still gets a field of its own height.
        lo = np.array([min(reach.real.min(), -0.12 * longest), min(reach.imag.min(), -0.2 * longest)])
        hi = np.array([max(reach.real.max(), 0.12 * longest), max(reach.imag.max(), 0.2 * longest)])
        inner = area.inset(1.25, 0.6)
        self.u = min(inner.w / (hi[0] - lo[0]), inner.h / (hi[1] - lo[1]))
        self.o = np.array(inner.center) - self.u * (lo + hi) / 2
        o, r = self.o, self.u * p.start_length
        paths = [got for a, b in (((area.x0, o[1]), (area.x1, o[1])), ((o[0], area.y0), (o[0], area.y1))) if (got := clip_segment(a, b, area))]
        self.base = [title(p.title), segments(paths, MUTED, 2, 0.8), segments(_inside_runs(_round(o, r, 90), area), FAINT, 2.5)]
        self.taken = []
        self.start = self._named(p.start_name, 0, BLUE, p)
        self.end = self._named(p.end_name, p.steps, YELLOW, p)
        self.notes = self._notes(p)
        self.base += self._numbers(longest, np.concatenate([self.place(self.at(p, self.fine)), self.place(self.at(p, np.arange(p.steps + 1)))]))

    def place(self, z):
        z = np.asarray(z)
        return np.stack([self.o[0] + self.u * z.real, self.o[1] + self.u * z.imag], -1)

    def _free(self, x0, y0, x1, y1, gap=0.06):
        a = self.area
        return a.x0 <= x0 and x1 <= a.x1 and a.y0 <= y0 and y1 <= a.y1 and not any(x0 < c + gap and x1 > a_ - gap and y0 < d + gap and y1 > b - gap for a_, b, c, d in self.taken)

    def _named(self, text, step, color, p):
        """A name at the tip of an arrow, on the side where the least is drawn."""
        if abs(self.at(p, step)) * self.u < 0.3:       # too small to be seen: remarks() says so
            return []
        word = label(text, 0.36, color, width=3.0, weight="SemiBold")
        if not len(word.submobjects):
            return []
        tip, way = self.place(self.at(p, step)), np.angle(self.at(p, step))
        w, h = word.get_width() / 2, word.get_height() / 2
        drawn = np.concatenate([self.place(self.at(p, self.fine)), *(np.linspace(self.o, self.place(self.at(p, k)), 30) for k in (0, p.steps))])
        best, chosen = None, None
        for turn in np.linspace(0, TURN, 24, endpoint=False):
            for off in (0.2, 0.4, 0.7):
                d = np.array([math.cos(way + turn), math.sin(way + turn)])
                at = tip + d * np.array([w + off, h + off])
                if not self._free(at[0] - w, at[1] - h, at[0] + w, at[1] + h):
                    continue
                cost = off * 3 + 0.4 * (1 - math.cos(turn)) + 0.5 * (np.abs(drawn - at) < (w + 0.08, h + 0.08)).all(1).sum()
                if best is None or cost < best:
                    best, chosen = cost, at
        if chosen is None:
            return []
        word.shift(np.array([*(chosen - word.get_center()[:2]), 0]))
        self.taken.append((chosen[0] - w, chosen[1] - h, chosen[0] + w, chosen[1] + h))
        return plate(word)

    def _notes(self, p):
        """By how much the first steps turn and stretch, written outside their arcs, as long as there is room: [(step, parts)]."""
        out, way = [], self.place(self.at(p, self.fine))
        text = " · ".join([f"{fmt(p.turn)}°"] * bool(p.turn) + [f"×{fmt(p.stretch)}"] * (p.stretch != 1))
        for k in range(min(p.steps, 3 if p.turn else 1) if text else 0):
            a, m, b = self.place(self.at(p, [k, k + 0.5, k + 1]))
            if np.hypot(*(b - a)) < 0.75 and abs(p.turn) < 170:
                break
            word = label(text, 0.32, GREEN)
            w, h = word.get_width() / 2, word.get_height() / 2
            d = (m - self.o) / max(np.hypot(*(m - self.o)), 1e-9)
            if not p.turn:
                d = np.array([0, 1])
            spots = [m + d * np.array([w + off, h + off]) for off in (0.18, 0.3, 0.45, 0.6)]
            at = next((c for c in spots if self._free(c[0] - w, c[1] - h, c[0] + w, c[1] + h, 0.12) and self._off(way, c, w, h)), None)
            if at is None:
                break
            self.taken.append((at[0] - w, at[1] - h, at[0] + w, at[1] + h))
            word.shift(np.array([*at, 0]))
            out.append((k, plate(word)))
        return out

    @staticmethod
    def _off(way, at, w, h):
        return not (np.abs(way - at) < (w + 0.06, h + 0.06)).all(1).any()

    def _numbers(self, longest, way):
        """Round numbers on both axes, where nothing else stands."""
        marks = [v for v in nice_ticks(-longest * 1.05, longest * 1.05, 5) if abs(v) > 1e-9]
        words_, out, ticks = tick_words(marks), [], []
        for v, text in zip(marks, words_):
            for across in (True, False):
                x, y = self.o + self.u * np.array([v, 0] if across else [0, v])
                word = label(text, 0.28, MUTED) if across else formula(("-" if v < 0 else "") + ("" if abs(v) == 1 else text.strip("−").replace(",", "{,}").replace(THIN, r"\,")) + "i", 0.4, MUTED)
                w, h = word.get_width() / 2, word.get_height() / 2
                spots = [(x, y - 0.14 - h), (x, y + 0.14 + h)] if across else [(x + side * (0.16 + w), y + up * (0.12 + h)) for up in (0, -1, 1) for side in (-1, 1)]
                at = next((np.array(c) for c in spots if self._free(c[0] - w, c[1] - h, c[0] + w, c[1] + h) and self._off(way, np.array(c), w, h)), None)
                if at is None:
                    continue
                ticks.append([(x, y - 0.07), (x, y + 0.07)] if across else [(x - 0.07, y), (x + 0.07, y)])
                word.shift(np.array([*(at - word.get_center()[:2]), 0]))
                out.append(word)
        return [segments(ticks, MUTED, 2), *out]

    def _draw(self, p, step):
        z, o = self.at(p, step), self.o
        parts = [line(self.place(self.at(p, [*self.fine[self.fine < step - 1e-9], step])), GREEN, 4)] if step > 0 else []
        old = [k for k in range(1, int(math.ceil(step - 1e-9))) if k <= step - 1e-9]
        parts += [arrow(o, self.place(self.at(p, k)), MUTED, 2.5, tip=0.16, opacity=0.75) for k in old]
        for k, note in self.notes:
            if step >= k + 1 - 1e-9:
                parts += note
        two = [arrow(o, self.place(self.at(p, 0)), BLUE, 7, tip=0.28)]
        if step > 0:        # the shorter one on top, for when both point the same way
            two.insert(0 if abs(z) > p.start_length else 1, name_part("arrow", arrow(o, self.place(z), YELLOW, 7, tip=0.28)))
        parts += [*two, *self.start, dot(o, 0.07, INK)]
        return parts + (self.end if step >= p.steps - 1e-9 else [])

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.steps)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        if p.steps <= 4:        # few steps are made one by one
            for k in range(p.steps):
                scene.play(live.to(k + 1, 3.6 / p.steps))
        else:
            scene.play(live.to(p.steps, 4.2, lambda s: 0.7 * s + 0.3 * smooth(s)))
        scene.wait(0.5)


SPAN = 4.0        # seconds of the signal that are wound up
SWEEP = (0.75, 9.0)      # from where the lift of the signal, which is a rhythm of 0, has no say of its own


class SignalWinding(Box):
    manifest = {
        "id": "signal_winding",
        "title": {"en": "Winding a signal round", "pl": "Nawijanie sygnału na okrąg"},
        "says": {"en": "Winding a mixed signal round a circle finds the rhythms hidden in it: there the middle of the coil jumps aside.",
                 "pl": "Nawijanie zmieszanego sygnału na okrąg odnajduje ukryte w nim rytmy, bo przy nich środek zwoju ucieka w bok."},
        "always": {"en": "steady rhythms, measured over whole seconds; the dot is the true middle of the coil", "pl": "stałe rytmy mierzone przez pełne sekundy; kropka to prawdziwy środek zwoju"},
        "regime": "peaks where winding = a rhythm; the small bumps are no rhythms: the signal is short; not for how rhythms add up: wave_sum",
        "good_for": ["Fourier transform", "frequency spectrum", "finding a pitch", "sound analysis", "hidden rhythm", "equalizer",
                     "transformata Fouriera", "widmo", "analiza dźwięku", "ukryty rytm", "częstotliwość"],
        "shape": ["finding hidden frequencies", "winding", "peaks"],
        "params": {
            "title": TITLE,
            "first": integer(1, 8, 3, "First rhythm, per second", "Pierwszy rytm, na sekundę"),
            "second": integer(1, 8, 5, "Second rhythm, per second", "Drugi rytm, na sekundę"),
            "second_height": number(0, 1, 0.7, "Height of the second", "Wysokość drugiego", 0.05),
            "winding": number(0.75, 9, 3, "Turns per second of winding", "Obroty nawijania na sekundę", 0.05),
            "signal_name": words("signal", "Name of the signal", "Nazwa sygnału", max=24),
            "found_name": words("strength", "Name of what is found", "Nazwa tego, co wychodzi", max=20),
            "x_label": words("turns per second", "Name of the winding speed", "Nazwa prędkości nawijania", max=18),
        },
        "facts": {
            "distance": fact("how far the middle of the coil lies from the centre, the largest coil being 1", "jak daleko środek zwoju leży od środka okręgu, gdy największy zwój to 1"),
            "found": fact("rhythms where a peak stands", "rytmy, przy których stoi szczyt"), "on_rhythm": fact("the winding stands on one of them", "nawijanie trafia w jeden z nich"),
        },
        "main": ["winding", "second", "second_height"], "ghost": [],
        "example": {"first": 2, "second": 5, "second_height": 0.8, "winding": 5, "signal_name": "two tones at once", "found_name": "how much of it", "x_label": "tone, per second"},
    }

    @staticmethod
    def signal(p, t):
        """The signal lifted so that it is never below 0, at most 1."""
        g = (np.cos(TURN * p.first * t) + p.second_height * np.cos(TURN * p.second * t)) / (1 + p.second_height)
        return (1 + g) / 2

    def middle(self, p, speed):
        """The middle of the coil, a number with a direction, for each speed of winding."""
        t = (np.arange(1600) + 0.5) / 1600 * SPAN
        return np.exp(-1j * TURN * np.multiply.outer(np.asarray(speed, float), t)) @ self.signal(p, t) / len(t)

    def rhythms(self, p):
        """The whole numbers at which a peak stands that nobody takes for one of the small waves beside it."""
        whole = np.abs(self.middle(p, np.arange(1, 9)))
        return [k + 1 for k in range(8) if whole[k] > 0.3 * whole.max()]

    def facts(self, p):
        found = self.rhythms(p)
        return {"distance": round(float(abs(self.middle(p, p.winding))), 3) + 0.0, "found": ", ".join(map(str, found)), "on_rhythm": any(abs(p.winding - k) < 0.051 for k in found)}

    def remarks(self, p):
        if p.first != p.second and p.second not in self.rhythms(p):
            return ["the second rhythm is so weak that its peak is lost among the small waves: second_height from 0.35 on" if p.second_height else "second_height 0: there is only one rhythm"]
        return []

    def _setup(self, p):
        area = body(p)
        top, low = area.cut("top", 1.95 if narrow() else 1.75, 0.2)
        head, strip = top.cut("top", 0.42, 0.05)
        self.strip = strip
        side = min(low.h, 0.47 * low.w)
        coil, right = low.cut("left", side, 0.35)
        if not narrow():        # the coil stands in the middle of its part, the curve takes the rest
            coil, right = low.cut("left", side + 0.8, 0.3)
        self.o, self.r = np.array(coil.center), side / 2 - 0.05
        self.speeds = np.linspace(*SWEEP, 681)
        self.found = np.abs(self.middle(p, self.speeds))
        self.peaks = [(k, abs(complex(self.middle(p, k)))) for k in self.rhythms(p)]
        highest = max(np.abs(self.middle(q, np.arange(1, 9))).max() for q in same_scale(self, p))
        self.plot = Plot(right, (0, 9), (0, 1.22 * highest), p.x_label, p.found_name, y_ticks=False)
        t = np.linspace(0, SPAN, 641)
        up = strip.y0 + 0.06 + (strip.h - 0.1) * self.signal(p, t)
        self.base = [title(p.title), label(p.signal_name, 0.34, BLUE, at=(head.x0, head.cy), width=head.w, align="left"),
                     line([(strip.x0, strip.y0), (strip.x1, strip.y0)], FAINT, 2.5), line(np.stack([strip.x0 + strip.w * t / SPAN, up], 1), BLUE, 4),
                     ring(self.o, self.r, FAINT, 2), self.plot.mob]

    def _draw(self, p, speed, known=None):
        """`known`: how far the curve has been found, when the winding has gone back."""
        known = speed if known is None else known
        o, r, strip = self.o, self.r, self.strip
        cuts_ = [strip.x0 + strip.w * k / speed / SPAN for k in range(1, int(SPAN * speed + 1e-6) + 1)]
        parts = [segments([[(x, strip.y0), (x, strip.y1)] for x in cuts_], MUTED, 2, 0.6)]
        t = np.linspace(0, SPAN, int(max(SPAN * speed * 32, SPAN * max(p.first, p.second) * 30)) + 1)
        a = -TURN * speed * t
        out = r * self.signal(p, t)
        parts.append(line(np.stack([o[0] + out * np.cos(a), o[1] + out * np.sin(a)], 1), BLUE, 2.5, 0.85))
        z = complex(self.middle(p, speed))
        dot_at = o + r * np.array([z.real, z.imag])
        parts += [line([o, dot_at], ORANGE, 6), dot(o, 0.06, INK), name_part("middle of the coil", dot(dot_at, 0.14, ORANGE))]
        plot, upto = self.plot, self.speeds < known - 1e-9
        xs, ys = np.append(self.speeds[upto], known), np.append(self.found[upto], abs(complex(self.middle(p, known))))
        parts.append(plot.curve(xs, ys, ORANGE, 4.5).set_joint_type("no_joint"))       # it comes down to 0 in points
        here = plot.at(speed, abs(z))
        parts += [dashed((here[0], plot.area.y0), here, ORANGE, 2.5, opacity=0.9), dot(here, 0.12, ORANGE)]
        for k, high in self.peaks:
            if known >= k + 0.12:
                x, y = plot.at(k, high)
                parts.append(label(str(k), 0.4, INK, at=(x, y + 0.34), weight="SemiBold"))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.winding, SWEEP[1])]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), SWEEP[0])
        scene.add(*self.base, live)
        scene.wait(0.2)
        scene.play(live.to(SWEEP[1], 4.3, linear))
        if p.winding < SWEEP[1]:
            live.draw_at = lambda s: self._draw(p, s, SWEEP[1])
            scene.play(live.to(p.winding, 1.1))
