"""Keys of a piano: which are pressed, and how far they lie apart."""

import re

import numpy as np

from box import *
from boxes.common import ease

WHITE = [0, 2, 4, 5, 7, 9, 11]
_LETTER = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "h": 11, "b": 11}


def pitch(text, german=False):
    """(half steps above a C, octave or None) of "F#", "Bb", "cis", "as", "H", "C5"; None for what is no tone. `german`: there B is the black key and H the white one."""
    found = re.fullmatch(r"([a-hA-H])\s*(isis|is|eses|es|s|♯|#|♭|b)?\s*([1-7])?", clean(text))
    if not found:
        return None
    letter, sign, octave = found[1].lower(), (found[2] or "").lower(), found[3]
    if sign == "s" and letter not in "ae":
        return None
    at = _LETTER[letter] - (1 if letter == "b" and german and not sign else 0)
    at += {"": 0, "is": 1, "isis": 2, "♯": 1, "#": 1, "es": -1, "s": -1, "♭": -1, "b": -1, "eses": -2}[sign]
    return at, int(octave) if octave else None


class PianoKeys(Box):
    manifest = {
        "id": "piano_keys",
        "title": {"en": "Keys and the steps between them", "pl": "Klawisze i odstępy między nimi"},
        "says": {"en": "Which keys are pressed, and how many half steps lie from one to the next: that is what makes a chord sound as it does.",
                 "pl": "Które klawisze są wciśnięte i ile półtonów dzieli jeden od następnego: od tego zależy, jak brzmi akord."},
        "always": {"en": "a true piano",
                   "pl": "prawdziwy fortepian: od każdego klawisza do najbliższego sąsiada, czarnego czy białego, jest jeden półton"},
        "regime": "each tone is the next such key up, unless it has an octave; not for the wave of a tone: wave_sum",
        "good_for": ["major and minor", "chord", "scale", "interval", "melody", "semitone", "key signature", "octave", "transposing", "guitar chord",
                     "dur i moll", "akord", "gama", "interwał", "półton", "melodia", "oktawa", "klawisze", "pianino", "fortepian", "krzyżyk i bemol", "dlaczego smutno brzmi"],
        "shape": ["steps between marks", "pattern of gaps", "counting"],
        "params": {
            "title": TITLE,
            "tones": items(["C", "E", "G"], "Tones, in order", "Dźwięki, w kolejności", 1, 8, max=5),
            "german_names": switch(False, "H is the white key, B the black one", "H to biały klawisz, B czarny"),
            "shift": integer(-12, 12, 0, "Move all by half steps", "Przesuń wszystko o półtony"),
            "show_steps": switch(True, "Count the steps", "Policz odstępy"),
            "together": words("", "Name of all together", "Jak nazywa się całość", max=26),
            "step_name": words("half steps", "Word for the steps", "Słowo: półtony", max=14, used_when={"show_steps": [True]}),
        },
        "facts": {
            "steps": fact("half steps from each to the next", "półtony od każdego do następnego"), "whole": fact("half steps from the first to the last", "półtony od pierwszego do ostatniego"),
            "black": fact("black keys pressed", "wciśnięte czarne klawisze"), "hertz": fact("vibrations a second (A = 440)", "drgania na sekundę (A = 440)"),
            "no_tone": fact("names that are no tone", "nazwy, które nie są dźwiękiem", max=0, why="write tones as C, F#, Bb (or cis, as, H with german_names), with an octave as C5"),
        },
        "main": ["shift", "show_steps"], "ghost": [],
        "example": {"tones": ["D", "F", "A"], "together": "D minor"},
    }

    def _keys(self, p):
        """[(name, half steps above the lowest C of a piano's middle, 48 = C4)] of the tones that are tones."""
        out, last = [], None
        for name in p.tones:
            got = pitch(name, p.german_names)
            if got is None:
                continue
            at, octave = got
            if octave is not None:
                here = 12 * octave + at
            elif last is None:
                here = 48 + at % 12
            else:
                here = last + ((at - last) % 12 or 12)
            out.append((clean(name), here))
            last = here
        return [(name if not p.shift else self._name(p, k + p.shift), k + p.shift) for name, k in out]

    @staticmethod
    def _name(p, key):
        german = ["C", "Cis", "D", "Es", "E", "F", "Fis", "G", "As", "A", "B", "H"]
        return (german if p.german_names else ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"])[key % 12]

    def facts(self, p):
        at = [k for _, k in self._keys(p)]
        return {"steps": ", ".join(f"{b - a:g}" for a, b in zip(at, at[1:])) or None, "whole": at[-1] - at[0] if len(at) > 1 else None, "black": sum(k % 12 not in WHITE for k in at),
                "hertz": ", ".join(str(round(440 * 2 ** ((k - 57) / 12))) for k in at) or None, "no_tone": len(p.tones) - len(at)}

    def remarks(self, p):
        at = [k for _, k in self._keys(p)]
        return ["the tones lie more than three octaves apart, so the keys get too narrow for their names: fewer tones, or closer ones"] if at and max(at) - min(at) > 36 else []

    def _setup(self, p):
        area = body(p)
        self.keys = self._keys(p)
        both = [self.keys, *([self._keys(self.versus.p)] if self.versus and self.versus.halves else [])]
        at = [k % 12 + 12 * (k // 12) for keys in both for _, k in keys] or [48]
        # From a C or an F below to a B or an E above, at least one octave: the pattern of the black keys shows where one is.
        low, high = min(at), max(at)
        while low % 12 not in (0, 5):
            low -= 1
        while high % 12 not in (4, 11) or high - low < 11:
            high += 1
        self.low, self.high = low, high
        white = [k for k in range(low, high + 1) if k % 12 in WHITE]
        foot, rest = area.cut("bottom", sized(0.42) * 1.6 if clean(p.together) else 0.05, 0.05)
        self.foot = foot
        steps, board = rest.cut("top", min(1.9, 0.36 * rest.h), 0.1)
        self.w = w = min(board.w / len(white), 1.35)
        tall = min(board.h, 4.6 * w + 0.4)
        y1 = board.y1 - (board.h - tall) * 0.35
        self.board = Area(board.cx - w * len(white) / 2, y1 - tall, board.cx + w * len(white) / 2, y1)
        self.steps = steps
        self.at = {k: self.board.x0 + w * (i + 0.5) for i, k in enumerate(white)}
        self.at.update({k: self.at[k - 1] + w / 2 for k in range(low, high + 1) if k % 12 not in WHITE})
        self.half = min(w * 0.31, 0.42)
        self.base = [title(p.title)]

    def _key(self, k, tone, down):
        """One key; pressed it is lit and lies a little lower."""
        b, x = self.board, self.at[k]
        white = k % 12 in WHITE
        half, foot = (self.w / 2 - 0.02, b.y0) if white else (self.half, b.y0 + 0.4 * b.h)
        drop = 0.09 * down
        own = real("#F3F1EA") if white else real("#17191E")
        return card(Area(x - half, foot - drop, x + half, b.y1 - drop), real("#6B7280"), mix(own, real(tone), down) if down else own, 1, 2, 0.06)

    def _draw(self, p, t):
        """0..n: the keys go down one after the other; then the steps are counted from each to the next."""
        n, b = len(self.keys), self.board
        down = {}
        for i, (_, k) in enumerate(self.keys):
            down[k] = max(down.get(k, 0), ease(min(max(t - i, 0), 0.5) * 2))
        tone = "#F2B632"
        order = sorted((k for k in range(self.low, self.high + 1)), key=lambda k: k % 12 not in WHITE)
        parts = [self._key(k, tone, down.get(k, 0)) for k in order]
        size = 0.38 if self.w > 0.75 else 0.32
        named = set()
        for i, (name, k) in enumerate(self.keys):
            if t > i + 0.45 and k not in named:
                named.add(k)
                white = k % 12 in WHITE
                wide = self.w - 0.06 if white else 2 * self.half - 0.02
                word = label(name, size if white else min(size, 0.34), real("#17191E"), at=(self.at[k], (b.y0 if white else b.y0 + 0.4 * b.h) + 0.3), width=wide, weight="SemiBold")
                # Too narrow for its name: that stands under the keys.
                parts.append(word if len(word.submobjects) and not word.cut and word.get_width() <= wide else label(name, 0.32, INK, at=(self.at[k], b.y0 - 0.34), width=2 * self.w, weight="SemiBold"))
        if p.show_steps:
            high, y0 = self.steps, b.y1 + 0.1
            pairs = list(zip(self.keys, self.keys[1:]))
            apart = [abs(k2 - k1) for (_, k1), (_, k2) in pairs]
            for i, ((_, k1), (_, k2)) in enumerate(pairs):
                s = min(max(t - n - i, 0), 1)
                if s <= 0 or k1 == k2:
                    continue
                many = abs(k2 - k1)
                x1, x2 = self.at[k1], self.at[k2]
                top = y0 + 0.35 + (min(high.y1 - 0.62, y0 + 1.05) - y0 - 0.35) * min(many / max(max(apart), 1), 1)
                turn = np.linspace(0, np.pi, 40)
                arc = np.stack([(x1 + x2) / 2 - (x2 - x1) / 2 * np.cos(turn), y0 + (top - y0) * np.sin(turn)], 1)
                color = SERIES[i % 2 * 5]
                # One hop for each half step that has been counted so far.
                done = min(int(s * many + 1e-6), many)
                parts.append(line(first_share(arc, s), color, 5) if s < 1 else arrow_on(arc, color, 5, 0.2))
                way = 1 if k2 > k1 else -1
                parts.append(dots([(self.at[k1 + way * j], b.y1 - 0.18) for j in range(1, done + 1)], 0.085, color) if done else VGroup())
                parts.append(label(str(done), 0.46, color, at=((x1 + x2) / 2, top + 0.3), width=max(abs(x2 - x1), 0.6), weight="SemiBold"))
            if t >= n + 0.5 and pairs:
                left = min(self.at[k] for _, k in self.keys)
                room = left - self.steps.x0 - 0.3
                word = label(p.step_name, 0.34, MUTED, width=max(room, 1.2), lines=2)
                if room > 1.2 and not word.cut:
                    parts.append(label(p.step_name, 0.34, MUTED, at=(left - 0.25, y0 + 0.45), width=room, lines=2, align="right"))
                else:
                    parts.append(label(p.step_name, 0.34, MUTED, at=(self.steps.cx, self.steps.y1 - 0.12), width=self.steps.w))
        if clean(p.together) and t >= max(2 * n - 1, n) - 1e-9:
            parts.append(label(p.together, 0.42, INK, at=self.foot.center, width=self.foot.w, weight="SemiBold"))
        return parts

    def _end(self, p):
        n = len(self.keys)
        return max(2 * n - 1, n) if p.show_steps else n

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, max(2 * len(self.keys) - 1, len(self.keys)))]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        end = self._end(p)
        scene.play(live.to(end, min(0.8 * end + 0.4, 5.6), linear))
