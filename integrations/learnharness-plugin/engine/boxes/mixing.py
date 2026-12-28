"""Colors of light put together, and colors of paint."""

import math

import numpy as np

from box import *
from boxes.common import ease
from hues import color_word

# Light: a lamp gives its own part. Paint: how much of the red, green and blue light each one gives back.
LAMPS = np.eye(3)
PAINTS = {"red_green_blue": np.array([[0.9, 0.2, 0.12], [0.31, 0.64, 0.2], [0.12, 0.26, 0.8]]), "cyan_magenta_yellow": np.array([[0.05, 0.72, 0.9], [0.88, 0.1, 0.55], [0.99, 0.9, 0.08]])}


TOLD = {"red": "czerwony", "orange": "pomarańczowy", "yellow": "żółty", "green": "zielony", "teal": "błękitny", "blue": "niebieski", "purple": "fioletowy", "pink": "różowy", "brown": "brązowy", "white": "biały",
        "grey": "szary", "black": "prawie czarny", "cyan": "błękitny (cyjan)", "magenta": "różowofioletowy (magenta)", "nothing": "ciemno", "paper": "biała kartka", "dark brown": "ciemnobrązowy"}


def _told(rgb, light=False) -> str:
    """What an eye would call it, in English."""
    r, g, b = (float(v) for v in rgb)
    top, low = max(r, g, b), min(r, g, b)
    if top < 0.02:
        return "nothing"
    if top < 0.24 and top - low < 0.12:
        return "black"
    if low > 0.97:
        return "white" if light else "paper"
    if light or top > 0.7:
        if min(g, b) > 0.8 * top and r < 0.4 * top:
            return "cyan"
        if min(r, b) > 0.55 * top and g < 0.45 * top and abs(r - b) < 0.45 * top:
            return "magenta"
    word = color_word((r, g, b))
    return "dark brown" if word == "brown" and top < 0.35 else word


def _tone(rgb) -> str:
    return real("#" + "".join(f"{int(round(255 * min(max(float(v), 0), 1))):02X}" for v in rgb))


class ColorMixing(Box):
    manifest = {
        "id": "color_mixing",
        "title": {"en": "Mixing lights, mixing paints", "pl": "Mieszanie świateł i mieszanie farb"},
        "says": {"en": "Lamps add light, so it gets brighter; every paint swallows some of the light, so it gets darker.",
                 "pl": "Lampy dokładają światło, więc robi się jaśniej; każda farba część światła połyka, więc robi się ciemniej."},
        "always": {"en": "lamps on a dark wall, paints on white paper; true colors",
                   "pl": "lampy świecą na ciemną ścianę, farby leżą na białej kartce w białym świetle; kolory są prawdziwe"},
        "regime": "bars: red, green, blue light that reaches the eye; not for one ray split up",
        "good_for": ["mixing colors", "additive and subtractive", "screen pixels", "printer inks", "stage lights", "why black", "CMYK", "RGB",
                     "mieszanie kolorów", "mieszanie farb", "światło i farba", "ekran", "drukarka", "tusze", "reflektory", "dlaczego wychodzi brąz", "piksele"],
        "shape": ["adding against taking away", "overlap", "two mixtures"],
        "params": {
            "title": TITLE,
            "kind": choice(["both", "light", "paint"], "both", "What is mixed", "Co się miesza"),
            "paints": choice(["red_green_blue", "cyan_magenta_yellow"], "red_green_blue", "Which paints", "Które farby"),
            "first": number(0, 100, 100, "First color, %", "Pierwszy kolor, %", 5),
            "second": number(0, 100, 100, "Second color, %", "Drugi kolor, %", 5),
            "third": number(0, 100, 0, "Third color, %", "Trzeci kolor, %", 5),
            "light_name": words("light", "Name of the lamps", "Nazwa świateł", max=20),
            "paint_name": words("paint", "Name of the paints", "Nazwa farb", max=20),
        },
        "facts": {
            "light_gives": fact("the lamps together look", "lampy razem dają"), "paint_gives": fact("the paints together look", "farby razem dają"),
            "light_arrives": fact("light of the lamps that reaches the eye, of all three full on", "światło lamp, które dociera do oka, część wszystkich trzech naraz", unit="%"),
            "paint_arrives": fact("light that the paints give back, of what white paper does", "światło, które farby oddają, część tego, co biała kartka", unit="%"),
        },
        "main": ["first", "second", "third"], "ghost": [],
        "example": {"kind": "both", "first": 100, "second": 100, "third": 100, "light_name": "stage lamps", "paint_name": "poster paints"},
        "option_names": {"both": {"en": "lights and paints", "pl": "światła i farby"}, "light": {"en": "lights", "pl": "światła"}, "paint": {"en": "paints", "pl": "farby"},
                         "red_green_blue": {"en": "red, green, blue", "pl": "czerwona, zielona, niebieska"}, "cyan_magenta_yellow": {"en": "cyan, magenta, yellow (printer)", "pl": "cyjan, magenta, żółta (drukarka)"}},
    }

    @staticmethod
    def light(shares):
        return np.array(shares, float) @ LAMPS

    @staticmethod
    def paint(p, shares):
        """Each paint gives back only its part of what the others have left."""
        return np.prod([1 - s * (1 - np.array(back)) for s, back in zip(shares, PAINTS[p.paints])], 0)

    def facts(self, p):
        shares = [p.first / 100, p.second / 100, p.third / 100]
        a, b = self.light(shares), self.paint(p, shares)
        return {"light_gives": _told(a, True) if p.kind != "paint" else None, "paint_gives": _told(b) if p.kind != "light" else None,
                "light_arrives": round(100 * float(a.mean()), 1) if p.kind != "paint" else None, "paint_arrives": round(100 * float(b.mean()), 1) if p.kind != "light" else None}

    def _setup(self, p):
        area = body(p)
        kinds = [k for k in ("light", "paint") if p.kind in (k, "both")]
        self.panels = list(zip(kinds, area.columns(len(kinds), 0.35)))
        self.base = [title(p.title)]
        self.rims = {}

    def _rim(self, kind, centers, r, keep):
        """The same in every frame: only the colors change."""
        if (kind, keep) not in self.rims:
            self.rims[kind, keep] = self._overlap(centers, r, keep)
        return self.rims[kind, keep]

    @staticmethod
    def _overlap(centers, r, keep):
        """The outline of what these discs have in common."""
        c = np.mean([centers[i] for i in keep], 0)
        out = []
        for turn in np.linspace(0, 2 * np.pi, 72, endpoint=False):
            way = np.array([math.cos(turn), math.sin(turn)])
            reach = []
            for i in keep:
                d = c - centers[i]
                along_ = float(d @ way)
                reach.append(-along_ + math.sqrt(max(along_ ** 2 - float(d @ d) + r * r, 0)))
            out.append(c + way * min(reach))
        return out

    def _panel(self, p, kind, area, shares):
        """The wall or the paper with its discs, and under it what of the light arrives where all that are on lie together."""
        head, rest = area.cut("top", sized(0.4) * 1.5, 0.05)
        foot, room = rest.cut("bottom", 1.55 if narrow() else 1.35, 0.15)
        rule = self.light if kind == "light" else lambda s: self.paint(p, s)
        ground = _tone((0, 0, 0) if kind == "light" else (1, 1, 1))
        parts = [label(p.light_name if kind == "light" else p.paint_name, 0.4, INK, at=head.center, width=head.w, weight="SemiBold"), card(room, MUTED, ground, 1, 2.5, 0.12)]
        r = min(room.h / 3.5, room.w / 3.5)
        off = 0.62 * r
        centers = [np.array(room.center) + np.array(at) * off + (0, -0.12 * r) for at in ((-0.92, 0.6), (0.92, 0.6), (0, -0.95))]
        for keep in ((0,), (1,), (2,), (0, 1), (0, 2), (1, 2), (0, 1, 2)):
            some = [shares[i] if i in keep else 0 for i in range(3)]
            if all(shares[i] > 0 for i in keep):
                parts.append(polygon(self._rim(kind, centers, r, keep), _tone(rule(some)), 1))
        got = rule(shares)
        many = sum(s > 0 for s in shares)
        # The place of the mixture is ringed, so that the answer below is known to be its.
        keep = tuple(i for i in range(3) if shares[i] > 0)
        if many > 1:
            parts.append(line([*(rim := self._rim(kind, centers, r, keep)), rim[0]], real("#F4F6FA") if kind == "light" and max(got) < 0.9 or kind == "paint" and max(got) < 0.5 else real("#14171D"), 4))
        swatch, words_ = foot.cut("left", min(1.5, foot.w * 0.3), 0.2)
        bars, name = words_.cut("left", 1.5, 0.15)
        parts.append(part_fill([(swatch.x0, swatch.y0 + 0.1), (swatch.x1, swatch.y0 + 0.1), (swatch.x1, swatch.y1 - 0.05), (swatch.x0, swatch.y1 - 0.05)], _tone(got), 1))
        for k, hue in enumerate(("#E5413A", "#3FA34D", "#3F7FE0")):
            x, w = bars.x0 + 0.15 + k * 0.45, 0.32
            full = bars.h - 0.2
            parts.append(polygon([(x, bars.y0 + 0.1), (x + w, bars.y0 + 0.1), (x + w, bars.y0 + 0.1 + full), (x, bars.y0 + 0.1 + full)], FAINT, 0.6))
            if got[k] > 0.004:
                parts.append(polygon([(x, bars.y0 + 0.1), (x + w, bars.y0 + 0.1), (x + w, bars.y0 + 0.1 + full * float(got[k])), (x, bars.y0 + 0.1 + full * float(got[k]))], real(hue), 1))
        said = _told(got, kind == "light")
        said = TOLD[said] if language() == "pl" else {"nothing": "dark", "paper": "white paper", "black": "almost black"}.get(said, said)
        parts.append(label(said, 0.38, INK, at=(name.x0, name.cy), width=name.w, lines=3, align="left", weight="SemiBold"))
        return parts

    def _draw(self, p, t):
        """One after the other: the first color, the second, the third."""
        shares = [ease(min(max(t - k, 0), 1)) * v / 100 for k, v in enumerate((p.first, p.second, p.third))]
        return [m for kind, area in self.panels for m in self._panel(p, kind, area, shares)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 3)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        for k, v in enumerate((p.first, p.second, p.third)):
            if v > 0:
                scene.play(live.to(k + 1, 1.0, linear))
                scene.wait(0.25)
