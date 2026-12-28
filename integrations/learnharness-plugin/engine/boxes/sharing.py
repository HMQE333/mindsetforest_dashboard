"""One cost that is shared by whoever is left."""

import math

import numpy as np

from box import *
from boxes.common import SKETCH, said_a_sketch, same_scale, with_unit

MOST = 16           # columns that are drawn


class SharedCost(Box):
    sides = {"stay_name": ORANGE, "go_name": BLUE}
    manifest = {
        "id": "shared_cost",
        "title": {"en": "One bill, fewer to pay it", "pl": "Jeden rachunek, coraz mniej płacących"},
        "says": {"en": "Everybody pays the same share; when some leave, the bill hardly gets smaller, so the share of the rest jumps.",
                 "pl": "Każdy płaci po równo; gdy część odchodzi, rachunek prawie nie maleje, więc udział reszty skacze."},
        "always": {"en": "equal shares; the whole surface is the bill",
                   "pl": "udziały są równe; wysokość razy szerokość to pieniądze: cała powierzchnia to rachunek"},
        "regime": "a share falls when those who leave cost more; not for shares by size",
        "good_for": ["insurance pool", "adverse selection", "fixed costs", "rent with flatmates", "pensions and workers", "price of a bus trip", "subscription", "economies of scale", "free riders",
                     "składka", "ubezpieczenie", "koszty stałe", "czynsz na współlokatorów", "emerytury", "wycieczka autokarem", "abonament", "kto zapłaci za resztę", "odchodzą najlepsi", "im nas więcej, tym taniej"],
        "shape": ["fixed total, fewer parts", "spiral", "area stays, width shrinks"],
        "params": {
            "title": TITLE,
            "stay": number(1, 1000000, 6, "{stay_name}: how many", "{stay_name}: ilu ich jest", 1, wide=True),
            "go": number(0, 1000000, 6, "{go_name}: how many", "{go_name}: ilu ich jest", 1, wide=True),
            "left": number(0, 100, 100, "{go_name}: how many of them leave, %", "{go_name}: ilu z nich odchodzi, %", 5),
            "fixed": number(0, 1000000000, 1200, "Bill that stays whoever is there", "Rachunek niezależny od liczby osób", 1, wide=True),
            "go_cost": number(0, 1000000000, 0, "{go_name}: what each costs", "{go_name}: ile kosztuje każdy", 1, wide=True),
            "stay_cost": number(0, 1000000000, 0, "{stay_name}: what each costs", "{stay_name}: ile kosztuje każdy", 1, wide=True),
            "unit": words("zł", "Unit", "Jednostka", max=8),
            "stay_name": words("they stay", "Who stays", "Kto zostaje", max=22),
            "go_name": words("they leave", "Who may leave", "Kto może odejść", max=22),
            "share_name": words("each pays", "Name of the share", "Nazwa udziału", max=18),
            "bill_name": words("whole bill", "Name of the bill", "Nazwa rachunku", max=18),
            **SKETCH,
        },
        "facts": {
            "share_at_first": fact("what each pays while all are there", "ile płaci każdy, gdy są wszyscy"), "share": fact("what each pays at the end", "ile płaci każdy na końcu"),
            "times": fact("the share against the one at first", "udział wobec początkowego", unit="×"), "bill_at_first": fact("the bill at first", "rachunek na początku"), "bill": fact("the bill at the end", "rachunek na końcu"),
            "there": fact("who is still there", "ilu zostało"),
        },
        "main": ["left", "fixed", "stay_cost"], "ghost": [],
        "example": {"stay": 4, "go": 2, "fixed": 3000, "stay_name": "flatmates", "go_name": "moving out", "bill_name": "rent"},
    }

    @staticmethod
    def bill(p, gone):
        """`gone`: how many have left."""
        return p.fixed + (p.go - gone) * p.go_cost + p.stay * p.stay_cost

    @staticmethod
    def _gone(p, s=1.0):
        return round(p.go * p.left / 100) * s if p.go >= 1 else 0.0

    def _share(self, p, gone):
        return self.bill(p, gone) / max(p.stay + p.go - gone, 1e-9)

    def facts(self, p):
        gone = self._gone(p)
        a, b = self._share(p, 0), self._share(p, gone)
        cut = lambda v: float(f"{v:.6g}")       # noqa: E731
        return {"share_at_first": cut(a), "share": cut(b), "times": cut(round(b / a, 3)) if a > 0 else None, "bill_at_first": cut(self.bill(p, 0)), "bill": cut(self.bill(p, gone)), "there": cut(p.stay + p.go - gone)}

    def remarks(self, p):
        return ["the bill is 0: give fixed, or what each one costs"] if self.bill(p, 0) <= 0 else []

    def _setup(self, p):
        said, area = said_a_sketch(p, body(p))
        self.base = [title(p.title), *said]
        everybody = p.stay + p.go
        self.one = max(1, math.ceil(everybody / MOST - 1e-9))        # so many in a column
        if self.one > 1:
            step = 10 ** math.floor(math.log10(self.one))
            self.one = next(m * step for m in (1, 2, 2.5, 5, 10) if m * step >= self.one - 1e-9)
        row = sized(0.36) * 1.5
        head, area = area.cut("top", row * (2 if narrow() else 1), 0.1)
        self.head = head.rows(2) if narrow() else head.columns(2, 0.3)
        foot, area = area.cut("bottom", row * (2 if narrow() else 1), 0.05)
        self.foot = foot
        side, field = area.cut("left", 0.1, 0)
        self.field = field
        most = max(self._share(q, self._gone(q, s)) for q in same_scale(self, p) for s in (0, 1))
        width = max(q.stay + q.go for q in same_scale(self, p))
        _, self.top = one_axis(p.share_name, 0, most)
        self.w = field.w / max(width, everybody)
        self.k = (field.h - sized(0.4) * 1.5) / max(self.top, 1e-12)
        each = f"1 = {fmt(self.one)}" if self.one > 1 else ""
        names = [(p.stay_name, ORANGE)] + ([(p.go_name, BLUE)] if p.go > 0 else [])
        self.base.append(legend(names, foot if not each else foot.cut("right", text_width("▮ " + each, 0.32) + 0.4)[1] if not narrow() else foot.rows(2)[0], 0.34))
        if each:
            spot = foot.rows(2)[1] if narrow() else foot
            x = spot.x1 - text_width(each, 0.32) - 0.25
            self.base += [polygon([(x - 0.12, spot.cy - 0.16), (x + 0.06, spot.cy - 0.16), (x + 0.06, spot.cy + 0.16), (x - 0.12, spot.cy + 0.16)], MUTED, 1), label(each, 0.32, MUTED, at=(spot.x1, spot.cy), width=spot.w, align="right")]

    def _draw(self, p, s):
        """Those who go leave one after another from the right; the share of the others is worked out anew each time."""
        f, gone = self.field, self._gone(p, s)
        now = float(math.floor(gone + 0.5)) if s < 1 else self._gone(p)
        share, first = self._share(p, now), self._share(p, 0)
        high = f.y0 + share * self.k
        parts, w = [], self.w
        everybody = p.stay + p.go
        # Columns: one for `one` people each, the last one narrower.
        edges = lambda a, b: [a, *[v for v in np.arange(math.ceil(a / self.one + 1e-9), math.ceil(b / self.one - 1e-9)) * self.one if a < v < b], b]       # noqa: E731
        for a, b, color in ((0, p.stay, ORANGE), (p.stay, everybody - now, BLUE)):
            if b - a > 1e-9:
                cuts = edges(a, b)
                pad = min(0.035, 0.12 * w * self.one)
                parts += [polygon([(f.x0 + w * u + pad, f.y0), (f.x0 + w * v - pad, f.y0), (f.x0 + w * v - pad, high), (f.x0 + w * u + pad, high)], color, 0.85) for u, v in zip(cuts, cuts[1:])]
        if now > 0:             # who left: the empty places in the color of their name, as high as everybody was at first
            x0, x1 = f.x0 + w * (everybody - now), f.x0 + w * everybody
            parts += [dashed((x + d, f.y0), (x + d, f.y0 + first * self.k), BLUE, 2.5, 0.1) for x, d in ((x0, 0.04), (x1, -0.04))]
        level = f.y0 + first * self.k
        parts += [line([(f.x0, f.y0), (f.x0 + w * everybody, f.y0)], MUTED, 3), dashed((f.x0, level), (f.x0 + w * everybody, level), INK, 3)]
        gap = sized(0.4) * 0.75
        if not p.sketch:
            digits = lambda v: float(f"{v:.3g}") if v < 1000 else round(v)        # noqa: E731
            wide = w * (everybody - now)
            said = amount(digits(share), p.unit)
            word = label(said, 0.4, INK, width=max(wide, 1.6), weight="SemiBold")
            half = max(word.get_width() / 2, 0.1)
            parts.append(word.shift(np.array([max(f.x0 + wide / 2, f.x0 + half), high + gap, 0.0])))
            left, right = self.head
            parts += [reading(p.share_name, (f"{fmt(digits(first))} → " if now > 0 else "") + said, 0.36, INK, at=left.center, width=left.w),
                      reading(p.bill_name, amount(digits(self.bill(p, now)), p.unit), 0.36, INK, at=right.center, width=right.w)]
        else:
            parts.append(label(with_unit(p.share_name, p.unit), 0.4, INK, at=(f.x0 + w * (everybody - now) / 2, high + gap), width=max(w * (everybody - now), 2.0), weight="SemiBold"))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda s: self._draw(p, s), 0)
        scene.add(*self.base, live)
        scene.wait(1.0)
        scene.play(live.to(1, 4.0 if self._gone(p) else 0.8, linear))
