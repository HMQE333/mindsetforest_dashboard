"""Boxes about groups: who is in a group, where its middle is, and how its make-up changes."""

import math

import numpy as np

from box import *
from boxes.common import two_words
from text import Glyphs, outline_points


def _ease(s):
    s = np.clip(s, 0.0, 1.0)
    return s * s * (3 - 2 * s)


def _place(area, count, biggest):
    """Centres of `count` equal cells that fill the area from the top left, and the size of a cell."""
    columns = max(1, math.ceil(math.sqrt(max(count, 1) * area.w / area.h) - 1e-9))
    while area.w / columns * math.ceil(max(count, 1) / columns) > area.h + 1e-9:
        columns += 1
    cell = min(area.w / columns, biggest)
    k = np.arange(count)
    return np.stack([area.x0 + (k % columns + 0.5) * cell, area.y1 - (k // columns + 0.5) * cell], 1), cell


# A figure one unit high around (0, 0): a head and shoulders.
_ANGLE = np.linspace(0, 2 * np.pi, 9)
_HEAD = np.stack([0.17 * np.cos(_ANGLE), 0.27 + 0.17 * np.sin(_ANGLE)], 1)
_BODY = np.array([(-0.3, -0.45), (0.3, -0.45), (0.27, -0.12), (0.14, 0.04), (-0.14, 0.04), (-0.27, -0.12), (-0.3, -0.45)])


def _path(corners):
    """Corners with the middles between them, as manimgl draws straight sides."""
    out = np.empty((2 * len(corners) - 1, 2))
    out[0::2], out[1::2] = corners, (corners[1:] + corners[:-1]) / 2
    return out


_FIGURE = (_path(_HEAD), _path(_BODY))


class _Crowd:
    """Many figures or frames as single shapes. What has not changed since the last moment is the same object,
    so the camera does not draw a thousand people anew for one that moves."""

    def __init__(self):
        self.made = {}

    def figures(self, spots, size, color, opacity=1.0):
        def make(sizes):
            mob = Glyphs(*outline_points([part * s + at for at, s in zip(spots, sizes) for part in _FIGURE]), color)
            return mob.set_fill(opacity=opacity) if opacity < 1 else mob

        return self._kept("f", spots, size, color, opacity, make)

    def frames(self, spots, size, color, width):
        """A square ring round each figure: still a ring at six pixels, where a circle is a smudge."""
        corners = np.array([(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5), (-0.5, -0.5)])
        return self._kept("r", spots, size, color, width, lambda sizes: segments([corners * s + at for at, s in zip(spots, sizes)], color, width))

    def _kept(self, kind, spots, size, color, how, make):
        sizes = np.broadcast_to(size, len(spots))
        key = (kind, color)
        now = (how, spots.tobytes(), sizes.tobytes())
        if key not in self.made or self.made[key][0] != now:
            self.made[key] = (now, make(sizes))
        return self.made[key][1]


class PopulationGrid(Box):
    manifest = {
        "id": "population_grid",
        "title": {"en": "A test on a whole population", "pl": "Test na całej grupie ludzi"},
        "says": {"en": "When a trait is rare, even a good test marks mostly people who do not have it.",
                 "pl": "Gdy cecha jest rzadka, nawet dobry test zaznacza głównie tych, którzy jej nie mają."},
        "always": {"en": "every figure is one of the same group; the ringed ones are then gathered",
                   "pl": "każda figurka to jedna osoba z tej samej grupy; zaznaczone są potem zebrane razem"},
        "regime": "most of the ringed are wrong when share x hit_rate is below (100 - share) x false_alarm",
        "good_for": ["base rate", "false positive", "Bayes", "screening test", "medical test", "spam filter", "how many out of 1000", "conditional probability",
                     "test na chorobę", "fałszywy alarm", "wynik dodatni", "ilu na tysiąc", "prawdopodobieństwo", "badanie przesiewowe"],
        "shape": ["population", "part of a whole", "counting"],
        "params": {
            "title": TITLE,
            "total": integer(50, 1000, 1000, "How many: {people_name}", "Ilu: {people_name}"),
            "share": number(0, 100, 1, "{trait_name}, % of all", "{trait_name}, % wszystkich", 0.5),
            "hit_rate": number(0, 100, 90, "{trait_name}: {flag_name}, %", "{trait_name}: {flag_name}, %", 1),
            "false_alarm": number(0, 100, 9, "{other_name}: {flag_name}, %", "{other_name}: {flag_name}, %", 0.5),
            "people_name": words("people", "Word for everybody", "Słowo na wszystkich", max=24),
            "trait_name": words("sick", "Word for those who have it", "Słowo na tych, którzy to mają", max=24),
            "other_name": words("healthy", "Word for the others", "Słowo na pozostałych", max=24),
            "flag_name": words("positive", "Word for the ringed", "Słowo na zaznaczonych", max=24),
        },
        "facts": {
            "have_it": fact("have it", "mają to"), "rightly_flagged": fact("ringed and have it", "zaznaczeni słusznie"),
            "wrongly_flagged": fact("ringed without having it", "zaznaczeni niesłusznie"), "flagged": fact("ringed in all", "zaznaczeni razem"),
            "missed": fact("have it, not ringed", "przeoczeni"), "share_right": fact("of the ringed, have it", "ilu z zaznaczonych to ma", unit="%"),
        },
        "main": ["share", "hit_rate", "false_alarm"], "ghost": [],
        "example": {"total": 1000, "share": 1, "hit_rate": 90, "false_alarm": 9},
    }

    def counts(self, p):
        have = int(round(p.total * p.share / 100))
        right = int(round(have * p.hit_rate / 100))
        wrong = int(round((p.total - have) * p.false_alarm / 100))
        return have, right, wrong

    def facts(self, p):
        have, right, wrong = self.counts(p)
        return {"have_it": have, "rightly_flagged": right, "wrongly_flagged": wrong, "flagged": right + wrong, "missed": have - right,
                "share_right": round(100 * right / (right + wrong), 1) if right + wrong else None}

    def _setup(self, p):
        have, right, wrong = self.have, self.right, self.wrong = self.counts(p)
        n, flagged = p.total, right + wrong
        tall = 0.56 if narrow() else 0.5
        crowd, side = body(p).split(0.55 if narrow() else 0.6, 0.3 if narrow() else 0.5)
        size = 0.34
        two, field = two_words(crowd, f"{p.trait_name}: {have}", f"{p.other_name}: {n - have}", size)
        if not narrow():
            field = field.cut("bottom", tall, 0.08)[1]
        self.crowd, self.moving = _Crowd(), _Crowd()
        self.spots, self.cell = _place(field, n, 0.6)
        # The same people stand in the same places whatever the numbers, so a slider adds or removes a few.
        order = np.random.default_rng(6).permutation(n)
        self.kind = np.zeros(n, int)
        self.kind[order[:have]] = 1
        self.ringed = np.concatenate([order[:right], order[n - wrong:]]).astype(int)
        side_head, rest = side.cut("top", tall, 0.08)
        share = f" ({fmt(100 * right / flagged, 2)}%)" if flagged else ""
        answer = f"{right} / {flagged}{share}"
        foot, pen = rest.cut("bottom", tall if text_width(f"{p.trait_name}: {answer}", 0.34) < side.w else 1.7 * tall, 0.08)
        self.pen = pen
        goals, self.big = _place(pen.inset(0.12), flagged, 0.6)
        self.goals = goals
        # Those who have it stand first in the gathered group.
        self.order = np.zeros(n, int)
        self.order[self.ringed] = np.arange(flagged)
        self.base = [title(p.title), card(pen, YELLOW, PANEL, 0.6, 2, 0.1),
                     reading(p.trait_name, str(have), size, ORANGE, **two[0]),
                     reading(p.other_name, str(n - have), size, BLUE, **two[1])]
        self.ring_word = lambda k: self._word(k, lambda: reading(p.flag_name, str(k), 0.4, YELLOW, at=side_head.center, width=side_head.w))
        self.shown = {}
        if not narrow():
            self.base.append(reading(p.people_name, str(n), size, MUTED, at=(crowd.x0, foot.cy), width=crowd.w, align="left"))
        self.answer = [reading(p.trait_name, answer, 0.4, ORANGE, at=foot.center, width=foot.w, height=foot.h)]

    def _word(self, k, make):
        if k not in self.shown:
            self.shown = {k: make()}
        return self.shown[k]

    def _draw(self, p, t):
        """0 to 1: who has it lights up. 1 to 2: the test goes over the crowd. 2 to 3: the ringed gather."""
        n, spots = p.total, self.spots
        lit = (self.kind == 1) & (spots[:, 0] - spots[:, 0].min() <= t * 1.02 * max(np.ptp(spots[:, 0]), 1e-6) + 1e-9)
        ringed = np.zeros(n, bool)
        ringed[self.ringed] = True
        sweep = min(max(t - 1, 0), 1)
        edge = spots[:, 0].min() - self.cell + sweep * (np.ptp(spots[:, 0]) + 2 * self.cell)
        ringed &= spots[:, 0] <= edge if t < 2 else True
        parts, moving = [], np.zeros(n)
        if t > 2 and len(self.ringed):
            # One after another, the ones who have it first.
            lag = self.order / max(len(self.ringed) - 1, 1) * 0.55
            moving = np.where(ringed, _ease((t - 2 - lag) / 0.45), 0)
        at, size = spots.copy(), np.full(n, self.cell)
        if len(self.ringed):
            s = moving[self.ringed][:, None]
            at[self.ringed] = spots[self.ringed] * (1 - s) + self.goals * s
            size[self.ringed] = self.cell + (self.big - self.cell) * s[:, 0]
        rest = ~ringed
        for who, color in ((ringed & (moving > 0.02), FAINT), (rest & ~lit, "#3F7F92" if t > 1 else BLUE), (rest & lit, ORANGE)):
            if who.any():
                parts.append(self.crowd.figures(spots[who], self.cell * 0.8, color))
        for who, color in ((ringed & ~lit, BLUE), (ringed & lit, ORANGE)):
            if who.any():
                parts.append(self.moving.figures(at[who], size[who] * 0.8, color))
        if ringed.any():
            parts.append(self.moving.frames(at[ringed], size[ringed] * 0.94, YELLOW, 1.6 if self.cell < 0.3 else 2.5))
        if 0 < sweep < 1:
            parts.append(line([(edge, spots[:, 1].min() - self.cell / 2), (edge, spots[:, 1].max() + self.cell / 2)], YELLOW, 4))
        parts.append(self.ring_word(int(ringed.sum())))
        if t >= 2.95:
            parts += self.answer
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 3)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.play(live.to(1, 0.9, linear))
        scene.wait(0.3)
        scene.play(live.to(2, 1.3, linear))
        scene.play(live.to(3, 2.6, linear))


class ValuesMeanMedian(Box):
    manifest = {
        "id": "values_mean_median",
        "title": {"en": "Mean and median of a few values", "pl": "Średnia i mediana kilku wartości"},
        "says": {"en": "One extreme value drags the mean far away, while the median hardly moves.",
                 "pl": "Jedna skrajna wartość ciągnie średnią daleko, a mediana prawie się nie rusza."},
        "always": {"en": "every value is one mark on one scale; the mean is where they balance, the median has as many below as above",
                   "pl": "każda wartość to jeden znak na tej samej skali; średnia to punkt równowagi, mediana ma tyle samo wartości po obu stronach"},
        "regime": "extra_times 0 adds no value; about 1 changes nothing; 10 and more pulls the mean above almost everybody",
        "good_for": ["average", "median", "mean", "outlier", "income", "skewed data", "average salary", "typical value",
                     "średnia", "mediana", "zarobki", "średnia krajowa", "wartość odstająca", "przeciętny"],
        "shape": ["values on a scale", "balance", "outlier"],
        "params": {
            "title": TITLE,
            "values": items([4, 5, 5, 6, 7], "Values", "Wartości", 3, 20, item="number"),
            "extra_times": number(0, 50, 10, "{extra_name}: how many times the median (0 = none)", "{extra_name}: ile razy mediana (0 = brak)", 0.5),
            "extra_name": words("new one", "Name of the added value", "Nazwa dodanej wartości", max=20),
            "mean_name": words("mean", "Word for the mean", "Słowo: średnia", max=24),
            "median_name": words("median", "Word for the median", "Słowo: mediana", max=24),
            "unit": words("", "Unit", "Jednostka", max=8),
        },
        "facts": {
            "mean_before": fact("mean without the added value", "średnia bez dodanej"), "median_before": fact("median without the added value", "mediana bez dodanej"),
            "mean": fact("mean", "średnia"), "median": fact("median", "mediana"), "below_mean": fact("values under the mean", "wartości poniżej średniej", unit="%"),
        },
        "main": ["extra_times"], "ghost": [],
        "example": {"values": [4, 4.5, 5, 5, 6, 6.5, 7], "extra_times": 10, "extra_name": "the boss", "unit": "k"},
    }

    def _all(self, p):
        old = np.array(p["values"], dtype=float)
        extra = float(np.median(old)) * p.extra_times if p.extra_times > 0 else None
        return old, extra, (old if extra is None else np.append(old, extra))

    def facts(self, p):
        old, _, new = self._all(p)
        mean = float(new.mean())
        return {"mean_before": round(float(old.mean()), 4), "median_before": round(float(np.median(old)), 4), "mean": round(mean, 4),
                "median": round(float(np.median(new)), 4), "below_mean": round(100 * float((new < mean - 1e-12).mean()), 1)}

    def _setup(self, p):
        self.old, self.extra, self.new = self._all(p)
        everything = [*self.new]
        if self.versus:
            everything += list(self._all(self.versus.p)[2])
        area = body(p)
        self.lo, self.hi = steady_range(everything, zero=min(everything) >= 0)
        top, rest = area.cut("top", 0.6, 0.1)
        foot, field = rest.cut("bottom", 0.6, 0.0)
        self.top, self.foot = top, foot
        self.x0, self.x1 = area.x0 + 0.45, area.x1 - 0.45
        self.beam = field.y0 + (1.75 if narrow() else 1.6)
        self.field = field
        # Equal and nearly equal values stand on top of each other.
        x = self.px(self.new)
        room = field.y1 - self.beam - 0.75
        r = 0.24
        while True:
            level = np.zeros(len(x), int)
            for k in np.argsort(x, kind="stable") if self.extra is None else [*np.argsort(x[:-1], kind="stable"), len(x) - 1]:
                taken = {level[j] for j in self._done(level, k, x, r)}
                level[k] = next(v for v in range(len(x) + 1) if v not in taken)
            if (level.max() + 1) * 2.1 * r <= room or r < 0.05:
                break
            r *= 0.9
        self.x, self.level, self.r = x, level, r
        self.base = [title(p.title)]
        ticks = nice_ticks(self.lo, self.hi, max(2, int((self.x1 - self.x0) / (1.6 if narrow() else 1.3))))
        self.ticks = [(float(self.px(v)), word) for v, word in zip(ticks, tick_words(ticks))]

    def _done(self, level, k, x, r):
        order = [*np.argsort(x if self.extra is None else x[:-1], kind="stable")] + ([] if self.extra is None else [len(x) - 1])
        before = order[:order.index(k)]
        return [j for j in before if abs(x[j] - x[k]) < 2.05 * r]

    def px(self, v):
        return self.x0 + (np.asarray(v, dtype=float) - self.lo) / (self.hi - self.lo) * (self.x1 - self.x0)

    def _draw(self, p, t):
        """0 to 1: the added value falls. 1 to 2: the beam tips and the support moves to where it balances again."""
        n_old = len(self.old)
        has = self.extra is not None
        landed = has and t >= 1
        s = float(_ease(t - 1)) if has else 0.0
        m0, m1 = float(self.old.mean()), float(self.new.mean())
        d0, d1 = float(np.median(self.old)), float(np.median(self.new))
        mean, median = m0 + (m1 - m0) * s, d0 + (d1 - d0) * s
        foot_x, y = float(self.px(mean)), self.beam
        # The weight on the far side tips the beam until the support stands under the balance point.
        away = (float(self.px(m1)) - foot_x) / (self.x1 - self.x0) if landed else 0.0
        lean = -float(np.clip(away * 0.9, -0.16, 0.16)) * float(_ease((t - 1) * 6)) if landed else 0.0

        def lift(x):
            return y + (x - foot_x) * lean
        parts = [line([(self.x0 - 0.3, lift(self.x0 - 0.3)), (self.x1 + 0.3, lift(self.x1 + 0.3))], INK, 5),
                 segments([[(x, lift(x) - 0.02), (x, lift(x) - 0.14)] for x, _ in self.ticks], MUTED, 2.5)]
        parts += [label(word, 0.3, MUTED, at=(x, lift(x) - 0.36), width=(self.x1 - self.x0) / len(self.ticks) * 0.95) for x, word in self.ticks]
        r = self.r
        spots = [(self.x[k], lift(self.x[k]) + r * 1.1 + self.level[k] * 2.1 * r) for k in range(n_old)]
        parts.append(dots(spots, r, BLUE))
        if has:
            home = lift(self.x[-1]) + r * 1.1 + self.level[-1] * 2.1 * r
            drop = (1 - float(_ease(t))) if t < 1 else 0
            at = (float(self.x[-1]), home + (self.field.y1 - 0.2 - home) * drop)
            wide = 6.5
            word_x = min(max(at[0], BODY.x0 + wide / 2), BODY.x1 - wide / 2)
            align, wx = ("right", BODY.x1) if at[0] > BODY.x1 - wide / 2 else ("left", BODY.x0) if at[0] < BODY.x0 + wide / 2 else ("center", word_x)
            if t > 0:
                parts.append(dot(at, r, ORANGE))
            if t >= 1:
                parts.append(reading(p.extra_name, f"{fmt(self.extra)} {p.unit}".strip(), 0.32, ORANGE, at=(wx, min(at[1] + r + 0.32, self.field.y1 - 0.2)), width=wide, align=align))
        # The median: a line with as many marks on each side.
        mx = float(self.px(median))
        parts += [dashed((mx, lift(mx)), (mx, self.top.y0), GREEN, 3.5),
                  self._word(p.median_name, median, p.unit, GREEN, mx, self.top.cy)]
        tip = lift(foot_x) - 0.52
        parts += [polygon([(foot_x, tip), (foot_x - 0.3, tip - 0.5), (foot_x + 0.3, tip - 0.5)], YELLOW, 1),
                  line([(foot_x, tip), (foot_x, y)], YELLOW, 4), self._word(p.mean_name, mean, p.unit, YELLOW, foot_x, self.foot.cy)]
        return parts

    def _word(self, name, value, unit, color, x, y):
        text, wide = f"{fmt(value)} {unit}".strip(), min(BODY.w, 8.5)
        half = min(text_width(f"{clean(name)}: {text}", 0.46) / 2, wide / 2)
        return reading(name, text, 0.4, color, at=(min(max(x, BODY.x0 + half), BODY.x1 - half), y), width=2 * half)

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 2)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.9)
        scene.play(live.to(1, 0.9, linear))
        scene.wait(0.15)
        scene.play(live.to(2, 2.2, linear))


class SelectionPressure(Box):
    manifest = {
        "id": "selection_pressure",
        "title": {"en": "Selection: who is left over", "pl": "Selekcja: kto zostaje"},
        "says": {"en": "Nobody adapts: the ones who bear it better survive more often, so round by round they are a larger share.",
                 "pl": "Nikt się nie dostosowuje: odporniejsi częściej przeżywają, więc z rundy na rundę jest ich większa część."},
        "always": {"en": "nobody changes; those who bear the pressure better are left over in larger share",
                   "pl": "nikt się nie zmienia; ci, którzy lepiej znoszą nacisk, stanowią coraz większą część"},
        "regime": "a group shrinks when (1 - its deaths) x (1 + growth) < 1; deaths are pressure for ordinary, pressure x (1 - resist) for tough",
        "good_for": ["antibiotic resistance", "natural selection", "evolution", "pesticide", "survival of the fittest", "herbicide", "survivorship",
                     "oporność na antybiotyki", "antybiotyk", "bakterie", "dobór naturalny", "ewolucja", "selekcja"],
        "shape": ["population over time", "share that shifts", "selection"],
        "params": {
            "title": TITLE,
            "tough_start": number(0, 50, 2, "{tough_name} at the start, %", "{tough_name} na początku, %", 1),
            "pressure": number(0, 1, 0.7, "{pressure_name}: share that dies", "{pressure_name}: jaka część ginie", 0.05),
            "resist": number(0, 1, 0.6, "{tough_name}: how much they are spared", "{tough_name}: jak bardzo oszczędzone", 0.05),
            "growth": number(0, 1, 0.2, "Regrowth per round", "Odrastanie na rundę", 0.05),
            "rounds": integer(0, 30, 12, "Rounds with: {pressure_name}", "Rundy, w których działa {pressure_name}"),
            "after": integer(0, 30, 0, "Rounds after it stops", "Rundy po ustaniu"),
            "ordinary_name": words("ordinary", "Word for the ordinary", "Słowo na zwykłe", max=24),
            "tough_name": words("tough", "Word for the tough", "Słowo na odporne", max=24),
            "pressure_name": words("pressure", "Word for the pressure", "Słowo na nacisk", max=24),
            "x_label": words("rounds", "Horizontal axis", "Oś pozioma"),
        },
        "facts": {
            "ordinary_left": fact("ordinary left, of 100 at the start", "zwykłych zostało, ze 100 na początku"),
            "tough_left": fact("tough left, of 100 at the start", "odpornych zostało, ze 100 na początku"),
            "total_left": fact("left in all, of 100 at the start", "zostało razem, ze 100 na początku"),
            "tough_share": fact("tough among those left", "odporni wśród pozostałych", unit="%"),
            "both_shrink": fact("both groups shrink under the pressure", "obie grupy maleją pod naciskiem"),
        },
        "main": ["pressure", "resist", "rounds"], "ghost": [],
        "example": {"tough_start": 3, "pressure": 0.6, "resist": 0.9, "growth": 0.5, "rounds": 8, "after": 0, "ordinary_name": "ordinary bacteria",
                    "tough_name": "resistant bacteria", "pressure_name": "antibiotic", "x_label": "days"},
    }

    def _course(self, p):
        """Counts after the deaths and after the regrowth of every round, of 100 at the start."""
        ordinary, tough = 100.0 - p.tough_start, float(p.tough_start)
        out = [((ordinary, tough), (ordinary, tough))]
        for k in range(p.rounds + p.after):
            harm = p.pressure if k < p.rounds else 0.0
            a, b = ordinary * (1 - harm), tough * (1 - harm * (1 - p.resist))
            left = (a, b)
            a, b = a * (1 + p.growth), b * (1 + p.growth)
            full = max((a + b) / 100, 1.0)
            ordinary, tough = a / full, b / full
            out.append((left, (ordinary, tough)))
        return out

    def facts(self, p):
        a, b = self._course(p)[-1][1]
        up = 1 + p.growth
        return {"ordinary_left": round(a, 2), "tough_left": round(b, 2), "total_left": round(a + b, 2),
                "tough_share": round(100 * b / (a + b), 1) if a + b > 1e-9 else None,
                "both_shrink": bool((1 - p.pressure) * up < 1 and (1 - p.pressure * (1 - p.resist)) * up < 1)}

    def _setup(self, p):
        self.course = self._course(p)
        dish, right = body(p).split(0.5 if narrow() else 0.42, 0.25 if narrow() else 0.4)
        self.names, dish = two_words(dish, p.ordinary_name + ": 100", p.tough_name + ": 100", 0.34, "bottom", ends=False)
        total = p.rounds + p.after
        self.plot = Plot(right, (0, max(total, 1)), (0, 100), p.x_label, " ")
        # A hundred places on a slightly shaken grid; everybody keeps one place for life.
        side = min(dish.h, dish.w * 0.62) if not narrow() else dish.h
        rows = 10 if not narrow() else 7
        columns = math.ceil(100 / rows)
        gx, gy = min(dish.w / columns, 0.62), dish.h / rows
        rng = np.random.default_rng(12)
        grid = np.array([(dish.cx + (c - (columns - 1) / 2) * gx, dish.cy + ((rows - 1) / 2 - r) * gy) for r in range(rows) for c in range(columns)])
        grid = grid[rng.permutation(len(grid))[:100]]
        self.r = min(gx, gy) * 0.36
        self.spots = grid + rng.uniform(-0.1, 0.1, (100, 2)) * (gx, gy)
        a = self.plot.area
        self.base = [title(p.title), self.plot.mob]
        if p.rounds:
            x1 = float(self.plot.px(p.rounds)) if total else a.x1
            self.base += [polygon([(a.x0, a.y0), (x1, a.y0), (x1, a.y1), (a.x0, a.y1)], RED, 0.1),
                          label(p.pressure_name, 0.32, RED, at=(a.x0, right.y1 - 0.2), width=a.w, align="left")]

    def _at(self, t):
        """(ordinary, tough, dying ordinary, dying tough) at a time in rounds: first the deaths, then the regrowth."""
        k = min(int(t), len(self.course) - 1)
        now = self.course[k][1]
        if k == len(self.course) - 1:
            return (*now, 0, 0, 0)
        left, grown = self.course[k + 1]
        s = t - k
        if s < 0.5:
            u = float(_ease(s * 2))
            return (left[0], left[1], now[0] - left[0], now[1] - left[1], 1 - u)
        u = float(_ease(s * 2 - 1))
        return (left[0] + (grown[0] - left[0]) * u, left[1] + (grown[1] - left[1]) * u, 0, 0, 0)

    def _draw(self, p, t):
        a, b, gone_a, gone_b, alive = self._at(t)
        parts = []
        # The ordinary fill the places from one end of the list, the tough from the other: a place is never shared.
        na, nb = int(round(a)), min(int(round(b)), 100 - int(round(a)))
        for start, count, gone, color, back in ((0, na, gone_a, BLUE, False), (0, nb, gone_b, ORANGE, True)):
            who = self.spots[::-1] if back else self.spots
            if count:
                parts.append(dots(who[:count], self.r, color))
            dying = int(round(count + gone)) - count
            if dying > 0 and alive > 0.02:
                spots = who[count:count + dying]
                parts.append(dots(spots, self.r * (0.35 + 0.65 * alive), color, 0.2 + 0.8 * alive))
        for name, value, color, slot in ((p.ordinary_name, a + gone_a * alive, BLUE, self.names[0]), (p.tough_name, b + gone_b * alive, ORANGE, self.names[1])):
            parts.append(reading(name, str(int(round(value))) if value >= 1 or value < 0.005 else fmt(value, 1), 0.34, color, **slot))
        # The same as two bands over time: ordinary on top of the tough.
        n = int(t)
        xs, low, high = [0.0], [self.course[0][1][1]], [100.0]
        for k in range(1, n + 1):
            (la, lb), (ga, gb) = self.course[k]
            xs += [k - 0.5, k]
            low += [lb, gb]
            high += [la + lb, ga + gb]
        if t > n + 1e-9:
            xs.append(t)
            low.append(b + gone_b * alive)
            high.append(a + b + (gone_a + gone_b) * alive)
        if len(xs) > 1:
            low, high = np.array(low), np.array(high)
            parts += [self.plot.under(xs, low, ORANGE, 0.8), self.plot.under(xs, high, BLUE, 0.6, base=low)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.rounds + p.after)]

    def animate(self, scene, p):
        self._setup(p)
        total = p.rounds + p.after
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.6)
        scene.play(live.to(max(total, 0.001), min(2.5 + 0.35 * total, 5.0), linear))
