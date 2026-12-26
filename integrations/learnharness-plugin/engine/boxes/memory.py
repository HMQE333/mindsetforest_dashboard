"""Boxes for remembering and for carrying understanding over from something already known."""

import numpy as np

from box import *


class MemoryPalace(Box):
    manifest = {
        "id": "memory_palace",
        "title": {"en": "Memory palace", "pl": "Pałac pamięci"},
        "says": {"en": "A walk through places you know; in each one a vivid image holds one thing to remember.",
                 "pl": "Spacer po znanych miejscach; w każdym żywy obraz trzyma jedną rzecz do zapamiętania."},
        "good_for": ["mnemonic", "memorising a list", "method of loci", "speech without notes", "vocabulary", "exam"],
        "shape": ["path", "place and image", "ordered list"],
        "params": {
            "title": TITLE,
            "places": items(["front door", "hall mirror", "sofa", "fridge"], "Places on the walk", "Miejsca na trasie", 2, 8),
            "images": items(["giant key", "crying clown", "sleeping bear", "singing milk"], "Image left in each place", "Obraz zostawiony w każdym miejscu", 2, 8),
            "facts": items(["fact 1", "fact 2", "fact 3", "fact 4"], "What each image stands for", "Co oznacza każdy obraz", 2, 8),
            "hide_facts": switch(False, "Hide the answers (quiz)", "Ukryj odpowiedzi (sprawdzian)"),
        },
        "example": {"title": "Planets by distance from the Sun", "places": ["door", "hall", "kitchen", "garden"],
                    "images": ["thermometer that burst", "Venus statue on skates", "globe in the sink", "red chocolate bar"],
                    "facts": ["Mercury", "Venus", "Earth", "Mars"]},
    }

    def _setup(self, p):
        area = body(p)
        n = min(len(p.places), len(p.images), len(p.facts))
        columns = n if n <= 4 else (n + 1) // 2
        grid = area.rows(1 if n <= 4 else 2, 0.55)
        rooms = []
        for r, row in enumerate(grid):
            line_of = [c for c in row.columns(columns, 0.55)]
            rooms += line_of if r == 0 else line_of[::-1]  # the walk turns around at the end of a row
        rooms = rooms[:n]
        if n <= 4:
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
        head, foot = min(0.52, tall * 0.2), min(0.75, tall * 0.26)
        back = Area(a.x0 + 0.2, a.y0 + foot, a.x1 - 0.2, a.y1 - head)
        corners = [[(a.x0, a.y0), (back.x0, back.y0)], [(a.x1, a.y0), (back.x1, back.y0)],
                   [(a.x0, a.y1), (back.x0, back.y1)], [(a.x1, a.y1), (back.x1, back.y1)]]
        room = [card(a, color, PANEL, 1, 3, 0.05), segments(corners, color, 1.5, 0.45),
                polygon([(back.x0, back.y0), (back.x1, back.y0), (back.x1, back.y1), (back.x0, back.y1)], color, 0.16, 1.5, color),
                label(f"{k + 1}. {p.places[k]}", 0.3, color, at=(a.cx, a.y1 - head / 2), width=a.w - 0.35, smallest=0.2)]
        image = label(p.images[k], 0.46, INK, at=back.center, width=back.w - 0.2, lines=max(1, min(int(back.h / 0.42), 4)), weight="SemiBold", smallest=0.24)
        fact = label("?" if p.hide_facts else p.facts[k], 0.32, YELLOW, at=(a.cx, a.y0 + foot / 2), width=a.w - 0.4,
                     lines=2 if foot > 0.6 else 1, smallest=0.21)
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
        "good_for": ["analogy", "metaphor", "transfer of knowledge", "explaining the new by the known", "limits of a comparison"],
        "shape": ["mapping", "correspondence", "comparison of structures"],
        "params": {
            "title": TITLE,
            "known": words("water in pipes", "What you know", "To, co znasz"),
            "new": words("electric current", "What is new", "To, co nowe"),
            "known_parts": items(["pump", "pipe width", "flow"], "Parts of the known", "Części znanego", 2, 6),
            "new_parts": items(["battery", "resistance", "current"], "Matching parts of the new", "Pasujące części nowego", 2, 6),
            "links": items(["pushes", "limits", "moves"], "What each pair has in common", "Co łączy każdą parę", 0, 6),
            "break_at": integer(0, 6, 0, "Pair that does not fit (0 = none)", "Para, która nie pasuje (0 = żadna)"),
            "breaks": words("a cut pipe leaks, a cut wire does not", "Where the analogy breaks", "Gdzie analogia się kończy", max=140),
        },
        "example": {"known": "training a muscle", "new": "learning a language", "known_parts": ["load", "rest", "soreness"],
                    "new_parts": ["hard sentences", "sleep", "feeling lost"], "links": ["stimulus", "growth happens here", "sign of work"],
                    "break_at": 3, "breaks": "being lost for weeks is not progress, soreness passes in days"},
    }

    def _setup(self, p):
        area = body(p)
        n = min(len(p.known_parts), len(p.new_parts))
        rest = area
        self.end = []
        if p.breaks:
            foot, rest = area.cut("bottom", 0.95, 0.2)
            cross = (foot.x0 + 0.5, foot.cy)
            self.end = [card(foot, RED, RED, 0.1, 2, 0.12), _cross(cross, 0.16, RED, 6),
                        label(p.breaks, 0.34, INK, at=(foot.x0 + 0.95, foot.cy), width=foot.w - 1.25, lines=2, align="left")]
        heads, rows = rest.cut("top", 0.75, 0.05)
        side = 4.1
        self.heads = [label(p.known, 0.44, BLUE, at=(heads.x0 + side / 2, heads.cy), width=side, lines=2, weight="SemiBold"),
                      label(p.new, 0.44, YELLOW, at=(heads.x1 - side / 2, heads.cy), width=side, lines=2, weight="SemiBold")]
        strips = rows.rows(n, 0.0)
        self.pairs = []
        for k, strip in enumerate(strips):
            half = min(strip.h * 0.4, 0.5)
            left = Area(strip.x0, strip.cy - half, strip.x0 + side, strip.cy + half)
            right = Area(strip.x1 - side, strip.cy - half, strip.x1, strip.cy + half)
            broken = p.break_at == k + 1
            color = RED if broken else GREEN
            two = 2 if half > 0.36 else 1
            a, b = (left.x1 + 0.12, strip.cy), (right.x0 - 0.12, strip.cy)
            known = [card(left, BLUE, PANEL, 1, 2.5, 0.12), label(p.known_parts[k], 0.36, INK, at=left.center, width=side - 0.3, lines=two, smallest=0.22)]
            new = [card(right, RED if broken else YELLOW, PANEL, 1, 2.5, 0.12),
                   label(p.new_parts[k], 0.36, INK, at=right.center, width=side - 0.3, lines=two, smallest=0.22)]
            word = label(p.links[k], 0.3, color, at=(strip.cx, strip.cy + 0.27), width=b[0] - a[0] - 0.5) if k < len(p.links) and strip.h > 0.6 else None
            self.pairs.append((known, new, a, b, broken, color, word))
        self.base = [title(p.title)]

    def _link(self, pair, s):
        _, _, a, b, broken, color, _ = pair
        if s <= 0.02:
            return []
        tip = (a[0] + (b[0] - a[0]) * s, a[1])
        if not broken:
            return [arrow(a, tip, color, 4.5)]
        parts = [dashed(a, tip, color, 4)]
        if s > 0.95:
            parts.append(_cross((b[0] - 0.4, a[1]), 0.18, color, 7))
        return parts

    def build(self, p):
        self._setup(p)
        parts = [*self.base, *self.heads]
        for pair in self.pairs:
            parts += [*pair[0], *pair[1], *self._link(pair, 1), *([pair[6]] if pair[6] else [])]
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
                    parts += [*pair[1], *([pair[6]] if pair[6] else [])]
            return parts

        n = len(self.pairs)
        scene.play(Live(draw, 0).to(n, min(0.8 * n, 3.6), linear))
        if self.end:
            scene.play(FadeIn(Group(*self.end)), run_time=0.7)


def _cross(at, r, color, width):
    return segments([[(at[0] - r, at[1] - r), (at[0] + r, at[1] + r)], [(at[0] - r, at[1] + r), (at[0] + r, at[1] - r)]], color, width)
