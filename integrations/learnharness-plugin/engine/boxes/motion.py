"""Boxes about things that move: swings, orbits, flows, particles, transformed space."""

import math

import numpy as np

from box import *
from boxes.common import CurveNames, frame_of, ghost_curve, other_side, same_scale, settled_from, two_words


def oscillation(t, zeta, freq, height=1.0):
    """Position of a damped oscillator released at rest from `height`. Exact in all three regimes."""
    w = 2 * np.pi * freq
    if zeta < 1 - 1e-4:
        d = w * np.sqrt(1 - zeta ** 2)
        return height * np.exp(-zeta * w * t) * (np.cos(d * t) + zeta * w / d * np.sin(d * t))
    if zeta <= 1 + 1e-4:
        return height * np.exp(-w * t) * (1 + w * t)
    r = w * np.sqrt(zeta ** 2 - 1)
    slow, fast = -zeta * w + r, -zeta * w - r
    return height * (slow * np.exp(fast * t) - fast * np.exp(slow * t)) / (slow - fast)


class Oscillator(Box):
    manifest = {
        "id": "oscillator",
        "title": {"en": "Mass on a spring, with friction", "pl": "Ciężarek na sprężynie, z tarciem"},
        "says": {"en": "A push away from balance swings back; friction decides whether it rings, settles or creeps.",
                 "pl": "Wychylenie z równowagi wraca; tarcie decyduje, czy układ drga, uspokaja się czy pełznie."},
        "always": {"en": "let go once at its furthest point; a pull back that grows with distance, friction",
                   "pl": "raz puszczone z największego wychylenia; siła powrotna rosnąca z odległością i tarcie"},
        "regime": "damping 0 never stops, from 1 creeps back; settles after about 0.5 / (damping x frequency); not for swings that something keeps driving",
        "good_for": ["oscillation", "damping", "spring", "overshoot", "settling down after a shock", "suspension",
                     "drgania", "sprężyna", "tłumienie", "tarcie", "powrót do równowagi", "amortyzator"],
        "shape": ["oscillation", "return to balance", "decay"],
        "params": {
            "title": TITLE,
            "damping": number(0, 2, 0.12, "Friction (1 = no overshoot)", "Tarcie (1 = bez przekroczenia)", 0.01),
            "frequency": number(0.1, 1.5, 0.5, "How often", "Jak często się waha", 0.05),
            "height": number(-1, 1, 1, "First push, below 0 = down", "Pierwsze wychylenie, poniżej 0 = w dół", 0.05),
            "x_label": words("time", "Horizontal axis", "Oś pozioma", max=32),
            "y_label": words("distance from balance", "Vertical axis", "Oś pionowa", max=32),
        },
        "facts": {
            "overshoot": fact("how far it swings past the middle", "jak daleko przelatuje za środek", unit="% of the push"),
            "settles_at": fact("time from which it is calm, within the 10 shown", "od kiedy jest spokój, w pokazanych 10"), "keeps_swinging": fact("it goes on swinging just as far", "waha się dalej tak samo mocno"),
            "last_swing": fact("size of the swings at the end, against the push", "wielkość wahnięć na końcu względem wychylenia", unit="%"),
            "swings": fact("full swings before it settles or the picture ends", "pełne wahnięcia, nim się uspokoi lub skończy obraz"),
        },
        "main": ["damping", "frequency"], "ghost": ["damping", "frequency", "height"],
        "example": {"damping": 0.2, "frequency": 0.6, "height": -1, "y_label": "mood after bad news", "x_label": "days"},
    }
    SECONDS = 10.0

    def facts(self, p):
        t = np.linspace(0, self.SECONDS, 4001)
        y = oscillation(t, p.damping, p.frequency)
        later = np.linspace(0, 4 * self.SECONDS, 16001)
        settles = settled_from(later, oscillation(later, p.damping, p.frequency), 0.05, self.SECONDS)
        # What is left of a swing when the picture ends: friction too small to be seen there is none to the eye.
        left = math.exp(-2 * math.pi * p.damping * p.frequency * self.SECONDS) if p.damping < 1 else 0.0
        turns = p.frequency * math.sqrt(1 - p.damping ** 2) * (self.SECONDS if settles is None else settles) if p.damping < 1 else 0
        return {"overshoot": round(100 * max(-float(y.min()), 0), 1), "settles_at": None if settles is None else round(settles, 1),
                "last_swing": round(100 * left, 1), "keeps_swinging": left > 0.93, "swings": round(turns, 1)}

    def _setup(self, p):
        left, right = body(p).cut("left", 1.75 if narrow() else 3.2, 0.1 if narrow() else 0.2)
        self.plot = Plot(right, (0, self.SECONDS), (-1.15, 1.15), p.x_label, p.y_label)
        self.t = np.linspace(0, self.SECONDS, 601)
        self.y = oscillation(self.t, p.damping, p.frequency, p.height)
        self.x, self.top = left.cx, self.plot.area.y1 + 0.1
        w = 2 * np.pi * p.frequency
        self.base = [title(p.title), self.plot.mob,
                     line([(self.x - 0.85, self.top), (self.x + 0.85, self.top)], MUTED, 6),
                     dashed((self.x - 0.9, self.plot.py(0)), (self.x + 0.9, self.plot.py(0)), FAINT)]
        q = other_side(self)
        other = (self.t, oscillation(self.t, q.damping, q.frequency, q.height)) if q else None
        self.names = CurveNames(self, self.plot, (self.t, self.y), other, BLUE)
        if q:
            self.base += [ghost_curve(self.plot, *other), *self.names.still]
        elif 0 < p.damping < 0.95:
            edge = p.height * np.exp(-p.damping * w * self.t) / np.sqrt(1 - p.damping ** 2)
            self.base += [self.plot.curve(self.t, edge, FAINT, 2.5), self.plot.curve(self.t, -edge, FAINT, 2.5)]

    def _draw(self, p, t):
        n = max(2, int(t / self.SECONDS * 600) + 1)
        y = float(np.interp(t, self.t, self.y))
        px, py = self.plot.at(t, y)
        r = 0.34
        turns, hook = 9, 0.12
        s = np.linspace(0, 1, turns * 2 + 1)[1:-1]
        bottom = py + r
        length = self.top - bottom
        coil = [(self.x, self.top), (self.x, self.top - hook)]
        coil += [(self.x + (0.26 if k % 2 else -0.26), self.top - hook - (length - 2 * hook) * v) for k, v in enumerate(s)]
        coil += [(self.x, bottom + hook), (self.x, bottom)]
        return [line(coil, INK, 3), dashed((self.x + r, py), (px, py), MUTED, 2, opacity=0.7),
                card(Area(self.x - r, py - r, self.x + r, py + r), BLUE, BLUE, 0.9, radius=0.08),
                self.plot.curve(self.t[:n], self.y[:n], BLUE), *self.names.own(t), dot((px, py), 0.1, YELLOW)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.SECONDS)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda t: self._draw(p, t), 0).to(self.SECONDS, 4.6, linear))


class Pendulum(Box):
    manifest = {
        "id": "pendulum",
        "title": {"en": "Pendulum", "pl": "Wahadło"},
        "says": {"en": "Energy moves between height and speed; the period depends on length, not on mass.",
                 "pl": "Energia przepływa między wysokością a prędkością; okres zależy od długości, nie od masy."},
        "always": {"en": "a weight on a rod, let go at rest; only friction takes energy",
                   "pl": "jeden ciężar na pręcie, puszczony bez pchnięcia; energia przechodzi między wysokością a prędkością, tarcie ją zabiera"},
        "regime": "damping 0 never stops; period 2.0 s x sqrt(length), twice as long near 160 degrees",
        "good_for": ["pendulum", "energy conservation", "potential and kinetic energy", "swinging between extremes", "clock", "swing",
                     "wahadło", "huśtawka", "zachowanie energii", "energia kinetyczna", "energia potencjalna", "zegar"],
        "shape": ["swing", "exchange", "period"],
        "params": {
            "title": TITLE,
            "angle": number(5, 170, 50, "Angle at the start", "Kąt startu, stopnie", 1),
            "length": number(0.1, 100, 1.5, "Length, m", "Długość, m", 0.1, wide=True),
            "gravity": number(1, 25, 9.81, "Gravity, m/s²", "Grawitacja, m/s²", 0.1),
            "damping": number(0, 1, 0, "Friction", "Tarcie", 0.02),
            "height_name": words("height", "Name of the height energy", "Nazwa energii wysokości", max=30),
            "speed_name": words("speed", "Name of the speed energy", "Nazwa energii prędkości", max=30),
            "period_name": words("period", "Word for period", "Słowo: okres", max=24),
        },
        "facts": {
            "period": fact("one full swing without friction", "jedno pełne wahnięcie bez tarcia", unit="s"),
            "top_speed": fact("greatest speed in the 7 s shown", "największa prędkość w pokazanych 7 s", unit="m/s"), "energy_left": fact("energy left after 7 s", "energia po 7 s", unit="%"),
        },
        "main": ["angle", "length", "damping"], "ghost": [],
        "example": {"angle": 70, "length": 2, "height_name": "potential energy", "speed_name": "kinetic energy"},
    }

    SECONDS, STEPS = 7.0, 1400

    def _motion(self, p):
        """Angle and turning speed at every step, by Runge-Kutta: exact enough for every angle, not only small ones."""
        w2 = p.gravity / p.length

        def rate(s):
            return np.array([s[1], -w2 * np.sin(s[0]) - p.damping * s[1]])

        h, s = self.SECONDS / self.STEPS, np.array([np.radians(p.angle), 0.0])
        states = [s]
        for _ in range(self.STEPS):
            k1 = rate(s)
            k2 = rate(s + h / 2 * k1)
            k3 = rate(s + h / 2 * k2)
            k4 = rate(s + h * k3)
            s = s + h / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
            states.append(s)
        return w2, np.array(states)

    def _period(self, p):
        """The exact period of the undamped swing: arithmetic-geometric mean."""
        a, g = 1.0, np.cos(np.radians(p.angle) / 2)
        for _ in range(30):
            a, g = (a + g) / 2, np.sqrt(a * g)
        return float(2 * np.pi / np.sqrt(p.gravity / p.length) / a)

    def facts(self, p):
        w2, states = self._motion(p)
        total = w2 * (1 - np.cos(np.radians(p.angle)))
        left = w2 * (1 - np.cos(states[-1, 0])) + states[-1, 1] ** 2 / 2
        return {"period": round(self._period(p), 2), "top_speed": round(float(np.abs(states[:, 1]).max()) * p.length, 2),
                "energy_left": round(100 * float(left / total), 1)}

    def _setup(self, p):
        self.seconds = self.SECONDS
        self.w2, self.states = self._motion(p)
        self.period = self._period(p)
        area = body(p)
        self.left, right = area.split(0.6, 0.15) if narrow() else area.cut("left", 7.6, 0.4)
        self.reach = (self.left.h / 2 - 0.45) * (0.55 + 0.45 * min(p.length / 4, 1) ** 0.5)
        if p.angle < 90:            # it hangs from the top: longer rods have room
            self.reach *= 1.9 if narrow() else 1.0
            self.reach = min(self.reach, self.left.h - 0.7)
            self.pivot = (self.left.cx, min(self.left.y1 - 0.2, self.left.cy + self.reach * 0.55))
        else:
            self.pivot = self.left.center
        self.right = right
        foot, bars = right.cut("bottom", 0.5, 0.05 if narrow() else 0.4)
        self.slots = bars.rows(2) if narrow() else bars.columns(2, 0.3)
        self.arc = bend = np.linspace(-np.radians(p.angle), np.radians(p.angle), 81)
        self.base = [title(p.title),
                     line([self._place(v) for v in bend], FAINT, 2.5),
                     dashed(self.pivot, self._place(0), FAINT),
                     reading(p.period_name, f"{fmt(self.period)} s", 0.34, MUTED, at=foot.center, width=foot.w)]

    def _place(self, angle):
        return (self.pivot[0] + self.reach * np.sin(angle), self.pivot[1] - self.reach * np.cos(angle))

    def _draw(self, p, t):
        i = min(int(round(t / self.seconds * self.STEPS)), self.STEPS)
        angle, speed = self.states[i]
        total = max(self.w2 * (1 - np.cos(np.radians(p.angle))), 1e-9)
        high, fast = self.w2 * (1 - np.cos(angle)) / total, speed ** 2 / 2 / total
        bob = self._place(angle)
        trail = [self._place(a) for a in self.states[max(0, i - 60):i + 1:4, 0]]
        parts = [line(trail, YELLOW, 4, 0.45) if len(trail) > 1 else None,
                 line([self.pivot, bob], INK, 3.5), dot(self.pivot, 0.09, MUTED), dot(bob, 0.3, BLUE)]
        for slot, share, name, color in zip(self.slots, (high, fast), (p.height_name, p.speed_name), (BLUE, YELLOW)):
            share = min(share, 1)
            if narrow():
                words_, track = slot.cut("left", slot.w * 0.42, 0.2)
                track = Area(track.x0, slot.cy - 0.22, track.x1, slot.cy + 0.22)
                level = [(track.x0, track.y0), (track.x0 + track.w * share, track.y0), (track.x0 + track.w * share, track.y1), (track.x0, track.y1)]
                parts.append(label(name, 0.32, color, at=(words_.x0, slot.cy), width=words_.w, height=slot.h, align="left"))
            else:
                words_, track = slot.cut("bottom", 1.35, 0.05)
                track = Area(slot.cx - 0.55, track.y0, slot.cx + 0.55, track.y1 - 0.1)
                level = [(track.x0, track.y0), (track.x1, track.y0), (track.x1, track.y0 + track.h * share), (track.x0, track.y0 + track.h * share)]
                parts.append(label(name, 0.32, color, at=words_.center, width=slot.w, height=words_.h))
            parts += [card(track, FAINT, PANEL, radius=0.05), polygon(level, color, 0.85)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.seconds)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda t: self._draw(p, t), 0).to(self.seconds, 5.0, linear))


FIELDS = {
    "rotation": ("-y", "x"), "source": ("x", "y"), "sink": ("-x", "-y"), "saddle": ("x", "-y"),
    "spiral": ("-x/3 - y", "x - y/3"), "shear": ("y", "0*x"), "waves": ("1 + 0*x", "sin(x)"),
}


class FlowField(Box):
    manifest = {
        "id": "flow_field",
        "title": {"en": "Field with particles", "pl": "Pole z cząstkami"},
        "says": {"en": "Every place has a push; particles show where it leads.",
                 "pl": "W każdym miejscu coś popycha; podążaj za cząstkami, by zobaczyć, dokąd to prowadzi."},
        "always": {"en": "the arrows never change; a particle follows the arrow where it is",
                   "pl": "strzałki nie zmieniają się w czasie; każda cząstka idzie tylko za strzałką w swoim miejscu"},
        "good_for": ["vector field", "attractor", "differential equation", "flow of air or water", "forces", "incentives",
                     "pole wektorowe", "przepływ", "atraktor", "równanie różniczkowe", "wir", "portret fazowy"],
        "shape": ["field", "flow", "attraction", "phase portrait"],
        "params": {
            "title": TITLE,
            "kind": choice([*FIELDS, "custom"], "spiral", "Kind", "Rodzaj pola"),
            "u": words("y", "Own field: push along x", "Własne pole: popchnięcie w x, od x i y", max=120),
            "v": words("-x - y/3", "Own field: push along y", "Własne pole: popchnięcie w y", max=120),
            "strength": number(0.1, 2, 0.7, "Strength", "Siła", 0.05),
            "particles": integer(5, 150, 60, "Particles", "Cząstki"),
            "x_label": words("", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"),
        },
        "facts": {
            "closer": fact("particles that end nearer the middle", "cząstki, które kończą bliżej środka", unit="%"),
            "left_the_picture": fact("particles that leave the picture", "cząstki, które opuszczają obraz", unit="%"),
        },
        "main": ["strength", "kind"], "ghost": [],
        "example": {"kind": "custom", "u": "y", "v": "-sin(x) - y/4", "x_label": "angle", "y_label": "speed", "strength": 1},
    }
    X, Y, STEPS, SHOWN = 4.4, 2.2, 90, 0.62       # SHOWN: the particles are still under way then, not piled up in one point

    def _field(self, p):
        source = (p.u, p.v) if p.kind == "custom" else FIELDS[p.kind]
        u, v = (compile_expression(s, ("x", "y")) for s in source)

        def field(q):
            x, y = q[..., 0], q[..., 1]
            return np.nan_to_num(np.stack([np.broadcast_to(u(x=x, y=y), x.shape), np.broadcast_to(v(x=x, y=y), x.shape)], -1),
                                 posinf=1e3, neginf=-1e3)

        return field

    def _paths(self, p, field, wide):
        """Places of all particles at every step (Runge-Kutta), from anywhere in a picture that is `wide` to each side."""
        rng = np.random.default_rng(3)
        q = np.stack([rng.uniform(-wide, wide, p.particles), rng.uniform(-self.Y, self.Y, p.particles)], -1)
        path, h = [q], 4.0 * p.strength / self.STEPS
        for _ in range(self.STEPS):
            k1 = field(q)
            k2 = field(q + h / 2 * k1)
            k3 = field(q + h / 2 * k2)
            q = np.clip(q + h / 6 * (k1 + 2 * k2 + 2 * k3 + field(q + h * k3)), -50, 50)
            path.append(q)
        return np.array(path)

    def facts(self, p):
        path = self._paths(p, self._field(p), self.X)[:int(self.SHOWN * self.STEPS) + 1]
        far = np.hypot(path[..., 0], path[..., 1])
        gone = ((np.abs(path[..., 0]) > self.X) | (np.abs(path[..., 1]) > self.Y)).any(0)
        return {"closer": round(100 * float((far[-1] < 0.98 * far[0]).mean()), 1), "left_the_picture": round(100 * float(gone.mean()), 1)}

    def _setup(self, p):
        field = self._field(p)
        if narrow():                # the same scale up and across, so a circle stays a circle
            self.X = 3.1
        plot = Plot(body(p), (-self.X, self.X), (-self.Y, self.Y), p.x_label, p.y_label, grid=False)
        self.plot = plot
        gx, gy = np.meshgrid(np.linspace(-self.X, self.X, 14 if narrow() else 18)[1:-1], np.linspace(-self.Y, self.Y, 10)[1:-1])
        q = np.stack([gx, gy], -1).reshape(-1, 2)
        push = field(q)
        size = np.hypot(*push.T)
        top = max(np.percentile(size, 90), 1e-9)
        shafts, tips = [[] for _ in range(4)], [[] for _ in range(4)]
        for at, d, s in zip(q, push, size):
            if s < 1e-6 * top or s < 1e-9:
                continue
            level = min(int(s / top * 3.999), 3)
            px, py = plot.at(*at)
            way = d / s
            long = 0.2 + 0.09 * level
            a, b = np.array([px, py]) - way * long / 2, np.array([px, py]) + way * long / 2
            side = np.array([-way[1], way[0]]) * 0.065
            shafts[level].append((a, b - way * 0.1))
            tips[level].append((b + way * 0.03, b - way * 0.12 + side, b - way * 0.12 - side))
        colors = ("#2B4A5C", "#35687F", "#4391AD", BLUE)
        self.base = [title(p.title), plot.mob]
        for level in range(4):
            if shafts[level]:
                self.base += [segments(shafts[level], colors[level], 2.5), polygons(tips[level], colors[level])]
        path = self._paths(p, field, self.X)
        gone = (np.abs(path[..., 0]) > self.X) | (np.abs(path[..., 1]) > self.Y)
        self.alive = ~np.maximum.accumulate(gone, axis=0)
        self.path = np.stack([plot.px(path[..., 0]), plot.py(path[..., 1])], -1)

    def _draw(self, p, u):
        k = min(int(round(u * self.STEPS)), self.STEPS)
        tails, back = [], max(0, k - 14)
        for i in np.nonzero(self.alive[k])[0]:
            if k - back > 1:
                tails.append(self.path[back:k + 1:2, i])
        return [segments(tails, YELLOW, 3, 0.45), dots(self.path[k][self.alive[k]], 0.07, YELLOW)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.SHOWN)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(self.SHOWN, 4.4, linear))


def _on_the_way(m, s):
    """The matrix after a share s of the motion: it turns while it stretches, so that a pure rotation
    does not seem to shrink the plane halfway. A mirror image has to pass through flat."""
    if s >= 1:
        return m
    if np.linalg.det(m) <= 1e-9:
        return np.eye(2) * (1 - s) + m * s
    angle = np.arctan2(m[1, 0] - m[0, 1], m[0, 0] + m[1, 1])

    def turn(v):
        return np.array([[np.cos(v), -np.sin(v)], [np.sin(v), np.cos(v)]])

    return turn(angle * s) @ (np.eye(2) * (1 - s) + turn(-angle) @ m * s)


class MatrixTransform(Box):
    manifest = {
        "id": "matrix_transform",
        "title": {"en": "Matrix moves the whole plane", "pl": "Macierz przekształca całą płaszczyznę"},
        "says": {"en": "A matrix is a movement of space: watch where the two unit arrows land and how area changes.",
                 "pl": "Macierz to ruch przestrzeni: patrz, gdzie lądują dwie strzałki jednostkowe i jak zmienia się pole."},
        "always": {"en": "straight lines stay straight, the middle stays, all squares change alike",
                   "pl": "proste zostają proste, środek stoi w miejscu, a każdy mały kwadrat zmienia się tak samo"},
        "regime": "area a d - b c; 0 flattens, below 0 turns over",
        "good_for": ["matrix", "linear transformation", "determinant", "basis change", "rotation", "shear", "scaling",
                     "macierz", "przekształcenie liniowe", "wyznacznik", "obrót", "algebra liniowa", "skalowanie"],
        "shape": ["transformation", "grid", "area scaling"],
        "params": {
            "title": TITLE,
            "a": number(-2, 2, 1, "First arrow lands at x", "Pierwsza strzałka ląduje w x", 0.05),
            "c": number(-2, 2, 0.5, "First arrow lands at y", "Pierwsza strzałka ląduje w y", 0.05),
            "b": number(-2, 2, -0.5, "Second arrow lands at x", "Druga strzałka ląduje w x", 0.05),
            "d": number(-2, 2, 1.5, "Second arrow lands at y", "Druga strzałka ląduje w y", 0.05),
            "area_name": words("area ×", "Word before the determinant", "Słowo przed wyznacznikiem", max=24),
        },
        "facts": {
            "area_times": fact("how many times larger the area", "ile razy większe pole", unit="×"), "turned_over": fact("the plane is turned over", "płaszczyzna jest odwrócona"),
            "flattened": fact("everything falls onto one line", "wszystko spada na jedną prostą"),
            "first_arrow_turns": fact("angle of the first arrow", "kąt pierwszej strzałki", unit="degrees"),
        },
        "main": ["a", "c", "b"], "ghost": [],
        "example": {"a": 0, "c": 1, "b": -1, "d": 0, "title": "A quarter turn"},
    }

    def facts(self, p):
        det = p.a * p.d - p.b * p.c
        return {"area_times": round(abs(det), 3), "turned_over": det < -1e-9, "flattened": abs(det) < 1e-9,
                "first_arrow_turns": round(math.degrees(math.atan2(p.c, p.a)), 1) if p.a or p.c else None}

    def _setup(self, p):
        self.field, self.side = body(p).cut("top", body(p).h - 1.85, 0.15) if narrow() else body(p).cut("left", 9.9, 0.3)
        self.o = self.field.center
        # Two scales only, so that a slider moves the arrows and not the ruler.
        far = max(abs(p.a), abs(p.b), abs(p.c), abs(p.d), abs(p.a + p.b), abs(p.c + p.d), 1)
        self.unit = self.field.h / 2 / (2.3 if far <= 2 else 4.1)

    def _lines(self, m, color, width, opacity, reach=14):
        out, u = [], self.unit
        for k in range(-reach, reach + 1):
            for a, b in (((k, -reach), (k, reach)), ((-reach, k), (reach, k))):
                pa, pb = m @ np.array(a, float) * u + self.o, m @ np.array(b, float) * u + self.o
                got = clip_segment(pa, pb, self.field)
                if got:
                    out.append(got)
        return segments(out, color, width, opacity)

    def _draw(self, p, s):
        m = _on_the_way(np.array([[p.a, p.b], [p.c, p.d]], dtype=float), s)
        o, u = np.array(self.o), self.unit
        i, j = m[:, 0] * u, m[:, 1] * u
        det = float(np.linalg.det(m))
        parts = [self._lines(m, BLUE, 2, 0.55), polygon([o, o + i, o + i + j, o + j], YELLOW if det >= 0 else RED, 0.4)]
        axes = [clip_segment(o - m[:, k] * u * 14, o + m[:, k] * u * 14, self.field) for k in (0, 1)]
        parts.append(segments([a for a in axes if a], INK, 2, 0.6))
        parts += [arrow(o, o + i, GREEN, 6, tip=0.28), arrow(o, o + j, RED, 6, tip=0.28), dot(o, 0.07, INK)]
        # The numbers of the matrix, column by column in the colors of the arrows.
        cx, cy = (self.side.x0 + 2.0, self.side.cy) if narrow() else (self.side.cx, self.side.cy + 0.9)
        for col, color in ((0, GREEN), (1, RED)):
            for row in (0, 1):
                parts.append(label(f"{m[row, col]:.2f}".replace("-", "−"), 0.42, color,
                                   at=(cx + (col - 0.5) * 1.35, cy + (0.5 - row) * 0.8), width=1.25))
        for way in (-1, 1):
            x = cx + way * 1.42
            parts.append(line([(x - way * 0.16, cy + 0.8), (x, cy + 0.8), (x, cy - 0.8), (x - way * 0.16, cy - 0.8)], INK, 3))
        parts.append(reading(p.area_name, fmt(det), 0.38, YELLOW if det >= 0 else RED, at=(self.side.x1 - 2.4, cy) if narrow() else (cx, cy - 1.75), height=1.2,
                             width=4.4 if narrow() else self.side.w, join=" "))
        return parts

    def build(self, p):
        self._setup(p)
        return [title(p.title), self._lines(np.eye(2), FAINT, 1.5, 0.6), *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(title(p.title), self._lines(np.eye(2), FAINT, 1.5, 0.6), live)
        scene.wait(0.6)
        scene.play(live.to(1, 3.0))


class Orbit(Box):
    manifest = {
        "id": "orbit",
        "title": {"en": "Orbit", "pl": "Orbita"},
        "says": {"en": "Closer means a stronger pull and more speed: in equal times the line to the centre sweeps equal areas.",
                 "pl": "Bliżej znaczy silniejsze przyciąganie i większa prędkość: w równych czasach linia do środka zakreśla równe pola."},
        "always": {"en": "one light body round one heavy centre; only gravity acts",
                   "pl": "jedno lekkie ciało na zamkniętej drodze wokół jednego ciężkiego środka; działa tylko grawitacja; wielkości nie są w skali"},
        "regime": "eccentricity 0: a circle at one speed; 0.5: 3 times faster near than far, 0.8: 9 times",
        "good_for": ["planet", "Kepler", "satellite", "angular momentum", "recurring close approach", "comet", "gravity",
                     "planeta", "kometa", "satelita", "grawitacja", "Słońce", "prawa Keplera", "księżyc"],
        "shape": ["orbit", "cycle with changing speed"],
        "params": {
            "title": TITLE,
            "eccentricity": number(0, 0.85, 0.5, "How stretched the path is", "Jak wydłużona jest droga", 0.01),
            "center_name": words("star", "Name of the centre", "Nazwa środka", max=20),
            "body_name": words("planet", "Name of the body", "Nazwa ciała", max=20),
            "fast_name": words("fast", "Word at the near end", "Słowo przy bliskim końcu", max=20),
            "slow_name": words("slow", "Word at the far end", "Słowo przy dalekim końcu", max=20),
            "pull_name": words("pull", "Word for the pull", "Słowo na przyciąganie", max=24),
            "start": number(0, 1, 0.3, "{body_name}: place on the path", "{body_name}: miejsce na drodze", 0.01),
        },
        "facts": {
            "speed_times": fact("speed at the near end against the far end", "prędkość blisko względem daleko", unit="×"),
            "pull_times": fact("pull at the near end against the far end", "przyciąganie blisko względem daleko", unit="×"),
            "speed_here": fact("speed now, 1 = on a circle of the same period", "prędkość teraz, 1 = na okręgu o tym samym okresie", unit="×"),
        },
        "main": ["eccentricity", "start"], "ghost": [],
        "example": {"eccentricity": 0.7, "center_name": "Sun", "body_name": "comet"},
    }

    def facts(self, p):
        e = p.eccentricity
        r = 1 - e * math.cos(self._angle(p.start, e))
        return {"speed_times": round((1 + e) / (1 - e), 2), "pull_times": round(((1 + e) / (1 - e)) ** 2, 1),
                "speed_here": round(math.sqrt(max(2 / r - 1, 0)), 2)}

    def _setup(self, p):
        # The words get rows of their own under the path: in the narrow picture the two ends as well.
        foot, area = body(p).cut("bottom", 0.5, 0.02)
        if narrow():
            (slow_at, fast_at), area = two_words(area, p.slow_name, p.fast_name, 0.32, "bottom")
        self.e = e = p.eccentricity
        self.a = min(area.w / 2 - 0.25 if narrow() else 4.6, (area.h / 2 - 0.62) / math.sqrt(1 - e * e))
        self.b = self.a * math.sqrt(1 - e * e)
        self.c = area.center
        self.focus = (self.c[0] + self.a * e, self.c[1])  # the near end is on the right
        near, far = (self.c[0] + self.a, self.c[1]), (self.c[0] - self.a, self.c[1])
        if e < 0.03:            # on a circle no end is faster than the other
            ends = []
        elif narrow():
            ends = [label(p.fast_name, 0.32, YELLOW, **fast_at), label(p.slow_name, 0.32, YELLOW, **slow_at)]
        else:
            ends = [label(p.fast_name, 0.32, YELLOW, at=(near[0] + 0.25, near[1]), width=BODY.x1 - near[0] - 0.2, align="left", lines=3),
                    label(p.slow_name, 0.32, YELLOW, at=(far[0] - 0.25, far[1]), width=far[0] - BODY.x0 - 0.2, align="right", lines=3)]
        half = min(text_width(p.center_name, 0.32), 4.2) / 2 + 0.05
        name = label(p.center_name, 0.32, ORANGE, at=(min(self.focus[0] - 0.1, (area.x1 if narrow() else near[0] + 0.1) - half), self.focus[1] - 0.58), width=2 * half)
        self.words = [frame_of(w) for w in (*ends, name) if len(w.submobjects)]
        # Even steps of the angle, not of time: the comet is fastest where the path bends most.
        self.base = [title(p.title), line([self._spot(v) for v in np.linspace(0, 2 * np.pi, 241)], MUTED, 3),
                     *(polygon(self._wedge(mid), BLUE, 0.35) for mid in (0.0, 0.5)), *ends, dot(self.focus, 0.26, ORANGE), name,
                     legend([(p.pull_name, RED)], foot, 0.32)]

    def _wedge(self, mid, share=0.09):
        """What the line to the centre sweeps in a set share of the period around `mid`."""
        a, b = (self._angle(mid + way * share / 2, self.e, wrap=False) for way in (-1, 1))
        return [self.focus, *(self._spot(v) for v in np.linspace(a, b, 41))]

    @staticmethod
    def _angle(share, e, wrap=True):
        """The eccentric angle after a share of the period, from Kepler's equation."""
        turns = math.floor(share)
        mean = 2 * math.pi * (share - turns)
        E = mean if e < 0.8 else math.pi
        for _ in range(40):
            step = (E - e * math.sin(E) - mean) / (1 - e * math.cos(E))
            E -= step
            if abs(step) < 1e-10:
                break
        return E + (0 if wrap else 2 * math.pi * turns)

    def _spot(self, angle):
        return (self.c[0] + self.a * math.cos(angle), self.c[1] + self.b * math.sin(angle))

    def place(self, share):
        """Where the body is after a share of the period."""
        return self._spot(self._angle(share, self.e))

    def _draw(self, p, share):
        at = np.array(self.place(share))
        ahead = np.array(self.place(share + 1e-4)) - np.array(self.place(share - 1e-4))
        speed = np.hypot(*ahead) / 2e-4 / (2 * np.pi * self.a)  # 1 on a circle
        tip = at + ahead / np.hypot(*ahead) * min(0.75 * speed, 2.0)
        to_centre = np.array(self.focus) - at
        far = float(np.hypot(*to_centre))
        # The pull falls with the square of the distance; the arrow stops short of the centre.
        pull = min(max(0.7 * (self.a / far) ** 2, 0.25), max(far - 0.35, 0.25))
        parts = [line([self.focus, at], BLUE, 2.5), arrow(at, tip, YELLOW, 5, tip=0.22),
                 arrow(at, at + to_centre / far * pull, RED, 6, tip=0.2), dot(at, 0.17, BLUE)]
        name = label(p.body_name, 0.32, BLUE, width=4.2)
        if len(name.submobjects):
            x0, y0, x1, y1 = frame_of(name)
            half = np.array([(x1 - x0) / 2, (y1 - y0) / 2])
            out = (at - np.array(self.c)) / (self.a, self.b)
            out = out / max(np.hypot(*out), 1e-9)
            spot = at + out * (half + 0.32)
            spot[0] = min(max(spot[0], BODY.x0 + half[0]), BODY.x1 - half[0])
            spot[1] = min(max(spot[1], self.c[1] - self.b - 0.5), self.c[1] + self.b + 0.45)
            if (np.abs(spot - at) < half + 0.22).all():   # held back by the edge of the picture: above or below the body then
                spot[1] = at[1] + (half[1] + 0.3) * (1 if at[1] >= self.c[1] - 1e-6 else -1)
            for wx0, wy0, wx1, wy1 in self.words:     # it slides past the words that stand still
                if spot[0] + half[0] > wx0 - 0.1 and spot[0] - half[0] < wx1 + 0.1 and wy0 - 0.08 - half[1] < spot[1] < wy1 + 0.08 + half[1]:
                    spot[1] = wy1 + 0.08 + half[1] if at[1] >= self.c[1] - 1e-6 else wy0 - 0.08 - half[1]
            name.shift(np.array([spot[0] - (x0 + x1) / 2, spot[1] - (y0 + y1) / 2, 0.0]))
            parts.append(name)
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.start)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda s: self._draw(p, s), p.start).to(p.start + 1, 5.0, linear))


class Diffusion(Box):
    manifest = {
        "id": "diffusion",
        "title": {"en": "Particles spread out", "pl": "Cząstki się rozchodzą"},
        "says": {"en": "Nobody steers, yet random motion alone carries things through the opening until both sides are even.",
                 "pl": "Nikt nie steruje, a jednak sam losowy ruch przenosi cząstki przez otwór, aż obie strony się wyrównają."},
        "always": {"en": "all start on the left; each moves at random, nobody is pushed",
                   "pl": "wszyscy zaczynają po lewej; każdy porusza się losowo i nikt nie jest popychany w prawo"},
        "regime": "opening 0 keeps all left; from 0.1 it ends even, a smaller one or less heat takes longer; not for what is pumped or held on one side",
        "good_for": ["diffusion", "entropy", "osmosis", "mixing", "concentration gradient", "spread of ideas or money",
                     "dyfuzja", "entropia", "osmoza", "mieszanie", "stężenie", "zapach w pokoju", "cząsteczki"],
        "shape": ["spreading", "evening out", "randomness"],
        "params": {
            "title": TITLE,
            "particles": integer(20, 300, 160, "Particles", "Cząstki"),
            "opening": number(0, 1, 0.35, "Opening", "Wielkość otworu", 0.05),
            "heat": number(0.2, 2, 1, "How lively", "Jak ruchliwe", 0.05),
            "left_name": words("left", "Left side", "Lewa strona", max=32), "right_name": words("right", "Right side", "Prawa strona", max=32),
        },
        "facts": {
            "left_percent": fact("still on the left at the end", "na końcu nadal po lewej", unit="%"), "even": fact("both sides are even at the end", "na końcu po równo"),
            "time_times": fact("how long it took, against the fastest", "jak długo to trwało, względem najszybszego", unit="×"),
        },
        "main": ["opening", "heat"], "ghost": [],
        "example": {"left_name": "inside the cell", "right_name": "outside", "opening": 0.2},
    }

    def sentence(self, p):
        return {"en": "Without an opening everything stays on its side, however much it moves.", "pl": "Bez otworu wszystko zostaje po swojej stronie, choćby najbardziej się ruszało."} if p.opening <= 0 else super().sentence(p)
    STEPS = 140               # steps in one mark of the time axis, at heat 1

    def _walk(self, p, longer=0):
        """Places of all particles in a room 2 wide and 1 high, wall in the middle, until both sides had time to even out,
        or for so many steps when that is `longer`."""
        # Heat does not bend the paths, it only sets how fast they are run: it belongs to the clock, not here.
        steps = int(np.clip(119 / max(p.opening, 0.1), self.STEPS, 1200))
        rng, gap, r = np.random.default_rng(11), p.opening, 0.023
        lo, hi = np.array([-self.WIDE + r, -0.5 + r]), np.array([self.WIDE - r, 0.5 - r])
        q = np.stack([rng.uniform(lo[0], -r, p.particles), rng.uniform(lo[1], hi[1], p.particles)], 1)
        way, speed = rng.uniform(0, 2 * np.pi, p.particles), 0.072
        path = [q.copy()]
        for _ in range(max(steps, longer)):
            # Straight flight with small random turns, and mirrors for walls.
            way = way + rng.normal(0, 0.25, p.particles)
            new = q + speed * np.stack([np.cos(way), np.sin(way)], 1)
            for k in (0, 1):
                under, over = new[:, k] < lo[k], new[:, k] > hi[k]
                new[:, k] = np.clip(np.where(under, 2 * lo[k] - new[:, k], np.where(over, 2 * hi[k] - new[:, k], new[:, k])), lo[k], hi[k])
                way = np.where(under | over, np.pi - way if k == 0 else -way, way)
            crosses = q[:, 0] * new[:, 0] <= 0
            across = new[:, 0] - q[:, 0]
            share = np.clip(-q[:, 0] / np.where(np.abs(across) < 1e-9, 1e-9, across), 0, 1)
            bounce = crosses & (np.abs(q[:, 1] + share * (new[:, 1] - q[:, 1])) > gap / 2)
            side = np.where(q[:, 0] < 0, -1, 1)
            new[:, 0] = np.where(bounce, side * np.maximum(np.abs(new[:, 0]), 0.03), new[:, 0])
            way = np.where(bounce, np.pi - way, way)
            q = new
            path.append(q.copy())
        path = np.array(path)
        if gap <= 0 or longer > steps:
            return path
        # By chance the crowd is sometimes 40 to 60. The picture stops, near the end, where it is as even as it says.
        left = (path[..., 0] < 0).mean(1)
        late = int(len(path) * 0.7)
        return path[:late + int(np.argmin(np.abs(left[late:] - 0.5))) + 1]

    WIDE = 1.6                # half of the room, in heights of the room

    def facts(self, p):
        path = self._walk(p)
        left = 100 * float((path[-1, :, 0] < 0).mean())
        return {"left_percent": round(left, 1), "even": abs(left - 50) <= 5, "time_times": round(self._time(p, path) * 2, 1)}

    def _time(self, p, path):
        """How long the walk takes, in marks of the time axis."""
        return (len(path) - 1) / self.STEPS / p.heat

    def _setup(self, p):
        area = body(p)
        self.names, rest = two_words(area, p.left_name + ": 100%", p.right_name + ": 100%", 0.34, ends=False)
        self.room, self.graph = rest.cut("top", rest.h * (0.6 if narrow() else 0.68), 0.1)
        room, gap = self.room, p.opening * self.room.h
        walk = self._walk(p)
        # Two halves of a comparison run on one clock, or both would end alike and nobody would see which is slower.
        self.time = max([self._time(q, self._walk(q)) for q in same_scale(self, p)]) if self.versus else self._time(p, walk)
        self.steps = max(int(round(self.time * self.STEPS * p.heat)), len(walk) - 1)
        if self.steps > len(walk) - 1:
            walk = self._walk(p, min(self.steps, 3000))
        self.own = len(walk) - 1
        self.left = (walk[..., 0] < 0).mean(1)
        self.path = np.stack([room.cx + walk[..., 0] / self.WIDE * room.w / 2, room.cy + walk[..., 1] * room.h], -1)
        wall = [[(room.cx, room.y0), (room.cx, room.cy - gap / 2)], [(room.cx, room.cy + gap / 2), (room.cx, room.y1)]]
        self.plot = Plot(self.graph, (0, 1), (0, 100), x_ticks=False, grid=False)
        a, half = self.plot.area, self.plot.at(0, 50)[1]
        # Marks at equal times: a slower mixing shows as more of them, not as an unfinished picture.
        self.pace = self.STEPS * p.heat
        marks = [float(self.plot.px(k * self.pace / self.steps)) for k in range(1, int(self.steps / self.pace) + 1)]
        self.base = [title(p.title), card(room, MUTED, BG, 1, 3, 0.1), segments([w for w in wall if w[1][1] - w[0][1] > 0.01], INK, 6),
                     self.plot.mob, dashed((a.x0, half), (a.x1, half), FAINT), *([self._even(a)] if self.versus else []), segments([[(x, a.y0 - 0.08), (x, a.y0 + 0.1)] for x in marks], MUTED, 3)]

    def _even(self, a):
        """Where this side has become even, for the first time."""
        there = np.nonzero(np.abs(self.left - 0.5) <= 0.05)[0]
        if not len(there):
            return VGroup()
        x = float(self.plot.px(there[0] / self.steps))
        return line([(x, a.y0), (x, a.y1)], GREEN, 5)

    def _still_even(self, k):
        """A step of the walk for every step of the clock: after thousands of steps the last part is run to and fro."""
        if k <= self.own:
            return k
        back = max(self.own // 3, 1)
        turn = (k - self.own) % (2 * back)
        return self.own - (turn if turn <= back else 2 * back - turn)

    def _draw(self, p, u):
        # The first part runs at the true pace of the slider, the rest is a time-lapse up to the end.
        true_pace = min(self.pace, self.steps)
        k = min(int(round(true_pace * u + (self.steps - true_pace) * max((u - 0.35) / 0.65, 0) ** 2)), self.steps)
        q, room = self.path[self._still_even(k)], self.room
        start_left = q[:, 0] < room.cx
        x = np.linspace(0, 1, self.steps + 1)[:max(k, 1) + 1]
        left = np.array([self.left[self._still_even(j)] for j in range(len(x))]) * 100
        share = round(self.left[self._still_even(k)] * 100)
        return [dots(q[start_left], 0.08, BLUE), dots(q[~start_left], 0.08, YELLOW),
                self.plot.curve(x, left, BLUE, 4), self.plot.curve(x, 100 - left, YELLOW, 4),
                reading(p.left_name, f"{share}%", 0.34, BLUE, **self.names[0]),
                reading(p.right_name, f"{100 - share}%", 0.34, YELLOW, **self.names[1])]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 4.6, linear))
