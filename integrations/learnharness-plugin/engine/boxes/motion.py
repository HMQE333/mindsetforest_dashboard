"""Boxes about things that move: swings, orbits, flows, particles, transformed space."""

import numpy as np

from box import *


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
        "good_for": ["oscillation", "damping", "spring", "overshoot", "settling down after a shock", "suspension"],
        "shape": ["oscillation", "return to balance", "decay"],
        "params": {
            "title": TITLE,
            "damping": number(0, 2, 0.12, "Friction (1 = no overshoot)", "Tarcie (1 = bez przekroczenia)", 0.01),
            "frequency": number(0.1, 1.5, 0.5, "Swings per second", "Drgania na sekundę", 0.05),
            "height": number(0.1, 1, 1, "First push", "Pierwsze wychylenie", 0.05),
            "x_label": words("time", "Horizontal axis", "Oś pozioma"),
            "y_label": words("distance from balance", "Vertical axis", "Oś pionowa"),
        },
        "example": {"damping": 0.2, "frequency": 0.6, "y_label": "mood after bad news", "x_label": "days"},
    }
    SECONDS = 10.0

    def _setup(self, p):
        left, right = body(p).cut("left", 3.2, 0.2)
        self.plot = Plot(right, (0, self.SECONDS), (-1.15, 1.15), p.x_label, p.y_label)
        self.t = np.linspace(0, self.SECONDS, 601)
        self.y = oscillation(self.t, p.damping, p.frequency, p.height)
        self.x, self.top = left.cx, self.plot.area.y1 + 0.1
        w = 2 * np.pi * p.frequency
        self.base = [title(p.title), self.plot.mob,
                     line([(self.x - 1, self.top), (self.x + 1, self.top)], MUTED, 6),
                     dashed((self.x - 0.9, self.plot.py(0)), (self.x + 0.9, self.plot.py(0)), FAINT)]
        if 0 < p.damping < 0.95:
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
                self.plot.curve(self.t[:n], self.y[:n], BLUE), dot((px, py), 0.1, YELLOW)]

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
        "good_for": ["pendulum", "energy conservation", "potential and kinetic energy", "swinging between extremes", "clock"],
        "shape": ["swing", "exchange", "period"],
        "params": {
            "title": TITLE,
            "angle": number(5, 170, 50, "Starting angle, degrees", "Kąt startu, stopnie", 1),
            "length": number(0.3, 4, 1.5, "Length, m", "Długość, m", 0.1),
            "gravity": number(1, 25, 9.81, "Gravity, m/s²", "Grawitacja, m/s²", 0.1),
            "damping": number(0, 1, 0, "Friction", "Tarcie", 0.02),
            "height_name": words("height", "Name of the height energy", "Nazwa energii wysokości"),
            "speed_name": words("speed", "Name of the speed energy", "Nazwa energii prędkości"),
            "period_name": words("period", "Word for period", "Słowo: okres"),
        },
        "example": {"angle": 70, "length": 2, "height_name": "potential energy", "speed_name": "kinetic energy"},
    }

    def _setup(self, p):
        w2 = p.gravity / p.length

        def rate(s):
            return np.array([s[1], -w2 * np.sin(s[0]) - p.damping * s[1]])

        self.seconds = 7.0
        n = 1400
        h, s = self.seconds / n, np.array([np.radians(p.angle), 0.0])
        states = [s]
        for _ in range(n):
            k1 = rate(s)
            k2 = rate(s + h / 2 * k1)
            k3 = rate(s + h / 2 * k2)
            k4 = rate(s + h * k3)
            s = s + h / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
            states.append(s)
        self.states = np.array(states)
        self.w2 = w2
        # The exact period of the undamped swing: arithmetic-geometric mean.
        a, g = 1.0, np.cos(np.radians(p.angle) / 2)
        for _ in range(30):
            a, g = (a + g) / 2, np.sqrt(a * g)
        self.period = 2 * np.pi / np.sqrt(w2) / a
        area = body(p)
        self.left, right = area.cut("left", 7.6, 0.4)
        self.reach = (self.left.h / 2 - 0.45) * (0.55 + 0.45 * (p.length / 4) ** 0.5)
        self.pivot = (self.left.cx, self.left.cy + (self.reach * 0.35 if p.angle < 90 else 0))
        if p.angle < 90:
            self.pivot = (self.left.cx, min(self.left.y1 - 0.2, self.left.cy + self.reach * 0.55))
        self.right = right
        self.arc = bend = np.linspace(-np.radians(p.angle), np.radians(p.angle), 81)
        self.base = [title(p.title),
                     line([self._place(v) for v in bend], FAINT, 2.5),
                     dashed(self.pivot, self._place(0), FAINT),
                     reading(p.period_name, f"{fmt(self.period)} s", 0.34, MUTED, at=(right.cx, right.y0 + 0.25), width=right.w)]

    def _place(self, angle):
        return (self.pivot[0] + self.reach * np.sin(angle), self.pivot[1] - self.reach * np.cos(angle))

    def _draw(self, p, t):
        i = min(int(round(t / self.seconds * 1400)), 1400)
        angle, speed = self.states[i]
        total = max(self.w2 * (1 - np.cos(np.radians(p.angle))), 1e-9)
        high, fast = self.w2 * (1 - np.cos(angle)) / total, speed ** 2 / 2 / total
        bob = self._place(angle)
        trail = [self._place(a) for a in self.states[max(0, i - 60):i + 1:4, 0]]
        parts = [line(trail, YELLOW, 4, 0.45) if len(trail) > 1 else None,
                 line([self.pivot, bob], INK, 3.5), dot(self.pivot, 0.09, MUTED), dot(bob, 0.3, BLUE)]
        a, b = self.right.cut("bottom", 0.9)[1].columns(2, 0.3)
        for slot, share, name, color in ((a, high, p.height_name, BLUE), (b, fast, p.speed_name, YELLOW)):
            foot = slot.y0 + 0.9
            full = slot.y1 - 0.2 - foot
            wide = 0.55
            parts += [card(Area(slot.cx - wide, foot, slot.cx + wide, foot + full), FAINT, PANEL, radius=0.05),
                      polygon([(slot.cx - wide, foot), (slot.cx + wide, foot), (slot.cx + wide, foot + full * min(share, 1)),
                               (slot.cx - wide, foot + full * min(share, 1))], color, 0.85),
                      label(name, 0.3, color, at=(slot.cx, foot - 0.45), width=slot.w, lines=2)]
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
        "says": {"en": "At every place there is a push; follow the particles to see where it all leads.",
                 "pl": "W każdym miejscu coś popycha; podążaj za cząstkami, by zobaczyć, dokąd to prowadzi."},
        "good_for": ["vector field", "attractor", "differential equation", "flow of air or water", "forces", "incentives"],
        "shape": ["field", "flow", "attraction", "phase portrait"],
        "params": {
            "title": TITLE,
            "kind": choice([*FIELDS, "custom"], "spiral", "Kind of field", "Rodzaj pola"),
            "u": words("y", "Own field: push along x, from x and y", "Własne pole: popchnięcie w x, od x i y", max=120),
            "v": words("-x - y/3", "Own field: push along y", "Własne pole: popchnięcie w y", max=120),
            "strength": number(0.1, 2, 0.7, "Strength", "Siła", 0.05),
            "particles": integer(5, 150, 60, "Particles", "Cząstki"),
            "x_label": words("", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"),
        },
        "example": {"kind": "custom", "u": "y", "v": "-sin(x) - y/4", "x_label": "angle", "y_label": "speed", "strength": 1},
    }
    X, Y, STEPS = 4.4, 2.2, 90

    def _setup(self, p):
        source = (p.u, p.v) if p.kind == "custom" else FIELDS[p.kind]
        u, v = (compile_expression(s, ("x", "y")) for s in source)

        def field(q):
            x, y = q[..., 0], q[..., 1]
            return np.nan_to_num(np.stack([np.broadcast_to(u(x=x, y=y), x.shape), np.broadcast_to(v(x=x, y=y), x.shape)], -1),
                                 posinf=1e3, neginf=-1e3)

        plot = Plot(body(p), (-self.X, self.X), (-self.Y, self.Y), p.x_label, p.y_label, grid=False)
        self.plot = plot
        gx, gy = np.meshgrid(np.linspace(-self.X, self.X, 18)[1:-1], np.linspace(-self.Y, self.Y, 10)[1:-1])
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
        rng = np.random.default_rng(3)
        q = np.stack([rng.uniform(-self.X, self.X, p.particles), rng.uniform(-self.Y, self.Y, p.particles)], -1)
        path, h = [q], 4.0 * p.strength / self.STEPS
        for _ in range(self.STEPS):
            k1 = field(q)
            k2 = field(q + h / 2 * k1)
            k3 = field(q + h / 2 * k2)
            q = np.clip(q + h / 6 * (k1 + 2 * k2 + 2 * k3 + field(q + h * k3)), -50, 50)
            path.append(q)
        path = np.array(path)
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
        # Early enough that the particles are still under way, not already piled up in one point.
        return [*self.base, *self._draw(p, 0.62)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(0.62, 4.4, linear))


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
        "good_for": ["matrix", "linear transformation", "determinant", "basis change", "rotation", "shear", "scaling"],
        "shape": ["transformation", "grid", "area scaling"],
        "params": {
            "title": TITLE,
            "a": number(-2, 2, 1, "First arrow lands at x", "Pierwsza strzałka ląduje w x", 0.05),
            "c": number(-2, 2, 0.5, "First arrow lands at y", "Pierwsza strzałka ląduje w y", 0.05),
            "b": number(-2, 2, -0.5, "Second arrow lands at x", "Druga strzałka ląduje w x", 0.05),
            "d": number(-2, 2, 1.5, "Second arrow lands at y", "Druga strzałka ląduje w y", 0.05),
            "area_name": words("area ×", "Word before the determinant", "Słowo przed wyznacznikiem", max=24),
        },
        "example": {"a": 0, "c": 1, "b": -1, "d": 0, "title": "A quarter turn"},
    }

    def _setup(self, p):
        self.field, self.side = body(p).cut("left", 9.9, 0.3)
        self.o = self.field.center
        self.unit = self.field.h / 2 / 4.1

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
        cx, cy = self.side.cx, self.side.cy + 0.9
        for col, color in ((0, GREEN), (1, RED)):
            for row in (0, 1):
                parts.append(label(f"{m[row, col]:.2f}".replace("-", "−"), 0.42, color,
                                   at=(cx + (col - 0.5) * 1.35, cy + (0.5 - row) * 0.8), width=1.25))
        for way in (-1, 1):
            x = cx + way * 1.42
            parts.append(line([(x - way * 0.16, cy + 0.8), (x, cy + 0.8), (x, cy - 0.8), (x - way * 0.16, cy - 0.8)], INK, 3))
        parts.append(reading(p.area_name, fmt(det), 0.38, YELLOW if det >= 0 else RED, at=(cx, cy - 1.5), width=self.side.w, join=" "))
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
        "says": {"en": "Closer means faster: in equal times the line to the centre sweeps equal areas.",
                 "pl": "Bliżej znaczy szybciej: w równych czasach linia do środka zakreśla równe pola."},
        "good_for": ["planet", "Kepler", "satellite", "angular momentum", "recurring close approach", "comet"],
        "shape": ["orbit", "cycle with changing speed"],
        "params": {
            "title": TITLE,
            "eccentricity": number(0, 0.85, 0.5, "How stretched", "Jak wydłużona", 0.01),
            "center_name": words("star", "Name of the centre", "Nazwa środka", max=24),
            "body_name": words("planet", "Name of the body", "Nazwa ciała", max=24),
            "fast_name": words("fast", "Word at the near end", "Słowo przy bliskim końcu", max=24),
            "slow_name": words("slow", "Word at the far end", "Słowo przy dalekim końcu", max=24),
            "start": number(0, 1, 0.3, "Place on the orbit", "Miejsce na orbicie", 0.01),
        },
        "example": {"eccentricity": 0.7, "center_name": "Sun", "body_name": "comet"},
    }

    def _setup(self, p):
        area, e = body(p), p.eccentricity
        self.e, self.a = e, min(4.6, (area.h / 2 - 0.75) / np.sqrt(1 - e * e))
        self.b = self.a * np.sqrt(1 - e * e)
        self.c = area.center
        self.focus = (self.c[0] + self.a * e, self.c[1])  # the near end is on the right
        share = 0.09
        def wedge(mid):
            return [self.focus, *(self.place(v) for v in np.linspace(mid - share / 2, mid + share / 2, 25))]
        ring_points = [self.place(v) for v in np.linspace(0, 1, 181)]
        near, far = self.place(0), self.place(0.5)
        self.base = [title(p.title), line(ring_points, MUTED, 3),
                     polygon(wedge(0.0), BLUE, 0.35), polygon(wedge(0.5), BLUE, 0.35),
                     label(p.fast_name, 0.32, YELLOW, at=(near[0] + 0.25, self.c[1]), width=6.9 - near[0] - 0.25, align="left"),
                     label(p.slow_name, 0.32, YELLOW, at=(far[0] - 0.25, self.c[1]), width=6.9 + far[0] - 0.25, align="right"),
                     dot(self.focus, 0.26, ORANGE),
                     label(p.center_name, 0.3, ORANGE, at=(self.focus[0] - 0.1, self.focus[1] - 0.55), width=2.4)]

    def place(self, share):
        """Where the body is after a share of the period, from Kepler's equation."""
        mean = 2 * np.pi * (share % 1.0)
        E = mean if self.e < 0.8 else np.pi
        for _ in range(40):
            step = (E - self.e * np.sin(E) - mean) / (1 - self.e * np.cos(E))
            E -= step
            if abs(step) < 1e-10:
                break
        return (self.c[0] + self.a * np.cos(E), self.c[1] + self.b * np.sin(E))

    def _draw(self, p, share):
        at = np.array(self.place(share))
        ahead = np.array(self.place(share + 1e-4)) - np.array(self.place(share - 1e-4))
        speed = np.hypot(*ahead) / 2e-4 / (2 * np.pi * self.a)  # 1 on a circle
        tip = at + ahead / np.hypot(*ahead) * min(0.75 * speed, 2.0)
        out = at - np.array(self.c)
        out = out / max(np.hypot(*out), 1e-9)
        top = out[1] >= -1e-6
        return [line([self.focus, at], BLUE, 2.5), arrow(at, tip, YELLOW, 5, tip=0.22), dot(at, 0.17, BLUE),
                label(p.body_name, 0.3, BLUE, at=(at[0], self.c[1] + (self.b + 0.42) * (1 if top else -1)), width=3)]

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
        "says": {"en": "Nobody steers, yet random motion evens things out through the opening.",
                 "pl": "Nikt nie steruje, a jednak losowy ruch wyrównuje obie strony przez otwór."},
        "good_for": ["diffusion", "entropy", "osmosis", "mixing", "concentration gradient", "spread of ideas or money"],
        "shape": ["spreading", "evening out", "randomness"],
        "params": {
            "title": TITLE,
            "particles": integer(20, 300, 160, "Particles", "Cząstki"),
            "opening": number(0, 1, 0.35, "Size of the opening", "Wielkość otworu", 0.05),
            "heat": number(0.2, 2, 1, "How lively", "Jak ruchliwe", 0.05),
            "left_name": words("left", "Left side", "Lewa strona"), "right_name": words("right", "Right side", "Prawa strona"),
        },
        "example": {"left_name": "inside the cell", "right_name": "outside", "opening": 0.2},
    }
    STEPS = 140

    def _setup(self, p):
        area = body(p)
        words_row, rest = area.cut("top", 0.6, 0.1)
        self.names = words_row.columns(2, 0.4)
        self.room, self.graph = rest.cut("top", rest.h * 0.68, 0.1)
        room, gap = self.room, p.opening * self.room.h
        rng = np.random.default_rng(11)
        r = 0.09
        q = np.stack([rng.uniform(room.x0 + r, room.cx - r, p.particles), rng.uniform(room.y0 + r, room.y1 - r, p.particles)], 1)
        way, speed = rng.uniform(0, 2 * np.pi, p.particles), 0.3 * p.heat
        path = [q.copy()]
        for _ in range(self.STEPS):
            # Straight flight with small random turns, and mirrors for walls.
            way = way + rng.normal(0, 0.25, p.particles)
            new = q + speed * np.stack([np.cos(way), np.sin(way)], 1)
            for k, (lo, hi) in enumerate(((room.x0 + r, room.x1 - r), (room.y0 + r, room.y1 - r))):
                out = (new[:, k] < lo) | (new[:, k] > hi)
                new[:, k] = np.clip(np.where(new[:, k] < lo, 2 * lo - new[:, k], np.where(new[:, k] > hi, 2 * hi - new[:, k], new[:, k])), lo, hi)
                way = np.where(out, np.pi - way if k == 0 else -way, way)
            crosses = (q[:, 0] - room.cx) * (new[:, 0] - room.cx) <= 0
            share = np.clip((room.cx - q[:, 0]) / np.where(np.abs(new[:, 0] - q[:, 0]) < 1e-9, 1e-9, new[:, 0] - q[:, 0]), 0, 1)
            height = q[:, 1] + share * (new[:, 1] - q[:, 1])
            bounce = crosses & (np.abs(height - room.cy) > gap / 2)
            side = np.where(q[:, 0] < room.cx, -1, 1)
            new[:, 0] = np.where(bounce, room.cx + side * np.maximum(np.abs(new[:, 0] - room.cx), 0.12), new[:, 0])
            way = np.where(bounce, np.pi - way, way)
            q = new
            path.append(q.copy())
        self.path = np.array(path)
        self.left = (self.path[..., 0] < room.cx).mean(1)
        wall = [[(room.cx, room.y0), (room.cx, room.cy - gap / 2)], [(room.cx, room.cy + gap / 2), (room.cx, room.y1)]]
        self.plot = Plot(self.graph, (0, 1), (0, 100), x_ticks=False, grid=False)
        half = self.plot.at(0, 50)[1]
        self.base = [title(p.title), card(room, MUTED, BG, 1, 3, 0.1), segments([w for w in wall if w[1][1] - w[0][1] > 0.01], INK, 6),
                     self.plot.mob, dashed((self.plot.area.x0, half), (self.plot.area.x1, half), FAINT)]

    def _draw(self, p, u):
        k = min(int(round(u * self.STEPS)), self.STEPS)
        q, room = self.path[k], self.room
        start_left = q[:, 0] < room.cx
        x = np.linspace(0, 1, self.STEPS + 1)[:max(k, 1) + 1]
        left = self.left[:len(x)] * 100
        share = round(self.left[k] * 100)
        return [dots(q[start_left], 0.08, BLUE), dots(q[~start_left], 0.08, YELLOW),
                self.plot.curve(x, left, BLUE, 4), self.plot.curve(x, 100 - left, YELLOW, 4),
                reading(p.left_name, f"{share}%", 0.34, BLUE, at=self.names[0].center, width=self.names[0].w),
                reading(p.right_name, f"{100 - share}%", 0.34, YELLOW, at=self.names[1].center, width=self.names[1].w)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 4.6, linear))
