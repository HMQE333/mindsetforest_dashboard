"""Boxes about things that happen step by step: calls that return, strands that are copied, stages that change one thing."""

import numpy as np

from box import *
from boxes.common import ease


class CallStack(Box):
    manifest = {
        "id": "call_stack",
        "title": {"en": "Calls that wait and return", "pl": "Wywołania, które czekają i wracają"},
        "says": {"en": "Each call opens another and waits; from the deepest one the results come back up, one by one.",
                 "pl": "Każde wywołanie otwiera następne i czeka; od najgłębszego wyniki wracają w górę, jeden po drugim."},
        "always": {"en": "each call waits until the one it made returns; results come back in reverse order",
                   "pl": "każde wywołanie czeka, aż wróci to, które samo otworzyło; wyniki wracają w odwrotnej kolejności"},
        "regime": "moment up to the number of calls goes down, from there to twice that number comes back up",
        "good_for": ["recursion", "call stack", "factorial", "function calls", "nested tasks", "delegation", "divide and conquer",
                     "rekurencja", "silnia", "stos wywołań", "zagnieżdżenie", "funkcja woła funkcję", "programowanie"],
        "shape": ["nesting", "there and back", "waiting"],
        "params": {
            "title": TITLE,
            "calls": items(["fact(3)", "fact(2)", "fact(1)"], "Calls, outermost first", "Wywołania, od zewnętrznego", 2, 8),
            "results": items(["6", "2", "1"], "Result of the call at the same place", "Wynik wywołania na tym samym miejscu", 2, 8),
            "moment": integer(0, 16, 16, "How many calls and returns have happened", "Ile wywołań i powrotów już było"),
            "waiting_name": words("waiting", "Word for waiting", "Słowo: czeka", max=24),
            "returns_name": words("returns", "Word for returning", "Słowo: oddaje", max=24),
        },
        "facts": {
            "depth": fact("calls made", "ile wywołań otwarto"), "waiting": fact("calls waiting for another", "ile wywołań czeka"),
            "returned": fact("calls that have returned", "ile wywołań wróciło"), "finished": fact("the outermost call has its result", "zewnętrzne ma swój wynik"),
        },
        "main": ["moment"], "ghost": [],
        "example": {"calls": ["factorial(4) = 4 · ?", "factorial(3) = 3 · ?", "factorial(2) = 2 · ?", "factorial(1) = 1"], "results": ["24", "6", "2", "1"]},
    }

    def _state(self, p):
        n = min(len(p.calls), len(p.results))
        now = min(p.moment, 2 * n)
        return n, now, min(now, n), max(now - n, 0)

    def facts(self, p):
        n, _, made, back = self._state(p)
        return {"depth": made, "waiting": max(made - back - 1, 0), "returned": back, "finished": back == n}

    def _setup(self, p):
        self.n, self.now, _, _ = self._state(p)
        n = self.n
        foot, area = body(p).cut("bottom", 0.55, 0.12)
        strips = area.rows(n)
        high = min(strips[0].h * (0.72 if n < 7 else 0.8), 1.0)
        # Every call stands one step deeper: down is into the call, up is back out of it.
        step = min((area.w * (0.24 if narrow() else 0.3)) / max(n - 1, 1), 0.9)
        lane = 1.5 if narrow() else 2.6
        wide = min(area.w - lane - step * (n - 1), 5.6 if narrow() else 6.2)
        left = area.cx - (wide + step * (n - 1) + lane) / 2
        self.cards = [Area(left + step * k, s.cy - high / 2, left + step * k + wide, s.cy + high / 2) for k, s in enumerate(strips)]
        self.step, self.gap = step, strips[0].h - high
        self.lane = left + wide + step * (n - 1) + 0.25
        self.lane_width = lane - 0.25
        self.base = [title(p.title)]
        self.slots = foot.columns(2, 0.3)

    def _draw(self, p, t):
        """t counts calls, then returns; a fraction is the way into or out of a call."""
        n, parts = self.n, []
        down, up = min(t, n), max(t - n, 0)
        made, back = int(np.ceil(down - 1e-9)), int(up + 1e-9)
        done = lambda k: k >= n - back                      # noqa: E731
        for k in range(made):
            s = ease((down - k) / 0.7)
            box = self.cards[k]
            if k:
                above, x = self.cards[k - 1], box.x0 + min(0.35, box.w / 8)
                a, b = (x, above.y0), (x, box.y1)
                parts.append(arrow(a, (x, a[1] + (b[1] - a[1]) * max(s, 0.3)), MUTED, 4, tip=min(0.18, self.gap * 0.7)))
            active = (k == made - 1 and back == 0) or k == n - 1 - back
            color = GREEN if done(k) else YELLOW if active else BLUE
            shift = (1 - s) * self.step
            box = Area(box.x0 - shift, box.y0, box.x1 - shift, box.y1)
            badge = min(1.7 if not narrow() else 1.5, box.w * 0.32)
            text = Area(box.x0, box.y0, box.x1 - badge - 0.1, box.y1)
            parts += [card(box, color, PANEL, max(s, 0.3), 4 if active else 2.5, 0.1),
                      label(p.calls[k], 0.36, INK, at=(text.x0 + 0.2, text.cy), width=text.w - 0.3, align="left", lines=2 if box.h > 0.9 else 1)]
            if done(k):
                parts.append(label(p.results[k], 0.4, GREEN, at=(box.x1 - 0.18, box.cy), width=badge, align="right", weight="SemiBold"))
            elif not active:
                parts.append(dots([(box.x1 - 0.3 - 0.24 * j, box.cy) for j in range(3)], 0.06, BLUE))
        # Results travel up the lane on the right, each into the call that waits for it.
        for k in range(n - 1, 0, -1):
            order = n - k                                     # this return happens between order and order + 1
            s = ease((up - order) / 0.75) if up >= order else -1
            if s < 0 or order > self.now - n + (1 if t > self.now else 0):
                continue
            a, b = self.cards[k], self.cards[k - 1]
            path = np.array([(a.x1 + 0.08, a.cy), (self.lane, a.cy), (self.lane, b.cy), (b.x1 + 0.08, b.cy)])
            if s > 0.05:
                cut = path if s >= 1 else trim(path, 0, (1 - s) * float(np.hypot(*np.diff(path, axis=0).T).sum()))
                parts.append(arrow_on(cut, GREEN, 4, 0.2))
                if s < 1:
                    value = label(p.results[k], 0.36, BG, at=cut[-1], width=1.2, weight="SemiBold")
                    half = max(value.get_width() / 2, 0.12) + 0.14
                    parts += [card(Area(cut[-1][0] - half, cut[-1][1] - 0.27, cut[-1][0] + half, cut[-1][1] + 0.27), YELLOW, YELLOW, 1, 0, 0.12), value]
        waiting = max(made - back - 1, 0)
        parts += [reading(p.waiting_name, str(waiting), 0.36, BLUE, at=self.slots[0].center, width=self.slots[0].w),
                  reading(p.returns_name, str(back), 0.36, GREEN, at=self.slots[1].center, width=self.slots[1].w)]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.now)]

    def animate(self, scene, p):
        self._setup(p)
        n, now = self.n, self.now
        live = Live(lambda t: self._draw(p, t), min(now, 1))
        scene.add(*self.base, live)
        scene.wait(0.5)
        if now > 1:
            scene.play(live.to(min(now, n), 0.4 + 0.35 * min(now, n), linear))
        if now > n:
            scene.wait(0.3)
            scene.play(live.to(now, 0.6 + 0.45 * (now - n), linear))
        if now < 3:
            scene.wait(1.5)


class TemplateCopy(Box):
    manifest = {
        "id": "template_copy",
        "title": {"en": "Copying from a template", "pl": "Kopiowanie według wzoru"},
        "says": {"en": "Two strands part, and each old one decides, piece by piece, what its new partner looks like.",
                 "pl": "Dwie nici się rozchodzą, a każda stara wyznacza kawałek po kawałku, jaka będzie jej nowa partnerka."},
        "always": {"en": "two strands part; each old one gets a new partner, piece by piece, by one fixed rule of what fits what",
                   "pl": "dwie nici się rozchodzą; każda stara dostaje nową partnerkę, kawałek po kawałku, według jednej stałej reguły"},
        "good_for": ["DNA replication", "base pairing", "copying", "template", "mutation", "complementary strand", "genetics",
                     "replikacja DNA", "kopiowanie DNA", "zasady azotowe", "mutacja", "nić", "helisa", "komplementarność"],
        "shape": ["copying", "matching pairs", "two from one"],
        "params": {
            "title": TITLE,
            "template": items(["A", "T", "G", "C", "T", "A"], "Pieces of one old strand", "Kawałki jednej starej nici", 3, 12),
            "pairs": items(["A-T", "G-C"], "What fits what, as A-T", "Co pasuje do czego, w postaci A-T", 1, 8),
            "progress": number(0, 100, 100, "How much is copied, %", "Ile już skopiowano, %", 1),
            "wrong": integer(0, 12, 0, "Place of a wrong piece (0 = none)", "Miejsce złego kawałka (0 = brak)"),
            "old_name": words("old strand", "Name of the old strands", "Nazwa starych nici", max=24),
            "new_name": words("new strand", "Name of the new strands", "Nazwa nowych nici", max=24),
        },
        "facts": {
            "copied": fact("places copied", "skopiowane miejsca"), "complete": fact("both copies are whole", "obie kopie są pełne"),
            "mismatches": fact("wrong pieces", "złe kawałki"),
            "without_partner": fact("pieces no rule gives a partner to", "kawałki bez partnera w regułach", max=0,
                                    why="some pieces of `template` stand in no pair; add them to `pairs`"),
        },
        "main": ["progress", "wrong"], "ghost": [],
        "example": {"template": ["A", "T", "G", "C", "C", "A", "T", "G"], "pairs": ["A-T", "G-C"], "progress": 100},
    }

    def _strands(self, p):
        rule = {}
        for text in p.pairs:
            two = [clean(t) for t in text.replace("–", "-").split("-", 1)]
            if len(two) == 2 and all(two):
                rule.setdefault(two[0].lower(), two[1])
                rule.setdefault(two[1].lower(), two[0])
        top = list(p.template)
        bottom = [rule.get(clean(t).lower()) for t in top]
        n = len(top)
        copied = min(int(np.floor(n * p.progress / 100 + 1e-9)), n)
        bad = p.wrong if 1 <= p.wrong <= n and bottom[p.wrong - 1] else 0
        other = next((piece for piece in [*[clean(t) for t in top], *[b for b in bottom if b]]
                      if bad and clean(piece).lower() != clean(bottom[bad - 1]).lower()), "")
        return top, bottom, copied, (bad if other else 0), other

    def facts(self, p):
        top, bottom, copied, bad, _ = self._strands(p)
        return {"copied": copied, "complete": copied == len(top), "mismatches": 1 if 0 < bad <= copied else 0,
                "without_partner": sum(b is None for b in bottom)}

    def _setup(self, p):
        self.top, self.bottom, _, self.bad, self.other = self._strands(p)
        foot, area = body(p).cut("bottom", 0.55, 0.1)
        self.area, n, self.made = area, len(self.top), {}
        self.pitch = min(area.w / n, 1.5)
        self.x0 = area.cx - self.pitch * (n - 1) / 2
        self.w, self.h = min(self.pitch * 0.8, 1.2) / 2, 0.34
        self.near = self.h + 0.14                     # half the distance of two partners
        self.far = min(area.h / 4, 1.75)              # how far apart the two copies end
        # The fork is open over about two pieces, and a new piece needs one more to snap on.
        self.reach = 2.2
        copied = self.facts(p)["copied"]
        self.end = copied + 2.0 if copied else 2.0 * n * p.progress / 100
        self.base = [title(p.title), legend([(p.old_name, BLUE), (p.new_name, YELLOW)], foot, 0.34)]

    def _apart(self, k, u):
        """How open the fork is at piece k (0..1) when it has moved u pieces."""
        return ease((u - k) / self.reach)

    def _rail(self, u, side, outer, k0, k1):
        ks = np.linspace(k0, k1, max(int((k1 - k0) * 8), 2) + 1)
        off = np.array([self.near + (self.far - self.near + self.near) * self._apart(k, u) for k in ks])
        y = self.area.cy + side * (off + (self.h + 0.08) * (1 if outer else 1))
        return np.stack([self.x0 + ks * self.pitch, y], 1)

    def _piece(self, key, text, x, y, color):
        """The card of one piece and its letter. Made once and moved: at rest they are the same objects."""
        if key not in self.made:
            box = Area(-self.w, -self.h, self.w, self.h)
            self.made[key] = (card(box, color, PANEL, 1, 3, 0.1), label(text, 0.38, INK, width=box.w - 0.1, weight="SemiBold"), (0.0, 0.0))
        back, letter, at = self.made[key]
        if abs(at[0] - x) + abs(at[1] - y) > 1e-6:
            by = np.array([x - at[0], y - at[1], 0.0])
            back, letter = back.copy().shift(by), letter.copy().shift(by)
            self.made[key] = (back, letter, (x, y))
        self.cards.append(back)
        self.letters.append(letter)

    def _draw(self, p, u):
        n, cy, parts, rungs, bad_marks = len(self.top), self.area.cy, [], [], []
        self.cards, self.letters = [], []      # all cards, then all letters: two strokes of the brush instead of forty
        for side in (1, -1):
            parts.append(line(self._rail(u, side, True, -0.45, n - 0.55), BLUE, 6))
        for k in range(n):
            x, open_ = self.x0 + k * self.pitch, self._apart(k, u)
            old = self.near + self.far * open_
            pair = (self.top[k], self.bottom[k] or "?")
            if open_ < 0.02 and self.bottom[k]:
                rungs.append([(x, cy - self.near + self.h), (x, cy + self.near - self.h)])
            # The new piece leaves the pool in the middle once the fork has passed, and snaps on.
            s = ease(u - k - self.reach + 0.2)
            for side, piece, partner in ((1, pair[0], pair[1]), (-1, pair[1], pair[0])):
                self._piece((k, side), piece, x, cy + side * old, BLUE)
                if s <= 0 or partner == "?" or piece == "?":
                    continue
                wrong = side > 0 and self.bad == k + 1
                goal = cy + side * (old - 2 * self.near - (0.16 if wrong else 0))
                from_x, from_y = x + self.pitch * 1.3, cy
                at = (from_x + (x - from_x) * s, from_y + (goal - from_y) * s)
                if s < 1 and u - k < self.reach + 0.05:
                    continue
                self._piece((k, side, "new"), self.other if wrong else partner, *at, RED if wrong else YELLOW)
                if s >= 0.999:
                    if wrong:
                        bad_marks.append(x)
                    else:
                        rungs.append([(x, cy + side * (old - self.h)), (x, goal + side * self.h)])
        parts.insert(0, segments(rungs, INK, 5, 0.9))
        # The new backbones, as far as they are whole.
        whole = int(np.floor(u - self.reach - 0.8 + 1e-6)) + 1
        if whole >= 1:
            ks = np.linspace(-0.45, min(whole, n) - 0.55, 40)
            for side in (1, -1):
                y = [cy + side * (self.near + self.far * self._apart(k, u) - 2 * self.near - self.h - 0.08) for k in ks]
                parts.insert(0, line(np.stack([self.x0 + ks * self.pitch, y], 1), YELLOW, 6))
        parts += [*self.cards, *self.letters]
        for x in bad_marks:
            y = cy + self.far - self.near - self.h - 0.45
            parts.append(segments([[(x - 0.14, y - 0.14), (x + 0.14, y + 0.14)], [(x - 0.14, y + 0.14), (x + 0.14, y - 0.14)]], RED, 7))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.end)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda u: self._draw(p, u), -0.5)
        scene.add(*self.base, live)
        scene.wait(0.7)
        scene.play(live.to(max(self.end, 0.0), 4.4, linear))


class ProcessSteps(Box):
    manifest = {
        "id": "process_steps",
        "title": {"en": "One thing through every stage", "pl": "Jedna rzecz przez wszystkie etapy"},
        "says": {"en": "One thing goes through the stages in order, and each stage leaves its mark on it.",
                 "pl": "Jedna rzecz przechodzi kolejne etapy, a każdy zostawia na niej swój ślad."},
        "always": {"en": "one thing passes every stage once, in this order, and nothing comes back",
                   "pl": "jedna rzecz przechodzi każdy etap raz, w tej kolejności, i nic nie wraca"},
        "good_for": ["process", "stages", "how it is made", "digestion", "signal path", "recipe", "from raw to finished", "law making",
                     "proces", "etapy", "jak powstaje", "trawienie", "krok po kroku", "przetwarzanie", "droga ustawy"],
        "shape": ["sequence", "transformation step by step", "one way"],
        "params": {
            "title": TITLE,
            "stages": items(["cut", "cook", "serve"], "Stages, in order", "Etapy, po kolei", 2, 6),
            "changes": items(["smaller", "soft", "on the plate"], "What each stage does to it", "Co każdy etap z tym robi", 2, 6),
            "start_name": words("before", "What goes in", "Co wchodzi"), "end_name": words("after", "What comes out", "Co wychodzi"),
            "moment": integer(0, 6, 6, "Stages passed", "Ile etapów za nim"),
        },
        "facts": {"stages": fact("stages in all", "ile jest etapów"), "passed": fact("stages passed", "ile etapów za nim"),
                  "finished": fact("it has passed them all", "przeszło wszystkie")},
        "main": ["moment"], "ghost": [],
        "example": {"stages": ["mouth", "stomach", "small intestine", "large intestine"],
                    "changes": ["ground and wetted", "acid takes it apart", "food goes into the blood", "water is taken back"],
                    "start_name": "a bite of bread", "end_name": "what is left"},
    }

    def _count(self, p):
        n = min(len(p.stages), len(p.changes))
        return n, min(p.moment, n)

    def facts(self, p):
        n, passed = self._count(p)
        return {"stages": n, "passed": passed, "finished": passed == n}

    def _setup(self, p):
        area = body(p)
        n, self.now = self._count(p)
        self.n = n
        self.base = [title(p.title)]
        self.gates, self.names, self.notes = [], [], []
        colors = [SERIES[k % len(SERIES)] for k in range(n)]
        self.colors = colors
        if narrow():
            # Downwards: the road on the left, the stage across it, what it does on the right.
            head, rest = area.cut("top", 0.7, 0.05)
            foot, rest = rest.cut("bottom", 0.7, 0.05)
            road = area.x0 + 0.65
            strips = rest.rows(n)
            high = min(strips[0].h - 0.12, 0.95)
            self.stops = [(road, head.cy), *((road, s.cy) for s in strips), (road, foot.cy)]
            half = (area.x1 - road - 0.6) * 0.46
            for k, s in enumerate(strips):
                self.gates.append(Area(road - 0.5, s.cy - high / 2, road + 0.5, s.cy + high / 2))
                self.names.append(label(p.stages[k], 0.36, colors[k], at=(road + 0.7, s.cy), width=half - 0.15, lines=2 if high > 0.8 else 1, align="left", weight="SemiBold"))
                self.notes.append(label(p.changes[k], 0.34, INK, at=(road + 0.75 + half, s.cy), width=area.x1 - road - 0.75 - half, lines=2 if high > 0.8 else 1, align="left"))
            self.ends = [label(p.start_name, 0.36, MUTED, at=(road + 0.7, head.cy), width=area.x1 - road - 0.7, align="left"),
                         label(p.end_name, 0.4, YELLOW, at=(road + 0.7, foot.cy), width=area.x1 - road - 0.7, align="left", weight="SemiBold")]
        else:
            side = 1.75
            first, rest = area.cut("left", side, 0.05)
            last, rest = rest.cut("right", side, 0.05)
            columns, y = rest.columns(n, 0.12), area.cy + 0.35
            self.stops = [(first.cx, y), *((c.cx, y) for c in columns), (last.cx, y)]
            for k, c in enumerate(columns):
                wide = min(c.w * 0.42, 1.0)
                self.gates.append(Area(c.cx - wide, y - 1.0, c.cx + wide, y + 1.0))
                self.names.append(label(p.stages[k], 0.38, colors[k], at=(c.cx, y + 1.65), width=c.w - 0.1, lines=2, weight="SemiBold"))
                self.notes.append(label(p.changes[k], 0.34, INK, at=(c.cx, y - 1.95), width=c.w - 0.1, lines=4))
            self.ends = [label(p.start_name, 0.34, MUTED, at=(first.cx, y - 1.1), width=side, lines=3),
                         label(p.end_name, 0.36, YELLOW, at=(last.cx, y - 1.1), width=side, lines=3, weight="SemiBold")]

    def _thing(self, at, passed):
        """The thing itself: a plain disc that takes on one colored slice from every stage it has passed."""
        r, n = 0.36 if narrow() else 0.48, self.n
        parts = [dot(at, r, "#5B6675")]
        for k in range(passed):
            angle = np.pi / 2 - 2 * np.pi * np.linspace(k, k + 1, 13) / n
            parts.append(polygon([at, *((at[0] + r * np.cos(a), at[1] + r * np.sin(a)) for a in angle)], self.colors[k], 1))
        return [*parts, ring(at, r, INK, 3)]

    def _draw(self, p, t):
        """t counts stages: at k + 1 it stands behind stage k. Inside a gate it slows down and changes."""
        n, stops = self.n, np.array(self.stops, dtype=float)
        # Between two stages the thing rests half way, so that a stopped picture shows which are passed.
        half = [stops[0], *((stops[k] + stops[k + 1]) / 2 for k in range(1, n)), stops[-1]]
        k = min(int(t + 1e-9), n)
        s = t - k
        if s <= 1e-9:
            at, passed = half[k], k
        else:
            s = float(s)
            a, gate, b = half[k], stops[k + 1], half[k + 1]
            at = a + (gate - a) * ease(s / 0.4) if s < 0.4 else gate if s < 0.65 else gate + (b - gate) * ease((s - 0.65) / 0.35)
            passed = k + (s >= 0.52)
        parts = [line([stops[0], stops[-1]], FAINT, 5)]
        if np.hypot(*(at - stops[0])) > 0.05:
            parts.append(line([stops[0], at], MUTED, 5))
        for j, gate in enumerate(self.gates):
            on = j < passed
            here = s > 1e-9 and j == k
            parts.append(card(gate, self.colors[j] if on or here else FAINT, self.colors[j] if here else PANEL, 0.35 if here else 1, 4 if here else 2.5, 0.12))
            parts.append(self.names[j])
            if on:
                parts.append(self.notes[j])
        parts.append(self.ends[0])
        if passed == n and s <= 1e-9:
            parts.append(self.ends[1])
        return [*parts, *self._thing(tuple(at), passed)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.now)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        if self.now:
            scene.play(live.to(self.now, 0.6 + 0.95 * self.now if self.now < 5 else 5.2, linear))
        else:
            scene.wait(2)
