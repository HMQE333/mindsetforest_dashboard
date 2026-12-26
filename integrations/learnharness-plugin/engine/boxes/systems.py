"""Boxes about systems: loops, flows, balance, tipping, growth, contagion."""

import numpy as np

from box import *


class FeedbackLoop(Box):
    manifest = {
        "id": "feedback_loop",
        "title": {"en": "Feedback loop", "pl": "Pętla sprzężenia zwrotnego"},
        "says": {"en": "The result returns to the cause: a reinforcing loop runs away, a balancing one seeks its target, and delay makes it overshoot.",
                 "pl": "Skutek wraca do przyczyny: pętla wzmacniająca ucieka, równoważąca szuka celu, a opóźnienie powoduje przestrzeliwanie."},
        "good_for": ["feedback", "homeostasis", "thermostat", "insulin", "habit loop", "vicious circle", "virtuous circle", "delay", "overshoot"],
        "shape": ["loop", "self-reinforcement", "regulation", "behaviour over time"],
        "params": {
            "title": TITLE,
            "steps": items(["temperature", "sensor", "heater"], "Steps of the loop", "Kroki pętli", 2, 5),
            "kind": choice(["reinforcing", "balancing"], "balancing", "Kind of loop", "Rodzaj pętli"),
            "gain": number(0.1, 2, 0.6, "Strength of the reaction", "Siła reakcji", 0.05),
            "delay": number(0, 4, 1, "Delay", "Opóźnienie", 0.1),
            "level_name": words("level", "What rises and falls", "Co rośnie i spada"),
            "target_name": words("target", "Name of the target", "Nazwa celu", max=24),
            "x_label": words("time", "Horizontal axis", "Oś pozioma"),
        },
        "example": {"steps": ["blood sugar", "pancreas", "insulin"], "kind": "balancing", "gain": 0.8, "delay": 1.5,
                    "level_name": "blood sugar", "target_name": "normal"},
    }
    TIME, TARGET = 20.0, 5.0

    def _behaviour(self, p):
        """x' = g x(t - d) / 4 when reinforcing, x' = -g (x(t - d) - target) when balancing."""
        n = 2000
        h, lag = self.TIME / n, int(round(p.delay / self.TIME * n))
        grow = p.kind == "reinforcing"
        x = np.empty(n + 1)
        x[0] = 0.6 if grow else 9.0
        for i in range(n):
            past = x[i - lag] if i >= lag else x[0]
            rate = p.gain / 4 * past if grow else -p.gain * (past - self.TARGET)
            # A regulated level has physical limits; an unstable loop slams from one to the other.
            x[i + 1] = min(x[i] + h * rate, 1e6) if grow else min(max(x[i] + h * rate, 0.0), 10.0)
        return np.linspace(0, self.TIME, n + 1), x

    def _setup(self, p):
        left, right = body(p).cut("left", 6.3, 0.35)
        self.plot = Plot(right, (0, self.TIME), (0, 10), p.x_label, " ", x_ticks=False, y_ticks=False, grid=False)
        self.t, self.x = self._behaviour(p)
        grow = p.kind == "reinforcing"
        self.color = RED if grow else GREEN
        names = p.steps
        n = len(names)
        w, hh = (1.18 if n < 5 else 1.02), 0.44
        c, rx, ry = left.center, left.w / 2 - w - 0.07, min(left.h / 2 - 0.6, 2.4)
        angles = [np.pi / 2 - 2 * np.pi * k / n for k in range(n)]
        if n == 2:
            ry = 1.5
        spots = [(c[0] + rx * np.cos(a), c[1] + ry * np.sin(a)) for a in angles]
        self.paths, cards, arrows = [], [], []
        for k in range(n):
            a0, a1 = angles[k], angles[k] - 2 * np.pi / n
            arc = np.array([(c[0] + rx * np.cos(a), c[1] + ry * np.sin(a)) for a in np.linspace(a0, a1, 121)])
            out = _outside(arc, spots[k], w + 0.08, hh + 0.08) & _outside(arc, spots[(k + 1) % n], w + 0.08, hh + 0.08)
            self.paths.append(arc)
            if out.sum() > 3:
                arrows.append(arrow_on(arc[out], self.color, 4))
            spot = spots[k]
            cards += [card(Area(spot[0] - w, spot[1] - hh, spot[0] + w, spot[1] + hh), self.color),
                      label(names[k], 0.32, INK, at=spot, width=2 * w - 0.2, lines=2, smallest=0.22)]
        self.cover = [(*spot, w, hh) for spot in spots]
        sign = "+" if grow else "−"
        self.base = [title(p.title), *arrows]
        self.over = [*cards, ring(c, 0.42, self.color, 3), label(sign, 0.62, self.color, at=c, weight="SemiBold"), self.plot.mob]
        a, top = self.plot.area, right.y1 - 0.2
        self.over.append(label(p.level_name, 0.3, self.color, at=(a.x0, top), width=a.w * (1 if grow else 0.52), align="left"))
        if not grow:
            y = float(self.plot.py(self.TARGET))
            self.over += [dashed((a.x0, y), (a.x1, y), MUTED),
                          label("- - " + p.target_name, 0.3, MUTED, at=(a.x1, top), width=a.w * 0.44, align="right")]

    def _pulse(self, u):
        laps = 4 * u * len(self.paths)
        path = self.paths[int(laps) % len(self.paths)]
        spot = point_along(path, laps % 1.0)
        # It passes behind the cards: simply not drawn there, which costs nothing.
        behind = any(abs(spot[0] - x) < w + 0.1 and abs(spot[1] - y) < h + 0.1 for x, y, w, h in self.cover)
        return [dot(spot, 0.14, YELLOW)] if 0 < u < 1 and not behind else []

    def _curve(self, u):
        k = max(2, int(u * 2000) + 1)
        t, x = self.t[:k], self.x[:k]
        tip = [dot(self.plot.at(t[-1], x[-1]), 0.1, YELLOW)] if 0 <= x[-1] <= 10 else []
        return [self.plot.curve(t, x, self.color), *tip]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self.over, *self._curve(1)]

    def animate(self, scene, p):
        self._setup(p)
        pulse, curve = Live(self._pulse, 0), Live(self._curve, 0)
        scene.add(*self.base, *self.over, pulse, curve)
        scene.play(pulse.to(1, 5.0, linear), curve.to(1, 5.0, linear))


def _outside(points, center, w, h):
    return (np.abs(points[:, 0] - center[0]) > w) | (np.abs(points[:, 1] - center[1]) > h)


class Bottleneck(Box):
    manifest = {
        "id": "bottleneck",
        "title": {"en": "Pipeline with a bottleneck", "pl": "Proces z wąskim gardłem"},
        "says": {"en": "The slowest step sets the pace of the whole line; work piles up right in front of it.",
                 "pl": "Najwolniejszy krok narzuca tempo całości; praca piętrzy się tuż przed nim."},
        "good_for": ["bottleneck", "throughput", "queue", "theory of constraints", "production line", "rate-limiting step", "enzyme", "team workflow"],
        "shape": ["pipeline", "constraint", "queue"],
        "params": {
            "title": TITLE,
            "steps": items(["write", "review", "ship"], "Steps", "Kroki", 2, 6),
            "speeds": items([5, 2, 4], "How much each step can pass", "Ile przepuszcza każdy krok", 2, 6, item="number"),
            "arriving": number(0.5, 10, 4, "How much arrives", "Ile napływa", 0.1),
            "result_name": words("comes out", "Word for the result", "Słowo na wynik"),
            "unit": words("per day", "Unit", "Jednostka", max=24),
        },
        "example": {"steps": ["ideas", "script", "editing", "publishing"], "speeds": [8, 4, 1.5, 6], "arriving": 4,
                    "result_name": "videos out", "unit": "a week"},
    }
    TIME = 7.0

    def _setup(self, p):
        n = len(p.steps)
        speeds = [max(abs(float(v)), 0.01) for v in (list(p.speeds) + [p.speeds[-1]] * n)[:n]]
        self.speeds = speeds
        flow = [p.arriving]
        for s in speeds:
            flow.append(min(flow[-1], s))
        self.flow = flow
        slow = min(speeds)
        # The first step that cannot keep up with what reaches it; none if everything fits.
        self.tight = speeds.index(slow) if slow < p.arriving else -1
        # Time is scaled so that about four things arrive per second of simulated time.
        scale = 3.2 / p.arriving
        area = body(p)
        foot, rest = area.cut("bottom", 1.0, 0.1)
        gate = rest.y0 + 1.35
        self.slots = rest.columns(n, 0.0)
        top = max(max(speeds), p.arriving)
        parts, self.gates = [], []
        for k, (slot, name) in enumerate(zip(self.slots, p.steps)):
            color = RED if k == self.tight else BLUE
            half = 0.18 + 0.72 * min(speeds[k] / top, 1)
            x = slot.cx + slot.w * 0.12
            w = min(0.42, slot.w * 0.2)
            y = (gate + rest.y1) / 2 - 0.15
            self.gates.append((x, y, half, w))
            wall = rest.y1 - 0.2
            parts += [polygon([(x - w, y + half), (x + w, y + half), (x + w, wall), (x - w, wall)], color, 0.35),
                      polygon([(x - w, y - half), (x + w, y - half), (x + w, gate - 0.1), (x - w, gate - 0.1)], color, 0.35),
                      line([(x - w, y + half), (x + w, y + half)], color, 4), line([(x - w, y - half), (x + w, y - half)], color, 4),
                      label(name, 0.34, INK if color == BLUE else RED, at=(x, rest.y0 + 0.85), width=slot.w * 0.74, lines=2),
                      label(fmt(speeds[k]), 0.32, color, at=(x, rest.y0 + 0.2), width=slot.w * 0.74)]
        self.base = [title(p.title), *parts,
                     reading(p.result_name, f"{fmt(flow[-1])} {p.unit}", 0.42, YELLOW, at=foot.center, width=foot.w, smallest=0.28)]
        self.y = (gate + rest.y1) / 2 - 0.15
        self._simulate(p, [s * scale for s in speeds], p.arriving * scale)

    def _simulate(self, p, speeds, rate):
        """Things arrive evenly; a step serves one at a time and lets it go to the next queue."""
        count = int(self.TIME * rate) + 1
        travel = 0.45
        arrive = np.arange(count) / rate
        self.reach, self.leave = [], []
        for s in speeds:
            done, last = np.empty(count), -1e9
            for i in range(count):
                last = max(arrive[i], last) + 1 / s if last > -1e8 else arrive[i] + 1 / s
                done[i] = last
            self.reach.append(arrive)
            self.leave.append(done)
            arrive = done + travel
        self.count, self.travel = count, travel

    def _draw(self, p, t):
        spots, waiting_at = [], [0] * len(self.gates)
        for i in range(self.count):
            for k, (x, y, _, w) in enumerate(self.gates):
                reach, leave = self.reach[k][i], self.leave[k][i]
                if t < reach - self.travel:
                    break
                back = self.gates[k - 1][0] + self.gates[k - 1][3] if k else BODY.x0
                door = x - w - 0.16
                if t < reach:  # on the way from the previous step
                    s = (t - reach + self.travel) / self.travel
                    spots.append((back + (door - back) * s * 0.8, y))
                    break
                if t < leave:
                    order = waiting_at[k]
                    waiting_at[k] += 1
                    if order == 0:
                        spots.append((x, y))
                        break
                    # The queue stands in columns that grow away from the gate.
                    tall = 9
                    col, row = divmod(order - 1, tall)
                    room = max(int((door - back) / 0.24) - 1, 1)
                    if col < room:
                        up = (row + 1) // 2 * (1 if row % 2 else -1)
                        spots.append((door - 0.1 - col * 0.24, y + up * 0.24))
                    break
            else:
                after = t - self.leave[-1][i]
                x = self.gates[-1][0] + self.gates[-1][3] + 0.1 + after * 1.2
                if x < 6.95:
                    spots.append((x, self.y))
        return [dots(spots, 0.1, YELLOW)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.TIME)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda t: self._draw(p, t), 0).to(self.TIME, 5.0, linear))


class StockAndFlow(Box):
    manifest = {
        "id": "stock_and_flow",
        "title": {"en": "Tank: inflow, outflow, level", "pl": "Zbiornik: dopływ, odpływ, poziom"},
        "says": {"en": "The level changes only through the flows, and settles where outflow has caught up with inflow.",
                 "pl": "Poziom zmienia się tylko przez przepływy i ustala się tam, gdzie odpływ dogoni dopływ."},
        "good_for": ["stock and flow", "accumulation", "savings", "body weight", "drug concentration", "debt", "inventory", "CO2 in the air"],
        "shape": ["reservoir", "accumulation", "steady state"],
        "params": {
            "title": TITLE,
            "stock_name": words("level", "What accumulates", "Co się gromadzi"),
            "in_name": words("inflow", "Name of the inflow", "Nazwa dopływu"),
            "out_name": words("outflow", "Name of the outflow", "Nazwa odpływu"),
            "inflow": number(0, 20, 8, "Inflow per step", "Dopływ na krok", 0.5),
            "drain": number(0, 40, 12, "Share that leaves per step, %", "Jaka część odpływa na krok, %", 0.5),
            "start": number(0, 100, 10, "Starting level", "Poziom na starcie", 1),
            "steps": integer(5, 60, 30, "How many steps", "Ile kroków"),
            "x_label": words("time", "Horizontal axis", "Oś pozioma"),
        },
        "example": {"stock_name": "caffeine in the blood", "in_name": "coffee", "out_name": "liver", "inflow": 10, "drain": 15,
                    "start": 0, "x_label": "hours"},
    }

    def _level(self, p, t):
        k = p.drain / 100
        if k < 1e-9:
            return np.clip(p.start + p.inflow * t, 0, 100)
        settle = p.inflow / k
        level = settle + (p.start - settle) * np.exp(-k * np.asarray(t, dtype=float))
        return np.clip(level, 0, 100)

    def _setup(self, p):
        left, right = body(p).cut("left", 5.4, 0.3)
        self.plot = Plot(right, (0, p.steps), (0, 105), p.x_label, p.stock_name)
        self.tank = Area(left.cx - 1.35, left.y0 + 1.15, left.cx + 1.35, left.y1 - 1.15)
        self.left = left
        self.t = np.linspace(0, p.steps, 401)
        self.y = self._level(p, self.t)
        self.base = [title(p.title), self.plot.mob]
        settle = p.inflow / (p.drain / 100) if p.drain > 0 else 1e9
        self.settle = settle
        if settle <= 100:
            y = float(self.plot.py(settle))
            self.base.append(dashed((self.plot.area.x0, y), (self.plot.area.x1, y), GREEN))

    def _draw(self, p, u):
        t = u * p.steps
        level = float(self._level(p, t))
        k = self.tank
        height = k.y0 + (k.h - 0.1) * level / 100
        out = level * p.drain / 100
        if level >= 100:
            out = max(out, p.inflow)  # full: the rest spills over
        parts = []
        if level > 0.2:
            parts.append(polygon([(k.x0 + 0.05, k.y0 + 0.05), (k.x1 - 0.05, k.y0 + 0.05), (k.x1 - 0.05, height), (k.x0 + 0.05, height)], BLUE, 0.6))
        parts.append(line([(k.x0, k.y1), (k.x0, k.y0), (k.x1, k.y0), (k.x1, k.y1)], INK, 5))
        for flow, color, y0, y1 in ((p.inflow, GREEN, k.y1 + 0.75, max(height + 0.1, k.y0 + 0.1)), (out, ORANGE, k.y0 - 0.05, k.y0 - 0.65)):
            if flow <= 0.01:
                continue
            half = 0.03 + 0.4 * min(flow, 20) / 20
            parts.append(polygon([(k.cx - half, y0), (k.cx + half, y0), (k.cx + half, y1), (k.cx - half, y1)], color, 0.6))
            # Light bands travel down the stream so that it visibly flows.
            shift = (u * 24) % 1
            length = y0 - y1
            bands = [y0 - (j + shift) * 0.42 for j in range(int(length / 0.42) + 1)]
            parts.append(segments([[(k.cx - half * 0.8, y), (k.cx + half * 0.8, y)] for y in bands if y1 + 0.05 < y < y0 - 0.02], INK, 2, 0.5))
        wide = self.left.w / 2 - 0.75
        parts += [reading(p.in_name, f"+{fmt(p.inflow)}", 0.32, GREEN, at=(k.cx + 0.6, k.y1 + 0.55), width=wide + 0.15, align="left"),
                  reading(p.out_name, f"−{fmt(out)}", 0.32, ORANGE, at=(k.cx + 0.6, k.y0 - 0.45), width=wide + 0.15, align="left"),
                  label(fmt(round(level, 1)), 0.44, INK, at=(k.cx, min(max(height - 0.35, k.y0 + 0.35), k.y1 - 0.4)), width=2.4)]
        n = max(2, int(u * 400) + 1)
        parts += [self.plot.curve(self.t[:n], self.y[:n], BLUE), dot(self.plot.at(t, level), 0.1, YELLOW)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 4.6, linear))


class BalancePoint(Box):
    manifest = {
        "id": "balance_point",
        "title": {"en": "Where two forces balance", "pl": "Gdzie równoważą się dwie siły"},
        "says": {"en": "One line falls, one rises; they meet at the balance point, and shifting a line moves that point.",
                 "pl": "Jedna linia opada, druga rośnie; spotykają się w punkcie równowagi, a przesunięcie linii przesuwa ten punkt."},
        "good_for": ["supply and demand", "equilibrium", "price", "trade-off", "optimal effort", "cost against benefit"],
        "shape": ["equilibrium", "crossing lines", "shift"],
        "params": {
            "title": TITLE,
            "falling_name": words("demand", "Falling line", "Linia opadająca", max=24),
            "rising_name": words("supply", "Rising line", "Linia rosnąca", max=24),
            "falling_shift": number(-3, 3, 1.5, "Shift of the falling line", "Przesunięcie opadającej", 0.1),
            "rising_shift": number(-3, 3, 0, "Shift of the rising line", "Przesunięcie rosnącej", 0.1),
            "falling_slope": number(0.2, 2, 0.8, "Steepness of the falling line", "Stromość opadającej", 0.05),
            "rising_slope": number(0.2, 2, 0.7, "Steepness of the rising line", "Stromość rosnącej", 0.05),
            "x_label": words("quantity", "Horizontal axis", "Oś pozioma"), "y_label": words("price", "Vertical axis", "Oś pionowa"),
        },
        "example": {"falling_name": "energy left", "rising_name": "deadline pressure", "falling_shift": -1.5,
                    "x_label": "hours of work", "y_label": "strength"},
    }

    def _setup(self, p):
        self.plot = Plot(body(p).cut("right", 2.3)[1], (0, 10), (0, 10), p.x_label, p.y_label, ticks=False, grid=False)
        self.start = [title(p.title), self.plot.mob]
        # Both lines pass through (5, 5) before any shift, whatever their steepness.
        self.old = self._meet(p, 0, 0)

    def _meet(self, p, fall, rise):
        x = 5 + (fall - rise) / (p.falling_slope + p.rising_slope)
        return x, 5 + fall - p.falling_slope * (x - 5)

    def _draw(self, p, s):
        plot, x = self.plot, np.linspace(0, 10, 11)
        fall, rise = p.falling_shift * s, p.rising_shift * s
        parts = []
        moved = abs(fall) + abs(rise) > 0.05
        falling, rising = 5 - p.falling_slope * (x - 5), 5 + p.rising_slope * (x - 5)
        if moved:
            ox, oy = plot.at(*self.old)
            if abs(fall) > 0.05:
                parts.append(plot.curve(x, falling, BLUE, 3, 0.3))
            if abs(rise) > 0.05:
                parts.append(plot.curve(x, rising, YELLOW, 3, 0.3))
            parts += [ring((ox, oy), 0.12, MUTED, 3)]
        parts += [plot.curve(x, falling + fall, BLUE), plot.curve(x, rising + rise, YELLOW)]
        mx, my = self._meet(p, fall, rise)
        at = plot.at(mx, my)
        a = plot.area
        parts += [dashed((at[0], a.y0), at, INK, 2.5, opacity=0.6), dashed((a.x0, at[1]), at, INK, 2.5, opacity=0.6)]
        if moved:
            old = plot.at(*self.old)
            gap = np.hypot(at[0] - old[0], at[1] - old[1])
            if gap > 0.6:
                parts.append(arrow(old, at, GREEN, 5, buff=0.2))
        parts.append(dot(at, 0.15, GREEN))
        # Names stand at the right ends of the lines, pushed apart if the ends come close.
        ends = []
        for ys, slope in ((falling + fall, -p.falling_slope), (rising + rise, p.rising_slope)):
            inside = [(plot.px(v), plot.py(y)) for v, y in zip(np.linspace(0, 10, 201), np.interp(np.linspace(0, 10, 201), x, ys)) if 0 <= y <= 10]
            ends.append(inside[-1] if inside else at)
        ys = spread([min(max(e[1], a.y0 + 0.45), a.y1 - 0.3) for e in ends], 0.7, a.y0 + 0.45, a.y1 - 0.3)
        for (ex, _), y, name, color, way in zip(ends, ys, (p.falling_name, p.rising_name), (BLUE, YELLOW), (1, -1)):
            parts.append(label(name, 0.34, color, at=(ex + 0.15, y), width=min(6.85 - ex, 3.5), lines=2, align="left"))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.start, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.start)
        scene.play(FadeIn(live), run_time=0.8)
        scene.wait(0.6)
        scene.play(live.to(1, 2.6))


class TippingPoint(Box):
    manifest = {
        "id": "tipping_point",
        "title": {"en": "Tipping point", "pl": "Punkt krytyczny"},
        "says": {"en": "Push slowly and almost nothing happens, until past the threshold the system rolls into another state.",
                 "pl": "Pchasz powoli i prawie nic się nie dzieje, aż za progiem układ stacza się w inny stan."},
        "good_for": ["threshold", "phase change", "tipping point", "burnout", "crisis", "habit change", "revolution", "neuron firing"],
        "shape": ["threshold", "two stable states", "sudden change"],
        "params": {
            "title": TITLE,
            "push": number(0, 1, 0.6, "Push", "Nacisk", 0.01),
            "push_name": words("push", "Name of the push", "Nazwa nacisku"),
            "before_name": words("old state", "State before", "Stan przed"),
            "after_name": words("new state", "State after", "Stan po"),
            "threshold_name": words("threshold", "Word for the threshold", "Słowo: próg", max=24),
        },
        "example": {"push": 0.7, "push_name": "stress", "before_name": "coping", "after_name": "burnout"},
    }
    # The left valley of x^4/4 - x^2/2 - f x disappears at f = 2 / (3 sqrt 3).
    EDGE, FULL, STEPS = 2 / (3 * np.sqrt(3)), 0.7, 300

    def _setup(self, p):
        area = body(p)
        self.gauge, self.land = area.cut("bottom", 1.0, 0.25)
        self.land = self.land.inset(0.3, 0.0)
        x, track = -1.0, [-1.0]
        for i in range(self.STEPS):
            f = self._force(p, (i + 1) / self.STEPS)
            for _ in range(10):  # rolls downhill at a speed set by the slope
                x -= 0.011 * (x ** 3 - x - f)
            track.append(x)
        # Where it would come to rest, so that the last picture is a settled one.
        f = self._force(p, 1)
        rest = [v.real for v in np.roots([1, 0, -1, -f]) if abs(v.imag) < 1e-6]
        x = max(rest) if f > self.EDGE else min(rest)
        glide = np.linspace(0, 1, 61) ** 2 * (3 - 2 * np.linspace(0, 1, 61))
        track = np.array(track)
        track[-61:] += (x - track[-1]) * glide
        self.track = track
        self.base = [title(p.title)]

    def _force(self, p, u):
        return p.push * self.FULL * min(u / 0.6, 1.0)

    def _height(self, x, f):
        """Screen height of the landscape, for any tilt within the same strip."""
        v = x ** 4 / 4 - x ** 2 / 2 - f * x
        return self.land.y0 + 0.9 + (v + 1.05) / 2.85 * (self.land.h - 1.4)

    def _px(self, x):
        return self.land.cx + np.asarray(x) / 1.75 * self.land.w / 2

    def _draw(self, p, u):
        f, a = self._force(p, u), self.land
        xs = np.linspace(-1.75, 1.75, 141)
        ground = np.stack([self._px(xs), np.minimum(self._height(xs, f), a.y1)], 1)
        x = float(self.track[min(int(round(u * self.STEPS)), self.STEPS)])
        r = 0.27
        slope = (self._height(x + 1e-3, f) - self._height(x - 1e-3, f)) / float(self._px(x + 1e-3) - self._px(x - 1e-3))
        up = np.array([-slope, 1]) / np.hypot(slope, 1)
        ball = np.array([float(self._px(x)), float(self._height(x, f))]) + up * r
        gone = x > 0
        foot = a.y0 + 0.25
        parts = [band(ground, np.stack([ground[:, 0], np.full(len(ground), a.y0 + 0.55)], 1), BLUE, 0.16), line(ground, BLUE, 5),
                 dot(ball, r, RED if gone else GREEN),
                 label(p.before_name, 0.38, MUTED if gone else GREEN, at=(float(self._px(-1)), foot), width=a.w / 2 - 0.6),
                 label(p.after_name, 0.38, RED if gone else MUTED, at=(float(self._px(1)), foot), width=a.w / 2 - 0.6)]
        # The gauge: how hard we push, and where the threshold is.
        g = Area(self.gauge.x0 + 3.6, self.gauge.y0 + 0.12, self.gauge.x1 - 0.3, self.gauge.y0 + 0.48)
        now, edge = f / self.FULL, self.EDGE / self.FULL
        parts += [card(g, FAINT, PANEL, radius=0.08)]
        if now > 0.004:
            parts.append(polygon([(g.x0, g.y0), (g.x0 + g.w * now, g.y0), (g.x0 + g.w * now, g.y1), (g.x0, g.y1)], RED if now > edge else YELLOW, 0.85))
        ex = g.x0 + g.w * edge
        parts += [line([(ex, g.y0 - 0.08), (ex, g.y1 + 0.12)], INK, 4),
                  label(p.threshold_name, 0.28, INK, at=(ex, g.y1 + 0.32), width=4),
                  label(p.push_name, 0.36, YELLOW, at=(g.x0 - 0.25, g.cy), width=3.2, align="right")]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 5.0, linear))


class CompoundGrowth(Box):
    manifest = {
        "id": "compound_growth",
        "title": {"en": "Compounding against steady growth", "pl": "Procent składany kontra stały przyrost"},
        "says": {"en": "Growth on growth looks like nothing at first and then leaves the straight line far behind.",
                 "pl": "Wzrost od wzrostu z początku wygląda na nic, a potem zostawia prostą daleko w tyle."},
        "good_for": ["compound interest", "exponential growth", "habits 1% better", "inflation", "population", "epidemic", "savings"],
        "shape": ["exponential", "comparison", "doubling"],
        "params": {
            "title": TITLE,
            "start": number(1, 1000, 100, "Starting amount", "Kwota na starcie", 1),
            "rate": number(0.5, 30, 8, "Growth per period, %", "Wzrost na okres, %", 0.5),
            "periods": integer(5, 60, 30, "Periods", "Okresy"),
            "compound_name": words("compounding", "Name of the compounding curve", "Nazwa krzywej składanej"),
            "linear_name": words("steady", "Name of the straight line", "Nazwa prostej"),
            "x_label": words("years", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"),
        },
        "example": {"start": 1, "rate": 5, "periods": 60, "compound_name": "a bit better every day",
                    "linear_name": "same effort, no memory", "x_label": "days", "y_label": "skill"},
    }

    def _setup(self, p):
        top, rest = body(p).cut("top", 0.6, 0.05)
        self.x = np.linspace(0, p.periods, 301)
        self.grow = p.start * (1 + p.rate / 100) ** self.x
        self.line = p.start * (1 + p.rate / 100 * self.x)
        self.plot = Plot(rest, (0, p.periods), steady_range([0, self.grow[-1]], zero=True), p.x_label, p.y_label)
        self.double = np.log(2) / np.log(1 + p.rate / 100)
        self.top = top
        self.base = [title(p.title), self.plot.mob]

    def _draw(self, p, u):
        plot = self.plot
        n = max(2, int(u * 300) + 1)
        x, g, s = self.x[:n], self.grow[:n], self.line[:n]
        left, right = self.top.columns(2, 0.4)
        parts = [plot.under(x, g, YELLOW, 0.15, base=s), plot.curve(x, s, BLUE), plot.curve(x, g, YELLOW)]
        # A mark each time the amount has doubled, as long as the marks are far enough apart to read.
        apart = self.double / p.periods * plot.area.w
        k = 1
        while k * self.double <= x[-1] and apart > 0.75 and k < 30:
            at = plot.at(k * self.double, p.start * 2 ** k)
            parts += [dashed((at[0], plot.area.y0), at, MUTED, 2), dot(at, 0.09, INK)]
            if at[1] < plot.area.y1 - 0.35:
                parts.append(label("×2", 0.26, INK, at=(at[0] - 0.12, at[1] + 0.27), width=0.6, align="right"))
            k += 1
        parts += [reading(p.linear_name, fmt(s[-1]), 0.34, BLUE, at=left.center, width=left.w),
                  reading(p.compound_name, fmt(g[-1]), 0.34, YELLOW, at=right.center, width=right.w)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 4.4, linear))


class NetworkSpread(Box):
    manifest = {
        "id": "network_spread",
        "title": {"en": "Spreading through a network", "pl": "Rozprzestrzenianie się w sieci"},
        "says": {"en": "It passes from neighbour to neighbour; a small change in chance or in links decides whether it dies out or reaches everyone.",
                 "pl": "Przechodzi od sąsiada do sąsiada; mała zmiana szansy lub liczby połączeń decyduje, czy wygaśnie, czy dotrze do wszystkich."},
        "good_for": ["epidemic", "viral content", "rumour", "word of mouth", "contagion", "cascade", "innovation adoption"],
        "shape": ["network", "spread", "critical mass"],
        "params": {
            "title": TITLE,
            "people": integer(10, 70, 45, "Nodes", "Węzły"),
            "links": number(1.5, 8, 4, "Links per node", "Połączeń na węzeł", 0.1),
            "chance": number(0, 1, 0.45, "Chance to pass on", "Szansa przekazania", 0.01),
            "start": integer(1, 5, 1, "Where it starts, nodes", "Ile węzłów na starcie"),
            "reached_name": words("reached", "Word for reached", "Słowo: dotarło do"),
        },
        "example": {"people": 60, "links": 4.5, "chance": 0.6, "reached_name": "heard the rumour"},
    }

    def _setup(self, p):
        area = body(p)
        self.foot, field = area.cut("bottom", 0.55, 0.15)
        field = field.inset(0.2)
        rng = np.random.default_rng(8)
        n = p.people
        # Points that keep their distance: each is the best of several candidates.
        pts = [np.array([rng.uniform(field.x0, field.x1), rng.uniform(field.y0, field.y1)])]
        while len(pts) < n:
            trial = np.stack([rng.uniform(field.x0, field.x1, 24), rng.uniform(field.y0, field.y1, 24)], 1)
            gaps = np.min(np.hypot(*(trial[:, None] - np.array(pts)[None]).transpose(2, 0, 1)), axis=1)
            pts.append(trial[int(np.argmax(gaps))])
        pts = np.array(pts)
        # Mostly near neighbours, a few long links: the shortest pairs win, with some luck.
        i, j = np.triu_indices(n, 1)
        length = np.hypot(*(pts[i] - pts[j]).T) * rng.uniform(0.75, 1.35, len(i))
        chosen = np.argsort(length)[:int(round(n * p.links / 2))]
        self.links = [(int(i[k]), int(j[k])) for k in chosen]
        luck = {k: rng.uniform(0, 1, 2) for k in range(len(self.links))}
        near = [[] for _ in range(n)]
        for k, (a, b) in enumerate(self.links):
            near[a].append((b, luck[k][0], k))
            near[b].append((a, luck[k][1], k))
        order = np.argsort(np.hypot(*(pts - np.array(field.center) - (0.6, 0)).T))
        wave = np.full(n, -1)
        front = [int(v) for v in order[:p.start]]
        wave[front] = 0
        self.used, step = {}, 0
        while front:
            step += 1
            new = []
            for a in front:
                for b, draw, k in near[a]:
                    # One chance per link, as in the independent cascade model.
                    if wave[b] < 0 and draw < p.chance:
                        wave[b] = step
                        self.used[k] = (a, b, step)
                        new.append(b)
            front = new
        self.pts, self.wave, self.last = pts, wave, max(int(wave.max()), 1)
        self.r = 0.2 if n < 35 else 0.16
        self.base = [title(p.title), segments([(pts[a], pts[b]) for a, b in self.links], FAINT, 2.5)]

    def _draw(self, p, time):
        done, live = [], []
        for a, b, step in self.used.values():
            s = min(max(time - (step - 1), 0), 1)
            if s <= 0:
                continue
            (done if s >= 1 else live).append((self.pts[a], self.pts[a] + (self.pts[b] - self.pts[a]) * s))
        on = (self.wave >= 0) & (self.wave <= time + 1e-6)
        fresh = on & (self.wave > time - 0.9) & (time < self.last)
        old = on & ~fresh
        count = int(on.sum())
        rest = self.pts[~on]
        parts = [segments(done, ORANGE, 4, 0.8), segments(live, YELLOW, 5)]
        if len(rest):
            parts.append(dots(rest, self.r, "#5B6675"))
        if old.any():
            parts.append(dots(self.pts[old], self.r, ORANGE))
        if fresh.any():
            parts.append(dots(self.pts[fresh], self.r * 1.25, YELLOW))
        parts.append(reading(p.reached_name, f"{count} / {p.people}", 0.4, ORANGE, at=self.foot.center, width=self.foot.w))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.last)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        scene.play(live.to(self.last, min(1.5 + 0.55 * self.last, 4.6), linear))
