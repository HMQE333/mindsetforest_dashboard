"""Boxes about what a whole is made of."""

from box import *
from boxes.common import SKETCH, ease, no_unit, said_a_sketch, same_scale, scale_head


class PartsOfWhole(Box):
    manifest = {
        "id": "parts_of_whole",
        "title": {"en": "What each whole is made of", "pl": "Z czego składa się całość"},
        "says": {"en": "Wholes cut into the same named parts: what fills each of them, and where they differ.",
                 "pl": "Całości pocięte na te same nazwane części: co wypełnia każdą i czym się różnią."},
        "always": {"en": "amounts in one unit; those of a row add up to its whole",
                   "pl": "każda część to ilość w tej samej jednostce; części rzędu składają się na jego całość"},
        "regime": "amounts or TIME (waiting, working)",
        "good_for": ["breakdown", "parts of a total", "where the time goes", "where the money goes", "waiting time", "taxed part", "budget", "composition", "old against new",
                     "z czego się składa", "na co idzie czas", "na co idą pieniądze", "czekanie", "podatek od nadwyżki", "budżet", "skład", "stary i nowy"],
        "shape": ["parts of a whole", "stacked amounts", "time split into phases"],
        "params": {
            "title": TITLE,
            "wholes": items(["old", "new"], "Wholes", "Całości", 1, 5, max=24),
            "parts": items(["waiting", "working"], "Parts", "Części", 2, 5, max=20),
            "values": items([8, 2, 1, 2], "All of the first whole, then of the next", "Ilości: wszystkie części pierwszej, potem następnej", 2, 25, item="number"),
            "unit": words("", "Unit", "Jednostka", max=10),
            "highlight": integer(0, 5, 0, "Part to stress (0 = none)", "Wyróżniona część (0 = żadna)"),
            "as_share": switch(False, "Every whole as 100%", "Każda całość jako 100%"),
            **SKETCH, "sketch": switch(False, "Made up: no numbers", "Szkic, bez liczb"),
        },
        "facts": {
            "totals": fact("each whole", "każda całość"), "largest_part": fact("largest part of each", "największa część każdej"),
            "stressed": fact("the stressed part in each", "wyróżniona część w każdej"),
            "stressed_share": fact("the stressed part of each, %", "wyróżniona część każdej, %"),
            "missing": fact("amounts that are missing or below zero", "brakujące lub ujemne ilości", max=0, why="values needs one amount, not below zero, for every part of every whole, in this order"),
        },
        "main": ["highlight", "as_share"], "ghost": [],
        "example": {"wholes": ["by car", "by train"], "parts": ["walking", "waiting", "riding", "parking"], "values": [2, 0, 35, 12, 9, 6, 24, 0], "unit": "min", "highlight": 3},
    }

    def _rows(self, p):
        """The amounts of every whole, a list for each."""
        n = len(p.parts)
        given = [max(float(v), 0.0) for v in p["values"]] + [0.0] * (n * len(p.wholes))
        return [given[k * n:(k + 1) * n] for k in range(len(p.wholes))]

    def facts(self, p):
        rows, n = self._rows(p), len(p.parts)
        name = lambda say: ", ".join(f"{whole} {say(row)}" for whole, row in zip(p.wholes, rows))       # noqa: E731
        at = p.highlight - 1 if 0 < p.highlight <= n else None
        return {"totals": name(lambda r: f"{sum(r):.6g}"), "largest_part": name(lambda r: p.parts[r.index(max(r))] if max(r) > 0 else "-"),
                "stressed": None if at is None else name(lambda r: f"{r[at]:.6g}"),
                "stressed_share": None if at is None else name(lambda r: f"{100 * r[at] / sum(r):.3g}" if sum(r) > 0 else "-"),
                "missing": max(n * len(p.wholes) - len(p["values"]), 0) + sum(v < 0 for v in p["values"])}

    def remarks(self, p):
        return [] if p.as_share else no_unit(p, p.parts)

    def _setup(self, p):
        said, area = said_a_sketch(p, body(p))
        self.rows = self._rows(p)
        strip = sized(0.32) * 1.4
        colors = [SERIES[k] for k in range(len(p.parts))]
        wanted = sum(text_width(t, 0.32) + 0.75 for t in p.parts)
        top, area = area.cut("top", strip * min(max(int(wanted / area.w) + 1, 1), 3), 0.1)
        # The slider goes further than there are parts: then none is stressed and none stands back.
        back = [0 < p.highlight <= len(p.parts) and k + 1 != p.highlight for k in range(len(colors))]
        self.colors = [mix(c, PANEL, 0.62) if b else c for c, b in zip(colors, back)]
        self.base = [title(p.title), legend(list(zip(p.parts, self.colors)), top, 0.32), *said]
        most = max(max(sum(r) for q in same_scale(self, p) for r in self._rows(q)), 1e-12)
        above = narrow()        # the name over its row, or beside it
        totals = ["" if p.as_share or p.sketch else amount(sum(r), p.unit, 2.9) for r in self.rows]
        if above:
            names, field = area, area
        else:
            names, field = area.cut("left", 3.6, 0.2)
            room = max((text_width(t, 0.36) for t in totals), default=0) + 0.25
            field = field.cut("right", room)[1] if any(totals) else field
        self.base += scale_head(p, field.x0, body(p), "" if p.as_share else None)
        self.bars = []
        for row, total, whole, place in zip(self.rows, totals, p.wholes, area.rows(len(self.rows), 0.12)):
            size = sum(row)
            scale = field.w / ((size or 1) if p.as_share else most)
            if above:
                line_ = min(place.h * 0.45, 0.5)
                thick = min(place.h - line_, 1.3)
                y = place.cy + (line_ + thick) / 2 - line_
                wide = text_width(total, 0.36) + 0.1 if total else 0
                self.base += [label(whole, 0.34, INK, at=(place.x0, y + line_ * 0.45), width=place.w - wide - 0.2, align="left")]
                end = label(total, 0.36, INK, at=(place.x1, y + line_ * 0.45), width=max(wide, 0.1), align="right", weight="SemiBold")
            else:
                thick = min(place.h * 0.72, 1.4)
                y = place.cy + thick / 2
                self.base.append(label(whole, 0.36, INK, at=(names.x1, place.cy), width=names.w, height=max(place.h - 0.1, 0.4), align="right"))
                end = label(total, 0.36, INK, at=(field.x0 + size * scale + 0.15, place.cy), width=room, align="left", weight="SemiBold")
            pieces, x, small = [], field.x0, []
            for k, value in enumerate(row):
                wide = value * scale
                share = 100 * value / size if size else 0
                text = f"{fmt(share)}%" if p.as_share else fmt(value, within=max(wide - 0.16, 0.1))
                fits = not p.sketch and value > 0 and text_width(text, 0.34) <= wide - 0.16 and thick > sized(0.34) * 1.2
                pieces.append((x, wide, self.colors[k], label(text, 0.34, INK if back[k] else BG, at=(x + wide / 2, y - thick / 2), width=wide - 0.1, weight="SemiBold") if fits else None))
                if value > 0 and not fits and not p.as_share and not p.sketch:
                    small.append((k, x + wide / 2, text))
                x += wide
            # Amounts too narrow to hold their number have it under them, where the rows leave room for that.
            if small and (y - thick) - place.y0 > sized(0.32) + 0.08 and sum(text_width(fmt(row[k]), 0.32) + 0.25 for k, *_ in small) <= field.w:
                words_ = [fmt(row[k]) for k, *_ in small]
                gap = max(text_width(w, 0.32) for w in words_) + 0.25
                for (k, _, _), at, word in zip(small, spread([m for _, m, _ in small], gap, field.x0 + gap / 2, field.x1 - gap / 2), words_):
                    x0, wide, color, _ = pieces[k]
                    under = label(word, 0.32, MUTED if back[k] else self.colors[k], at=(at, y - thick - 0.06 - sized(0.32) / 2), width=gap)
                    pieces[k] = (x0, wide, color, under)
            self.bars.append((field.x0, y, thick, pieces, end, size * scale))
        self.longest = max(b[-1] for b in self.bars)

    def _draw(self, p, u):
        """All rows are filled at the same speed: where the parts are times, the shorter one is ready first."""
        parts = []
        for x0, y, thick, pieces, end, whole in self.bars:
            now = x0 + u * max(self.longest, 1e-9)
            for x, wide, color, word in pieces:
                there = min(wide, now - x)
                if there <= 1e-6:
                    continue
                parts.append(polygon([(x, y - thick), (x + there, y - thick), (x + there, y), (x, y)], color, 0.92))
                if there >= wide - 1e-6:
                    parts.append(line([(x + wide, y - thick), (x + wide, y)], BG, 2.5))
                    if word:
                        parts.append(word)
            parts.append(line([(x0, y - thick - 0.05), (x0, y + 0.02)], MUTED, 3))
            if u >= 1 or now >= x0 + whole:
                parts.append(end)
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, ease(u) if u < 1 else 1), 0).to(1, 3.6, linear))
