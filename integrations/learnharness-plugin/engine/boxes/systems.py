"""Boxes about systems: loops, flows, balance, tipping, growth, contagion."""

import math

import numpy as np

from box import *
from boxes.common import SKETCH, CurveNames, frame_of, ghost_curve, level_line, named_amount, other_side, reference_words, plate, same_scale, settled_from, sketch_word, swings_of, two_words, with_unit


class FeedbackLoop(Box):
    manifest = {
        "id": "feedback_loop",
        "title": {"en": "Feedback loop", "pl": "Pętla sprzężenia zwrotnego"},
        "says": {"en": "The result returns to the cause: a reinforcing loop runs away, a balancing one seeks its target, and a long delay makes it overshoot.",
                 "pl": "Skutek wraca do przyczyny: pętla wzmacniająca ucieka, równoważąca szuka celu, a duże opóźnienie sprawia, że go przestrzeliwuje."},
        "always": {"en": "a balancing loop starts far from its target",
                   "pl": "ostatni krok działa z powrotem na pierwszy; pętla równoważąca zaczyna daleko od celu i sprowadza go z powrotem"},
        "regime": "balancing, gain x delay: under 0.4 calm, 0.6 to 1 overshoots, from 2 swings on",
        "good_for": ["feedback", "homeostasis", "thermostat", "insulin", "habit loop", "vicious circle", "virtuous circle", "delay", "overshoot",
                     "sprzężenie zwrotne", "homeostaza", "termostat", "błędne koło", "nawyk", "opóźnienie", "prysznic", "regulacja"],
        "shape": ["loop", "self-reinforcement", "regulation", "behaviour over time"],
        "params": {
            "title": TITLE,
            "steps": items(["temperature", "sensor", "heater"], "Steps", "Kroki pętli", 2, 5, max=20),
            "kind": choice(["reinforcing", "balancing"], "balancing", "Kind", "Rodzaj pętli"),
            "from_below": switch(False, "Starts below the target", "Zaczyna poniżej celu"),
            "gain": number(0.1, 2, 0.6, "Reaction strength", "Siła reakcji", 0.05),
            "delay": number(0, 4, 1, "Reaction delay", "Opóźnienie reakcji", 0.1),
            "level_name": words("level", "What rises and falls", "Co rośnie i spada"),
            "target_name": words("target", "Name of the target", "Nazwa celu", max=24),
            "x_label": words("time", "Horizontal axis", "Oś pozioma"),
            "back_name": words("brings it back", "What the last step does to the first", "Co ostatni krok robi z pierwszym", max=24, used_when={"kind": ["balancing"]}),
        },
        "facts": {
            "overshoot": fact("how far it swings past the target", "jak daleko przelatuje za cel", unit="% of the start"),
            "settles_at": fact("time from which it is calm, within the 20 shown", "od kiedy jest spokój, w pokazanych 20"),
            "last_swing": fact("last swing shown against the first one", "ostatnie pokazane wahnięcie względem pierwszego", unit="%"),
            "swings_for_ever": fact("it goes on swinging just as far", "waha się dalej tak samo mocno"),
            "grows_times": fact("growth of a reinforcing loop", "wzrost pętli wzmacniającej", unit="×"),
            "time_at_limit": fact("share of time pressed against a limit", "część czasu przy granicy", max=0.05,
                                  why="the curve is cut flat at its limit; lower gain or delay"),
        },
        "main": ["gain", "delay"], "ghost": ["gain", "delay"],
        "example": {"steps": ["blood sugar", "pancreas", "insulin"], "kind": "balancing", "gain": 0.6, "delay": 1.5,
                    "level_name": "blood sugar", "target_name": "normal"},
    }

    def sentence(self, p):
        if p.kind == "reinforcing":
            return {"en": "The result returns to the cause and strengthens it, so it runs away.", "pl": "Skutek wraca do przyczyny i ją wzmacnia, więc wszystko ucieka coraz szybciej."}
        return {"en": "The result returns to the cause and corrects it: it seeks its target, and a long delay makes it overshoot.", "pl": "Skutek wraca do przyczyny i ją koryguje: układ szuka celu, a duże opóźnienie sprawia, że go przestrzeliwuje."}
    TIME, TARGET, START, POWER = 20.0, 5.0, 9.0, 1.2

    def _start(self, p):
        """A cold room is not a hot one: the same way to the target, from the other side."""
        return 2 * self.TARGET - self.START if p.from_below else self.START

    def _behaviour(self, p, longer=1):
        """x' = g x(t - d) / 4 when reinforcing; x' = -P tanh(g (x(t - d) - target) / P) when balancing.

        A heater or a gland has a greatest power P. It leaves the calm loop as it is, and an unstable one
        becomes a smooth swing of a certain size instead of slamming from wall to wall."""
        n = 2000 * longer
        h, lag = self.TIME / 2000, int(round(p.delay / self.TIME * 2000))
        grow = p.kind == "reinforcing"
        x = np.empty(n + 1)
        x[0] = 0.6 if grow else self._start(p)
        for i in range(n):
            past = x[i - lag] if i >= lag else x[0]
            rate = p.gain / 4 * past if grow else -self.POWER * math.tanh(p.gain * (past - self.TARGET) / self.POWER)
            x[i + 1] = min(x[i] + h * rate, 1e6)
        return np.linspace(0, self.TIME * longer, n + 1), x

    def facts(self, p):
        t, x = self._behaviour(p)
        if p.kind == "reinforcing":
            return {"overshoot": None, "settles_at": None, "last_swing": None, "swings_for_ever": False, "grows_times": round(float(x[-1] / x[0]), 2), "time_at_limit": 0.0}
        far = self.START - self.TARGET
        later, beyond = self._behaviour(p, 3)
        settles = settled_from(later, beyond - self.TARGET, 0.08 * far, self.TIME)
        # Said only of what can be seen: the swings that are drawn, not the limit of the equation (1.57), near which they shrink for long.
        swings = [v for v in swings_of(x - self.TARGET) if v > 0.02 * far]
        steady = len(swings) > 1 and (swings[-1] > 0.9 * swings[0] or swings[-1] > 0.93 * swings[-2] and swings[-1] > 0.7 * swings[0])
        return {"overshoot": round(100 * max(float(x.max()) - self.TARGET if p.from_below else self.TARGET - float(x.min()), 0) / far, 1), "settles_at": None if settles is None else round(settles, 1),
                "last_swing": round(100 * swings[-1] / swings[0], 1) if len(swings) > 1 else None,
                "swings_for_ever": bool(settles is None and steady), "grows_times": None,
                "time_at_limit": round(float(((x <= 0.02) | (x >= 9.98)).mean()), 3)}

    def _setup(self, p):
        area = body(p)
        left, right = area.split(0.47) if narrow() else area.cut("left", 6.3, 0.35)
        balancing = p.kind == "balancing"
        (level_at, target_at), chart = two_words(right, p.level_name, "- - " + p.target_name if balancing else "", 0.3)
        self.plot = Plot(chart, (0, self.TIME), (0, 10), p.x_label, "", x_ticks=False, y_ticks=False, grid=False)
        self.t, self.x = self._behaviour(p)
        grow = p.kind == "reinforcing"
        self.color = RED if grow else GREEN
        steps = p.steps
        n = len(steps)
        w, hh = (1.35 if narrow() else 1.18 if n < 5 else 1.02), (0.46 if narrow() else 0.62 if max(map(len, steps)) > 16 else 0.44)
        c, rx, ry = left.center, min(left.w / 2 - w - 0.07, 3.0), min(left.h / 2 - 0.5, 2.4)
        angles = [np.pi / 2 - 2 * np.pi * k / n for k in range(n)]
        if n == 2:
            ry = min(ry, 1.5)
        spots = [(c[0] + rx * np.cos(a), c[1] + ry * np.sin(a)) for a in angles]
        self.paths, cards, arrows = [], [], []
        for k in range(n):
            a0, a1 = angles[k], angles[k] - 2 * np.pi / n
            arc = np.array([(c[0] + rx * np.cos(a), c[1] + ry * np.sin(a)) for a in np.linspace(a0, a1, 121)])
            out = _outside(arc, spots[k], w + 0.08, hh + 0.08) & _outside(arc, spots[(k + 1) % n], w + 0.08, hh + 0.08)
            self.paths.append(arc)
            if out.sum() > 3:
                arrows.append(arrow_on(arc[out], ORANGE if balancing and k == n - 1 else self.color, 6 if balancing and k == n - 1 else 4))
            spot = spots[k]
            cards += [card(Area(spot[0] - w, spot[1] - hh, spot[0] + w, spot[1] + hh), self.color),
                      label(steps[k], 0.32, INK, at=spot, width=2 * w - 0.14, height=2 * hh - 0.06)]
        self.cover = [(*spot, w, hh) for spot in spots]
        self.base = [title(p.title), *arrows]
        # What a round does: it adds to itself, or it works against itself. "Less hot water, so the head gets warm" would be read off an arrow
        # that says nothing, so the last one of a balancing loop says what it does, in its own color.
        self.over = [*cards, *([ring(c, 0.36, self.color, 3), label("+", 0.56, self.color, at=c, weight="SemiBold")] if grow else self._back(p, c, self.paths[-1], left)), self.plot.mob]
        a = self.plot.area
        self.over.append(label(p.level_name, 0.3, self.color, **level_at))
        if not grow:
            y = float(self.plot.py(self.TARGET))
            self.over += [dashed((a.x0, y), (a.x1, y), MUTED),
                          label("- - " + p.target_name, 0.3, MUTED, **target_at)]
        self.names = CurveNames(self, self.plot, (self.t, self.x), self._behaviour(other_side(self)) if other_side(self) else None, self.color)
        if other_side(self):
            self.over += [ghost_curve(self.plot, *self._behaviour(other_side(self))), *self.names.still]

    def _back(self, p, c, arc, area):
        """The words of the closing arrow, inside the ring or outside it, whole and as near to their arrow as the cards leave room."""
        middle, best = np.array(arc[60]), None
        for wide in (2.7, 2.1, 1.8, 1.6):
            word = label(p.back_name, 0.34, ORANGE, width=wide, lines=3, weight="SemiBold")
            if word.cut or not len(word.submobjects):
                continue
            half = np.array([word.get_width() / 2 + 0.08, word.get_height() / 2 + 0.06])
            for s in sorted([*np.linspace(0.92, 0, 24), *np.linspace(1.08, 2, 24)], key=lambda s: abs(1 - s)):
                at = np.array(c) + (middle - c) * s
                if (np.abs(at - area.center) > np.array([area.w, area.h]) / 2 - half).any() or any((np.abs(at - (x, y)) < half + (w, h)).all() for x, y, w, h in self.cover) or any((np.abs(np.asarray(path) - at) < half).all(1).any() for path in self.paths):
                    continue
                far = abs(1 - s) + 2 * ("- " in word.text)          # a word cut in two only where there is no room at all
                if best is None or far < best[0] - 0.05:
                    best = far, word, at
                break
        if best is None:            # no room on that line: anywhere beside the ring, as near as it gets
            for wide in (3.2, 2.4, 1.8):
                word = label(p.back_name, 0.34, ORANGE, width=wide, lines=3, weight="SemiBold")
                half = np.array([word.get_width() / 2 + 0.08, word.get_height() / 2 + 0.06])
                for x in np.arange(area.x0 + half[0], area.x1 - half[0] + 0.01, 0.12):
                    for y in np.arange(area.y0 + half[1], area.y1 - half[1] + 0.01, 0.12):
                        at = np.array([x, y])
                        if any((np.abs(at - (u, v)) < half + (w, h)).all() for u, v, w, h in self.cover):
                            continue
                        far = float(np.hypot(*(at - middle))) + 3 * any((np.abs(np.asarray(path)[::4] - at) < half).all(1).any() for path in self.paths) + 9 * word.cut
                        if best is None or far < best[0]:
                            best = far, word, at
        if best is None:
            return []
        _, word, at = best
        return [word.shift(np.array([*at, 0.0]))]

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
        return [self.plot.curve(t, x, self.color), *self.names.own(t[-1]), *tip]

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
        "says": {"en": "The slowest step sets the pace of the whole line; what comes faster than a step can pass piles up in front of it.",
                 "pl": "Najwolniejszy krok narzuca tempo całości; co przychodzi szybciej, niż dany krok przepuszcza, piętrzy się przed nim."},
        "always": {"en": "all pass the steps in order, each at its steady pace",
                   "pl": "każda rzecz przechodzi wszystkie kroki po kolei; każdy krok ma swoje stałe tempo"},
        "regime": "holds up only what comes faster than a step's speed; starts empty",
        "good_for": ["bottleneck", "throughput", "queue", "theory of constraints", "production line", "rate-limiting step", "enzyme", "team workflow",
                     "wąskie gardło", "przepustowość", "kolejka", "linia produkcyjna", "zator", "korek"],
        "shape": ["pipeline", "constraint", "queue"],
        "params": {
            "title": TITLE,
            "steps": items(["write", "review", "ship"], "Steps", "Kroki", 2, 6, max=18),
            "speeds": items([5, 2, 4], "What each can pass", "Ile przepuszcza każdy krok", 2, 6, item="number"),
            "arriving": number(0, 100000, 4, "Arriving, {unit}", "Ile napływa, {unit}", 0.1, wide=True),
            "result_name": words("comes out", "Word for the result", "Słowo na wynik", max=26),
            "unit": words("per day", "Unit", "Jednostka po liczbie", max=16), **SKETCH,
        },
        "facts": {
            "output": fact("what comes out", "ile wychodzi"), "tightest": fact("the step that holds everything up", "krok, który wstrzymuje resztę"),
            "piles_up": fact("what piles up in front of it, per unit of time", "ile przybywa przed nim w jednostce czasu"),
            "longest_queue_at": fact("the step with the longest queue", "krok z najdłuższą kolejką"),
        },
        "main": ["arriving"], "ghost": [],
        "example": {"steps": ["ideas", "script", "editing", "publishing"], "speeds": [8, 4, 1.5, 6], "arriving": 4,
                    "result_name": "videos out", "unit": "a week"},
    }
    TIME = 7.0

    def _flows(self, p):
        """(pace of each step, what reaches each step and then what comes out, the step that holds up or -1)."""
        n = len(p.steps)
        speeds = [max(abs(float(v)), 1e-9) for v in (list(p.speeds) + [p.speeds[-1]] * n)[:n]]
        flow = [p.arriving]
        for s in speeds:
            flow.append(min(flow[-1], s))
        slow = min(speeds)
        # The first step that cannot keep up with what reaches it; none if everything fits.
        return speeds, flow, speeds.index(slow) if slow < p.arriving else -1

    def facts(self, p):
        speeds, flow, tight = self._flows(p)
        queues = [arrives - leaves for arrives, leaves in zip(flow, flow[1:])]
        return {"output": float(f"{flow[-1]:.6g}"), "longest_queue_at": p.steps[queues.index(max(queues))] if max(queues) > 1e-9 else None, "tightest": p.steps[tight] if tight >= 0 else None,
                "piles_up": round(flow[tight] - speeds[tight], 4) if tight >= 0 else 0.0}

    def _setup(self, p):
        n = len(p.steps)
        self.speeds, self.flow, self.tight = speeds, flow, _ = self._flows(p)
        # How fast simulated time runs depends on the steps alone: twice as much arriving must look like more.
        # Whatever the unit, some 20 things pass while we watch.
        sides = same_scale(self, p)
        usual = max(float(np.mean(np.minimum(v, 3 * min(v)))) for v in (self._flows(q)[0] for q in sides))
        scale = min(2.8 / usual, 7 / max(max(q.arriving for q in sides), 1e-9))
        area = body(p)
        foot, rest = area.cut("bottom", 1.0, 0.1)
        self.slots = rest.columns(n, 0.0)
        # The names first: the walls stand on whatever they need.
        names = [label(name, 0.34, RED if k == self.tight else INK, width=slot.w * 0.94, height=1.7) for k, (slot, name) in enumerate(zip(self.slots, p.steps))]
        tall = max([m.get_height() for m in names if len(m.submobjects)], default=0.4)
        gate = rest.y0 + 0.62 + tall
        top = max(v for q in sides for v in (*self._flows(q)[0], q.arriving))      # both halves of a comparison have one measure
        parts, self.gates = [], []
        for k, (slot, name) in enumerate(zip(self.slots, names)):
            color = RED if k == self.tight else BLUE
            half = 0.18 + 0.72 * min(speeds[k] / top, 1)
            x = slot.cx + slot.w * (0.04 if narrow() else 0.12)
            w = min(0.42, slot.w * 0.2)
            y = (gate + rest.y1) / 2 - 0.15
            self.gates.append((x, y, half, w))
            wall = rest.y1 - 0.2
            parts += [polygon([(x - w, y + half), (x + w, y + half), (x + w, wall), (x - w, wall)], color, 0.35),
                      polygon([(x - w, y - half), (x + w, y - half), (x + w, gate - 0.1), (x - w, gate - 0.1)], color, 0.35),
                      line([(x - w, y + half), (x + w, y + half)], color, 4), line([(x - w, y - half), (x + w, y - half)], color, 4),
                      name.shift(np.array([slot.cx, rest.y0 + 0.5 + tall / 2, 0.0])),
                      label(fmt(speeds[k], within=slot.w * 0.74, size=0.32), 0.32, color, at=(slot.cx, rest.y0 + 0.2), width=slot.w * 0.74)][:5 if p.sketch else 6]
        self.base = [title(p.title), *parts, label(with_unit(p.result_name, p.unit), 0.42, YELLOW, at=foot.center, width=foot.w * 0.6), label(p.sketch_name, 0.32, MUTED, at=(foot.x1, foot.cy), width=foot.w * 0.18, align="right")
                     ] if p.sketch else [title(p.title), *parts,
                     reading(p.result_name, amount(flow[-1], p.unit), 0.42, YELLOW, at=foot.center, width=foot.w)]
        self.y = (gate + rest.y1) / 2 - 0.15
        self._simulate(p, [s * scale for s in speeds], p.arriving * scale)

    def _simulate(self, p, speeds, rate):
        """Things arrive evenly; a step serves one at a time and lets it go to the next queue."""
        count = int(self.TIME * rate) + 1 if rate > 0 else 0
        travel = 0.45
        arrive = np.arange(count) / max(rate, 1e-9)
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
                if x < BODY.x1 + 0.2:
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
        "says": {"en": "A level changes only by what flows in and out; it settles where both are equal.",
                 "pl": "Poziom zmienia się tylko przez dopływ i odpływ i ustala się tam, gdzie są równe."},
        "always": {"en": "steady inflow; each step the same share leaves",
                   "pl": "stały dopływ, a w każdym kroku ubywa ta sama część poziomu; nic innego poziomu nie zmienia"},
        "regime": "settles at 100 x inflow / drain; half-life: drain 50, inflow 0; not for a fixed amount leaving (alcohol)",
        "good_for": ["stock and flow", "accumulation", "savings", "body weight", "drug concentration", "debt", "inventory", "CO2 in the air", "half-life",
                     "dopływ i odpływ", "stężenie leku", "oszczędności", "waga ciała", "dług", "kofeina", "okres półtrwania", "gromadzenie"],
        "shape": ["reservoir", "accumulation", "steady state"],
        "params": {
            "title": TITLE,
            "stock_name": words("level", "What accumulates", "Co się gromadzi", max=30),
            "in_name": words("inflow", "Name of the inflow", "Nazwa dopływu", max=24),
            "out_name": words("outflow", "Name of the outflow", "Nazwa odpływu", max=24),
            "inflow": number(0, 100000, 8, "{in_name}: each time", "{in_name}: ile za każdym razem", 0.5, wide=True),
            "drain": number(0, 95, 12, "{out_name}: % lost each time", "{out_name}: jaka część za każdym razem, %", 0.5),
            "start": number(0, 100000, 10, "{stock_name} at the start", "{stock_name} na starcie", 1, wide=True),
            "steps": integer(2, 365, 30, "Steps", "Ile kroków"),
            "unit": words("", "Unit", "Jednostka", max=10), "reference": reference_words(),
            "settles_name": words("settles here", "Word at the level it settles at", "Słowo przy poziomie, na którym się ustala", max=22, used_when={"sketch": [True, False]}),
            "x_label": words("time", "Horizontal axis", "Oś pozioma"), **SKETCH,
        },
        "facts": {
            "end": fact("level at the end", "poziom na końcu"), "settles_at": fact("level it settles at", "poziom, na którym się ustala"),
            "way_done": fact("part of the way to that level", "jaka część drogi do tego poziomu", unit="%"),
            "half_way_after": fact("steps for half of the way", "po ilu krokach połowa drogi"), "rises": fact("the level rises", "poziom rośnie"),
            "falls": fact("the level falls", "poziom spada"), "of_reference": fact("level at the end, part of the reference amount", "poziom na końcu jako część wielkości odniesienia", unit="%"),
        },
        "main": ["inflow", "drain", "start"], "ghost": ["inflow", "drain", "start"],
        "example": {"stock_name": "caffeine in the blood", "in_name": "coffee", "out_name": "liver", "inflow": 10, "drain": 15,
                    "start": 0, "x_label": "hours"},
    }

    def _level(self, p, t):
        """After every whole step exactly (level before) x (1 - drain) + inflow, with a smooth line between the steps."""
        share, t = p.drain / 100, np.asarray(t, dtype=float)
        if share < 1e-9:
            return p.start + p.inflow * t
        settle = p.inflow / share
        return settle + (p.start - settle) * (1 - share) ** t

    def facts(self, p):
        share, end = p.drain / 100, float(self._level(p, p.steps))
        settle = p.inflow / share if share > 1e-9 else None
        still = settle is None or abs(settle - p.start) < 1e-9       # there is no way to go
        known = named_amount(p, p.stock_name)
        return {"end": round(end, 2), "settles_at": None if settle is None else round(settle, 2),
                "way_done": None if still else round(100 * (1 - (1 - share) ** p.steps), 1),
                "half_way_after": None if still else round(math.log(0.5) / math.log(1 - share), 1), "rises": bool(end > p.start + 1e-9), "falls": bool(end < p.start - 1e-9),
                "of_reference": round(100 * end / known[0], 1) if known and known[0] > 0 else None}

    def remarks(self, p):
        return [f"reference is {p.reference!r}: it needs a number, as in 'formerly 100'"] if p.reference and not named_amount(p) else []

    def _setup(self, p):
        sides = same_scale(self, p)
        self.t = np.linspace(0, p.steps, 401)
        self.y = self._level(p, self.t)
        tallest = max(1e-9, *(float(self._level(q, self.t).max()) for q in sides))
        self.settle = p.inflow / (p.drain / 100) if p.drain > 0 else 1e9
        if self.settle < 1.35 * tallest:
            tallest = max(tallest, self.settle)
        self.known = named_amount(p, p.stock_name)
        tallest = max(tallest, *(1.1 * known[0] for q in sides if (known := named_amount(q, q.stock_name))), 0)
        self.top = steady_range([0, tallest * 1.04], zero=True)[1] if tallest > 1e-6 else 1.0       # an empty tank has an axis too
        flows = [max(q.inflow, q.drain / 100 * float(self._level(q, self.t).max())) for q in sides]
        self.widest = max(steady_range([0, max(flows)], zero=True)[1], 1e-9)
        self.mark = []
        area = body(p)
        if narrow():
            left, right = area.split(0.5, 0.25)
        else:
            left, right = area.cut("left", 5.4, 0.3)
        self.plot = Plot(right, (0, p.steps), (0, self.top), p.x_label, with_unit(p.stock_name, p.unit), y_ticks=not p.sketch, corner=sketch_word(p))
        half = 1.35
        room = 0.72 if narrow() else 1.15
        cx = left.x0 + (2.0 if narrow() else 1.6)
        self.tank = Area(cx - half, left.y0 + room, cx + half, left.y1 - room)
        self.left = left
        self.base = [title(p.title), self.plot.mob]
        self.names = CurveNames(self, self.plot, (self.t, self.y), (self.t, self._level(other_side(self), self.t)) if other_side(self) else None, BLUE)
        if other_side(self):
            self.base += [ghost_curve(self.plot, self.t, self._level(other_side(self), self.t)), *self.names.still]
        curves_ = [(self.t, q_y) for q_y in (self.y, *([self._level(other_side(self), self.t)] if other_side(self) else []))]
        taken = [frame_of(m) for m in (*self.names.still, *self.names.own()) if len(m.submobjects)]
        if self.known and self.known[0] > 0:
            self.base += (drawn := level_line(self.plot, *self.known, INK, curves_, taken))
            taken += [frame_of(m) for m in drawn if len(m.submobjects)]
            y = self._height(self.known[0])
            self.mark = [dashed((self.tank.x0 - 0.2, y), (self.tank.x1 + 0.2, y), INK, 3.5)]
        apart = not self.known or abs(self.settle - self.known[0]) > 0.02 * self.top
        if self.settle <= self.top and apart and abs(self.settle - p.start) > 0.02 * self.top:
            self.base += level_line(self.plot, self.settle, p.settles_name, GREEN, curves_, taken, dash=False)

    def _height(self, level):
        """The place of a level in the tank, on the same scale as the axis beside it."""
        return self.tank.y0 + 0.05 + (self.tank.h - 0.1) * min(level / self.top, 1)

    def _draw(self, p, u):
        t = u * p.steps
        level = float(self._level(p, t))
        k = self.tank
        height = self._height(level)
        out = level * p.drain / 100
        parts = []
        if height > k.y0 + 0.06:
            parts.append(polygon([(k.x0 + 0.05, k.y0 + 0.05), (k.x1 - 0.05, k.y0 + 0.05), (k.x1 - 0.05, height), (k.x0 + 0.05, height)], BLUE, 0.6))
        parts.append(line([(k.x0, k.y1), (k.x0, k.y0), (k.x1, k.y0), (k.x1, k.y1)], INK, 5))
        parts += self.mark
        above, below = (0.6, 0.6) if narrow() else (0.75, 0.65)
        for flow, color, y0, y1 in ((p.inflow, GREEN, k.y1 + above, max(height, k.y0 + 0.1)), (out, ORANGE, k.y0 - 0.05, k.y0 - below)):
            if flow <= 1e-3 * self.widest:
                continue
            half = 0.03 + 0.4 * min(flow / self.widest, 1)
            parts.append(polygon([(k.cx - half, y0), (k.cx + half, y0), (k.cx + half, y1), (k.cx - half, y1)], color, 0.6))
            # Light bands travel down the stream so that it visibly flows.
            shift = (u * 24) % 1
            length = y0 - y1
            bands = [y0 - (j + shift) * 0.42 for j in range(int(length / 0.42) + 1)]
            parts.append(segments([[(k.cx - half * 0.8, y), (k.cx + half * 0.8, y)] for y in bands if y1 + 0.05 < y < y0 - 0.02], INK, 2, 0.5))
        x = k.cx + 0.6
        wide = self.left.x1 - x
        high = 0.72 if narrow() else 1.0
        for name, sign, flow, color, y in ((p.in_name, "+", p.inflow, GREEN, k.y1 + (0.32 if narrow() else 0.55)), (p.out_name, "−", out, ORANGE, k.y0 - (0.36 if narrow() else 0.55))):
            at = dict(at=(x, y), width=wide, align="left", height=high)
            parts.append(label(name, 0.32, color, lines=2, **at) if p.sketch else reading(name, (sign if flow else "") + fmt(whole_things(flow, p.unit)), 0.32, color, **at))
        if not p.sketch:
            number_ = amount(whole_things(level, p.unit), p.unit, self.left.x1 - k.x1 - 0.25, 0.44)
            parts.append(label(number_, 0.44, INK, at=(k.x1 + 0.25, min(max(height, k.y0 + 0.5), k.y1 - 0.5)), width=self.left.x1 - k.x1 - 0.25, align="left", height=1.0))
        n = max(2, int(u * 400) + 1)
        parts += [self.plot.curve(self.t[:n], self.y[:n], BLUE), *self.names.own(t), dot(self.plot.at(t, level), 0.1, YELLOW)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 4.6, linear))


class DisturbanceResponse(Box):
    manifest = {
        "id": "disturbance_response",
        "title": {"en": "A push, then the answer to it", "pl": "Zaburzenie i odpowiedź na nie"},
        "says": {"en": "Something pushes a level away once; how strong and how late the answer is decides how it comes back.",
                 "pl": "Coś raz wytrąca poziom z równowagi; od tego, jak silna i jak późna jest odpowiedź, zależy, jak wróci."},
        "always": {"en": "it jumps at once; only the answer brings it back, then fades to zero",
                   "pl": "jedno pchnięcie: poziom skacze od razu; z powrotem sprowadza go tylko odpowiedź, która potem wygasa do zera"},
        "regime": "swings past when strength x delay > 0.25. Not for a lasting loss, nor a gradual fall",
        "good_for": ["blood sugar after a meal", "insulin", "fever", "shock and recovery", "stress response", "homeostasis", "central bank", "immune response", "training and recovery", "blood loss", "supply shock", "sudden drop",
                     "cukier po posiłku", "insulina", "gorączka", "reakcja na stres", "powrót do normy", "zaburzenie", "homeostaza", "odporność", "trening i regeneracja", "nagły spadek", "szok"],
        "shape": ["event and response", "return to normal", "behaviour over time", "delay"],
        "params": {
            "title": TITLE,
            "push": number(-100, 100, 60, "{event_name}, below 0 = down", "{event_name}: jak mocno, poniżej 0 = w dół", 1),
            "strength": number(0, 1, 0.5, "{answer_name}: how strong", "{answer_name}: jak silnie", 0.05),
            "delay": number(0.2, 10, 1, "{answer_name}: how late", "{answer_name}: jak późno", 0.1),
            "normal": number(0, 100000, 100, "{normal_name}", "{normal_name}", 1, wide=True),
            "span": integer(5, 60, 20, "Time shown", "Jak długo patrzymy"),
            "event_name": words("event", "Name of the event", "Nazwa zdarzenia", max=24),
            "level_name": words("level", "What is pushed", "Co zostaje wytrącone"),
            "answer_name": words("response", "Name of the answer", "Nazwa odpowiedzi"),
            "normal_name": words("normal", "Word for normal", "Słowo: norma", max=24),
            "x_label": words("time", "Horizontal axis", "Oś pozioma"), **SKETCH,
        },
        "facts": {
            "peak": fact("highest level", "najwyższy poziom"), "lowest_after": fact("lowest level after the push", "najniższy poziom po zaburzeniu"),
            "back_at": fact("time from which it stays near normal, within the time shown", "od kiedy zostaje blisko normy, w pokazanym czasie"),
            "dips_below": fact("it swings past normal to the other side", "przelatuje na drugą stronę normy"),
            "starts_up": fact("the push is upwards", "pchnięcie jest w górę"), "overshoots_to": fact("furthest level on the other side of normal", "najdalszy poziom po drugiej stronie normy"),
            "answer_left": fact("the answer at the end, against its peak", "odpowiedź na końcu względem jej szczytu", unit="%"),
        },
        "main": ["push", "strength", "delay"], "ghost": ["push", "strength", "delay"],
        "example": {"push": 60, "strength": 0.6, "delay": 1.2, "normal": 90, "span": 12, "event_name": "meal", "level_name": "blood sugar, mg/dl",
                    "answer_name": "insulin", "normal_name": "normal", "x_label": "half hours"},
    }

    def sentence(self, p):
        return {"en": "Something pushes a level away once; without an answer it does not come back.", "pl": "Coś raz wytrąca poziom z równowagi; bez odpowiedzi już nie wraca."} if p.strength <= 0 else super().sentence(p)

    def _course(self, p, longer=1):
        """x' = -strength y, y' = (x - y) / delay, from x = push and y = 0. Exact, from the eigenvalues.
        The answer is given as it works against the push: above zero while it pulls the level back."""
        t = np.linspace(0, p.span * longer, 1200 * longer + 1)
        s, d = p.strength, p.delay
        # x'' + x'/d + (s/d) x = 0 with x(0) = push, x'(0) = 0.
        half, inside = 1 / (2 * d), 1 / (4 * d * d) - s / d
        if abs(inside) < 1e-9:
            x = np.exp(-half * t) * (1 + half * t)
            v = -half * half * t * np.exp(-half * t)
        elif inside > 0:
            r = math.sqrt(inside)
            a, b = -half + r, -half - r
            x = (a * np.exp(b * t) - b * np.exp(a * t)) / (a - b)
            v = a * b * (np.exp(b * t) - np.exp(a * t)) / (a - b)
        else:
            w = math.sqrt(-inside)
            x = np.exp(-half * t) * (np.cos(w * t) + half / w * np.sin(w * t))
            v = -np.exp(-half * t) * (half * half / w + w) * np.sin(w * t)
        y = -v / s if s > 1e-9 else 1 - np.exp(-t / d)
        return t, p.push * x, abs(p.push) * y

    def facts(self, p):
        t, x, y = self._course(p)
        later, beyond, _ = self._course(p, 4)
        back = settled_from(later, beyond, 0.05 * abs(p.push) + 1e-12, p.span)
        other = float(x.min() if p.push > 0 else x.max())       # the end on the far side of normal
        past = abs(other) > 0.01 * abs(p.push) and other * p.push < 0
        return {"peak": round(p.normal + max(float(x.max()), 0.0), 2), "lowest_after": round(p.normal + float(x.min()), 2),
                "back_at": None if back is None else round(back, 2), "dips_below": past, "starts_up": p.push > 0 if p.push else None,
                "overshoots_to": round(p.normal + other, 2) if past else None,
                "answer_left": round(100 * float(y[-1] / np.abs(y).max()), 1) if np.abs(y).max() > 1e-9 else None}

    def _setup(self, p):
        self.before = 0.13 * p.span
        self.t, self.x, self.y = self._course(p)
        sides = [(q, *self._course(q)) for q in same_scale(self, p)]
        (level_at, normal_at), area = two_words(body(p), p.level_name, "- - " + p.normal_name, 0.32)
        upper, lower = area.cut("bottom", area.h * 0.34, 0.12)[::-1]
        span = (-self.before, p.span)
        seen = [v for q, _, x, _ in sides for v in (q.normal, q.normal + x.min(), q.normal + x.max())]
        level = steady_range([*seen, max(seen) + 0.18 * (max(seen) - min(seen))])     # with room for the event's name
        answer = steady_range([v for q, _, _, y in sides for v in (0, y.min(), y.max())], zero=True)
        margin = 0.0
        for _ in range(2):  # the second time both have the wider margin, so their time axes line up
            self.top = Plot(upper, span, level, "", "", x_ticks=False, y_ticks=not p.sketch, margin=margin)
            self.low = Plot(lower, span, answer, p.x_label, " ", y_ticks=False, margin=margin, corner=sketch_word(p))
            margin = max(self.top.margin, self.low.margin)
        a, normal = self.top.area, float(self.top.py(p.normal))
        zero = float(self.top.px(0))
        self.base = [title(p.title), self.top.mob, self.low.mob, dashed((a.x0, normal), (a.x1, normal), GREEN, 3),
                     label(p.level_name, 0.32, BLUE, **level_at),
                     label("- - " + p.normal_name, 0.32, GREEN, **normal_at),
                     label(p.answer_name, 0.32, ORANGE, at=(self.low.area.x0, lower.y1 - sized(0.3) * 0.67), width=self.low.area.w * (0.7 if p.sketch else 1), align="left")]
        if other_side(self):
            q, t, x, y = sides[1]
            self.base += [ghost_curve(self.top, [*self._still(q), *t], [q.normal, q.normal, *(q.normal + x)]), ghost_curve(self.low, t, y)]
        own = ([-self.before, 0, *self.t], [p.normal, p.normal, *(p.normal + self.x)])
        self.mark = [segments([[(zero, a.y0), (zero, a.y1)]], YELLOW, 3, 0.8),
                     label(p.event_name, 0.34, YELLOW, at=(zero + 0.18, a.y1 - sized(0.34) * 0.75), width=a.x1 - zero - 0.3, align="left", weight="SemiBold")]
        self.names = CurveNames(self, self.top, own, ([*self._still(q), *t], [q.normal, q.normal, *(q.normal + x)]) if other_side(self) else None, BLUE, avoid=self.mark)
        self.base += self.names.still

    def _still(self, q):
        return (-self.before, -1e-6)

    def _draw(self, p, now):
        """`now` runs from before the event to the end of what we watch."""
        if now <= 0:
            return [self.top.curve([-self.before, max(now, -self.before + 1e-6)], [p.normal, p.normal], BLUE),
                    dot(self.top.at(now, p.normal), 0.1, YELLOW)]
        n = max(2, int(np.searchsorted(self.t, now, "right")))
        t, x, y = self.t[:n], self.x[:n], self.y[:n]
        return [*self.mark, self.top.curve([-self.before, 0, *t], [p.normal, p.normal, *(p.normal + x)], BLUE), *self.names.own(t[-1]),
                self.low.under(t, y, ORANGE, 0.35), self.low.curve([-self.before, 0, *t], [0, 0, *y], ORANGE, 4),
                dot(self.top.at(t[-1], p.normal + x[-1]), 0.1, YELLOW)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.span)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda now: self._draw(p, now), -self.before)
        scene.add(*self.base, live)
        scene.play(live.to(0, 0.9, linear))
        scene.wait(0.15)
        scene.play(live.to(p.span, 4.0, linear))


class BalancePoint(Box):
    sides = {"falling_name": BLUE, "rising_name": YELLOW}
    manifest = {
        "id": "balance_point",
        "title": {"en": "Where two forces balance", "pl": "Gdzie równoważą się dwie siły"},
        "says": {"en": "One line falls, one rises; they meet at the balance point, and shifting a line moves that point.",
                 "pl": "Jedna linia opada, druga rośnie; spotykają się w punkcie równowagi, a przesunięcie linii przesuwa ten punkt."},
        "always": {"en": "straight lines, crossing in the middle before a shift; no amounts",
                   "pl": "dwie proste, jedna opada, druga rośnie; przed przesunięciem przecinają się w środku; bez liczb"},
        "regime": "slope from 8 is nearly fixed: a shift then moves the other axis",
        "good_for": ["supply and demand", "equilibrium", "price", "trade-off", "optimal effort", "cost against benefit",
                     "popyt i podaż", "równowaga", "cena", "kompromis", "koszt i korzyść", "rynek"],
        "shape": ["equilibrium", "crossing lines", "shift"],
        "params": {
            "title": TITLE,
            "falling_name": words("demand", "Falling line", "Linia opadająca", max=28),
            "rising_name": words("supply", "Rising line", "Linia rosnąca", max=28),
            "falling_shift": number(-3, 3, 1.5, "{falling_name}: up or down", "{falling_name}: więcej lub mniej", 0.1),
            "rising_shift": number(-3, 3, 0, "{rising_name}: up or down", "{rising_name}: linia w górę lub w dół", 0.1),
            "falling_slope": number(0.1, 10, 0.8, "{falling_name}: steepness", "{falling_name}: stromość", 0.1),
            "rising_slope": number(0.1, 10, 0.7, "{rising_name}: steepness", "{rising_name}: stromość", 0.1),
            "x_label": words("quantity", "Horizontal axis", "Oś pozioma"), "y_label": words("price", "Vertical axis", "Oś pionowa"),
        },
        "facts": {
            "x_before": fact("crossing before, across (0 to 10)", "przecięcie przed, w poziomie (0 do 10)"), "y_before": fact("crossing before, up", "przecięcie przed, w pionie"),
            "x_after": fact("crossing after, across (0 to 10)", "przecięcie po, w poziomie (0 do 10)", min=0, max=10, why="the lines cross outside the picture; use smaller shifts or steeper lines"),
            "y_after": fact("crossing after, up (0 to 10)", "przecięcie po, w pionie (0 do 10)", min=0, max=10, why="the lines cross outside the picture; use smaller shifts"),
        },
        "main": ["falling_shift", "rising_shift"], "ghost": ["falling_shift", "rising_shift", "falling_slope", "rising_slope"],
        "example": {"falling_name": "energy left", "rising_name": "deadline pressure", "falling_shift": -1.5,
                    "x_label": "hours of work", "y_label": "strength"},
    }

    def _lines(self, p, s=1.0):
        """(shift and slope of the falling line, the same of the rising one) when a share s of the shift is done.
        Both lines pass through (5, 5) before any shift, whatever their steepness."""
        return (p.falling_shift * s, p.falling_slope), (p.rising_shift * s, p.rising_slope)

    def _meet(self, lines):
        (fall, down), (rise, up) = lines
        x = 5 + (fall - rise) / (down + up)
        return x, 5 + fall - down * (x - 5)

    def facts(self, p):
        (x0, y0), (x1, y1) = self._meet(self._lines(p, 0)), self._meet(self._lines(p))
        return {"x_before": round(x0, 2), "y_before": round(y0, 2), "x_after": round(x1, 2), "y_after": round(y1, 2)}

    def _setup(self, p):
        area = body(p)
        self.side = 0.0 if narrow() else 2.3
        words_ = []
        if narrow():        # no room beside the lines
            (fall_at, rise_at), area = two_words(area, p.falling_name, p.rising_name, 0.34)
            words_ = [label(p.falling_name, 0.34, BLUE, **fall_at), label(p.rising_name, 0.34, YELLOW, **rise_at)]
        self.plot = Plot(area.cut("right", self.side)[1] if self.side else area, (0, 10), (0, 10), p.x_label, p.y_label, ticks=False, grid=False)
        self.start = [title(p.title), self.plot.mob, *words_]
        # What it is measured against: the lines before the shift. A comparison comes on top of that and never replaces it.
        self.old = self._lines(p, 0)
        self.crossings = self._other_side(p) if other_side(self) else ([], [])

    def _other_side(self, p):
        """(the other side's lines, its crossing and the way there; the names of both crossings)."""
        q, plot = other_side(self), self.plot
        start, here, there = (plot.at(*self._meet(v)) for v in (self.old, self._lines(p), self._lines(q)))
        still = [self._line(*line_, way, GHOST, 4) for line_, mine, way in zip(self._lines(q), self._lines(p), (-1, 1)) if line_ != mine]
        if np.hypot(there[0] - start[0], there[1] - start[1]) > 0.6:
            still.append(arrow(start, there, GHOST, 5, buff=0.2))
        still.append(dot(there, 0.14, GHOST))
        # Each name stands on the side of its dot that is turned away from the other dot, and clear of the lines.
        a, names = plot.area, []
        right = here[0] > there[0] + 1e-6 or (abs(here[0] - there[0]) <= 1e-6 and here[1] <= there[1])
        for (x, y), text, color, way in ((here, self.versus.name, GREEN, 1 if right else -1), (there, self.versus.other, GHOST, -1 if right else 1)):
            room = (a.x1 - x if way > 0 else x - a.x0) - 0.4
            word = label(text, 0.34, color, at=(x + way * 0.35, y), width=min(max(room, 1.6), 3.4), lines=2, align="left" if way > 0 else "right", weight="SemiBold")
            names.append(plate(word))
        return [*still, *names[1]], names[0]

    def _line(self, shift, slope, way, color, width=5, opacity=1.0):
        x = np.linspace(0, 10, 401)
        return self.plot.curve(x, 5 + shift + way * slope * (x - 5), color, width, opacity)

    def _draw(self, p, s):
        plot, a = self.plot, self.plot.area
        now = tuple(tuple(o + (n - o) * s for o, n in zip(old, new)) for old, new in zip(self.old, self._lines(p)))
        parts = []
        moved = [abs(n[0] - o[0]) + abs(n[1] - o[1]) > 0.05 for n, o in zip(now, self.old)]
        if any(moved) or other_side(self):
            for (shift, slope), way, color, own in zip(self.old, (-1, 1), (BLUE, YELLOW), moved):
                if own:
                    parts.append(self._line(shift, slope, way, color, 3, 0.45))
            parts.append(ring(plot.at(*self._meet(self.old)), 0.15, INK, 3))
        parts += self.crossings[0]
        parts += [self._line(*line_, way, color) for line_, way, color in zip(now, (-1, 1), (BLUE, YELLOW))]
        mx, my = self._meet(now)
        at = plot.at(mx, my)
        parts += [dashed((at[0], a.y0), at, INK, 2.5, opacity=0.6), dashed((a.x0, at[1]), at, INK, 2.5, opacity=0.6)]
        old = plot.at(*self._meet(self.old))
        if np.hypot(at[0] - old[0], at[1] - old[1]) > 0.6:
            parts.append(arrow(old, at, GREEN, 5, buff=0.2))
        parts.append(dot(at, 0.15, GREEN))
        if s >= 1:
            parts += self.crossings[1]
        if self.side:
            # Names stand at the right ends of the lines, pushed apart if the ends come close.
            ends = []
            for (shift, slope), way in zip(now, (-1, 1)):
                xs = np.linspace(0, 10, 401)
                ys = 5 + shift + way * slope * (xs - 5)
                inside = np.nonzero((ys >= 0) & (ys <= 10))[0]
                ends.append((float(plot.px(xs[inside[-1]])), float(plot.py(ys[inside[-1]]))) if len(inside) else at)
            ys = spread([min(max(e[1], a.y0 + 0.45), a.y1 - 0.3) for e in ends], 0.8, a.y0 + 0.45, a.y1 - 0.3)
            for (ex, _), y, name, color in zip(ends, ys, (p.falling_name, p.rising_name), (BLUE, YELLOW)):
                parts.append(label(name, 0.34, color, at=(ex + 0.15, y), width=min(BODY.x1 + 0.15 - ex, 3.5), lines=3, align="left"))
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
        "says": {"en": "Almost nothing happens, until past a threshold it rolls into another state.",
                 "pl": "Pchasz powoli i prawie nic się nie dzieje, aż za progiem układ stacza się w inny stan."},
        "always": {"en": "past the threshold it goes there and stays",
                   "pl": "dwa stany spoczynku; za progiem przechodzi do drugiego i sam z niego nie wraca"},
        "regime": "tips above 0.55. Not for what goes back once the push is gone (ice, a nerve signal)",
        "good_for": ["threshold", "tipping point", "burnout", "crisis", "habit change", "revolution", "point of no return",
                     "próg", "punkt krytyczny", "wypalenie", "kryzys", "rewolucja", "nagła zmiana", "nie ma powrotu"],
        "shape": ["threshold", "two stable states", "sudden change"],
        "params": {
            "title": TITLE,
            "push": number(0, 1, 0.6, "{push_name}", "{push_name}", 0.01),
            "push_name": words("push", "Name of the push", "Nazwa nacisku", max=32),
            "before_name": words("old state", "State before", "Stan przed", max=32),
            "after_name": words("new state", "State after", "Stan po", max=32),
            "threshold_name": words("threshold", "Word for the threshold", "Słowo: próg", max=24),
        },
        "facts": {"tipped": fact("it has passed into the second state", "przeszło w drugi stan"),
                  "of_threshold": fact("the push against the threshold", "nacisk względem progu", unit="%")},
        "main": ["push"], "ghost": [],
        "example": {"push": 0.7, "push_name": "stress", "before_name": "coping", "after_name": "burnout"},
    }
    # The left valley of x^4/4 - x^2/2 - f x disappears at f = 2 / (3 sqrt 3).
    EDGE, FULL, STEPS = 2 / (3 * np.sqrt(3)), 0.7, 300

    def facts(self, p):
        return {"tipped": bool(p.push * self.FULL > self.EDGE), "of_threshold": round(float(100 * p.push * self.FULL / self.EDGE), 1)}

    def _setup(self, p):
        area = body(p)
        self.gauge, self.land = area.cut("bottom", 1.65 if narrow() else 1.0, 0.25)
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
        return self.land.y0 + 1.15 + (v + 1.05) / 2.85 * (self.land.h - 1.65)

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
        foot = a.y0 + 0.36
        parts = [band(ground, np.stack([ground[:, 0], np.full(len(ground), a.y0 + 0.85)], 1), BLUE, 0.16), line(ground, BLUE, 5),
                 dot(ball, r, RED if gone else GREEN),
                 label(p.before_name, 0.38, MUTED if gone else GREEN, at=(float(self._px(-1)), foot), width=a.w / 2 - 0.4, lines=2),
                 label(p.after_name, 0.38, RED if gone else MUTED, at=(float(self._px(1)), foot), width=a.w / 2 - 0.4, lines=2)]
        # The gauge: how hard we push, and where the threshold is.
        z = self.gauge
        g = Area(z.x0 + 0.3, z.y0 + 0.62, z.x1 - 0.3, z.y0 + 1.0) if narrow() else Area(z.x0 + 3.6, z.y0 + 0.12, z.x1 - 0.3, z.y0 + 0.48)
        now, edge = f / self.FULL, self.EDGE / self.FULL
        parts += [card(g, FAINT, PANEL, radius=0.08)]
        if now > 0.004:
            parts.append(polygon([(g.x0, g.y0), (g.x0 + g.w * now, g.y0), (g.x0 + g.w * now, g.y1), (g.x0, g.y1)], RED if now > edge else YELLOW, 0.85))
        ex = g.x0 + g.w * edge
        parts += [line([(ex, g.y0 - 0.08), (ex, g.y1 + 0.12)], INK, 4),
                  label(p.threshold_name, 0.3, INK, at=(ex, g.y1 + 0.36), width=5),
                  label(p.push_name, 0.36, YELLOW, at=(g.cx, z.y0 + 0.22), width=g.w) if narrow() else
                  label(p.push_name, 0.36, YELLOW, at=(g.x0 - 0.25, g.cy), width=3.3, align="right", lines=2)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 5.0, linear))


class CompoundGrowth(Box):
    sides = {"linear_name": BLUE, "compound_name": YELLOW}
    manifest = {
        "id": "compound_growth",
        "title": {"en": "Compounding against steady growth", "pl": "Procent składany kontra stały przyrost"},
        "says": {"en": "Growth on growth: little more than a straight line at first, then further and further ahead of it.",
                 "pl": "Wzrost od wzrostu: z początku niewiele więcej niż prosta, potem coraz dalej przed nią."},
        "always": {"en": "same start and rate; only the curved one grows on its gains",
                   "pl": "obie zaczynają równo i rosną w tym samym tempie; tylko krzywa rośnie też od tego, co już zyskała"},
        "regime": "doubles every 70 / rate periods; not for a loss or growth with a ceiling",
        "good_for": ["compound interest", "exponential growth", "habits 1% better", "inflation", "population", "epidemic", "savings",
                     "procent składany", "wzrost wykładniczy", "odsetki", "inflacja", "oszczędzanie", "podwajanie"],
        "shape": ["exponential", "comparison", "doubling"],
        "params": {
            "title": TITLE,
            "start": number(1, 100000, 100, "At the start", "Ile na starcie", 1, wide=True),
            "rate": number(0.1, 50, 8, "Growth, %", "Wzrost na okres, %", 0.1),
            "periods": integer(2, 120, 30, "How long: {x_label}", "Jak długo: {x_label}"),
            "compound_name": words("compounding", "Name of the compounding curve", "Nazwa krzywej składanej", max=32),
            "linear_name": words("steady", "Name of the straight line", "Nazwa prostej", max=32),
            "x_label": words("years", "Horizontal axis", "Oś pozioma"), "y_label": words("", "Vertical axis", "Oś pionowa"), **SKETCH,
        },
        "facts": {
            "compound_end": fact("the compounding one at the end", "składana na końcu"), "linear_end": fact("the steady one at the end", "stała na końcu"),
            "times_ahead": fact("how many times larger", "ile razy większa", unit="×"), "doubles_every": fact("periods to double", "co ile okresów się podwaja"),
        },
        "main": ["rate", "periods"], "ghost": ["rate", "start"],
        "example": {"start": 1, "rate": 5, "periods": 60, "compound_name": "a bit better every day",
                    "linear_name": "same effort, no memory", "x_label": "days", "y_label": "skill"},
    }

    def _grow(self, p, x):
        return p.start * (1 + p.rate / 100) ** x

    def facts(self, p):
        a, b = self._grow(p, p.periods), p.start * (1 + p.rate / 100 * p.periods)
        return {"compound_end": round(a, 3), "linear_end": round(b, 3), "times_ahead": round(a / b, 2), "doubles_every": round(math.log(2) / math.log(1 + p.rate / 100), 1)}

    def _setup(self, p):
        area = body(p)
        # One reading beside the other, or under it.
        self.top, rest = area.cut("top", sized(0.34) * (2.7 if narrow() else 1.75), 0.05)
        self.x = np.linspace(0, p.periods, 301)
        self.grow = self._grow(p, self.x)
        self.line = p.start * (1 + p.rate / 100 * self.x)
        highest = max(float(self._grow(q, p.periods)) for q in same_scale(self, p))
        self.plot = Plot(rest, (0, p.periods), steady_range([0, highest], zero=True), p.x_label, p.y_label, y_ticks=not p.sketch, corner=sketch_word(p))
        self.double = np.log(2) / np.log(1 + p.rate / 100)
        self.base = [title(p.title), self.plot.mob]
        self.names = CurveNames(self, self.plot, (self.x, self.grow), (self.x, self._grow(other_side(self), self.x)) if other_side(self) else None, YELLOW,
                                also=[(self.x, self.line)])
        if other_side(self):
            self.base += [ghost_curve(self.plot, self.x, self._grow(other_side(self), self.x)), *self.names.still]

    def _draw(self, p, u):
        plot = self.plot
        n = max(2, int(u * 300) + 1)
        x, g, s = self.x[:n], self.grow[:n], self.line[:n]
        left, right = self.top.rows(2)[::-1] if narrow() else self.top.columns(2, 0.4)
        parts = [plot.under(x, g, YELLOW, 0.15, base=s), plot.curve(x, s, BLUE), plot.curve(x, g, YELLOW), *self.names.own(x[-1])]
        # A mark each time the amount has doubled, as long as the marks are far enough apart to read.
        apart = self.double / p.periods * plot.area.w
        k = 1
        while not other_side(self) and k * self.double <= x[-1] and apart > (0.95 if narrow() else 0.75) and k < 30:
            at = plot.at(k * self.double, p.start * 2 ** k)
            parts += [dashed((at[0], plot.area.y0), at, MUTED, 2), dot(at, 0.09, INK)]
            if at[1] < plot.area.y1 - 0.4:
                parts.append(label("×2", 0.3, INK, at=(at[0] - 0.12, at[1] + 0.3), width=0.75, align="right"))
            k += 1
        for name, value, color, slot in ((p.linear_name, s[-1], BLUE, left), (p.compound_name, g[-1], YELLOW, right)):
            parts.append(label(name, 0.34, color, at=slot.center, width=slot.w) if p.sketch else reading(name, fmt(value), 0.34, color, at=slot.center, width=slot.w))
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
        "always": {"en": "one try per drawn link; who has it keeps it",
                   "pl": "przechodzi tylko po narysowanych połączeniach, jedna próba na połączenie; kto ma, ten zatrzymuje, nikt nie zdrowieje ani nie zapomina"},
        "regime": "links x chance: under 1.3 mostly dies out, over 2.3 reaches most",
        "good_for": ["epidemic", "viral content", "rumour", "word of mouth", "contagion", "cascade", "innovation adoption",
                     "epidemia", "wirus", "plotka", "viral", "zarażanie", "rozprzestrzenianie", "poczta pantoflowa"],
        "shape": ["network", "spread", "critical mass"],
        "params": {
            "title": TITLE,
            "people": integer(10, 70, 45, "Nodes", "Węzły"),
            "links": number(1.5, 8, 4, "Links per node", "Połączeń na węzeł", 0.1),
            "chance": number(0, 1, 0.45, "Chance to pass on", "Szansa przekazania", 0.01),
            "start": integer(1, 5, 1, "Nodes at the start", "Ile węzłów na starcie"),
            "draw": integer(1, 20, 1, "Another try (1 = a typical one)", "Inny los przy tej samej szansie (1 = typowy)"),
            "reached_name": words("reached", "Word for reached", "Słowo: dotarło do"),
        },
        "facts": {
            "reached": fact("how many it reached", "do ilu dotarło"), "reached_share": fact("part of all", "część wszystkich", unit="%"),
            "rounds": fact("steps from the start to the last one", "kroków od startu do ostatniego"), "died_out": fact("it died out early", "szybko wygasło"),
            "usually": fact("the usual number over 30 tries (the picture is one try)", "ile zwykle, w 30 próbach (obraz to jedna z nich)"),
            "from_to": fact("8 tries of 10 end between", "8 prób na 10 kończy się między"),
        },
        "main": ["chance", "links", "draw"], "ghost": [],
        "example": {"people": 60, "links": 4.5, "chance": 0.6, "reached_name": "heard the rumour"},
    }

    SHAPE = 1.7               # width over height of the plane in which the network is made
    SEED = 13                 # with this one a small change of the chance decides, as `says` promises

    TRIES = 30

    def _spread(self, p):
        """(places in the plane, links, step at which each was reached or -1, links used). Made apart from the
        picture: neither a title nor the view may change who knows whom. Draw 1 is a typical one: of 30 the one nearest to
        the middle in which anything happens at all; the others are what luck gives."""
        plane, links, near, first, count = self._net(p)
        runs = [self._run(p, near, first, count, k) for k in range(1, self.TRIES + 1)]
        self.sizes = sorted(len(first_) for first_, _ in runs)
        middle = self.sizes[self.TRIES // 2]
        moves = [r for r in runs if len(r[0]) > p.start] or runs
        reached, used = min(moves, key=lambda r: abs(len(r[0]) - middle)) if p.draw == 1 else runs[p.draw - 1]
        wave = np.full(p.people, -1)
        for node, step in reached.items():
            wave[node] = step
        return plane, links, wave, used

    def _net(self, p):
        """(places, links, neighbours of each with the number of the pair, who starts, how many pairs there are)."""
        n, size = p.people, np.array([self.SHAPE, 1.0])
        rng = np.random.default_rng(self.SEED)
        # Points that keep their distance: each is the best of several candidates.
        pts = [rng.uniform(0, 1, 2) * size]
        while len(pts) < n:
            trial = rng.uniform(0, 1, (24, 2)) * size
            gaps = np.min(np.hypot(*(trial[:, None] - np.array(pts)[None]).transpose(2, 0, 1)), axis=1)
            pts.append(trial[int(np.argmax(gaps))])
        pts = np.array(pts)
        # Mostly near neighbours, a few long links: the shortest pairs win, with some luck.
        i, j = np.triu_indices(n, 1)
        length = np.hypot(*(pts[i] - pts[j]).T) * rng.uniform(0.75, 1.35, len(i))
        chosen = np.argsort(length)[:int(round(n * p.links / 2))]
        links = [(int(i[k]), int(j[k])) for k in chosen]
        near = [[] for _ in range(n)]
        for k, (a, b) in enumerate(links):
            near[a].append((b, int(chosen[k]), 0, k))
            near[b].append((a, int(chosen[k]), 1, k))
        # It starts near the middle, with somebody who has neighbours even where links are few: the slider of the links says
        # how many there are on average, and one who has a single link would make every try look dead.
        few = np.bincount(np.concatenate([i[order_ := np.argsort(length)[:n]], j[order_]]), minlength=n)
        order = np.lexsort((np.hypot(*(pts - size / 2).T), few < 2))
        return pts / size, links, near, [int(v) for v in order[:p.start]], len(i)

    @staticmethod
    def _run(p, near, first, count, draw):
        """One try: ({who was reached: at which step}, links used). The luck of a link belongs to the link, so more links or a
        higher chance never reach fewer."""
        luck = np.random.default_rng(100 + draw).uniform(0, 1, (count, 2)).tolist()
        front, wave, used, step = first, dict.fromkeys(first, 0), {}, 0
        while front:
            step += 1
            new = []
            for a in front:
                for b, pair, way, k in near[a]:
                    # One chance per link, as in the independent cascade model.
                    if b not in wave and luck[pair][way] < p.chance:
                        wave[b] = step
                        used[k] = (a, b, step)
                        new.append(b)
            front = new
        return wave, used

    def facts(self, p):
        wave = self._spread(p)[2]
        reached = int((wave >= 0).sum())
        return {"reached": reached, "reached_share": round(100 * reached / p.people, 1), "rounds": int(wave.max()),
                "died_out": bool(reached < max(0.2 * p.people, p.start + 1)),
                "usually": self.sizes[self.TRIES // 2], "from_to": f"{self.sizes[self.TRIES // 10]} - {self.sizes[-1 - self.TRIES // 10]}"}

    def _setup(self, p):
        self.foot, field = body(p).cut("bottom", 0.6, 0.15)
        field = field.inset(0.2)
        plane, self.links, self.wave, self.used = self._spread(p)
        pts = self.pts = plane * (field.w, field.h) + (field.x0, field.y0)
        self.last = max(int(self.wave.max()), 1)
        self.r = 0.2 if p.people < 35 else 0.16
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
