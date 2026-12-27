"""Boxes for remembering and for carrying understanding over from something already known."""

import math

import numpy as np

from box import *


class MemoryPalace(Box):
    manifest = {
        "id": "memory_palace",
        "title": {"en": "Memory palace", "pl": "Pałac pamięci"},
        "says": {"en": "A walk through places you know; an image in each holds one thing to remember.",
                 "pl": "Spacer po znanych miejscach; w każdym żywy obraz trzyma jedną rzecz do zapamiętania."},
        "always": {"en": "one order; each image stands for one fact",
                   "pl": "spacer w jednej kolejności; jeden obraz w każdym miejscu oznacza jeden fakt"},
        "good_for": ["mnemonic", "memorising a list", "method of loci", "speech without notes", "vocabulary", "exam",
                     "pałac pamięci", "zapamiętać listę", "mnemotechnika", "nauka na pamięć", "egzamin", "słówka"],
        "shape": ["path", "place and image", "ordered list"],
        "params": {
            "title": TITLE,
            "places": items(["front door", "hall mirror", "sofa", "fridge"], "Places", "Miejsca na trasie", 2, 8, max=16),
            "images": items(["giant key", "crying clown", "sleeping bear", "singing milk"], "Image in each place", "Obraz zostawiony w każdym miejscu", 2, 8, max=28),
            "facts": items(["fact 1", "fact 2", "fact 3", "fact 4"], "What it stands for", "Co oznacza każdy obraz", 2, 8, max=20),
            "hide_facts": switch(False, "Hide the facts", "Ukryj odpowiedzi (sprawdzian)"),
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
        "says": {"en": "Part by part, something you know matches something new.",
                 "pl": "Część po części coś znanego pasuje do czegoś nowego."},
        "always": {"en": "each part on the left truly matches the one on its right; no process",
                   "pl": "każda część po lewej naprawdę odpowiada części po prawej; to porównanie, a nie przebieg"},
        "good_for": ["analogy", "metaphor", "transfer of knowledge", "explaining the new by the known", "limits of a comparison",
                     "analogia", "metafora", "porównanie do", "co jest jak co", "podobieństwo"],
        "shape": ["mapping", "correspondence", "comparison of structures"],
        "params": {
            "title": TITLE,
            "known": words("water in pipes", "What you know", "To, co znasz", max=60),
            "new": words("electric current", "What is new", "To, co nowe", max=60),
            "known_parts": items(["pump", "pipe width", "flow"], "Parts of the known", "Części znanego", 2, 4, max=40),
            "new_parts": items(["battery", "resistance", "current"], "Matching parts of the new", "Pasujące części nowego", 2, 4, max=40),
            "links": items(["pushes", "limits", "moves"], "What the pair shares", "Co łączy każdą parę", 0, 4, max=28),
            "break_at": integer(0, 4, 0, "Pair where it stops (0 = none)", "Para, przy której podobieństwo się kończy (0 = żadna)"),
            "breaks": words("a cut pipe leaks, a cut wire does not", "Where it stops and what is true there", "Gdzie podobieństwo się kończy i co jest prawdą", max=240),
        },
        "facts": {"pairs": fact("matched parts", "dopasowane części"), "stops_at": fact("the pair where it stops", "para, przy której się kończy")},
        "main": ["break_at"], "ghost": [],
        "example": {"known": "training a muscle", "new": "learning a language", "known_parts": ["load", "rest", "soreness"],
                    "new_parts": ["hard sentences", "sleep", "feeling lost"], "links": ["stimulus", "growth happens here", "sign of work"],
                    "break_at": 3, "breaks": "being lost for weeks is not progress, soreness passes in days"},
    }

    def sentence(self, p):
        said = super().sentence(p)
        if 0 < p.break_at <= len(p.known_parts) or p.breaks:
            said = {"en": said["en"][:-1] + ", up to the point where the likeness ends.", "pl": said["pl"][:-1] + ", aż do miejsca, w którym podobieństwo się kończy."}
        return said

    def _count(self, p):
        return min(len(p.known_parts), len(p.new_parts))

    def facts(self, p):
        n = self._count(p)
        return {"pairs": n, "stops_at": p.known_parts[p.break_at - 1] if 0 < p.break_at <= n else None}

    def _setup(self, p):
        n = self._count(p)
        # Whole words come first: narrow cards with the common word over the arrow; when a part is too long for that, wide cards with
        # the common word under them, then all a little smaller; the common word is left out only when there is no room for it at all.
        tries = ([(3.4, "over", 1), (4.0, "under", 1), (4.1, "under", 0.85), (4.1, "none", 1), (4.15, "none", 0.7)] if narrow() else
                 [(4.4, "over", 1), (5.0, "over", 1), (5.6, "over", 1), (6.0, "under", 1), (6.0, "under", 0.88), (6.2, "none", 0.88), (6.3, "none", 0.7)])
        for side, how, scale in tries:
            # In the tightest one the two headings are the title.
            self.base = [title(p.title)] if scale > 0.7 else []
            self.end, rest = self._foot(p, body(p) if self.base else Area(BODY.x0, BODY.y0, BODY.x1, 3.75), scale)
            self.heads, self.pairs, whole = self._pairs(p, rest, n, side, how, scale)
            if whole:
                break

    @staticmethod
    def _foot(p, area, scale):
        """(where the likeness ends, the rest of the area). As high as the sentence needs: what is true instead must not be lost."""
        if not p.breaks:
            return [], area
        side = 0.45 if scale > 0.7 or not narrow() else 0.3
        wide = area.w - side - (0.6 if narrow() else 0.8)
        words_ = label(p.breaks, 0.34 * scale, INK, width=wide, lines=8 if narrow() else 5, align="left")
        foot, rest = area.cut("bottom", max(words_.get_height() + 0.35 * scale, 0.8), 0.15 * scale)
        words_.shift(np.array([area.x0 + area.w - wide - 0.15, foot.cy, 0.0]) - np.array([0.0, float(words_.get_center()[1]), 0.0]))
        return [card(foot, RED, RED, 0.1, 2, 0.12), _cross((foot.x0 + side, foot.cy), 0.16, RED, 6), words_], rest

    def _pairs(self, p, area, n, side, how, scale):
        """(the two headings, the pairs, whether every word is whole) with cards `side` wide and the common words `how` they stand."""
        size = (0.4 if narrow() else 0.44) * scale
        heads = [label(text, size, color, width=side, height=1.5, weight="SemiBold", smallest=0.3) for text, color in ((p.known, BLUE), (p.new, YELLOW))]
        tall = max([m.get_height() for m in heads if len(m.submobjects)], default=0.4) + 0.25 * scale
        top, rows = area.cut("top", max(tall, 0.7), 0.02)
        for mob, x in zip(heads, (top.x0 + side / 2, top.x1 - side / 2)):
            mob.shift(np.array([x, top.cy, 0.0]))
        pairs, whole = [], not any(m.cut for m in heads)
        for k, strip in enumerate(rows.rows(n, 0.0)):
            text = p.links[k] if k < len(p.links) and clean(p.links[k]) else ""
            foot = sized(0.32) * 1.3 if how == "under" and text else 0.0
            half = min((strip.h - foot) / 2 - 0.04 * scale, 0.75 if how == "over" else 0.9)
            if half < 0.2:
                return heads, pairs, False
            middle = strip.cy + foot / 2
            left = Area(strip.x0, middle - half, strip.x0 + side, middle + half)
            right = Area(strip.x1 - side, middle - half, strip.x1, middle + half)
            broken, y, word = p.break_at == k + 1, middle, None
            color = MUTED if broken else GREEN
            if how == "over" and text:
                # The arrow makes room for its word: under one line, or under two.
                word = label(text, 0.32, color, width=right.x0 - left.x1 - 0.2, height=min(strip.h - 0.3, 1.1))
                high = word.get_height()
                y = middle - min(half - 0.05, high / 2 + 0.03)
                word.shift(np.array([strip.cx, y + 0.13 + high / 2, 0.0]))
                whole &= y + 0.13 + high < strip.y1
            elif how == "under" and text:
                word = label(text, 0.32, color, at=(strip.cx, middle - half - foot / 2), width=strip.w)
            parts = [label(mine[k], 0.36, INK, at=card_.center, width=side - 0.2, height=2 * half + (0.08 if scale <= 0.7 else -0.05), smallest=0.28)
                     for mine, card_ in ((p.known_parts, left), (p.new_parts, right))]
            whole &= not any(m.cut for m in (*parts, *([word] if word else [])))
            # Where the likeness stops both parts stay true, so nothing is crossed out: the pair only steps back.
            known, new = ([card(place, MUTED if broken else color_, PANEL, 1, 2.5, 0.12), mob] for place, color_, mob in ((left, BLUE, parts[0]), (right, YELLOW, parts[1])))
            pairs.append((known, new, (left.x1 + 0.12, y), (right.x0 - 0.12, y), broken, word))
        return heads, pairs, whole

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
