"""Boxes for remembering and for carrying understanding over from something already known."""

import math

import numpy as np

from box import *


class MemoryPalace(Box):
    manifest = {
        "id": "memory_palace",
        "title": {"en": "Memory palace", "pl": "Pałac pamięci"},
        "says": {"en": "A walk through places you know; in each one a vivid image holds one thing to remember.",
                 "pl": "Spacer po znanych miejscach; w każdym żywy obraz trzyma jedną rzecz do zapamiętania."},
        "always": {"en": "a walk in one order; one image in each place stands for one fact",
                   "pl": "spacer w jednej kolejności; jeden obraz w każdym miejscu oznacza jeden fakt"},
        "good_for": ["mnemonic", "memorising a list", "method of loci", "speech without notes", "vocabulary", "exam",
                     "pałac pamięci", "zapamiętać listę", "mnemotechnika", "nauka na pamięć", "egzamin", "słówka"],
        "shape": ["path", "place and image", "ordered list"],
        "params": {
            "title": TITLE,
            "places": items(["front door", "hall mirror", "sofa", "fridge"], "Places on the walk", "Miejsca na trasie", 2, 8, max=16),
            "images": items(["giant key", "crying clown", "sleeping bear", "singing milk"], "Image left in each place", "Obraz zostawiony w każdym miejscu", 2, 8, max=28),
            "facts": items(["fact 1", "fact 2", "fact 3", "fact 4"], "What each image stands for", "Co oznacza każdy obraz", 2, 8, max=20),
            "hide_facts": switch(False, "Hide the answers (quiz)", "Ukryj odpowiedzi (sprawdzian)"),
        },
        "facts": {"places": fact("places on the walk", "miejsca na trasie"), "answers_hidden": fact("the answers are hidden", "odpowiedzi są ukryte")},
        "main": ["hide_facts"], "ghost": [],
        "example": {"title": "Planets by distance from the Sun", "places": ["door", "hall", "kitchen", "garden"],
                    "images": ["thermometer that burst", "Venus statue on skates", "globe in the sink", "red chocolate bar"],
                    "facts": ["Mercury", "Venus", "Earth", "Mars"]},
    }

    def _count(self, p):
        return min(len(p.places), len(p.images), len(p["facts"]))

    def facts(self, p):
        return {"places": self._count(p), "answers_hidden": p.hide_facts}

    def _setup(self, p):
        area = body(p)
        n = self._count(p)
        columns = 2 if narrow() else n if n <= 4 else (n + 1) // 2
        grid = area.rows(math.ceil(n / columns), 0.16 if n > 6 and narrow() else 0.45 if narrow() else 0.55)
        rooms = []
        for r, row in enumerate(grid):
            line_of = row.columns(columns, 0.35 if narrow() else 0.55)
            rooms += line_of[::-1] if r % 2 else line_of  # the walk turns around at the end of a row
        rooms = rooms[:n]
        if n <= 4 and not narrow():
            rooms = [Area(r.x0, max(r.y0, area.cy - 2.35), r.x1, min(r.y1, area.cy + 2.35)) for r in rooms]
        self.rooms = rooms
        self.links, self.cards = [], []
        for a, b in zip(rooms, rooms[1:]):
            if abs(a.cy - b.cy) < 0.1:
                way = 1 if b.cx > a.cx else -1
                p0, p1 = (a.x1 if way > 0 else a.x0, a.cy), (b.x0 if way > 0 else b.x1, b.cy)
            else:
                p0, p1 = (a.cx, a.y0), (b.cx, b.y1)
            self.links.append(arrow(p0, p1, YELLOW, 4, buff=0.06, tip=0.18))
        for k, room in enumerate(rooms):
            self.cards.append(self._room(p, k, room, SERIES[k % len(SERIES)]))
        self.base = [title(p.title)]

    def _room(self, p, k, a, color):
        """A room in perspective, its name on the floor, the image on the back wall."""
        tall = a.h
        name, place = f"{k + 1}. {p.places[k]}", a.w - 0.3
        head, foot = 0.86 if text_width(name, 0.3) > place and tall > 2 else max(0.36, min(0.52, tall * 0.2)), max(0.36, min(0.82, tall * 0.26))
        back = Area(a.x0 + 0.2, a.y0 + foot, a.x1 - 0.2, a.y1 - head)
        corners = [[(a.x0, a.y0), (back.x0, back.y0)], [(a.x1, a.y0), (back.x1, back.y0)],
                   [(a.x0, a.y1), (back.x0, back.y1)], [(a.x1, a.y1), (back.x1, back.y1)]]
        room = [card(a, color, PANEL, 1, 3, 0.05), segments(corners, color, 1.5, 0.45),
                polygon([(back.x0, back.y0), (back.x1, back.y0), (back.x1, back.y1), (back.x0, back.y1)], color, 0.16, 1.5, color),
                label(name, 0.3, color, at=(a.cx, a.y1 - head / 2), width=place, height=head - 0.04)]
        # The most telling thing in the room: as large as the back wall allows, on as many lines as stand there.
        image = label(p.images[k], 0.46, INK, at=back.center, width=back.w - 0.16, height=back.h - 0.02, weight="SemiBold")
        fact = label("?" if p.hide_facts else p["facts"][k], 0.34, YELLOW, at=(a.cx, a.y0 + foot / 2), width=a.w - 0.24, height=foot - 0.04)
        return [room, image, fact]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self.links, *layers([c for c in self.cards])]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        # Walk in: the place first, then the image that lives there, then what it means.
        n = len(self.cards)
        pace = min(1.15, 5.0 / n)

        def draw(t):
            parts = [link for k, link in enumerate(self.links) if t >= k + 0.85]
            for k, (room, image, fact) in enumerate(self.cards):
                if t < k:
                    break
                parts += room
                s = min(max((t - k - 0.2) / 0.3, 0), 1)
                if s > 0:
                    pop = image.copy()
                    pop.scale(0.4 + 0.6 * s if s < 1 else 1)
                    pop.set_fill(opacity=s)
                    parts.append(pop if s < 1 else image)
                if t >= k + 0.6:
                    parts.append(fact)
            return parts

        scene.play(Live(draw, 0).to(n, pace * n, linear))


class AnalogyBridge(Box):
    manifest = {
        "id": "analogy_bridge",
        "title": {"en": "Analogy: the known carries the new", "pl": "Analogia: znane niesie nowe"},
        "says": {"en": "Part by part, something you know matches something new, up to the place where the likeness breaks.",
                 "pl": "Część po części coś znanego pasuje do nowego, aż do miejsca, w którym podobieństwo się kończy."},
        "always": {"en": "each part on the left truly matches the part on its right; it compares two things and shows no process",
                   "pl": "każda część po lewej naprawdę odpowiada części po prawej; to porównanie, a nie przebieg"},
        "good_for": ["analogy", "metaphor", "transfer of knowledge", "explaining the new by the known", "limits of a comparison",
                     "analogia", "metafora", "porównanie do", "co jest jak co", "podobieństwo"],
        "shape": ["mapping", "correspondence", "comparison of structures"],
        "params": {
            "title": TITLE,
            "known": words("water in pipes", "What you know", "To, co znasz", max=28),
            "new": words("electric current", "What is new", "To, co nowe", max=28),
            "known_parts": items(["pump", "pipe width", "flow"], "Parts of the known", "Części znanego", 2, 5, max=18),
            "new_parts": items(["battery", "resistance", "current"], "Matching parts of the new", "Pasujące części nowego", 2, 5, max=18),
            "links": items(["pushes", "limits", "moves"], "What each pair has in common", "Co łączy każdą parę", 0, 5, max=18),
            "break_at": integer(0, 5, 0, "Pair where the likeness stops (0 = none)", "Para, przy której podobieństwo się kończy (0 = żadna)"),
            "breaks": words("a cut pipe leaks, a cut wire does not", "Where the likeness stops and what is true there", "Gdzie podobieństwo się kończy i co jest prawdą", max=240),
        },
        "facts": {"pairs": fact("matched parts", "dopasowane części"), "stops_at": fact("the pair where it stops", "para, przy której się kończy")},
        "main": ["break_at"], "ghost": [],
        "example": {"known": "training a muscle", "new": "learning a language", "known_parts": ["load", "rest", "soreness"],
                    "new_parts": ["hard sentences", "sleep", "feeling lost"], "links": ["stimulus", "growth happens here", "sign of work"],
                    "break_at": 3, "breaks": "being lost for weeks is not progress, soreness passes in days"},
    }

    def _count(self, p):
        return min(len(p.known_parts), len(p.new_parts))

    def facts(self, p):
        n = self._count(p)
        return {"pairs": n, "stops_at": p.known_parts[p.break_at - 1] if 0 < p.break_at <= n else None}

    def _setup(self, p):
        rest, n = body(p), self._count(p)
        self.end = []
        if p.breaks:
            # As high as the sentence needs: what is true instead is the half that must not be lost.
            wide = rest.w - (1.05 if narrow() else 1.25)
            words_ = label(p.breaks, 0.34, INK, width=wide, lines=8 if narrow() else 5, align="left")
            foot, rest = rest.cut("bottom", max(words_.get_height() + 0.35, 0.8), 0.15)
            words_.shift(np.array([rest.x0 + rest.w - wide - 0.15, foot.cy, 0.0]) - np.array([0.0, float(words_.get_center()[1]), 0.0]))
            self.end = [card(foot, RED, RED, 0.1, 2, 0.12), _cross((foot.x0 + 0.45, foot.cy), 0.16, RED, 6), words_]
        heads, rows = rest.cut("top", 0.95 if narrow() else 0.75, 0.05)
        side = 3.4 if narrow() else 4.4
        self.heads = [label(p.known, 0.4 if narrow() else 0.44, BLUE, at=(heads.x0 + side / 2, heads.cy), width=side, lines=2, weight="SemiBold"),
                      label(p.new, 0.4 if narrow() else 0.44, YELLOW, at=(heads.x1 - side / 2, heads.cy), width=side, lines=2, weight="SemiBold")]
        self.pairs = []
        for k, strip in enumerate(rows.rows(n, 0.0)):
            half = min(strip.h * 0.46, 0.52)
            left = Area(strip.x0, strip.cy - half, strip.x0 + side, strip.cy + half)
            right = Area(strip.x1 - side, strip.cy - half, strip.x1, strip.cy + half)
            broken = p.break_at == k + 1
            two = 2 if half > 0.4 * sized(0.34) / 0.34 else 1
            word = label(p.links[k], 0.32, MUTED if broken else GREEN, width=right.x0 - left.x1 - 0.2, lines=2 if strip.h > 0.95 else 1) if k < len(p.links) and strip.h > 0.6 else None
            if word and word.cut:       # rather no word than half of one: the two parts say most of it
                word = None
            # The arrow makes room for its word: under one line, or under two.
            low = strip.cy - (0 if not word else min(strip.h / 2 - 0.1, 0.42) if word.get_height() > 0.5 and strip.h <= 1.2 else 0.24)
            if word:
                word.shift(np.array([strip.cx, low + 0.11 + word.get_height() / 2, 0.0]) - np.array([0.0, float(word.get_center()[1]), 0.0]))
            a, b = (left.x1 + 0.12, low), (right.x0 - 0.12, low)
            # Where the likeness stops both parts stay true, so nothing is crossed out: the pair only steps back.
            known = [card(left, MUTED if broken else BLUE, PANEL, 1, 2.5, 0.12), label(p.known_parts[k], self._size(p.known_parts[k], side), INK, at=left.center, width=side - 0.14, lines=two)]
            new = [card(right, MUTED if broken else YELLOW, PANEL, 1, 2.5, 0.12), label(p.new_parts[k], self._size(p.new_parts[k], side), INK, at=right.center, width=side - 0.14, lines=two)]
            self.pairs.append((known, new, a, b, broken, word))
        self.base = [title(p.title)]

    @staticmethod
    def _size(text, side):
        """Words on two lines are a little smaller, to stay clear of the frame."""
        return 0.31 if narrow() and text_width(text, 0.36) > side - 0.14 else 0.36

    def _link(self, pair, s):
        _, _, a, b, broken, _ = pair
        if s <= 0.02:
            return []
        tip = (a[0] + (b[0] - a[0]) * s, a[1])
        return [dashed(a, tip, MUTED, 4)] if broken else [arrow(a, tip, GREEN, 4.5)]

    def build(self, p):
        self._setup(p)
        parts = [*self.base, *self.heads]
        for pair in self.pairs:
            parts += [*pair[0], *pair[1], *self._link(pair, 1), *([pair[5]] if pair[5] else [])]
        return [*parts, *self.end]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        # The known side stands there from the start; the new one is reached through the links.
        scene.play(FadeIn(Group(self.heads[0], *(m for pair in self.pairs for m in pair[0]))), run_time=0.8)
        scene.add(self.heads[1])

        def draw(t):
            parts = []
            for k, pair in enumerate(self.pairs):
                s = min(max(t - k, 0) / 0.7, 1)
                parts += self._link(pair, s * s * (3 - 2 * s))
                if s >= 1:
                    parts += [*pair[1], *([pair[5]] if pair[5] else [])]
            return parts

        n = len(self.pairs)
        scene.play(Live(draw, 0).to(n, min(0.8 * n, 3.6), linear))
        if self.end:
            scene.play(FadeIn(Group(*self.end)), run_time=0.7)


def _cross(at, r, color, width):
    return segments([[(at[0] - r, at[1] - r), (at[0] + r, at[1] + r)], [(at[0] - r, at[1] + r), (at[0] + r, at[1] - r)]], color, width)
