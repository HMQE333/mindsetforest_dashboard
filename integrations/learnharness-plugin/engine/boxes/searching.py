"""Boxes about finding one thing among many."""

import numpy as np

from box import *
from boxes.common import ease, two_words


# The search itself is ported from Manim Skill, docs/evaluations/animation-craft-20261029/binary_search-v2.py, `steps`
# (MIT, Copyright (c) awesome-skills), commit f8479fa475aace157f12a161519e4bb497a35fbf. Changed: counted from 1, any number of things up to a million, stopped
# after as many questions as wanted; drawn as a stair of rows instead of one row. The licence text is in THIRD_PARTY.md.
def steps(count, target):
    """(first, last, middle) of what is left before each question, until the middle one is the one."""
    low, high, out = 1, count, []
    while low <= high:
        middle = (low + high) // 2
        out.append((low, high, middle))
        if middle == target:
            break
        if middle < target:
            low = middle + 1
        else:
            high = middle - 1
    return out


def _count(n):
    """Every number whole: beside 999,999 a "1M" would be another kind of number."""
    return fmt(n) if n < 1000000 else "1\u202f000\u202f000" if language() == "pl" else "1,000,000"


class HalvingSearch(Box):
    manifest = {
        "id": "halving_search",
        "title": {"en": "Half of it gone with each question", "pl": "Każde pytanie odrzuca połowę"},
        "says": {"en": "Ask about the middle: half of what is left drops out each time.",
                 "pl": "Pytaj o środek: za każdym razem odpada połowa tego, co zostało."},
        "always": {"en": "everything stands in order; each answer says smaller, larger or found",
                   "pl": "wszystko stoi po kolei; każda odpowiedź mówi: mniej, więcej albo to jest to"},
        "regime": "twice as many need one question more: 1000 take 10, a million 20; not for things out of order (sorting)",
        "good_for": ["binary search", "guess the number", "looking up a word in a dictionary", "logarithm", "twenty questions", "finding a faulty version", "halving",
                     "wyszukiwanie binarne", "zgadywanie liczby", "szukanie w słowniku", "logarytm", "przeszukiwanie", "połowienie"],
        "shape": ["halving", "narrowing down", "few steps for many things"],
        "params": {
            "title": TITLE,
            "count": integer(3, 1000000, 15, "How many", "Ile rzeczy"), "target": integer(1, 1000000, 13, "Which one is sought", "Która jest szukana"),
            "names": items([], "Names in order, instead of numbers", "Nazwy po kolei, zamiast liczb", 0, 15, max=12), "asked": integer(0, 20, 20, "Questions asked", "Zadane pytania"),
            "sought_name": words("sought", "Word for the one sought", "Słowo przy szukanej", max=16), "left_name": words("still possible", "Name of what is left", "Nazwa tego, co zostaje", max=20),
            "halving_name": words("halving", "Name of this way", "Nazwa tego sposobu", max=14), "single_name": words("one by one", "Name of the slow way", "Nazwa wolnego sposobu", max=14),
        },
        "facts": {
            "needed": fact("questions until it is found", "ile pytań, aż się znajdzie"), "most_needed": fact("questions that are always enough for so many", "ile pytań zawsze wystarczy przy tylu"),
            "one_by_one": fact("looks needed one by one from the start", "ile sprawdzeń po kolei od początku"), "left_now": fact("still possible after the questions asked", "ile zostaje po zadanych pytaniach"),
            "found": fact("it is found", "jest znaleziona"),
        },
        "main": ["target", "count", "asked"], "ghost": [],
        "example": {"names": ["Adam", "Anna", "Ben", "Clara", "David", "Ella", "Felix", "Greta", "Hugo", "Ida", "Jonas"], "target": 7, "sought_name": "looking for", "left_name": "names left", "halving_name": "in the middle",
                    "single_name": "from the top"},
    }
    ROWS = 6

    def _many(self, p):
        return len(p.names) if len(p.names) >= 3 else p.count

    def _target(self, p):
        return min(p.target, self._many(p))

    def _course(self, p):
        """(the questions that are asked, the row left after them or None when it is found)."""
        full = steps(self._many(p), self._target(p))
        asked = full[:p.asked]
        if len(asked) == len(full):
            return asked, None
        return asked, full[len(asked)][:2]

    def facts(self, p):
        n, full = self._many(p), steps(self._many(p), self._target(p))
        asked, left = self._course(p)
        return {"needed": len(full), "most_needed": n.bit_length(), "one_by_one": self._target(p), "left_now": 1 if left is None else left[1] - left[0] + 1, "found": left is None}

    def remarks(self, p):
        n = self._many(p)
        return ([f"target is {p.target}, but there are only {n}: the last one is sought"] if p.target > n else []) + (["names needs at least 3 of them: numbers are drawn"] if 0 < len(p.names) < 3 else [])

    def _word(self, p, i):
        return p.names[i - 1] if len(p.names) >= 3 else _count(i)

    def _setup(self, p):
        area = body(p)
        self.asked, left = self._course(p)
        self.rows = [(low, high, middle) for low, high, middle in self.asked] + ([(*left, None)] if left else [])
        self.found = left is None
        self.sought = f"{clean(p.sought_name)}: {self._word(p, self._target(p))}" if clean(p.sought_name) else self._word(p, self._target(p))
        n = self._many(p)
        longest = f"{clean(p.left_name)}: {_count(n)}" if clean(p.left_name) else _count(n)
        self.top, area = two_words(area, self.sought, longest, 0.4)
        foot, field = area.cut("bottom", 1.3 if narrow() else 1.1, 0.3)
        self.field = field.inset(0, 0.05)
        shown = min(max(len(self.rows), 2), self.ROWS)
        self.pitch = min(self.field.h / (shown - 0.35), 1.75)
        self.high = min(0.62 * self.pitch, 0.95)
        self.first = self.field.cy + (self.pitch * (shown - 1)) / 2
        # The two ways, counted: this one so far, the other one in all.
        aside = min(max(text_width(clean(t), 0.34) for t in (p.halving_name, p.single_name)) + 0.05, foot.w * 0.35)
        room = text_width(_count(max(self._target(p), 100)), 0.38, "SemiBold") + 0.2
        up, low = foot.rows(2, 0.12)
        self.bars = [Area(r.x0 + aside + 0.25, r.y0, r.x1 - room, r.y1) for r in (up, low)]
        self.scale = self.bars[0].w / max(self._target(p), len(steps(n, self._target(p))))
        self.base = [title(p.title), label(self.sought, 0.4, GREEN, weight="SemiBold", **self.top[0]), line([(foot.x0, foot.y1 + 0.16), (foot.x1, foot.y1 + 0.16)], FAINT, 2)]
        for text, r, color in ((p.halving_name, up, YELLOW), (p.single_name, low, MUTED)):
            self.base.append(label(text, 0.34, color, at=(r.x0 + aside, r.cy), width=aside, align="right"))
        self.base += self._counted(1, self._target(p), MUTED)

    def _counted(self, k, value, color):
        a = self.bars[k]
        x = a.x0 + max(value * self.scale, 0.03)
        return [polygon([(a.x0, a.y0), (x, a.y0), (x, a.y1), (a.x0, a.y1)], color, 0.9), label(_count(value), 0.38, color, at=(x + 0.12, a.cy), width=a.x1 - x + 5, align="left", weight="SemiBold")]

    def _y(self, slot):
        return self.first - slot * self.pitch

    def _place(self, r, i, last=False):
        """Where thing i of row r begins (or ends) when the row has its whole width."""
        low, high, _ = self.rows[r]
        return self.field.x0 + (i - low + (1 if last else 0)) / (high - low + 1) * self.field.w

    def _kept(self, r):
        """The part of row r that the next row shows."""
        low, high, _ = self.rows[r + 1]
        return self._place(r, low), self._place(r, high, True)

    def _row(self, p, r, y, u, grown=1.0):
        """Row r at a height. u: 0 nobody has asked, 0.5 the middle is asked, 1 the impossible half is gone. grown: it is still opening."""
        low, high, middle = self.rows[r]
        f, many = self.field, high - low + 1
        x0, x1 = (f.x0, f.x1) if grown >= 1 else (a + (b - a) * grown for a, b in zip(self._kept(r - 1), (f.x0, f.x1)))
        top, bottom = y + self.high / 2, y - self.high / 2
        at = lambda i: x0 + (i - low) / many * (x1 - x0)         # noqa: E731
        block = lambda a, b, color: polygon([(at(a), bottom), (at(b), bottom), (at(b), top), (at(a), top)], color, 1)       # noqa: E731
        live = mix(PANEL, BLUE, 0.6)
        parts = [block(low, high + 1, live)]
        gone, last = None, r == len(self.rows) - 1
        if middle is not None and u > 0.5 and not last:
            gone = (low, middle + 1) if self.rows[r + 1][0] > middle else (middle, high + 1)
            parts.append(block(*gone, mix(live, PANEL, ease(2 * u - 1))))
        hit = middle is not None and last and u >= 1
        mark = GREEN if hit else YELLOW
        if hit:
            gone = (low, high + 1)
            parts.append(block(low, high + 1, PANEL))
        asked = middle is not None and u > 0
        if asked:
            parts.append(block(middle, middle + 1, mark))
        cell = f.w / many
        walls = lambda free=lambda x: True: [segments([[(at(i), bottom), (at(i), top)] for i in range(low + 1, high + 1) if free(at(i))], BG, 4)] if cell > 0.2 and many > 1 else []       # noqa: E731
        if grown < 1:
            return parts + walls()
        faded = lambda i: gone is not None and gone[0] <= i < gone[1]        # noqa: E731
        size = 0.36
        if many <= 31 and max(text_width(self._word(p, i), size, "SemiBold") for i in range(low, high + 1)) <= cell - 0.1:
            return parts + walls() + [label(self._word(p, i), size, BG if asked and i == middle else MUTED if faded(i) else INK, at=((at(i) + at(i + 1)) / 2, y), width=cell, weight="SemiBold") for i in range(low, high + 1)]
        # Too many for a word each: the first, the last, and the one that is asked about.
        taken, tag, ends, spans = [f.x1 + 1, f.x0 - 1], [], [], []
        if asked:
            text = self._word(p, middle)
            wide = text_width(text, size, "SemiBold") + 0.28
            x = min(max((at(middle) + at(middle + 1)) / 2, f.x0 + wide / 2), f.x1 - wide / 2)
            tag = [card(Area(x - wide / 2, bottom, x + wide / 2, top), mark, mark, 1, 0, 0.08), label(text, size, BG, at=(x, y), width=wide - 0.1, weight="SemiBold")]
            taken = [x - wide / 2, x + wide / 2]
        for i, x, align in ((low, f.x0 + 0.14, "left"), (high, f.x1 - 0.14, "right")):
            wide = text_width(self._word(p, i), size, "SemiBold")
            free = x + wide + 0.15 < taken[0] if align == "left" else x - wide - 0.15 > taken[1]
            if free and i != middle and (align == "left" or many * cell > 2 * wide + 0.6):
                ends.append(label(self._word(p, i), size, MUTED if faded(i) else INK, at=(x, y), width=wide + 0.05, align=align, weight="SemiBold"))
                spans.append((x - 0.06, x + wide + 0.06) if align == "left" else (x - wide - 0.06, x + 0.06))
        return parts + walls(lambda x: not any(a < x < b for a, b in spans)) + tag + ends

    def _draw(self, p, s):
        """s counts questions: up to half of one the middle is asked, then half drops out, then the next row opens."""
        rows = len(self.rows)
        r = min(int(s + 1e-9), rows - 1)
        u = min(s - r, 1.0)
        # Where all places are taken, the rows move up first, then the next one opens in the free place.
        opening = ease((u - 0.72) / 0.28) if r + 1 < rows else 0.0
        shift = max(r + (ease((u - 0.55) / 0.17) if r + 1 < rows else 0.0) - (self.ROWS - 1), 0.0)
        parts, links = [], []
        spots = {}
        for k in range(r + 1 + (opening > 0)):
            slot = k - shift if k else 0.0
            if not (k and shift and slot < 1.55):
                spots[k] = self._y(slot)
        for k, y in spots.items():
            now = 1.0 if k < r else min(u / 0.55, 1.0) if k == r else 0.0
            grown = opening if k > r else 1.0
            if k - 1 in spots and k:
                a, b = self._kept(k - 1)
                f = self.field
                c, d = (a + (f.x0 - a) * grown, b + (f.x1 - b) * grown)
                links.append(polygon([(a, spots[k - 1] - self.high / 2), (b, spots[k - 1] - self.high / 2), (d, y + self.high / 2), (c, y + self.high / 2)], BLUE, 0.2))
            parts += self._row(p, k, y, now, grown)
        if shift:
            y = self._y(1)
            parts.append(dots([(self.field.cx + d, y) for d in (-0.35, 0, 0.35)], 0.07, MUTED))
        # What is still possible, and what it has cost so far.
        low, high, middle = self.rows[r]
        left = 1 if middle is not None and r == rows - 1 and u >= 0.55 else high - low + 1
        if u >= 0.55 and r + 1 < rows:
            left = self.rows[r + 1][1] - self.rows[r + 1][0] + 1
        cost = min(r + (u > 0), len(self.asked))
        return [*links, *parts, reading(p.left_name, _count(left), 0.4, BLUE, **self.top[1]), *(self._counted(0, cost, YELLOW) if cost else [])]

    def _end(self):
        return len(self.rows) - (0 if self.found else 1)

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self._end())]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(0.6 if self._end() else 2.8)
        if self._end():
            scene.play(live.to(self._end(), min(max(1.1 * self._end(), 2.4), 4.6), linear))
