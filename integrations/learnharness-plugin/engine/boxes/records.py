"""Boxes about records: entries that seal each other, and what a row of stills keeps of a motion."""

import math

import numpy as np

from box import *
from boxes.common import ease, two_words


def seal(text, before) -> str:
    """A short mark computed from an entry and the mark before it: the same every time, another one after the smallest change."""
    value = 2166136261
    for ch in f"{before}|{clean(text)}":
        value = ((value ^ ord(ch)) * 16777619) % 2 ** 32
    value = (value ^ value >> 13) * 2654435761 % 2 ** 32
    letters = "ABCDEFGHKMNPRSTUWXYZ23456789"
    return "".join(letters[value // len(letters) ** k % len(letters)] for k in range(1, 4))


class LinkedRecords(Box):
    manifest = {
        "id": "linked_records",
        "title": {"en": "Entries that seal each other", "pl": "Wpisy, które się pieczętują"},
        "says": {"en": "Every entry carries the mark before it: change one and its mark no longer fits, mend that and the next one does not, to the very end.",
                 "pl": "Każdy wpis nosi znak poprzedniego: zmień jeden, a jego znak przestaje pasować; popraw go, a nie pasuje następny, i tak do końca."},
        "always": {"en": "a mark comes from the words and the mark before it; others hold a copy of the last",
                   "pl": "znak wpisu liczy się z jego słów i ze znaku poprzedniego; inni mają kopię ostatniego znaku"},
        "regime": "a mark redone moves the misfit on; with all redone only the others' copy tells",
        "good_for": ["blockchain", "tamper evidence", "git history", "audit log", "chain of custody", "ledger", "why it cannot be forged", "hash", "checksum",
                     "podrobić", "łańcuch bloków", "rejestr", "księga", "dowód zmiany", "historia zmian", "suma kontrolna", "sfałszować", "skrót"],
        "shape": ["chain of records", "each depends on the one before", "tampering"],
        "params": {
            "title": TITLE,
            "entries": items(["Ann pays Bob 5", "Bob pays Eve 3", "Eve pays Tom 2"], "Entries", "Wpisy, od najstarszego", 2, 5, max=28),
            "changed": integer(0, 5, 1, "Altered entry (0 = none)", "Który wpis zmieniono (0 = żaden)"),
            "new_text": words("Ann pays Bob 500", "What it says then", "Co mówi po zmianie", max=28, used_when={"changed": [1, 2, 3, 4, 5]}),
            "redone": integer(0, 5, 0, "Marks computed again", "Ile znaków fałszerz policzył od nowa"),
            "mark_name": words("mark", "Word for the mark", "Słowo na znak", max=14),
            "copy_name": words("others hold", "Words for the copy others hold", "Słowa na kopię u innych", max=28),
        },
        "facts": {
            "misfit_at": fact("the entry where a mark does not fit", "wpis, przy którym znak nie pasuje"),
            "hang_on_it": fact("entries after it that hang on the misfit", "ile dalszych wpisów na tym wisi"),
            "to_redo": fact("marks to compute again to hide the change in this chain", "ile znaków trzeba policzyć od nowa, by ukryć zmianę w tym łańcuchu"),
            "fits_itself": fact("the chain fits itself", "łańcuch pasuje sam do siebie"),
            "fits_copy": fact("its last mark is the one others hold", "ostatni znak zgadza się z kopią u innych"),
        },
        "main": ["changed", "redone"], "ghost": [],
        "example": {"entries": ["sealed at 9:00", "taken to the lab", "weighed: 12 g", "handed to court"], "changed": 3, "new_text": "weighed: 2 g", "redone": 0,
                    "mark_name": "seal", "copy_name": "the lab's own copy"},
    }

    def _chain(self, p, redone):
        """(texts, the mark of each entry, the mark of the one before that it carries, where it does not fit or None, the copy others hold)."""
        texts, n = list(p.entries), len(p.entries)
        marks, before = [], ""
        for text in texts:
            before = seal(text, before)
            marks.append(before)
        copy, carried = marks[-1], ["", *marks[:-1]]
        if redone is not None and 1 <= p.changed <= n and clean(p.new_text) != clean(texts[p.changed - 1]):
            at = p.changed - 1
            texts[at] = p.new_text
            for k in range(at, min(at + redone, n)):          # the forger works forward from the altered one
                carried[k] = marks[k - 1] if k else ""
                marks[k] = seal(texts[k], carried[k])
        misfit = next((k for k in range(n) if carried[k] != (marks[k - 1] if k else "") or marks[k] != seal(texts[k], carried[k])), None)
        return texts, marks, carried, misfit, copy

    def facts(self, p):
        texts, marks, _, misfit, copy = self._chain(p, p.redone)
        altered = texts != list(p.entries)
        return {"misfit_at": None if misfit is None else texts[misfit], "hang_on_it": 0 if misfit is None else len(texts) - 1 - misfit,
                "to_redo": len(texts) - p.changed + 1 if altered else 0, "fits_itself": misfit is None, "fits_copy": marks[-1] == copy}

    def _setup(self, p):
        n = len(p.entries)
        foot, area = body(p).cut("bottom", 1.0, 0.15)
        self.foot = foot
        down = narrow()
        cells = area.rows(n, 0.42) if down else area.columns(n, 0.5)
        high = min(area.h, 4.1)
        self.cards = [c if down else Area(c.x0, area.cy - high / 2, c.x1, area.cy + high / 2) for c in cells]
        self.base = [title(p.title)]

    def _entry(self, k, text, mark, carried, own_ok, link_ok, after, altered):
        """One card: the mark it carries, its words, its own mark. Red where they do not belong together, grey for what hangs on that."""
        a, bad = self.cards[k], not (own_ok and link_ok)
        parts = [card(a, RED if bad else MUTED if after else GREEN, PANEL, 1, 5 if bad else 3, 0.14)]
        words_color = YELLOW if altered else INK
        fine = MUTED if after else GREEN
        plate_ = lambda area, text, color: [card(area, color, color, 0.16, 2, 0.08), label(text, 0.36, color, at=area.center, width=area.w - 0.1, weight="SemiBold")]     # noqa: E731
        if narrow():
            wide = 1.35
            left, right = Area(a.x0 + 0.12, a.cy - 0.27, a.x0 + 0.12 + wide, a.cy + 0.27), Area(a.x1 - 0.12 - wide, a.cy - 0.27, a.x1 - 0.12, a.cy + 0.27)
            parts += plate_(left, carried, fine if link_ok else RED) if k else []
            x0 = left.x1 + 0.15 if k else a.x0 + 0.2
            parts += [label(text, 0.34, words_color, at=((x0 + right.x0 - 0.15) / 2, a.cy), width=right.x0 - 0.15 - x0, height=a.h - 0.06), *plate_(right, mark, fine if own_ok else RED)]
        else:
            wide = min(a.w - 0.3, 1.7)
            top, low = Area(a.cx - wide / 2, a.y1 - 0.75, a.cx + wide / 2, a.y1 - 0.2), Area(a.cx - wide / 2, a.y0 + 0.2, a.cx + wide / 2, a.y0 + 0.75)
            parts += plate_(top, carried, fine if link_ok else RED) if k else []
            parts += [label(text, 0.36, words_color, at=(a.cx, a.cy), width=a.w - 0.2, height=a.h - 1.75), *plate_(low, mark, fine if own_ok else RED)]
        return parts

    def _link(self, k, ok, after):
        """From the own mark of entry k - 1 to where entry k carries it."""
        a, b = self.cards[k - 1], self.cards[k]
        color = RED if not ok else MUTED if after else GREEN
        if narrow():
            y = (a.y0 + b.y1) / 2
            path = [(a.x1 - 0.8, a.cy - 0.3), (a.x1 - 0.8, y), (b.x0 + 0.8, y), (b.x0 + 0.8, b.cy + 0.3)]
        else:
            x = (a.x1 + b.x0) / 2
            wide_a, wide_b = min(a.w - 0.3, 1.7), min(b.w - 0.3, 1.7)
            path = [(a.cx + wide_a / 2 + 0.03, a.y0 + 0.48), (x, a.y0 + 0.48), (x, b.y1 - 0.48), (b.cx - wide_b / 2 - 0.03, b.y1 - 0.48)]
        parts = [arrow_on(path, color, 4, 0.2)]
        if not ok:
            m = np.array(path[1]) * 0.5 + np.array(path[2]) * 0.5
            parts.append(segments([[m - (0.17, 0.17), m + (0.17, 0.17)], [m + (-0.17, 0.17), m + (0.17, -0.17)]], RED, 7))
        return parts

    def _draw(self, p, redone):
        """The chain as it was (None), or altered with so many marks computed again."""
        texts, marks, carried, misfit, copy = self._chain(p, redone)
        parts, links = [], []
        for k, text in enumerate(texts):
            own = marks[k] == seal(text, carried[k])
            link = not k or carried[k] == marks[k - 1]
            after = misfit is not None and k > misfit
            parts += self._entry(k, text, marks[k], carried[k], own, link, after, text != p.entries[k])
            if k:
                links += self._link(k, link, after)
        same = marks[-1] == copy
        (first, second), _ = two_words(self.foot, f"{p.copy_name}: {copy}", f"{p.mark_name}: {copy} = ", 0.4, "top", ends=False)
        beside = first["at"][1] == second["at"][1]
        sign = ((first["at"][0] + second["at"][0]) / 2, first["at"][1]) if beside else (self.foot.x1 - 0.3, self.foot.cy)
        return [*parts, *links, reading(p.mark_name, marks[-1], 0.4, GREEN if same else RED, **first), reading(p.copy_name, copy, 0.4, BLUE, **second),
                label("=" if same else "≠", 0.5, GREEN if same else RED, at=sign, width=0.8, weight="SemiBold")]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.redone)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        steps = min(p.redone, max(len(p.entries) - p.changed + 1, 0)) if p.changed else 0
        # Beside its other side the altered chain is altered from the first picture on.
        for redone, seconds in [*([] if self.versus else [(None, 1.2)]), (0, 2.2), *((k, 0.9) for k in range(1, steps + 1))]:
            now = Group(*layers(self._draw(p, redone)))
            scene.add(now)
            scene.wait(seconds)
            scene.remove(now)


class Samples(Box):
    manifest = {
        "id": "samples",
        "title": {"en": "A motion caught in stills", "pl": "Ruch złapany w zdjęciach"},
        "says": {"en": "Only single moments are caught; enough of them give the motion back, too few make it jump or show another motion.",
                 "pl": "Łapane są tylko pojedyncze chwile; gdy jest ich dość, ruch wraca, a gdy za mało, skacze albo wygląda na inny."},
        "always": {"en": "a steady to-and-fro motion, caught at equal intervals; a still stays until the next",
                   "pl": "jeden równy ruch tam i z powrotem, łapany w równych odstępach; każde zdjęcie trwa, aż przyjdzie następne"},
        "regime": "stills / swings: from 10 faithful, under 2 a slower false motion; the eye joins from 12 a second",
        "good_for": ["film frames", "frames per second", "animation", "flip book", "wheel turning backwards", "stroboscope", "digital sound", "sampling rate", "measuring too rarely", "aliasing",
                     "klatki na sekundę", "film", "animacja", "koło kręci się do tyłu", "stroboskop", "dźwięk cyfrowy", "próbkowanie", "za rzadkie pomiary", "zdjęcia", "płynny ruch"],
        "shape": ["samples of a motion", "steps instead of a line", "rate"],
        "params": {
            "title": TITLE,
            "stills": number(1, 60, 5, "{still_name} in a second", "{still_name} na sekundę", 1),
            "swings": number(0.2, 12, 1, "{motion_name}: to and fro in a second", "{motion_name}: ile razy tam i z powrotem na sekundę", 0.1),
            "seconds": number(1, 4, 2, "Seconds", "Ile sekund pokazano", 0.5),
            "motion_name": words("real motion", "Name of the motion", "Nazwa ruchu", max=28),
            "still_name": words("stills", "Word for the stills", "Słowo na zdjęcia", max=28),
            "x_label": words("seconds", "Horizontal axis", "Oś pozioma", max=32),
        },
        "facts": {
            "count": fact("stills in the time shown", "zdjęć w pokazanym czasie"), "each_lasts": fact("each still lasts", "każde zdjęcie trwa", unit="s"),
            "per_swing": fact("stills for one swing", "zdjęć na jedno wahnięcie"),
            "largest_jump": fact("largest jump between two stills, of the whole way", "największy skok między zdjęciami, z całej drogi", unit="%"),
            "seems_to_swing": fact("swings in a second that the stills seem to show", "ile wahnięć na sekundę widać ze zdjęć"),
            "false_motion": fact("the stills show another motion than the real one", "zdjęcia pokazują inny ruch niż prawdziwy"),
        },
        "main": ["stills", "swings"], "ghost": [],
        "example": {"stills": 8, "swings": 7, "seconds": 2, "motion_name": "spoke of the wheel", "still_name": "film frames", "x_label": "seconds"},
    }

    def _caught(self, p):
        """(the moments of the stills, the place at each one). The motion starts at the top."""
        t = np.arange(int(math.floor(p.seconds * p.stills + 1e-9)) + 1) / p.stills
        return t, np.cos(2 * np.pi * p.swings * t)

    def facts(self, p):
        t, y = self._caught(p)
        t = t[t < p.seconds - 1e-9]
        seems = abs(p.swings - round(p.swings / p.stills) * p.stills)
        jump = float(np.abs(np.diff(y)).max()) / 2 if len(y) > 1 else 0.0
        return {"count": len(t), "each_lasts": round(1 / p.stills, 3), "per_swing": round(p.stills / p.swings, 2), "largest_jump": round(100 * jump, 1),
                "seems_to_swing": round(seems, 2), "false_motion": bool(p.stills < 2 * p.swings - 1e-9)}

    def _setup(self, p):
        self.t, self.y = self._caught(p)
        (first, second), area = two_words(body(p), p.motion_name, p.still_name, 0.36)
        left, right = area.cut("left", 2.3 if narrow() else 3.0, 0.15)
        self.plot = Plot(right, (0, p.seconds), (-1.2, 1.2), p.x_label, "", y_ticks=False)
        xs = np.linspace(0, p.seconds, int(min(200 + 90 * p.swings * p.seconds, 2400)))
        self.xs, self.real = xs, np.cos(2 * np.pi * p.swings * xs)
        self.lanes = [left.x0 + left.w * share for share in (0.27, 0.73)]
        a = self.plot.area
        rails = [[(x, float(self.plot.py(-1.05))), (x, float(self.plot.py(1.05)))] for x in self.lanes]
        self.r = 0.34 if narrow() else 0.4
        self.base = [title(p.title), self.plot.mob, segments(rails, FAINT, 5), label(p.motion_name, 0.36, BLUE, **first), label(p.still_name, 0.36, YELLOW, **second)]
        self.sharp = p.stills * p.seconds / a.w < 9          # as long as the steps can be told apart

    def _draw(self, p, now):
        n = max(2, int(np.searchsorted(self.xs, now, "right")))
        k = min(int(math.floor(now * p.stills + 1e-6)), len(self.t) - 1)
        real, seen = math.cos(2 * math.pi * p.swings * now), float(self.y[k])
        parts = [self.plot.curve(self.xs[:n], self.real[:n], BLUE, 4, 0.8)]
        times, places = self.t[:k + 1], self.y[:k + 1]
        steps = np.stack([np.repeat(times, 2), np.append(np.repeat(times, 2)[2:], [times[-1], max(now, times[-1])])], 1)
        parts.append(segments([[self.plot.at(a, y), self.plot.at(b, y)] for (a, b), y in zip([(times[j], times[j + 1] if j < k else now) for j in range(k + 1)], places) if b > a + 1e-9], YELLOW, 6 if self.sharp else 4))
        if self.sharp:
            parts.append(segments([[self.plot.at(times[j + 1], places[j]), self.plot.at(times[j + 1], places[j + 1])] for j in range(k)], YELLOW, 1.5, 0.45))
        parts.append(dots([self.plot.at(a, y) for a, y in zip(times, places)], 0.11 if self.sharp else 0.06, YELLOW))
        for x, y, color in zip(self.lanes, (real, seen), (BLUE, YELLOW)):
            parts.append(dot((x, float(self.plot.py(y))), self.r, color))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.seconds)]

    def animate(self, scene, p):
        self._setup(p)
        # In true time when the time shown is long enough for a film, else a little slower.
        scene.add(*self.base)
        scene.play(Live(lambda now: self._draw(p, now), 0).to(p.seconds, max(p.seconds, 3.5), linear))
