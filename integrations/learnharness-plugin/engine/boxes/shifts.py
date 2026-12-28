"""Boxes about things that share the same time: rows that enter one after another, the others who take over, and an event seen from a moment."""

import math

import numpy as np

from box import *
from boxes.common import GIVEN, SKETCH, colors_of, same_scale, sketch_word, frame_of, with_unit
from boxes.placing import along, beside, eye


class ShiftedRows(Box):
    manifest = {
        "id": "shifted_rows",
        "title": {"en": "The same row, entering later", "pl": "Ten sam rząd, wchodzący później"},
        "says": {"en": "Everyone does the same parts, together or each a little later; the line shows what meets at one moment.",
                 "pl": "Każdy robi te same części w tej samej kolejności, razem albo każdy trochę później; linia pokazuje, co spotyka się w jednej chwili."},
        "always": {"en": "same parts and lengths",
                   "pl": "każdy rząd ma te same części, w tej samej kolejności i tak samo długie; każdy wchodzi o tyle samo później"},
        "regime": "not for one queue at one desk",
        "good_for": ["canon", "round singing", "fugue", "shift work", "assembly line", "pipeline", "crop rotation", "laundry loads", "relay", "traffic lights", "processor", "swimmers in lanes",
                     "kanon", "Panie Janie", "fuga", "zmiany w pracy", "taśma produkcyjna", "płodozmian", "pranie i suszenie", "zielona fala", "głosy wchodzą po kolei"],
        "shape": ["overlap in time", "same thing shifted", "what meets now"],
        "params": {
            "title": TITLE,
            "parts": items(["wash", "dry", "iron"], "Its parts", "Części rzędu", 1, 6, max=11), "lengths": items([], "Lengths (none = equal)", "Jak długa jest każda (puste = równe)", 0, 6, item="number"),
            "rows": items(["first load", "second load", "third load"], "Rows", "Rzędy", 1, 5, max=12),
            "shift": number(0, 100, 1, "Each enters later by", "O ile później wchodzi każdy", 0.5, wide=True), "rounds": integer(1, 4, 1, "Repeats", "Ile razy się powtarza"),
            "moment": number(0, 1000, 2.5, "Moment looked at", "Oglądana chwila", 0.1, wide=True),
            "now_name": words("now", "Word at the line", "Słowo przy linii", max=12), "x_label": words("time", "Horizontal axis", "Oś pozioma", max=28),
        },
        "facts": {
            "together": fact("rows at work at that moment", "ile rzędów trwa w tej chwili"), "meets": fact("what meets at that moment, row by row", "co spotyka się w tej chwili, rząd po rzędzie"),
            "most_together": fact("most rows at once", "najwięcej rzędów naraz"), "all_from": fact("from when all are at work", "od kiedy trwają wszystkie"),
            "ends": fact("when the last one ends", "kiedy kończy ostatni"), "same_part": fact("two rows are in the same part at some moment", "w jakiejś chwili dwa rzędy są w tej samej części"),
        },
        "main": ["moment", "shift"], "ghost": [],
        "example": {"parts": ["line 1", "line 2", "line 3", "line 4"], "rows": ["Anna", "Ben", "Clara", "David"], "shift": 1, "rounds": 2, "moment": 3.5, "x_label": "lines of the song"},
    }

    def _row(self, p):
        """(start of every part in one round, end of the round)."""
        long = [max(float(p.lengths[k]), 0.05) if k < len(p.lengths) else 1.0 for k in range(len(p.parts))]
        edges = np.concatenate([[0], np.cumsum(long)])
        return edges

    def _part_at(self, p, row, t):
        """Which part a row is in at a moment, or None."""
        edges = self._row(p)
        own = t - row * p.shift
        if own < 0 or own >= edges[-1] * p.rounds - 1e-9:
            return None
        return min(int(np.searchsorted(edges, own % edges[-1] + 1e-9, side="right")) - 1, len(p.parts) - 1)

    def _end(self, p):
        return float((len(p.rows) - 1) * p.shift + self._row(p)[-1] * p.rounds)

    def _moment(self, p):
        return min(float(p.moment), float(self._end(p)) * 0.999)

    def facts(self, p):
        n, edges, end = len(p.rows), self._row(p), self._end(p)
        now = [self._part_at(p, k, self._moment(p)) for k in range(n)]
        # Something changes only where a part begins or a row ends: between two such places everything stays.
        marks = np.unique(np.round([k * p.shift + r * edges[-1] + e for k in range(n) for r in range(p.rounds) for e in edges], 6))
        seen = [[self._part_at(p, k, t) for k in range(n)] for t in (marks[1:] + marks[:-1]) / 2]
        counts = [sum(v is not None for v in row) for row in seen]
        first_all = (n - 1) * p.shift
        return {"together": sum(v is not None for v in now), "meets": ", ".join(f"{p.rows[k]}: {p.parts[v]}" for k, v in enumerate(now) if v is not None) or None,
                "most_together": max(counts), "all_from": round(first_all, 3) if first_all < edges[-1] * p.rounds - 1e-9 else None, "ends": round(end, 3),
                "same_part": any(len({v for v in row if v is not None}) < c for row, c in zip(seen, counts))}

    def _setup(self, p):
        area = body(p)
        self.made = {}
        n, edges = len(p.rows), self._row(p)
        self.end = end = self._end(p)
        self.head, area = area.cut("top", sized(0.38) * 1.32 * self._rows_said(p, area.w) + 0.05, 0.12)
        strip = sized(0.34) * (2.7 if narrow() or sum(text_width(t, 0.34) + 0.75 for t in p.parts) > area.w else 1.45)
        margin = 2.5
        across = area.w - margin - 0.2
        small = min(float(np.diff(edges).min()) * across / end, 9)
        # Names in the parts themselves where they all stand there whole, else beside a swatch of their color.
        lane = (area.h - 1.2) / n
        self.inside = all(not label(t, 0.34, width=small - 0.12, height=lane * 0.6, weight="SemiBold").cut for t in p.parts) if small > 0.5 else False
        self.base, self.tints = [title(p.title)], colors_of(self, p, "parts")
        if not self.inside:
            foot, area = area.cut("bottom", strip, 0.05)
            self.base.append(legend(list(zip(p.parts, self.tints)), foot, 0.34))
        self.plot = Plot(area, (0, end), (0, n), p.x_label, "", y_ticks=False, margin=margin)
        a = self.plot.area
        self.lane = a.h / n
        self.base.append(self.plot.mob)
        for k, name in enumerate(p.rows):
            y = a.y1 - self.lane * (k + 0.5)
            self.base.append(label(name, 0.36, INK, at=(area.x0, y), width=margin - 0.2, height=self.lane * 0.9, align="left", weight="SemiBold"))

    def _draw(self, p, t):
        a, edges, n = self.plot.area, self._row(p), len(p.rows)
        parts, words_ = [], []
        half = self.lane * 0.38
        now = [self._part_at(p, k, t) for k in range(n)]
        x_now = float(self.plot.px(t))
        for k in range(n):
            y = a.y1 - self.lane * (k + 0.5)
            for r in range(p.rounds):
                for j in range(len(p.parts)):
                    t0, t1 = (k * p.shift + r * edges[-1] + e for e in (edges[j], edges[j + 1]))
                    x0, x1 = float(self.plot.px(t0)), float(self.plot.px(t1))
                    here = now[k] == j and t0 <= t < t1
                    if (made := self.made.get((k, r, j, here))) is None:        # a part looks the same in every frame but for the line on it
                        box = Area(x0 + 0.03, y - half, max(x1 - 0.03, x0 + 0.05), y + half)
                        made = [card(box, INK if here else seen_tone(self.tints[j]), mix(BG, self.tints[j], 0.8 if here else 0.32), 1, 5 if here else 1.5, 0.08)]
                        if self.inside:
                            made.append(label(p.parts[j], 0.34, BG if here else INK, at=box.center, width=x1 - x0 - 0.12, height=self.lane * 0.6, weight="SemiBold"))
                            made[1].stands_for = self.tints[j]
                        self.made[k, r, j, here] = made
                    parts.append(made[0])
                    words_ += made[1:]
        # The line goes behind the words, so that none is struck through.
        parts.append(line([(x_now, a.y0 - 0.02), (x_now, a.y1 + 0.12)], INK, 5))
        met = [(p.parts[v], readable(self.tints[v])) for v in now if v is not None]
        parts += self._said(p, met)
        return parts + words_

    def _said(self, p, met):
        """Over the picture: what meets now, each in its color."""
        h = self.head
        first = [(f"{p.now_name}:", INK)] if clean(p.now_name) else []
        entries = [*first, *[(t if k == 0 else f"+ {t}", c) for k, (t, c) in enumerate(met)]]
        size, out = 0.38, []
        rows = self._broken(entries, h.w, size)
        high = sized(size) * 1.32
        top = h.cy + high * (len(rows) - 1) / 2
        for i, row in enumerate(rows):
            x = h.x0
            for (text, color), w in row:
                out.append(label(text, size, color, at=(x, top - high * i), width=w, align="left", weight="SemiBold"))
                x += w
        return out

    def _rows_said(self, p, width):
        """How many lines the words over the picture may need, at any moment."""
        longest = max(p.parts, key=lambda t: text_width(clean(t), 0.38, "SemiBold"))
        return len(self._broken([(f"{p.now_name}:", INK), *[(f"+ {longest}", INK)] * len(p.rows)], width, 0.38))

    @staticmethod
    def _broken(entries, room, size):
        """The entries with their widths, in as many lines as they need."""
        widths = [text_width(t, size, "SemiBold") + 0.22 for t, _ in entries]
        rows, row, used = [], [], 0.0
        for e, w in zip(entries, widths):
            if row and used + w > room:
                rows, row, used = [*rows, row], [], 0.0
            row = [*row, (e, w)]
            used += w
        return [*rows, row] if row else rows

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self._moment(p))]

    def animate(self, scene, p):
        self._setup(p)
        goal = self._moment(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.6)
        scene.play(live.to(goal, 3.6 if goal else 2.6, linear))


class TakingOver(Box):
    manifest = {
        "id": "taking_over",
        "title": {"en": "One drops out, the others carry on", "pl": "Jeden wypada, reszta przejmuje"},
        "says": {"en": "One of those who carry a load drops out for good: the level sinks little by little for as long as the others have not taken over its share.",
                 "pl": "Gdy na dobre wypada jeden z tych, którzy niosą ciężar, poziom spada stopniowo tak długo, aż pozostali przejmą jego część."},
        "always": {"en": "the level falls gradually; the others keep the extra",
                   "pl": "strata na stałe, a obciążenie zostaje to samo; poziom opada stopniowo, nigdy skokiem; reszta niesie dodatek dalej"},
        "regime": "not for a push that passes: disturbance_response",
        "good_for": ["power plant failure", "grid frequency", "blackout", "colleague on sick leave", "one kidney", "server fails", "engine failure", "supplier drops out", "roommate moves out",
                     "awaria elektrowni", "częstotliwość w sieci", "blackout", "kolega na zwolnieniu", "jedna nerka", "awaria serwera", "awaria silnika", "wypadł dostawca", "współlokator się wyprowadza"],
        "shape": ["lasting loss", "others take over", "falling gradually"],
        "params": {
            "title": TITLE,
            "names": items(["plant A", "plant B", "plant C"], "Who carries it", "Kto niesie obciążenie", 2, 4, max=14),
            "amounts": items([30, 40, 30], "Amounts", "Ile niesie każdy", 2, 4, item="number"),
            "drops": integer(1, 4, 1, "Who drops out", "Który wypada"),
            "spare": number(0, 200, 60, "Others can add, %", "O ile reszta może dołożyć, % swojego", 5),
            "answer": number(0.1, 1000, 5, "Time they need", "Ile czasu potrzebuje reszta", 0.5, wide=True), "heavy": number(0.3, 10, 1.2, "Slowness", "Jak wolno spada poziom w porównaniu z tym czasem", 0.1),
            "normal": number(0, 100000, 100, "{level_name}: normal", "{level_name}: zwykle", 1, wide=True), "sag": number(0, 100000, 4, "{level_name}: ends lower by", "{level_name}: o ile niżej na końcu", 0.1, wide=True),
            "unit": words("", "Unit", "Jednostka obciążenia", max=6),
            "event_name": words("drops out", "What happens to it", "Co się z nim dzieje", max=20), "level_name": words("level", "The level", "Poziom", max=26),
            "load_name": words("who carries it", "Over the lower picture", "Nad dolnym rysunkiem", max=26), "x_label": words("time", "Horizontal axis", "Oś pozioma", max=26), **SKETCH, **GIVEN,
        },
        "facts": {
            "held": fact("the others cover all of it", "reszta pokrywa całość"), "lowest": fact("lowest level in the picture", "najniższy poziom na rysunku"),
            "ends_at": fact("level at the end", "poziom na końcu"), "each_carries": fact("times what each of the others carried before", "ile razy więcej niż przedtem niesie każdy z reszty"),
            "missing": fact("part of the load that nobody carries at the end", "część obciążenia, której na końcu nikt nie niesie", unit="%"),
            "lost_share": fact("part of the load that dropped out", "jaka część obciążenia wypadła", unit="%"),
        },
        "main": ["spare", "drops", "heavy"], "ghost": [],
        "example": {"names": ["Eve", "Mark", "Sue"], "amounts": [30, 40, 30], "drops": 1, "spare": 60, "answer": 3, "heavy": 1.5, "normal": 100, "sag": 5, "unit": "%",
                    "event_name": "off sick", "level_name": "orders on time, %", "load_name": "who does the work", "x_label": "days"},
    }

    def _loads(self, p):
        n = min(len(p.names), len(p.amounts))
        loads = np.maximum(np.array(p.amounts[:n], dtype=float), 0)
        return loads, min(p.drops, n) - 1

    def _course(self, p):
        """(time, level, what the others add as a share of the whole load). What is missing pulls the level down; the lower
        it is, the more the others add, with a delay and up to their spare; at rest it is lower by `sag`."""
        loads, k = self._loads(p)
        whole = max(float(loads.sum()), 1e-9)
        lost = float(loads[k]) / whole
        room = (1 - lost) * p.spare / 100
        slow = p.answer * p.heavy
        span = p.answer * max(12, 5.5 * p.heavy)
        n = 900
        dt = span / n
        # In units of the final sag: at rest the level is 1 below normal when the others can carry all of it.
        low, extra, lows, extras = 0.0, 0.0, [0.0], [0.0]
        for _ in range(n):
            for _ in range(4):
                h = dt / 4
                wanted = min(max(low, 0) * lost + 0.0, room)
                # The extra needs `answer`, the fall `heavy`: together they come to rest without ringing for long.
                extra += h * (wanted - extra) / p.answer
                low += h * (lost - extra) / max(lost, 1e-9) / slow if lost else 0.0
            lows.append(low)
            extras.append(extra)
        t = np.arange(n + 1) * dt
        return t, np.maximum(p.normal - p.sag * np.array(lows), 0), np.array(extras), lost, room

    def facts(self, p):
        t, level, extra, lost, room = self._course(p)
        missing = max(lost - room, 0.0)
        rest = 1 - lost
        return {"held": missing <= 1e-9, "lowest": round(float(level.min()), 3), "ends_at": round(float(level[-1]), 3), "each_carries": round(1 + min(lost, room) / rest, 3) if rest > 1e-9 else None,
                "missing": round(100 * missing, 1), "lost_share": round(100 * lost, 1)}

    def _setup(self, p):
        area = body(p)
        self.t, self.level, self.extra, self.lost, self.room = self._course(p)
        self.loads, self.k = self._loads(p)
        before = self.t[-1] * 0.22
        self.before = before
        x = (-before, float(self.t[-1]))
        high, low = area.cut("top", area.h * 0.46, 0.1)
        side = 2.7 if narrow() else 3.0
        low_plot, self.side = Area(low.x0, low.y0, low.x1 - side, low.y1), Area(low.x1 - side + 0.1, low.y0, low.x1, low.y1)
        y = steady_range([v for q in same_scale(self, p) for v in (*self._course(q)[1], q.normal, q.normal + 0.3 * max(q.sag, 0.004 * q.normal, 1e-2))])
        self.plot = Plot(Area(high.x0, high.y0, high.x1 - side, high.y1), x, y, "", with_unit(p.level_name, p.unit) if p.sketch else p.level_name, x_ticks=False, y_ticks=not p.sketch, margin=1.2, corner=sketch_word(p))
        m = self.plot.margin
        whole = max(float(self.loads.sum()), 1e-9)
        self.whole = whole
        self.low = Plot(low_plot, x, (0, whole), p.x_label, p.load_name, y_ticks=not p.sketch, margin=m)
        a, b = self.plot.area, self.low.area
        self.upper_side = Area(self.side.x0, high.y0, self.side.x1, high.y1)
        self.base = [title(p.title), self.plot.mob, self.low.mob, dashed((a.x0, float(self.plot.py(p.normal))), (a.x1, float(self.plot.py(p.normal))), GREEN, 3)]
        others = [k for k in range(len(self.loads)) if k != self.k]
        self.order = [*others, self.k]              # the one that goes lies on top: the gap opens there

    def _draw(self, p, now):
        """now: the time since it dropped out; below 0 all is as always."""
        plot, low = self.plot, self.low
        t = self.t
        shown = t <= now + 1e-9
        parts = []
        # Before: everybody has his own part.
        edge, start = 0.0, -self.before
        till = min(now, 0.0)
        lost = self.loads[self.k]
        rest = max(self.whole - lost, 1e-9)
        ts, extra = t[shown], self.extra[shown] * self.whole
        names = []
        done = now >= t[-1] - 1e-9
        bottom = np.zeros(len(ts))
        for j in self.order:
            size = float(self.loads[j])
            color = RED if j == self.k else SERIES[[0, 1, 2, 4, 5][j]]
            if size <= 0:
                continue
            parts.append(low.under(np.array([start, till]), np.full(2, edge + size), color, 0.7, edge))
            if j != self.k:
                top = bottom + size + extra * size / rest
                if len(ts) > 1:
                    parts.append(low.under(ts, top, color, 0.7, bottom))
                    if done:
                        after = size + min(self.lost, self.room) * self.whole * size / rest      # where it comes to rest, not a hair before
                        much = "" if p.sketch else f": {fmt(size, 3)} → {amount(float(f'{after:.3g}') if after < 1000 else round(after), p.unit)}"
                        # Where there is no room for the numbers, the name alone: the scale beside it has them.
                        lines_ = max(1, int((low.area.h + 0.4) / max(len(self.loads) - 1, 1) / (1.32 * sized(0.34))))
                        said = p.names[j] + (much if not label(p.names[j] + much, 0.34, width=self.side.w - 0.05, lines=min(lines_, 2), weight="SemiBold").cut else "")
                        names.append((said, color, (low.area.x1 - 0.08, float(low.py((bottom[-1] + top[-1]) / 2)))))
                bottom = top
            edge += size
        if len(ts) > 1:             # nobody carries this
            gap = np.maximum(self.whole - bottom, 0)
            if gap.max() > 1e-9 * self.whole:
                parts.append(low.curve(ts, np.full(len(ts), self.whole * 0.999), RED, 3))
        parts.append(low.curve([start, max(now, start + 1e-6)], [self.whole] * 2, INK, 3))
        x0 = float(plot.px(0))
        level_t, level_y = np.concatenate([[start, till], ts]), np.concatenate([[p.normal] * 2, self.level[shown]])
        parts.append(plot.curve(level_t, level_y, BLUE, 6))
        parts.append(dot(plot.at(level_t[-1], level_y[-1]), 0.12, BLUE))
        if now >= 0:
            # Two pieces: the words over the lower picture stand between them.
            parts += [dashed((x0, low.area.y0), (x0, low.area.y1), RED, 3), dashed((x0, plot.area.y0), (x0, plot.area.y1), RED, 3)]
            said = f"{p.names[self.k]}: {p.event_name}" if clean(p.event_name) else p.names[self.k]
            y = float(low.py(self.whole - lost / 2))
            parts.append(label(said, 0.34, RED, at=(self.upper_side.x0, self.upper_side.cy), width=self.upper_side.w, height=self.upper_side.h * 0.8, align="left", weight="SemiBold"))
            parts.append(dot((x0, y), 0.11, RED))
        parts += beside(names, Area(self.side.x0 + 0.05, low.area.y0 - 0.2, self.side.x1, low.area.y1 + 0.2))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, float(self.t[-1]))]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda v: self._draw(p, v), -self.before)
        scene.add(*self.base, live)
        scene.play(live.to(0, 0.9, linear))
        scene.play(live.to(float(self.t[-1]), 3.7, linear))


class TimeView(Box):
    MOST = 10.0

    manifest = {
        "id": "time_view",
        "title": {"en": "An event seen from a moment", "pl": "Zdarzenie widziane z pewnej chwili"},
        "says": {"en": "One event and the moment from which it is looked at: from its middle no end is seen, from after it the whole.",
                 "pl": "Jedno zdarzenie na osi czasu i chwila, z której się na nie patrzy: ze środka nie widać końca, z późniejszej chwili widać całość."},
        "always": {"en": "now is 0; lengths are not real time",
                   "pl": "czas biegnie w prawo; jeden rodzaj zdarzenia; teraz to 0; długości nie są prawdziwym czasem"},
        "regime": "seen_from inside start..end: under way, after: finished; not for dates: timeline",
        "good_for": ["tenses", "past perfect", "present perfect", "past continuous", "perfective and imperfective", "used to", "future perfect", "grammar of time", "flashback",
                     "czasy angielskie", "czas zaprzeszły", "aspekt", "dokonany i niedokonany", "robiłem a zrobiłem", "present perfect", "kiedy użyć którego czasu", "retrospekcja"],
        "shape": ["point of view in time", "finished or under way", "before and after"],
        "params": {
            "title": TITLE,
            "start": number(-10, 10, -7, "{event_name}: begins", "{event_name}: początek", 0.5), "end": number(-10, 10, -3, "{event_name}: ends", "{event_name}: koniec", 0.5),
            "seen_from": number(-10, 10, 0, "Looked at from", "Skąd się patrzy (teraz = 0)", 0.5), "times": integer(1, 6, 1, "How often", "Ile razy się dzieje"),
            "sentence": words("", "The sentence", "Zdanie", max=60), "event_name": words("event", "What happens", "Co się dzieje", max=22),
            "seen_name": words("seen from here", "The moment it is seen from", "Chwila, z której się patrzy", max=26), "now_name": words("now", "Word for now", "Słowo: teraz", max=12),
        },
        "facts": {
            "seen": fact("how it is seen", "jak to widać"), "over_now": fact("it is over now", "teraz jest już po wszystkim"), "reaches_now": fact("it reaches up to now", "trwa aż do teraz"),
            "end_seen": fact("its end is in view", "widać jego koniec"), "from_now": fact("it is looked at from now", "patrzy się na to z teraz"),
        },
        "main": ["seen_from", "end", "start"], "ghost": [],
        "example": {"start": -8, "end": -4, "seen_from": -2, "sentence": "She had cooked before we came", "event_name": "she cooks", "seen_name": "we come", "now_name": "now"},
    }

    @staticmethod
    def _span(p):
        return min(p.start, p.end), max(p.start, p.end)

    def facts(self, p):
        a, b = self._span(p)
        v = p.seen_from
        inside = a < v < b
        return {"seen": "from the middle, not finished" if inside else "still to come" if v <= a and b > a or v < a else "as a whole, finished", "over_now": b <= 0, "reaches_now": a <= 0 <= b,
                "end_seen": not inside, "from_now": v == 0}

    def _setup(self, p):
        area = body(p)
        self.base = [title(p.title)]
        said = 2.0 * sized(0.5) if narrow() else 1.5 * sized(0.5)
        head, area = area.cut("top", said * (1.3 if narrow() else 1), 0.05)
        self.base.append(label(p.sentence, 0.5, INK, at=head.center, width=head.w, height=head.h, weight="SemiBold"))
        self.above, area = area.cut("top", 1.0, 0.1)
        self.now_strip, area = area.cut("bottom", 0.62, 0.0)
        self.under, area = area.cut("bottom", 1.0, 0.1)
        self.area = area
        self.axis = area.y0 + 0.18 * area.h
        self.x = lambda t: area.cx + (area.w / 2 - 0.35) * t / self.MOST          # noqa: E731
        y = self.axis
        self.base += [arrow((area.x0, y), (area.x1, y), MUTED, 5, tip=0.28),
                      label(p.now_name, 0.36, YELLOW, at=(self.x(0), self.now_strip.y1 - 0.24), width=4, weight="SemiBold")]

    def _draw(self, p, t):
        """0 to 1: time runs through the event; 1 to 2: it is looked at."""
        a, b = self._span(p)
        y, x = self.axis, self.x
        half = min(0.6, self.area.h * 0.15)
        run = a + (b - a) * min(t, 1)
        inside = a < p.seen_from < b
        parts = []
        n = p.times
        if b - a < 1e-9:
            parts.append(polygon([(x(a), y + half * 1.5), (x(a) + half, y), (x(a), y - half * 1.5), (x(a) - half, y)], GREEN, 1))
        else:
            width = (b - a) / (n + (n - 1) * 0.6)
            for k in range(n):
                t0 = a + k * 1.6 * width
                t1 = min(t0 + width, run)
                if t1 <= t0:
                    continue
                parts.append(card(Area(x(t0), y - half, max(x(t1), x(t0) + 0.03), y + half), GREEN, mix(BG, GREEN, 0.75), 1, 3, 0.08))
        looked = min(max(t - 1, 0), 1)
        at = (x(p.seen_from), self.area.y1 - 0.42)
        if looked > 0:
            top = y + half
            if inside:          # from the middle: what is around it, and neither end
                reach = 0.42 * min(p.seen_from - a, b - p.seen_from) + 0.25
                p0, p1 = max(p.seen_from - reach, a), min(p.seen_from + reach, b)
                # The ends lie in the dark.
                if n == 1 and looked >= 1:
                    for t0, t1 in ((a, p0), (p1, b)):
                        parts.append(polygon([(x(t0) - 0.05, y - half - 0.05), (x(t1), y - half - 0.05), (x(t1), y + half + 0.05), (x(t0) - 0.05, y + half + 0.05)], BG, 0.72))
            else:
                p0, p1 = (a - 0.1, b + 0.1)
            goal0, goal1 = (at[0] + (x(p0) - at[0]) * looked, at[1] + (top - at[1]) * looked), (at[0] + (x(p1) - at[0]) * looked, at[1] + (top - at[1]) * looked)
            parts += [polygon([at, goal0, goal1], PINK, 0.22), segments([[at, goal0], [at, goal1]], PINK, 3)]
            if looked >= 1 and not inside and b > a:
                parts.append(segments([[(x(v), y - half - 0.16), (x(v), y + half + 0.16)] for v in (a, b)], PINK, 8))
        parts += eye(at, 0.4, INK, 1 if (a + b) / 2 >= p.seen_from else -1)
        parts += along([(p.seen_name, PINK, (at[0], at[1] + 0.25))], self.above, 0.36)
        named = along([(p.event_name, GREEN, (x((a + b) / 2), y - half))], self.under, 0.36)
        # The line of now stops where the name of the event stands in its way.
        low = self.now_strip.y1 + 0.02
        if named:
            x0, y0, x1, _ = frame_of(named[-1])
            if x0 - 0.1 < x(0) < x1 + 0.1:
                parts.append(dashed((x(0), low), (x(0), max(y0 - 0.08, low + 0.05)), YELLOW, 4))
                low = self.under.y1
        parts += [dashed((x(0), low), (x(0), y + half + 0.35), YELLOW, 4), *named]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 2)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.3)
        scene.play(live.to(1, 2, linear))
        scene.play(live.to(2, 1.3))
