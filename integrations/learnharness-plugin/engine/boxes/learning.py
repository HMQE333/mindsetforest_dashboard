"""Boxes about how machines learn: a small network, the way downhill, a word that listens to others, a filter that slides over a picture."""

import math

import numpy as np

from box import *
from boxes.common import ease, frame_of, plate, same_scale
from boxes.shading import above, border


def _squash(z):
    return 1 / (1 + np.exp(-np.clip(z, -60, 60)))


def _said(value):
    """A number between 0 and 1 as far as anybody reads it."""
    return fmt(round(float(value), 2 if value >= 0.01 else 3))


def _signed(terms):
    """[(3.0, 0.9), (-3.0,)] as "3 × 0.9 − 3 = -0.3": the sign of the first factor of a term stands between the terms, and what is added comes
    before what is taken away. Where all is taken away, one minus stands before all of it."""
    terms = sorted(terms, key=lambda t: t[0] < 0)
    all_minus = terms[0][0] < 0 and len(terms) > 1
    form, values, shape = "", [], []
    for first, *rest in terms:
        minus = first < 0 and not all_minus
        form += ((" − " if minus else " + ") if form else "−" if minus else "") + " × ".join(["{}"] * (1 + len(rest)))
        values += [abs(first), *rest]
        shape.append((-1 if first < 0 else 1, 1 + len(rest)))

    def work(*v):
        total, at = 0.0, 0
        for sign, many in shape:
            total, at = total + sign * math.prod(v[at:at + many]), at + many
        return total

    return written_sum(f"−({form})" if all_minus else form, values, work)


def _on_ground(word):
    """(a patch of the background, the word), so that no line runs through the word."""
    x0, y0, x1, y1 = frame_of(word)
    return card(Area(x0 - 0.05, y0 - 0.05, x1 + 0.05, y1 + 0.05), BG, BG, 1, 0, 0.05), word


def _lit(value):
    """(fill, color of the words on it) of something that is on from 0 to 1."""
    return mix(PANEL, INK, 0.88 * value), BG if value > 0.5 else INK


class NeuralVotes(Box):
    manifest = {
        "id": "neural_votes",
        "title": {"en": "Inside a small neural network", "pl": "Wnętrze małej sieci neuronowej"},
        "says": {"en": "Each neuron adds up weighted inputs: it passes on how far they convince it.",
                 "pl": "Każdy neuron sumuje wejścia pomnożone przez wagi i przekazuje dalej, na ile go przekonały."},
        "always": {"en": "one hidden layer, one answer; line width is the weight, its color the sign",
                   "pl": "jedna warstwa pośrednia, jedna odpowiedź; grubość linii to waga, kolor to jej znak"},
        "regime": "weights are given, not learned; not for many layers: layers",
        "good_for": ["neuron", "perceptron", "weights and bias", "activation", "how a neural network decides", "weighted decision", "sigmoid",
                     "neuron", "wagi i próg", "jak decyduje sieć neuronowa", "funkcja aktywacji", "ważenie argumentów"],
        "shape": ["weighted sum", "threshold", "signals passed on"],
        "params": {
            "title": TITLE,
            "inputs": items(["clouds", "humid air", "wind"], "Inputs", "Wejścia", 2, 3, max=12),
            "first": number(0, 1, 0.9, "Value of input 1", "Wartość wejścia 1", 0.01), "second": number(0, 1, 0.8, "Value of input 2", "Wartość wejścia 2", 0.01),
            "third": number(0, 1, 0.2, "Value of input 3", "Wartość wejścia 3", 0.01),
            "hidden": items(["rain", "storm"], "Middle neurons", "Neurony pośrednie", 1, 3, max=12),
            "weights": items([3, 3, 0, 2, 1, 4], "Weights: all into the first neuron, then the next", "Wagi: najpierw wszystkie do pierwszego neuronu, potem do następnego", 2, 9, item="number"),
            "biases": items([-3, -4], "Their biases", "Ich progi", 1, 3, item="number"),
            "out_weights": items([4, 3], "Weights to the answer", "Wagi do odpowiedzi", 1, 3, item="number"),
            "out_bias": number(-10, 10, -2, "Bias of the answer", "Próg odpowiedzi", 0.5), "answer": words("take an umbrella", "Answer", "Odpowiedź", max=18),
        },
        "facts": {
            "middle": fact("what each middle neuron passes on, 0 to 1", "co przekazuje każdy neuron pośredni, od 0 do 1"),
            "answer": fact("the answer, 0 to 1", "odpowiedź, od 0 do 1"), "convinced": fact("the answer is above one half", "odpowiedź jest powyżej połowy"),
            "moves_most": fact("input whose small change moves the answer most", "wejście, którego mała zmiana najmocniej rusza odpowiedź"),
            "most_say": fact("middle neuron with the largest say", "neuron pośredni, który ma najwięcej do powiedzenia"),
        },
        "main": ["first", "second", "out_bias"], "ghost": [],
        "example": {"inputs": ["price", "reviews", "hurry"], "first": 0.3, "second": 0.9, "third": 0.6, "hidden": ["worth it", "need it"], "weights": [-4, 5, 0, 0, 1, 5], "biases": [-1, -3],
                    "out_weights": [4, 3], "out_bias": -4, "answer": "buy it"},
    }

    @staticmethod
    def _filled(values, n):
        return np.array([float(np.clip(v, -1e9, 1e9)) for v in (list(values) + [0.0] * n)[:n]])

    def _net(self, p):
        """(inputs, weights by neuron, biases, out weights)."""
        n, m = len(p.inputs), len(p.hidden)
        return np.array([p.first, p.second, p.third][:n]), self._filled(p.weights, n * m).reshape(m, n), self._filled(p.biases, m), self._filled(p.out_weights, m)

    def _run(self, p):
        x, w, b, v = self._net(p)
        middle = _squash(w @ x + b)
        return middle, float(_squash(v @ middle + p.out_bias))

    def _loudest(self, p):
        return int(np.argmax(np.abs(self._net(p)[3] * self._run(p)[0])))

    def facts(self, p):
        x, w, b, v = self._net(p)
        middle, out = self._run(p)
        slope = out * (1 - out) * ((v * middle * (1 - middle)) @ w)
        return {"middle": ", ".join(f"{name} {round(float(h), 2):g}" for name, h in zip(p.hidden, middle)), "answer": round(out, 3), "convinced": bool(out > 0.5),
                "moves_most": p.inputs[int(np.argmax(np.abs(slope)))] if np.abs(slope).max() > 1e-4 else None,
                "most_say": p.hidden[self._loudest(p)] if np.abs(v * middle).max() > 0 else None}

    def remarks(self, p):
        n, m = len(p.inputs), len(p.hidden)
        return [f"{name} has {len(p[name])} numbers and needs {want} ({why})" for name, want, why in (
            ("weights", n * m, "one from every input to every middle neuron"), ("biases", m, "one for each middle neuron"), ("out_weights", m, "one for each middle neuron")) if len(p[name]) != want]

    def _setup(self, p):
        area = body(p)
        x, w, b, v = self._net(p)
        self.net, (self.middle, self.out) = (x, w, b, v), self._run(p)
        self.top = self._loudest(p)
        self.most = max(max(np.abs(self._net(q)[1]).max(), np.abs(self._net(q)[3]).max()) for q in same_scale(self, p)) or 1.0
        self.foot, field = area.cut("bottom", 1.45 if narrow() else 0.95, 0.2)
        counts = [len(x), len(b), 1]
        self.pills = []
        for level, count in enumerate(counts):
            row = []
            for k in range(count):
                if narrow():        # from top to bottom
                    high = 1.12
                    wide = 4.4 if level == 2 else min(2.75 + 0.4 * (3 - count), 3.2)
                    cx = field.cx + (k - (count - 1) / 2) * field.w / max(count, 2.0) * (1 if count > 1 else 0)
                    cy = field.y1 - high / 2 - level * (field.h - high) / 2
                else:
                    high, wide = (1.5, 3.7) if level == 2 else (1.2, 2.6)
                    left = (field.x0 + 1.3, field.x0 + 1.3 + (field.w - 6.3) * 0.53 + 1.3, field.x1 - 1.85)[level]
                    pitch = min(field.h / count, 2.1)
                    cx, cy = left, field.cy - (k - (count - 1) / 2) * pitch
                row.append(Area(cx - wide / 2, cy - high / 2, cx + wide / 2, cy + high / 2))
            self.pills.append(row)
        self.links = [(0, i, j, float(w[j, i]), float(w[j, i] * x[i])) for j in range(len(b)) for i in range(len(x))] + [(1, j, 0, float(v[j]), float(v[j] * self.middle[j])) for j in range(len(b))]
        self.loud = max(abs(c) for *_, c in self.links) or 1.0
        lines, grounds, tags = [], [], []
        for level, i, j, weight, _ in self.links:
            a, z = self._ends(level, i, j)
            color = BLUE if weight > 0 else RED
            lines.append(line([a, z], color, 1.5 + 11 * abs(weight) / self.most) if weight else dashed(a, z, MUTED, 2))
            word = label(fmt(weight, within=1.0, size=0.32), 0.32, color if weight else MUTED, at=a + (z - a) * self._share(level), width=1.05, weight="SemiBold")
            ground, word = _on_ground(word)
            grounds.append(ground)
            tags.append(word)
        self.base = [title(p.title), *lines, *grounds, *tags, *[m for k in range(len(x)) for m in self._pill(p, 0, k, 1)]]
        self.still = {}
        self.sums = self._sum(p)

    def _ends(self, level, i, j):
        a, z = self.pills[level][i], self.pills[level + 1][j]
        return (np.array([a.cx, a.y0]), np.array([z.cx, z.y1])) if narrow() else (np.array([a.x1, a.cy]), np.array([z.x0, z.cy]))

    def _share(self, level):
        """Where on the lines their weights stand: there all of them are equally far from each other."""
        if level == 1:
            return 0.5
        n, m = len(self.pills[0]), len(self.pills[1])
        side = 0 if narrow() else 1
        apart = lambda row: abs(row[1].center[side] - row[0].center[side]) if len(row) > 1 else 0.0       # noqa: E731
        a, b = apart(self.pills[0]), apart(self.pills[1])
        return 0.5 if m == 1 or not b else min(max(a / (a + b * m), 0.24), 0.5)

    def _sum(self, p):
        """The whole rule once, for the middle neuron with the largest say: its sum, how far that convinces, what it passes on."""
        x, w, b, _ = self.net
        k = self.top
        terms = [(float(w[k, i]), float(x[i])) for i in range(len(x)) if w[k, i]]
        text = f"{p.hidden[k]}: {_signed([*terms, (float(b[k]),)] if b[k] or not terms else terms)}"
        z, end = float(w[k] @ x + b[k]), _said(self.middle[k])
        f, icon, wide = self.foot, 1.5, text_width(end, 0.42, "SemiBold") + 0.15
        if text_width(text, 0.3) > (f.w if narrow() else f.w - icon - wide - 0.7):      # its yellow edge says whose sum it is
            text = text[len(p.hidden[k]) + 2:]
        if narrow():
            up, low = f.rows(2, 0.05)
            said = label(text, 0.34, INK, at=up.center, width=up.w)
            x0 = f.cx - (icon + 0.3 + wide) / 2
            place = Area(x0, low.y0, x0 + icon, low.y1)
        else:
            long = min(text_width(text, 0.36) + 0.1, f.w - icon - wide - 0.7)
            x0 = f.cx - (long + icon + wide + 0.7) / 2
            said = label(text, 0.36, INK, at=(x0 + long / 2, f.cy), width=long)
            place = Area(x0 + long + 0.35, f.cy - 0.36, x0 + long + 0.35 + icon, f.cy + 0.36)
        t = np.linspace(-6, 6, 40)
        at = lambda s: (place.x0 + (s + 6) / 12 * place.w, place.y0 + 0.08 + float(_squash(np.array(s))) * (place.h - 0.16))      # noqa: E731
        curve = [line([(place.x0, place.y0 + 0.08), (place.x1, place.y0 + 0.08)], FAINT, 2), line([(place.x0, place.y1 - 0.08), (place.x1, place.y1 - 0.08)], FAINT, 2), line([at(s) for s in t], MUTED, 4)]
        held = min(max(z, -6.0), 6.0)
        return [said, *curve, dot(at(held), 0.11, YELLOW), label(end, 0.42, YELLOW, at=(place.x1 + 0.3, place.cy), width=wide, align="left", weight="SemiBold")]

    def _pill(self, p, level, k, on):
        a = self.pills[level][k]
        name = (p.inputs, p.hidden, [p.answer])[level][k]
        value = (self.net[0], self.middle, [self.out])[level][k]
        fill, ink = _lit(float(value) * on)
        looked = level == 1 and k == self.top and on > 0
        upper, lower = a.cut("bottom", a.h * 0.52, 0)
        out = [card(a, YELLOW if looked else GREEN if level == 2 and on else MUTED, fill, 1, 5 if looked or level == 2 else 2.5, a.h / 2)]
        named = clean(name)
        out.append(label(name, 0.36 if level == 2 and not narrow() else 0.32, ink, at=(a.cx, lower.cy - (0 if narrow() else 0.04)), width=a.w - 0.36, weight="SemiBold"))
        if on >= 1 or level == 0:
            out.append(label(_said(value), 0.4 if level < 2 or narrow() else 0.5, ink, at=(a.cx, upper.cy + 0.06) if named else a.center, width=a.w - 0.4, weight="SemiBold"))
        if level:
            bias = float(self.net[2][k]) if level == 1 else float(p.out_bias)
            if bias:            # what it adds by itself hangs on its lower edge
                text = ("+" if bias > 0 else "") + fmt(bias, within=0.9, size=0.32)
                wide = min(text_width(text, 0.32, "SemiBold"), 1.2) + 0.24
                tag = Area(a.x1 - 0.1 - wide, a.y0 - sized(0.32) * 0.62, a.x1 - 0.1, a.y0 + sized(0.32) * 0.62)
                color = BLUE if bias > 0 else RED
                out += [card(tag, color, BG, 1, 2.5, 0.1), label(text, 0.32, color, at=tag.center, width=wide - 0.1, weight="SemiBold")]
        return out

    END = 3.4

    def _draw(self, p, t):
        """0 to 1: on the way to the middle; there they light up; 1.7 to 2.7: on the way to the answer."""
        parts, moving = [], {}
        for level, i, j, weight, carried in self.links:
            s = t - (0, 1.7)[level]
            if 0 < s < 1 and carried:
                a, z = self._ends(level, i, j)
                moving.setdefault(BLUE if carried > 0 else RED, []).append((a + (z - a) * ease(s), 0.09 + 0.13 * abs(carried) / self.loud))
        for color, spots in moving.items():
            for at, r in spots:
                parts += [dot(at, r + 0.04, BG), dot(at, r, color)]
        for level, start in ((1, 1.0), (2, 2.7)):
            on = ease((t - start) / 0.4)
            for k in range(len(self.pills[level])):
                if on not in (0, 1):
                    parts += self._pill(p, level, k, on)
                    continue
                if (level, k, on) not in self.still:        # drawn once for all the pictures in which it stays so
                    self.still[level, k, on] = self._pill(p, level, k, on)
                parts += self.still[level, k, on]
        return parts + (self.sums if t >= 1.4 else [])

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.END)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        scene.play(live.to(self.END, 4.2, linear))


# The valley and the loop of steps are ported from Dario Doninger, neural-networks-manim-animations, animations/03_ill_conditioned_canyon.py
# (MIT, Copyright (c) 2026 Dario Doninger), commit 14c1be49d956331a90ed30f1fd5e2e47e9f2ae64. Changed: it runs from left to right, any step size and
# number of steps, momentum, two more landscapes, seen from above. The licence text is in THIRD_PARTY.md.
FLAT, WALL, APART, TILT, SIDE = 0.04, 0.07, 1.35, 0.06, 0.6


def _ground(kind, x, y):
    """(height, slope to the right, slope upwards) of a landscape."""
    if kind == "bowl":
        return 0.5 * (x ** 2 + y ** 2), x, y
    if kind == "valley":
        return 0.5 * (FLAT * x ** 2 + y ** 2), FLAT * x, y
    return WALL * (x ** 2 - APART ** 2) ** 2 - TILT * x + 0.5 * SIDE * y ** 2, 4 * WALL * x * (x ** 2 - APART ** 2) - TILT, SIDE * y


def _pits(kind):
    """The lowest place, and the shallow pit where there is one."""
    if kind != "two_pits":
        return [(0.0, 0.0)]
    found = np.roots([4 * WALL, 0, -4 * WALL * APART ** 2, -TILT]).real
    return [(float(found.max()), 0.0), (float(found.min()), 0.0)]


class GradientDescent(Box):
    manifest = {
        "id": "gradient_descent",
        "title": {"en": "Downhill to the lowest place", "pl": "W dół do najniższego miejsca"},
        "says": {"en": "Always step where the ground falls most: the step size decides whether it arrives, zigzags or flies out.",
                 "pl": "Zawsze krok tam, gdzie teren opada najmocniej: wielkość kroku decyduje, czy dojdzie, idzie zygzakiem, czy wyleci."},
        "always": {"en": "it feels only the slope under its feet, never the whole map; darker is lower",
                   "pl": "czuje tylko nachylenie pod stopami, nigdy całej mapy; ciemniej znaczy niżej"},
        "regime": "bowl, valley: flies out from step 2 x (1 + momentum); two_pits: may end in the shallow one; not for growth over time",
        "good_for": ["gradient descent", "learning rate", "how a machine learns", "optimization", "local minimum", "momentum", "training a network", "improving by small steps",
                     "spadek gradientu", "tempo uczenia", "jak uczy się maszyna", "optymalizacja", "minimum lokalne", "trening sieci"],
        "shape": ["search for the lowest", "step size", "zigzag", "stuck in a small pit"],
        "params": {
            "title": TITLE,
            "landscape": choice(["bowl", "valley", "two_pits"], "valley", "Landscape", "Teren"),
            "step": number(0.05, 2.5, 1.7, "Step size", "Wielkość kroku", 0.05), "momentum": number(0, 0.9, 0, "Momentum", "Pęd", 0.05),
            "steps": integer(1, 60, 20, "Steps", "Kroki"), "start_x": number(-2, 2, -1.8, "Start: from left to right", "Start: od lewej do prawej", 0.1),
            "start_y": number(-2, 2, 1.6, "Start: from bottom to top", "Start: od dołu do góry", 0.1), "height_name": words("error", "Name of the height", "Nazwa wysokości", max=20),
            "place_name": words("lowest place", "Name of the lowest place", "Nazwa najniższego miejsca", max=20), "steps_name": words("steps", "Name of the steps", "Nazwa kroków", max=20),
        },
        "facts": {
            "ends": fact("how it ends", "jak się kończy"), "height_left": fact("height above the lowest place at the end, % of the start", "wysokość nad najniższym miejscem na końcu, % początkowej"),
            "arrives_after": fact("steps until it stays at the lowest place", "po ilu krokach zostaje w najniższym miejscu"),
            "crossings": fact("times it jumped over the bottom of the valley", "ile razy przeskoczyło nad dnem doliny"),
            "flies_out_from": fact("step size from which it flies out", "wielkość kroku, od której wylatuje"),
        },
        "main": ["step", "momentum", "landscape"], "ghost": [],
        "example": {"landscape": "valley", "step": 1.8, "momentum": 0, "steps": 24, "start_x": -2, "start_y": 1.5, "height_name": "mistakes", "place_name": "fewest mistakes", "steps_name": "corrections"},
    }
    NEAR = 0.15

    def _walk(self, p, steps):
        """The places after 0, 1, 2, ... steps."""
        x, y, u, v = p.start_x, p.start_y, 0.0, 0.0
        out = [(x, y)]
        for _ in range(steps):
            _, right, up = _ground(p.landscape, x, y)
            u, v = p.momentum * u - p.step * right, p.momentum * v - p.step * up
            if max(abs(x + u), abs(y + v)) < 1e6:       # what is gone is gone
                x, y = x + u, y + v
            out.append((x, y))
        return np.array(out)

    @staticmethod
    def _above(p, places):
        """Heights above the lowest place."""
        return _ground(p.landscape, places[..., 0], places[..., 1])[0] - _ground(p.landscape, *map(np.array, _pits(p.landscape)[0]))[0]

    REACH = 2.3             # the map shows at least so far to every side

    def _gone(self, places):
        """The first step that ends far outside the map, or None."""
        far = np.nonzero(np.abs(places).max(1) > self.REACH)[0]
        return int(far[0]) if len(far) else None

    def _story(self, p):
        long = self._walk(p, p.steps + 300)
        places, pits = long[:p.steps + 1], _pits(p.landscape)
        away = [np.hypot(*(long - pit).T) for pit in pits]
        outside = np.nonzero(away[0] > self.NEAR)[0]
        after = 0 if not len(outside) else int(outside[-1]) + 1
        after = after if after <= p.steps else None
        high = self._above(p, places)
        if self._gone(places) is not None and self._gone(places[-1:]) is not None:
            ends = "flies out"
        elif after is not None:
            ends = "arrives"
        elif len(pits) > 1 and (away[1][p.steps:] < 2 * self.NEAR).all():
            ends = "caught in the shallow pit"
        else:
            ends = "climbs, further out with every step" if high[-1] > high[0] * 1.001 else "still on the way"
        return places, high, after, ends

    def facts(self, p):
        places, high, after, ends = self._story(p)
        side = np.sign(np.where(np.abs(places[:, 1]) < 1e-9, 0, places[:, 1]))
        side = side[side != 0]
        return {"ends": ends, "height_left": round(100 * min(float(high[-1] / high[0]), 1e6), 2) if high[0] > 1e-9 else None, "arrives_after": after,
                "crossings": None if p.landscape == "two_pits" else int((side[1:] != side[:-1]).sum()),
                "flies_out_from": None if p.landscape == "two_pits" else round(2 * (1 + p.momentum), 2)}

    def _setup(self, p):
        area = body(p)
        if narrow():
            right, left = area.cut("bottom", 2.85, 0.3)         # the curve needs its height, the map takes the rest
        else:
            left, right = area.split(0.62, 0.35)
        self.map = left
        self.unit = left.h / (2 * self.REACH)
        self.places, self.high, _, self.ends = self._story(p)
        half = left.w / 2 / self.unit
        xs, ys = np.linspace(-half, half, int(left.w / 0.09)), np.linspace(-self.REACH, self.REACH, int(left.h / 0.09))
        z = _ground(p.landscape, *np.meshgrid(xs, ys))[0]
        z = z - self._floor(p.landscape)
        top = float(self._above(p, np.array([1.5 if p.landscape == "two_pits" else 0.0, self.REACH])))
        px, py = left.cx + xs * self.unit, left.cy + ys * self.unit
        self.base = [title(p.title), polygon([(left.x0, left.y0), (left.x1, left.y0), (left.x1, left.y1), (left.x0, left.y1)], mix(BG, BLUE, 0.05), 1)]
        lines = []
        for k in range(1, 13):       # equally far apart on a slope that steepens evenly
            level = top * (k / 8) ** 2
            if level < z.max():
                self.base.append(above(px, py, z, level, mix(BG, BLUE, 0.05 + 0.05 * k)))
                lines += list(border(px, py, z, level))
        self.base.append(segments(lines, mix(BG, BLUE, 0.75), 1.5, 0.8))
        most = 0.0
        for q in same_scale(self, p):
            high = self._above(q, self._walk(q, q.steps))
            most = max(most, min(high.max(), 2.5 * max(high[0], 0.05)))
        self.plot = Plot(right, (0, max(5, *(q.steps for q in same_scale(self, p)))), (0, 1.08 * max(most, 1e-6)), p.steps_name, p.height_name, y_ticks=False)
        out = np.nonzero((np.abs(self.places) > (half, self.REACH)).any(1))[0] if self.ends == "flies out" else ()
        self.last = int(out[0]) if len(out) else p.steps       # the picture of the path ends where it leaves the map
        spot = self._at(_pits(p.landscape)[0])
        self.base += [self.plot.mob, ring(spot, 0.2, GREEN, 5)]
        self.name = self._named(p, spot)

    @staticmethod
    def _floor(kind):
        return float(_ground(kind, *map(np.array, _pits(kind)[0]))[0])

    def _at(self, place):
        return np.array([self.map.cx + place[0] * self.unit, self.map.cy + place[1] * self.unit])

    def _named(self, p, spot):
        """The name of the lowest place, on the side of it where the path does not go."""
        word = label(p.place_name, 0.34, GREEN, width=self.map.w * 0.42, weight="SemiBold")
        if not len(word.submobjects):
            return []
        w, h = word.get_width() / 2, word.get_height() / 2
        path = np.concatenate([np.linspace(self._at(a), self._at(b), 30) for a, b in zip(self.places[:self.last], self.places[1:self.last + 1])] or [self._at(self.places[0])[None]])
        best = None
        for dx, dy in ((1, 0), (-1, 0), (0.7, 1), (-0.7, 1), (0.7, -1), (-0.7, -1), (0, 1), (0, -1)):
            for off in (0.34, 0.7):
                at = spot + np.array([dx * (w + off), dy * (h + off)])
                a = self.map
                if at[0] - w < a.x0 + 0.1 or at[0] + w > a.x1 - 0.1 or at[1] - h < a.y0 + 0.1 or at[1] + h > a.y1 - 0.1:
                    continue
                cost = int(((np.abs(path - at) < (w + 0.12, h + 0.12)).all(1)).sum()) + 3 * off
                if best is None or cost < best[0]:
                    best = cost, at
        return plate(word.shift(np.array([*(best[1] if best else spot + np.array([0, -h - 0.4])), 0.0])))

    def _draw(self, p, t):
        """After t steps; between two of them on the way."""
        k = min(int(t + 1e-9), len(self.places) - 1)
        near = lambda s: self.places[min(int(s), len(self.places) - 2)] + (self.places[min(int(s) + 1, len(self.places) - 1)] - self.places[min(int(s), len(self.places) - 2)]) * (s - min(int(s), len(self.places) - 2))        # noqa: E731
        shown = min(t, self.last)
        done = min(k, self.last)
        path = [self._at(q) for q in self.places[:done + 1]]
        here = self._at(near(shown))
        if shown > done:
            path.append(here)
        pieces = [got for a, b in zip(path, path[1:]) if (got := clip_segment(a, b, self.map)) and math.hypot(got[1][0] - got[0][0], got[1][1] - got[0][1]) > 1e-3]
        few = p.steps <= 30
        parts = [segments(pieces, YELLOW, 4.5 if few else 3)]
        a = self.map
        inside = [q for q in path[:done + 1] if a.x0 <= q[0] <= a.x1 and a.y0 <= q[1] <= a.y1]
        parts.append(dots(inside, 0.075 if few else 0.055, YELLOW))
        parts += self.name
        if a.x0 <= here[0] <= a.x1 and a.y0 <= here[1] <= a.y1:
            _, right, up = _ground(p.landscape, *self.places[done])
            slope = math.hypot(right, up)
            if slope > 0.04:        # the way down, felt where the step began
                way = -np.array([right, up]) / slope
                parts.append(arrow(path[done], path[done] + way * (0.45 + 0.35 * min(slope, 2)), ORANGE, 7, tip=0.24))
            parts += [dot(here, 0.17, BG), dot(here, 0.13, YELLOW)]
        elif pieces:
            parts.append(arrow(*pieces[-1], YELLOW, 5, tip=0.3))
        xs = np.append(np.arange(k + 1), t) if t > k else np.arange(k + 1)
        ys = np.append(self.high[:k + 1], self.high[k] + (self.high[min(k + 1, len(self.high) - 1)] - self.high[k]) * (t - k)) if t > k else self.high[:k + 1]
        parts.append(self.plot.curve(xs, ys, YELLOW, 4.5))
        seen = [self.plot.at(x, y) for x, y in zip(xs, ys) if y <= self.plot.y[1]]
        if seen:
            parts.append(dots(seen, 0.065 if few else 0.045, YELLOW))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.steps)]

    def animate(self, scene, p):
        self._setup(p)
        paced = lambda t: int(t) + ease(1.25 * (t - int(t))) if p.steps <= 12 else t        # noqa: E731
        live = Live(lambda t: self._draw(p, paced(t)), 0)
        scene.add(*self.base, live)
        scene.wait(0.6)
        scene.play(live.to(p.steps, 4.2 if p.steps > 4 else 2.4 + 0.4 * p.steps, linear))


class WordAttention(Box):
    manifest = {
        "id": "word_attention",
        "title": {"en": "Which words a word listens to", "pl": "Których słów słucha słowo"},
        "says": {"en": "A word draws from the others in shares: points for how well each fits become percentages.",
                 "pl": "Słowo czerpie z innych po części: punkty za to, jak które pasuje, stają się procentami."},
        "always": {"en": "the points are given, a sketch and not a real model; the shares add up to 100%",
                   "pl": "punkty są podane, to szkic, a nie prawdziwy model; udziały sumują się do 100%"},
        "regime": "sharpness 0: all alike, high: only the best; earlier_only as when text is written; not for links between things: route",
        "good_for": ["attention", "transformer", "how ChatGPT reads", "language model", "context of a word", "softmax", "what 'it' refers to", "weights that add up to one",
                     "uwaga", "mechanizm uwagi", "transformer", "model językowy", "jak czyta ChatGPT", "kontekst słowa", "do czego odnosi się słowo"],
        "shape": ["shares of attention", "one looks at many", "scores to percentages"],
        "params": {
            "title": TITLE,
            "tokens": items(["the", "cat", "sat", "because", "it", "was", "tired"], "Words in order", "Słowa po kolei", 2, 8, max=11),
            "asks": integer(1, 8, 5, "Which word asks", "Które słowo pyta"),
            "scores": items([0.5, 4, 1, 0.5, 1.5, 0.5, 2.5], "Points: how well each fits, 0..5", "Punkty: jak pasuje każde, 0..5", 2, 8, item="number"),
            "sharpness": number(0, 3, 1, "Sharpness", "Ostrość", 0.1), "earlier_only": switch(True, "Only words up to it", "Tylko słowa do niego włącznie"),
            "share_name": words("attention", "Name of the shares", "Nazwa udziałów", max=16), "score_name": words("points", "Name of the points", "Nazwa punktów", max=10),
        },
        "facts": {
            "heard_most": fact("the word it listens to most", "słowo, którego słucha najbardziej"), "its_share": fact("its share", "udział tego słowa", unit="%"),
            "own_share": fact("what it keeps for itself", "ile zostaje przy samym sobie", unit="%"), "make_90": fact("words that together make 90%", "ile słów daje razem 90%"),
            "allowed": fact("words it may look at", "na ile słów może patrzeć"),
        },
        "main": ["sharpness", "asks", "earlier_only"], "ghost": [],
        "example": {"tokens": ["Anna", "gave", "Tom", "the", "key", "and", "he", "smiled"], "asks": 7, "scores": [2, 1, 4, 0, 1, 0, 1.5, 3], "sharpness": 1, "share_name": "attention", "score_name": "points"},
    }

    def _asks(self, p):
        return min(p.asks, len(p.tokens)) - 1

    def _points(self, p):
        given = [float(np.clip(v, -50, 50)) for v in p.scores]
        return np.array((given + [0.0] * len(p.tokens))[:len(p.tokens)])

    def _shares(self, p, sharpness):
        """e to the power of sharpness x points, divided by the sum of all that it may look at."""
        points = self._points(p)
        allowed = np.arange(len(points)) <= self._asks(p) if p.earlier_only else np.ones(len(points), bool)
        size = np.where(allowed, np.exp(sharpness * (points - points[allowed].max())), 0.0)
        return size / size.sum()

    def facts(self, p):
        shares = self._shares(p, p.sharpness)
        order = np.sort(shares)[::-1]
        ties = int((shares > order[0] - 1e-9).sum())
        return {"heard_most": p.tokens[int(np.argmax(shares))] if ties == 1 else None, "its_share": round(100 * float(order[0]), 1), "own_share": round(100 * float(shares[self._asks(p)]), 1),
                "make_90": int(np.searchsorted(np.cumsum(order), 0.9 - 1e-9)) + 1, "allowed": int((shares > 0).sum()) if not p.earlier_only else self._asks(p) + 1}

    def remarks(self, p):
        n = len(p.tokens)
        out = [f"asks is {p.asks}, but there are only {n} words: the last one asks"] if p.asks > n else []
        return out + ([f"scores has {len(p.scores)} numbers for {n} words"] if len(p.scores) != n else [])

    @staticmethod
    def _percents(shares):
        """Shares in tenths of a percent that add up to exactly 100."""
        tenths = shares * 1000
        down = np.floor(tenths + 1e-9)
        left = int(round(1000 - down.sum()))
        down[np.argsort(down - tenths, kind="stable")[:left]] += 1
        return down / 10

    def _setup(self, p):
        area, n, k = body(p), len(p.tokens), self._asks(p)
        self.points, self.k = self._points(p), k
        self.free = [not p.earlier_only or i <= k for i in range(n)]
        self.colors = [YELLOW if i == k else INK if self.free[i] else MUTED for i in range(n)]
        parts = [title(p.title)]
        most = max(float(self._shares(q, q.sharpness).max()) for q in same_scale(self, p))
        most = max(most, 1 / max(k + 1 if p.earlier_only else n, 1), 0.3)
        percent = text_width("100%", 0.34, "SemiBold") + 0.12
        said = [fmt(round(float(v), 1)) for v in self.points]
        if narrow():            # the words one under another, arcs on the left, bars on the right
            wide = min(max(text_width(clean(t), 0.38, "SemiBold") for t in p.tokens) + 0.1, 2.9)
            named = text_width(clean(p.score_name), 0.32)
            aside = max(min(named, 1.45), max(text_width(t, 0.32) for t in said), 0.5) + 0.05
            long = named + 0.05 > aside or text_width(clean(p.share_name), 0.32) > area.w - 2.22 - wide - aside
            head, field = area.cut("top", sized(0.32) * (2.7 if long else 1.4), 0.05)
            rows = field.rows(n)
            arcs, rest = field.cut("left", 1.75, 0.12)
            names, rest = rest.cut("left", wide, 0.2)
            score, bars = rest.cut("right", aside, 0.15)
            thick = min(rows[0].h * 0.6, 0.62)
            self.spots = [np.array([names.x0 - 0.1, r.cy]) for r in rows]
            parts += [label(t, 0.38, c, at=(names.x0, r.cy), width=names.w, align="left", weight="SemiBold") for t, c, r in zip(p.tokens, self.colors, rows)]
            self.bar = lambda i, share: Area(bars.x0, rows[i].cy - thick / 2, bars.x0 + max(share / most * (bars.w - percent), 0.02), rows[i].cy + thick / 2)
            self.tell = lambda i, share, text: label(text, 0.34, BLUE, at=(self.bar(i, share).x1 + 0.1, rows[i].cy), width=percent, align="left", weight="SemiBold")
            parts += [label(p.share_name, 0.32, BLUE, at=(bars.x0, head.cy), width=bars.w, height=head.h, align="left"), label(p.score_name, 0.32, MUTED, at=(score.x1, head.cy), width=score.w, height=head.h, align="right")]
            parts += [label(t, 0.32, MUTED, at=(score.x1, r.cy), width=score.w, align="right") for t, r, ok in zip(said, rows, self.free) if ok]
            if not all(self.free):
                y = (rows[k].y0 + rows[k + 1].y1) / 2
                parts.append(dashed((names.x0, y), (field.x1, y), MUTED, 2.5))
            high = max(abs(i - k) for i in range(n)) or 1
            self.arc = lambda i: self._bow(self.spots[k], self.spots[i], (-1, 0), 0.35 + (arcs.w - 0.4) * (abs(i - k) / high) ** 0.8, (0, 0.2))
        else:
            aside = max(text_width(clean(t), 0.32) for t in (p.share_name, p.score_name))
            left, field = area.cut("left", min(aside, 2.3) + 0.05, 0.25) if aside > 0.1 else (area, area)
            foot, rest = field.cut("bottom", 0.5, 0.05)
            sky, rest = rest.cut("top", rest.h * 0.42, 0.1)
            room = (field.w - 0.14 * n) / n
            twice = sum(text_width(clean(t), 0.32, "SemiBold") for t in p.tokens) > room * n
            row, ground = rest.cut("top", 1.0 if twice else 0.62, 0.15)
            wants = [max(text_width(clean(t), 0.42, "SemiBold") + 0.35, percent + 0.1) for t in p.tokens]
            scale = field.w / sum(wants)
            wants = [w * scale for w in wants] if scale < 1 else [w + (field.w - sum(wants)) / n for w in wants]
            edges = np.concatenate([[0], np.cumsum(wants)]) + field.x0
            middles = (edges[1:] + edges[:-1]) / 2
            thick = min(min(wants) * 0.7, 0.9)
            self.spots = [np.array([x, row.y1]) for x in middles]
            parts += [label(t, 0.42, c, at=(x, row.cy), width=w - 0.14, height=row.h, weight="SemiBold") for t, c, x, w in zip(p.tokens, self.colors, middles, wants)]
            tall = ground.h - sized(0.34) * 1.35
            self.bar = lambda i, share: Area(middles[i] - thick / 2, ground.y0, middles[i] + thick / 2, ground.y0 + max(share / most * tall, 0.02))
            self.tell = lambda i, share, text: label(text, 0.34, BLUE, at=(middles[i], self.bar(i, share).y1 + sized(0.34) * 0.68), width=wants[i], weight="SemiBold")
            parts += [label(p.share_name, 0.32, BLUE, at=(left.x1, ground.y0 + 0.4), width=left.w, height=0.95, align="right"), label(p.score_name, 0.32, MUTED, at=(left.x1, foot.cy), width=left.w, align="right")]
            parts += [label(t, 0.32, MUTED, at=(x, foot.cy), width=w) for t, x, w, ok in zip(said, middles, wants, self.free) if ok]
            parts.append(line([(field.x0, ground.y0), (field.x1, ground.y0)], FAINT, 2))
            if not all(self.free):
                parts.append(dashed((edges[k + 1], ground.y0), (edges[k + 1], row.y1 + 0.1), MUTED, 2.5))
            far = max(abs(middles[i] - middles[k]) for i in range(n)) or 1
            self.arc = lambda i: self._bow(self.spots[k], self.spots[i], (0, 1), 0.55 + (sky.h - 0.75) * (abs(middles[i] - middles[k]) / far) ** 0.8, (0.22, 0))
        self.arcs = [self.arc(i) if self.free[i] else None for i in range(n)]
        self.base = parts

    @staticmethod
    def _bow(a, b, out, reach, loop):
        """From the word that asks, out and back to the other one; to itself a small loop."""
        if np.hypot(*(b - a)) < 1e-6:
            a, b = a - np.array(loop), a + np.array(loop)
        t = np.linspace(0, np.pi, 41)[:, None]
        return (a + b) / 2 + (a - b) / 2 * np.cos(t) + np.array(out, dtype=float) * reach * np.sin(t)

    @staticmethod
    def _ribbon(path, wide, color):
        """A thick line without cracks where it bends."""
        if wide < 0.06:
            return line(path, color, 100 * wide)
        way = np.gradient(path, axis=0)
        side = np.stack([-way[:, 1], way[:, 0]], 1) / np.maximum(np.hypot(*way.T), 1e-9)[:, None] * wide / 2
        return band(path + side, path - side, color)

    def _draw(self, p, t):
        """0 to 1: it reaches for the words; 1 to 2.4: the points sharpen the shares; 2.4 to 3.4: it draws from them."""
        grown, sharp = ease(t), ease((t - 1) / 1.4)
        shares = self._shares(p, p.sharpness * sharp)
        parts, texts = [], self._percents(shares)
        for i in np.argsort(shares):
            if self.free[i]:
                s = float(shares[i])
                wide = 0.02 + (0.12 if i == self.k else 0.3) * s
                parts.append(self._ribbon(first_share(self.arcs[i], grown), wide, mix(BG, BLUE, 0.45 + 0.5 * min(s * 1.6, 1))))
        for i in range(len(shares)):
            if self.free[i] and t >= 1:
                s = float(shares[i])
                a = self.bar(i, s)
                parts += [polygon([(a.x0, a.y0), (a.x1, a.y0), (a.x1, a.y1), (a.x0, a.y1)], BLUE, 0.9), self.tell(i, s, f"{fmt(texts[i])}%" if texts[i] else f"<{fmt(0.1)}%")]
                if 2.4 < t < 3.4 and i != self.k:
                    parts.append(dot(point_along(self.arcs[i], 1 - ease(t - 2.4)), 0.07 + 0.2 * s, INK))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 3.4)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        scene.play(live.to(3.4, 4.3, linear))


KERNELS = {"upright_edges": [1, 0, -1] * 3, "level_edges": [1, 1, 1, 0, 0, 0, -1, -1, -1], "sharpen": [0, -1, 0, -1, 5, -1, 0, -1, 0], "blur": [1] * 9}
# Drawn so that the last stop, which the film ends at, has something to add up.
PICTURES = {"edge": lambda i, j: j < 4, "corner": lambda i, j: i < 4 and j < 4, "line": lambda i, j: i == j, "spot": lambda i, j: i == j == 3}


class SlidingFilter(Box):
    manifest = {
        "id": "sliding_filter",
        "title": {"en": "A small window slides over a picture", "pl": "Okienko przesuwa się po obrazie"},
        "says": {"en": "Nine numbers slide over a grid; at each stop they are multiplied by what lies under them and summed.",
                 "pl": "Dziewięć liczb przesuwa się po siatce; na każdym postoju mnoży się je przez to, co pod nimi, i sumuje."},
        "always": {"en": "the same nine numbers everywhere; the result is smaller by the rim",
                   "pl": "wszędzie te same dziewięć liczb; wynik jest mniejszy o brzeg"},
        "regime": "edges: 0 on even ground, large at a border; blur evens out; the filter is not turned over; not for a course over time",
        "good_for": ["convolution", "how a computer sees", "edge detection", "image filter", "blur a photo", "computer vision", "convolutional network", "kernel",
                     "splot", "jak widzi komputer", "wykrywanie krawędzi", "filtr obrazu", "rozmycie zdjęcia", "sieć splotowa"],
        "shape": ["window that slides", "weighted sum of neighbours", "pattern found in a picture"],
        "params": {
            "title": TITLE,
            "picture": choice(["edge", "corner", "line", "spot", "own"], "edge", "Picture", "Obraz"),
            "own": items([0, 9, 0, 9, 9, 9, 0, 9, 0], "Own picture, row by row, square", "Własny obraz, wierszami, kwadrat", 9, 36, item="number"),
            "kernel": choice(["blur", "upright_edges", "level_edges", "sharpen", "own"], "upright_edges", "Filter", "Filtr"),
            "numbers": items([0, 0, 0, 0, 1, 0, 0, 0, 0], "Own filter, row by row", "Własny filtr, wierszami", 9, 9, item="number"),
            "moment": integer(1, 16, 16, "Stop", "Postój"), "picture_name": words("picture", "Name of the picture", "Nazwa obrazu", max=16),
            "filter_name": words("filter", "Name of the filter", "Nazwa filtra", max=16), "result_name": words("result", "Name of the result", "Nazwa wyniku", max=16),
        },
        "facts": {
            "here": fact("the sum at this stop", "suma na tym postoju"), "largest": fact("largest number of the whole result", "największa liczba całego wyniku"),
            "smallest": fact("smallest number of the whole result", "najmniejsza liczba całego wyniku"), "zeros": fact("stops that give 0", "ile postojów daje 0"), "stops": fact("stops in all", "ile jest postojów"),
        },
        "main": ["moment", "kernel", "picture"], "ghost": [],
        "example": {"picture": "corner", "kernel": "level_edges", "moment": 16, "picture_name": "photo", "filter_name": "edge finder", "result_name": "edges found"},
    }

    def _grids(self, p):
        """(the picture, the nine numbers, what they are divided by)."""
        if p.picture == "own":
            n = max(k for k in (3, 4, 5, 6) if k * k <= len(p.own))
            grid = np.array([float(np.clip(v, -1e6, 1e6)) for v in p.own[:n * n]]).reshape(n, n)
        else:
            grid = np.array([[9.0 if PICTURES[p.picture](i, j) else 0.0 for j in range(6)] for i in range(6)])
        kernel = np.array([float(np.clip(v, -1e6, 1e6)) for v in (p.numbers if p.kernel == "own" else KERNELS[p.kernel])]).reshape(3, 3)
        return grid, kernel, 9 if p.kernel == "blur" else 1

    def _result(self, p):
        """At every stop: what lies under the window times the nine numbers, summed."""
        grid, kernel, by = self._grids(p)
        n = len(grid) - 2
        return sum(kernel[a, b] * grid[a:a + n, b:b + n] for a in range(3) for b in range(3)) / by

    def facts(self, p):
        out = self._result(p)
        at = min(p.moment, out.size) - 1
        return {"here": round(float(out.ravel()[at]), 4), "largest": round(float(out.max()), 4), "smallest": round(float(out.min()), 4), "zeros": int((np.abs(out) < 1e-9).sum()), "stops": int(out.size)}

    def remarks(self, p):
        return [f"own has {len(p.own)} numbers: a square needs 9, 16, 25 or 36, the rest is left out"] if p.picture == "own" and len(p.own) not in (9, 16, 25, 36) else []

    def _setup(self, p):
        area = body(p)
        self.grid, self.kernel, self.by = self._grids(p)
        self.out = self._result(p)
        n, m = len(self.grid), len(self.out)
        self.stops = min(p.moment, self.out.size)
        name = sized(0.34) * 1.45
        if narrow():
            self.small = 0.56
            low = 3 * self.small + name + 0.66
            foot, top = area.cut("bottom", low, 0.15)
            cell = min((area.w - 0.7) / (n + m), (top.h - name) / n, 1.1)
            big = min((top.h - name) / m, (area.w - 0.7 - cell * n) / m, 0.95)       # its numbers are longer
            self.cell, x = cell, area.cx - (cell * n + big * m + 0.7) / 2
            self.photo = Area(x, top.y1 - name - n * cell, x + n * cell, top.y1 - name)
            x1 = x + n * cell + 0.7
            self.made = Area(x1, top.y1 - name - m * big, x1 + m * big, top.y1 - name)
            side = foot
        else:
            cell = min((area.h - name) / n, 5.7 / n, 1.35)
            left, side = area.cut("left", n * cell, 0.8)
            self.cell = cell
            self.photo = Area(left.x0, area.y1 - name - n * cell, left.x1, area.y1 - name)
            self.small = 0.7
            up = side.h - 3 * self.small - 2 * name - 0.72 - 0.25
            size = min(up / m, 1.0)
            self.made = Area(side.x0, side.y1 - name - m * size, side.x0 + m * size, side.y1 - name)
            side = Area(side.x0, side.y0, side.x1, side.y0 + 3 * self.small + name + 0.72)
        self.nine = Area(side.x0, side.y1 - name - 3 * self.small, side.x0 + 3 * self.small, side.y1 - name)
        self.side = side
        self.high = float(np.abs(self.grid).max()) or 1.0
        self.strong = float(np.abs(self.out).max()) or 1.0
        over = lambda text, a, color: label(text, 0.34, color, at=(a.x0, a.y1 + name * 0.48), width=max(a.w, 2.6 if a is self.photo or a is self.made else side.w), align="left", weight="SemiBold")      # noqa: E731
        room = self.photo.w if narrow() and n < 5 else None
        self.base = [title(p.title), label(p.picture_name, 0.34, INK, at=(self.photo.x0, self.photo.y1 + name * 0.48), width=room or max(self.photo.w, 2.6), align="left", weight="SemiBold"),
                     label(p.result_name, 0.34, BLUE, at=(self.made.x0, self.made.y1 + name * 0.48), width=(area.x1 if narrow() else side.x1) - self.made.x0, align="left", weight="SemiBold"), over(p.filter_name, self.nine, YELLOW)]
        cells, texts = {}, []
        for i in range(n):
            for j in range(n):
                a, tint, text = self._cell(self.photo, n, i, j, self.grid[i, j], INK, self.high)
                cells.setdefault(tint, []).append([(a.x0, a.y0), (a.x1, a.y0), (a.x1, a.y1), (a.x0, a.y1)])
                texts.append(text)
        self.base += [polygons(shapes, tint) for tint, shapes in cells.items()] + texts
        step = self.made.w / m
        self.base.append(segments([[(self.made.x0 + k * step, self.made.y0), (self.made.x0 + k * step, self.made.y1)] for k in range(m + 1)]
                                  + [[(self.made.x0, self.made.y0 + k * step), (self.made.x1, self.made.y0 + k * step)] for k in range(m + 1)], FAINT, 2))
        for i in range(3):
            for j in range(3):
                a, v = self._place(self.nine, 3, i, j), float(self.kernel[i, j])
                text = "1/9" if self.by == 9 else fmt(v, within=a.w - 0.08, size=0.34)
                self.base += [card(a, FAINT, PANEL, 1, 1.5, 0.04), label(text, 0.34, BLUE if v > 0 else RED if v < 0 else MUTED, at=a.center, width=a.w, weight="SemiBold" if len(text) < 4 else "Regular")]
        self.base.append(self._frame(self.nine))
        self.kept = {}

    @staticmethod
    def _place(area, n, i, j):
        size = area.w / n
        return Area(area.x0 + j * size + 0.02, area.y1 - (i + 1) * size + 0.02, area.x0 + (j + 1) * size - 0.02, area.y1 - i * size - 0.02)

    @staticmethod
    def _frame(a):
        return line([(a.x0, a.y0), (a.x1, a.y0), (a.x1, a.y1), (a.x0, a.y1), (a.x0, a.y0)], YELLOW, 6)

    def _cell(self, area, n, i, j, value, color, most):
        a, share = self._place(area, n, i, j), min(abs(float(value)) / most, 1)
        tint = color if value >= 0 else RED
        text = fmt(round(float(value), 2), within=a.w - 0.08, size=0.36)
        dark = share > (0.55 if tint == INK else 0.7)
        return a, mix(PANEL, tint, 0.85 * share), label(text, 0.36, BG if dark else INK if share else MUTED, at=a.center, width=a.w - 0.04, weight="SemiBold")

    def _sums(self, stop):
        """The three rows of the window, each beside the row of the filter it is multiplied by, and all of it together."""
        m = len(self.out)
        i, j = divmod(stop, m)
        under, x = self.grid[i:i + 3, j:j + 3], self.nine.x1 + 0.35
        wide, out, rows = self.side.x1 - x, [], []
        for r in range(3):
            row = [float(v) for v in under[r]]
            # The sign of a term is that of its weight, so a negative weight reads "- 9 x 1".
            terms = [(v,) for v in row] if self.by == 9 else [(float(w), v) for w, v in zip(self.kernel[r], row) if w] or [(0.0, row[0])]
            rows.append(float(sum(row)) if self.by == 9 else float(self.kernel[r] @ under[r]))
            y = self.nine.y1 - self.small * (r + 0.5)
            text = _signed(terms)
            if text_width(text, 0.3) > wide:        # "1 x 9" is 9, and the weights stand beside it
                text = _signed([(math.copysign(t[1], t[0]),) if len(t) > 1 and abs(t[0]) == 1 and t[1] >= 0 else t for t in terms])
            out.append(label(text, 0.34, INK, at=(x, y), width=wide, align="left"))
        value = float(self.out[i, j])
        total = _signed([(v,) for v in rows])
        if self.by == 9:
            total = f"({total.split(' = ')[0].split(' ≈ ')[0]}) / 9 {'=' if abs(value - float(fmt(value).replace(',', '.').replace('−', '-'))) < 1e-9 else '≈'} {fmt(value)}" if self.high < 1e4 else fmt(value)
        out.append(label(total, 0.42, BLUE if value > 0 else RED if value < 0 else INK, at=(x, self.nine.y0 - 0.4), width=wide, align="left", weight="SemiBold"))
        return out

    def _draw(self, p, s):
        """s: the window stands at stop s (0 is the first), or is on its way to the next one."""
        m, cell = len(self.out), self.photo.w / len(self.grid)
        k = min(int(s + 1e-9), self.stops - 1)
        parts = []
        for q in range(k + 1):
            i, j = divmod(q, m)
            if q not in self.kept:
                a, tint, text = self._cell(self.made, m, i, j, self.out[i, j], BLUE, self.strong)
                self.kept[q] = [polygon([(a.x0, a.y0), (a.x1, a.y0), (a.x1, a.y1), (a.x0, a.y1)], tint, 1), text]
            parts += self.kept[q]
        a, b = (np.array(divmod(q, m), dtype=float) for q in (k, min(k + 1, self.stops - 1)))
        i, j = a + (b - a) * ease((s - k - 0.5) / 0.5)
        window = Area(self.photo.x0 + j * cell, self.photo.y1 - (i + 3) * cell, self.photo.x0 + (j + 3) * cell, self.photo.y1 - i * cell)
        now = self._place(self.made, m, *divmod(k, m))
        if ("sum", k) not in self.kept:
            self.kept["sum", k] = self._sums(k)
        return [*parts, self._frame(window), line([(now.x0, now.y0), (now.x1, now.y0), (now.x1, now.y1), (now.x0, now.y1), (now.x0, now.y0)], YELLOW, 6), *self.kept["sum", k]]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.stops - 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(1.0 if self.stops > 1 else 2.6)
        # The first stops slowly, to read the sum; the rest in one go.
        slow = min(self.stops - 1, 2)
        for k in range(slow):
            scene.play(live.to(k + 1, 0.9, linear))
        if self.stops - 1 > slow:
            scene.play(live.to(self.stops - 1, max(min(0.3 * (self.stops - 1 - slow), 2.8), 0.6), linear))
