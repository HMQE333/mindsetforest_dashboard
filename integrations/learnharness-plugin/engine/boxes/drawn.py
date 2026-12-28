"""Things drawn as they are: two or three at their true size beside each other, a stream that meets something in its way, a wheel
or a rail with a catch and a load, and a part between two rooms that gives way to pressure."""

import math

import numpy as np

from box import *
from boxes.common import colors_of, ease, same_scale
from boxes.placing import along, beside


def _own(default, en, pl, when):
    """A small word that is drawn only with these settings: the program writes it in the language of the picture."""
    return words(default, en, pl, max=22, used_when=when)


class TrueSize(Box):
    COLORS = (BLUE, YELLOW, GREEN)

    manifest = {
        "id": "true_size",
        "title": {"en": "Side by side, true to scale", "pl": "Obok siebie, w prawdziwej skali"},
        "says": {"en": "Things side by side at their true size: the smallest is drawn once more inside the largest.",
                 "pl": "Rzeczy obok siebie w prawdziwej skali, a najmniejsza narysowana jeszcze raz w największej."},
        "always": {"en": "one scale; sizes are widths, of posts heights",
                   "pl": "wszystkie w jednej skali; liczba to szerokość, a przy słupku wysokość"},
        "regime": "not for amounts (bars), nor over 300 times: scale_ladder",
        "good_for": ["true size", "compare two objects", "how big is it", "Sun and Moon", "size of planets", "pizza sizes", "screen sizes", "coin", "optical illusion of size", "height of buildings",
                     "prawdziwy rozmiar", "wielkość", "która większa", "dwie rzeczy obok siebie", "Ziemia i Księżyc", "średnica", "rozmiar pizzy", "przekątna", "złudzenie wielkości", "wysokość"],
        "shape": ["two things", "true scale", "enlarged detail"],
        "params": {
            "title": TITLE,
            "names": items(["first", "second"], "The things", "Rzeczy", 2, 3, max=16),
            "sizes": items([10, 12], "Width of each", "Szerokość każdej", 2, 3, item="number"),
            "unit": words("", "Unit", "Jednostka", max=6),
            "form": choice(["disc", "square", "post"], "disc", "Their shape", "Kształt"),
            "enlarge": switch(True, "Enlarge what is too small to see", "Powiększ to, czego nie widać"),
            "enlarged_name": _own("enlarged", "Word over the detail", "Słowo nad szczegółem", {"enlarge": [True]}),
        },
        "facts": {
            "times": fact("the largest against the smallest", "ile razy największa jest większa od najmniejszej"), "larger_by": fact("the largest above the smallest", "o ile największa przewyższa najmniejszą", unit="%"),
            "largest": fact("the largest", "największa"), "enlarged": fact("the detail is drawn so many times larger (never = no detail)", "ile razy powiększony jest szczegół (nigdy = bez szczegółu)"),
        },
        "main": ["form", "enlarge"], "ghost": [],
        "example": {"names": ["Moon", "Earth"], "sizes": [3474, 12742], "unit": "km"},
    }

    def _things(self, p):
        n = min(len(p.names), len(p.sizes))
        return [(name, max(abs(size), 1e-6)) for name, size in zip(p.names[:n], p.sizes[:n])]

    def _scale(self, p, place, gap, least):
        """As large as they fit, each in a place at least as wide as its name."""
        sizes = [s for _, s in self._things(p)]
        free = place.w - gap * (len(sizes) - 1)
        k = place.h / max(sizes) if p.form != "post" else (place.h - 0.1) / max(sizes)
        if p.form == "post":
            return k
        for _ in range(200):
            if sum(max(s * k, least) for s in sizes) <= free + 1e-9:
                break
            k *= 0.98
        return k

    def _setup(self, p):
        things = self._things(p)
        sizes = [s for _, s in things]
        self.big, self.small = max(sizes), min(sizes)
        near, tiny = 1 < self.big / self.small < 1.12, self.big / self.small >= 10
        self.kind = None if not p.enlarge else "ends" if near else "small" if tiny else None
        stage, self.lens = body(p), None
        if self.kind:
            stage, self.lens = stage.split(0.6 if narrow() else 0.62, 0.5)
            side = min(self.lens.h - (0 if narrow() else 1.0), self.lens.w)
            self.lens = Area(self.lens.cx - min(self.lens.w, side * 1.5) / 2, self.lens.cy - side / 2, self.lens.cx + min(self.lens.w, side * 1.5) / 2, self.lens.cy + side / 2)
        self.tints = [seen_tone(c) for c in colors_of(self, p, "names", palette=[*self.COLORS, *SERIES[3:]])]
        foot, place = stage.cut("bottom", 1.75 if max(len(clean(n)) for n, _ in things) > 9 and narrow() else 1.2, 0.15)
        gap = 0.7 if len(sizes) == 2 else 0.5
        least = min(2.5 if len(sizes) == 3 else 2.9, (place.w - gap * (len(sizes) - 1)) / len(sizes))
        k = self.k = 1 / one_axis(p.unit, 0, 1 / self._scale(p, place, gap, least))[1]
        self.wide = [1.3 if p.form == "post" else max(s * k, 0.05) for s in sizes]
        self.high = [max(s * k, 0.05) for s in sizes]
        slots = [max(w, least) for w in self.wide]
        x = place.cx - (sum(slots) + gap * (len(sizes) - 1)) / 2
        self.at = []
        for slot in slots:
            self.at.append(x + slot / 2)
            x += slot + gap
        self.ground = place.y0 + max((place.h - max(self.high)) / 2, 0) * (0 if p.form == "post" else 0.6)
        self.base = [title(p.title), segments([[(stage.x0, self.ground), (stage.x1, self.ground)]], MUTED, 2.5)]
        for (name, size), x, slot, color in zip(things, self.at, slots, self.tints):
            here = Area(x - slot / 2 - gap * 0.4, foot.y0, x + slot / 2 + gap * 0.4, self.ground - 0.1)
            word = label(name, 0.36, readable(color), width=here.w, height=here.h - sized(0.34) * 1.4, weight="SemiBold")
            row = sized(0.36) * 1.25
            low = here.y1 - (max(math.ceil(word.get_height() / row - 0.15), 1) * row if len(word.submobjects) else 0)
            self.base += [word.shift(np.array([x, (here.y1 + low) / 2, 0.0])), label(amount(size, p.unit, here.w, 0.34), 0.34, INK, at=(x, low - sized(0.34) * 0.75), width=here.w)]
        self.first, self.last = sizes.index(self.big), sizes.index(self.small)
        self.base += [self._thing(p, x, w, h, color) for x, w, h, color in zip(self.at, self.wide, self.high, self.tints)]

    def _thing(self, p, x, w, h, color, opacity=0.55, stroke=3):
        y = self.ground
        if p.form == "disc":
            return ellipse((x, y + h / 2), w / 2, h / 2, color, opacity, stroke)
        return polygon([(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)], color, opacity, stroke)

    def _laid(self, p, u):
        """The smallest once more: it moves onto the largest, their left edges (posts: their feet) together."""
        if self.first == self.last or self.big == self.small:
            return []
        w, h = self.wide[self.last], self.high[self.last]
        start, end = self.at[self.last], self.at[self.first] if p.form == "post" else self.at[self.first] - self.wide[self.first] / 2 + w / 2
        lift = 0 if p.form != "disc" else (self.high[self.first] - h) / 2 * u
        return [self._thing(p, start + (end - start) * u, w, h, self.tints[self.last], 0.12, 5).shift(np.array([0, lift, 0]))]

    def _times(self, p):
        """How many times the detail is enlarged, against the picture beside it."""
        a = self.lens
        if self.kind == "small":
            return (min(a.w, a.h) * 0.6) / (self.small * self.k)
        across = a.h if p.form == "post" else a.w
        return 0.34 * across / ((self.big - self.small) * self.k)

    def _detail(self, p, u):
        """The lens: it opens at the place that it enlarges."""
        a, small, big = self.lens, self.tints[self.last], self.tints[self.first]
        times = float(f"{self._times(p):.1g}") if self.kind == "small" else self._times(p)
        x = self.at[self.last] if self.kind == "small" else self.at[self.first] + (0 if p.form == "post" else self.wide[self.first] / 2)
        y = self.ground + (self.high[self.last] / 2 if self.kind == "small" else self.high[self.first] if p.form == "post" else self.high[self.first] / 2)
        w, h = a.w * u, a.h * u
        cx, cy = x + (a.cx - x) * u, y + (a.cy - y) * u
        here = Area(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
        # A ring marks the place; rays from there would run through the names.
        parts = [ring((x, y), 0.22, INK, 3), card(here, INK, BG, 1, 3, 0.1)]
        if u < 1:
            return parts
        head = f"{p.enlarged_name} ×{fmt(float(f'{times:.2g}'))}"
        parts.append(label(head, 0.32, MUTED, at=(a.cx, a.y1 - 0.3), width=a.w - 0.3))
        if self.kind == "small":
            r = self.small * self.k * times / 2
            if p.form == "disc":
                parts.append(ellipse((a.cx, a.cy - 0.15), r, r, small, 0.55, 3))
            else:
                parts.append(polygon([(a.cx - r, a.cy - 0.15 - r), (a.cx + r, a.cy - 0.15 - r), (a.cx + r, a.cy - 0.15 + r), (a.cx - r, a.cy - 0.15 + r)], small, 0.55, 3))
            return parts
        # Both ends, laid on each other, as they are: a gap of a third of the lens.
        apart = (self.big - self.small) * self.k * times
        said = f"+{amount(float(f'{self.big - self.small:.3g}'), p.unit)} ({fmt(100 * (self.big / self.small - 1), 2)}%)"
        if p.form == "post":
            low = a.y0 + 0.28 * a.h
            for y0, color in ((low, small), (low + apart, big)):
                parts += [polygon([(a.x0 + 0.06, a.y0 + 0.06), (a.x1 - 0.06, a.y0 + 0.06), (a.x1 - 0.06, y0), (a.x0 + 0.06, y0)], color, 0.22), line([(a.x0 + 0.06, y0), (a.x1 - 0.06, y0)], color, 5)]
            parts += [arrow((a.x0 + 0.5, low), (a.x0 + 0.5, low + apart), RED, 4), *plated(label(said, 0.34, RED, at=(a.cx + 0.3, low + apart / 2), width=a.w - 1.4, weight="SemiBold"))]
            return parts
        end = a.x0 + 0.33 * a.w
        inside = a.inset(0.06)
        ys = np.linspace(inside.y0, inside.y1 - 0.5, 24)
        for x0, size, color in ((end, self.small, small), (end + apart, self.big, big)):
            bend = (ys - (ys[0] + ys[-1]) / 2) ** 2 / (size * self.k * times) if p.form == "disc" else 0 * ys
            edge = [(float(v), float(t)) for v, t in zip(np.maximum(x0 - bend, inside.x0), ys)]
            parts += [polygon([(inside.x0, ys[0]), *edge, (inside.x0, ys[-1])], color, 0.22), line(edge, color, 5)]
        y = (ys[0] + ys[-1]) / 2
        parts += [arrow((end, y), (end + apart, y), RED, 4), *plated(label(said, 0.34, RED, at=(a.cx, y - 0.5), width=a.w - 0.4, weight="SemiBold"))]
        return parts

    def facts(self, p):
        self._setup(p)
        ratio = self.big / self.small
        names = [n for n, _ in self._things(p)]
        return {"times": round(ratio, 3), "larger_by": round(100 * (ratio - 1), 1), "largest": names[self.first] if ratio > 1 else None,
                "enlarged": float(f"{self._times(p):.{1 if self.kind == 'small' else 2}g}") if self.kind else None}

    def remarks(self, p):
        sizes = [s for _, s in self._things(p)]
        out = [f"one is {max(sizes) / min(sizes):.0f} times the other, so the small one cannot be seen beside it: scale_ladder shows such sizes"] if max(sizes) / min(sizes) > 300 else []
        return out + ([f"names has {len(p.names)} things and sizes {len(p.sizes)}: give each thing its size"] if len(p.names) != len(p.sizes) else [])

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._laid(p, 1), *(self._detail(p, 1) if self.kind else [])]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: [*self._laid(p, ease(t)), *(self._detail(p, ease(t - 1)) if self.kind and t > 1.02 else [])], 0)
        scene.add(*self.base, live)
        scene.wait(0.8)
        scene.play(live.to(1, 1.8, linear))
        if self.kind:
            scene.play(live.to(2, 1.2, linear))


def plated(word):
    """The word on a patch of the background."""
    if not len(word.submobjects):
        return []
    (x0, y0), (x1, y1) = word.get_corner((-1, -1, 0))[:2], word.get_corner((1, 1, 0))[:2]
    return [card(Area(x0 - 0.07, y0 - 0.05, x1 + 0.07, y1 + 0.05), BG, BG, 0.85, 0, 0.06), word]


def _bends(points, off=0.003):
    """Which points of a finely sampled path are needed so that the line through them is never further than `off` from it."""
    keep, open_ = {0, len(points) - 1}, [(0, len(points) - 1)]
    while open_:
        a, b = open_.pop()
        if b - a < 2:
            continue
        along_, away = points[b] - points[a], points[a + 1:b] - points[a]
        length = math.hypot(*along_)
        gap = np.abs(along_[0] * away[:, 1] - along_[1] * away[:, 0]) / length if length > 1e-9 else np.hypot(*away.T)
        if gap.max() > off:
            k = a + 1 + int(gap.argmax())
            keep.add(k)
            open_ += [(a, k), (k, b)]
    return np.array(sorted(keep))


class StreamPast(Box):
    sides = {"stream_name": BLUE, "obstacle_name": ORANGE, None: (YELLOW, RED)}
    manifest = {
        "id": "stream_past",
        "title": {"en": "A stream meets something in its way", "pl": "Strumień trafia na przeszkodę"},
        "says": {"en": "Many meet one thing in their way: what becomes of each depends on how near to it it passes.",
                 "pl": "Wiele naraz leci obok siebie i trafia na jedną przeszkodę: co stanie się z każdym, zależy od tego, jak blisko niej przechodzi."},
        "always": {"en": "all come from the left, alike, evenly spread",
                   "pl": "wszystkie nadlatują z lewej, jednakowe, równo rozłożone, każda osobno; przekrój przez środek"},
        "regime": "repels: with size 1 and an odd count one is sent back; not for holes: sieve_by_size",
        "good_for": ["alpha particles", "Rutherford scattering", "gold foil", "air around a wing", "water around a stone", "crowd around a pillar", "shadow", "shielding", "rain on a post", "wind behind a building", "comet and solar wind",
                     "cząstki alfa", "doświadczenie Rutherforda", "złota folia", "opływ", "woda wokół kamienia", "tłum wokół słupa", "cień", "osłona", "przeszkoda", "zderzenie", "rozpraszanie", "odbicie"],
        "shape": ["many particles", "obstacle", "paths", "rare hit"],
        "params": {
            "title": TITLE,
            "kind": choice(["repels", "flows_round", "stops", "bounces"], "repels", "What it does", "Co z nimi robi"),
            "size": number(0.2, 60, 1, "{obstacle_name}: % of the stream", "{obstacle_name}: wielkość, % strumienia", 0.2),
            "count": integer(6, 60, 31, "How many shown", "{stream_name}: ile narysować"),
            "stream_name": words("particles", "What comes", "Co nadlatuje", max=22), "obstacle_name": words("obstacle", "What is in the way", "Co stoi na drodze", max=22),
            "straight_name": _own("almost straight", "Word: goes on straight", "Słowo: leci prosto", {"kind": ["repels", "bounces"]}),
            "bent_name": _own("turned aside", "Word: turned", "Słowo: odchylone", {"kind": ["repels", "bounces"]}), "back_name": _own("sent back", "Word: comes back", "Słowo: zawraca", {"kind": ["repels", "bounces"]}),
            "stopped_name": _own("stopped", "Word: stays on it", "Słowo: zostaje", {"kind": ["stops"]}), "past_name": _own("go past", "Word: gets by", "Słowo: przechodzi", {"kind": ["stops", "flows_round"]}),
        },
        "facts": {
            "straight": fact("shown, go on nearly straight (under 10 degrees off)", "z narysowanych leci dalej prawie prosto (odchylenie poniżej 10 stopni)"),
            "bent": fact("shown, turned by 10 to 90 degrees", "z narysowanych skręca o 10 do 90 stopni"), "back": fact("shown, sent back", "z narysowanych zawraca"),
            "stopped": fact("shown, stay on it", "z narysowanych zostaje na przeszkodzie"), "furthest_turn": fact("the largest turn", "największy skręt", unit="°"),
        },
        "main": ["kind", "size", "count"], "ghost": [],
        "example": {"kind": "repels", "size": 1, "count": 31, "stream_name": "alpha particles", "obstacle_name": "gold nucleus"},
    }

    @staticmethod
    def path(kind, height, size, far):
        """(seconds, points, how far it is turned in degrees) of one that comes in at `height` >= 0 from x = -far at speed 1; what is in the way
        stands in (0, 0). Those from below are the mirror image, never another formula."""
        b, end = max(float(height), 1e-4), 2.6 * far
        if kind == "repels":
            a = size / 2              # head-on it comes as near as `size`
            e, turn = math.hypot(1, b / a), math.atan2(b, a)
            most = math.asinh(1.6 * far / (a * e)) + 1.5
            h = np.linspace(-most, most, 1200)
            axis = math.pi - turn
            along_, across = a * (e + np.cosh(h)), -b * np.sinh(h)
            points = np.stack([along_ * math.cos(axis) - across * math.sin(axis), along_ * math.sin(axis) + across * math.cos(axis)], 1)
            seconds, bent = a * (e * np.sinh(h) + h), 180 - 2 * math.degrees(turn)
            first = int(np.argmax(points[:, 0] > -far))
            return seconds[first:] - seconds[first], points[first:], bent
        r = size / 2
        if kind == "flows_round":
            x = np.linspace(-far, far, 700)
            low, high = np.sqrt(np.maximum(r * r - x * x, 0)), np.full(len(x), b + r + 1e-3)
            for _ in range(50):         # the height at which as much flows by below as came in below it
                y = (low + high) / 2
                over = y * (1 - r * r / np.maximum(x * x + y * y, 1e-12)) > b
                low, high = np.where(over, low, y), np.where(over, y, high)
            d2 = x * x + y * y
            speed = np.maximum(1 - r * r * (x * x - y * y) / np.maximum(d2 * d2, 1e-12), 0.05)
            seconds = np.concatenate([[0], np.cumsum(np.diff(x) * (1 / speed[:-1] + 1 / speed[1:]) / 2)])
            return seconds, np.stack([x, y], 1), 0.0
        if b >= r:
            return np.array([0, end]), np.array([[-far, b], [end - far, b]]), 0.0
        hit = -math.sqrt(r * r - b * b)
        if kind == "stops":
            return np.array([0, hit + far]), np.array([[-far, b], [hit, b]]), None
        way = 2 * math.atan2(b, -hit)       # as a ball off a round post
        out = np.array([-math.cos(way), math.sin(way)])
        return np.array([0, hit + far, end]), np.array([[-far, b], [hit, b], np.array([hit, b]) + out * (end - hit - far)]), 180 - math.degrees(way)

    def _heights(self, p):
        """Evenly over the width of the stream, 2 in all. With an odd number one is aimed at the obstacle, a little beside its middle, where
        its way out does not lie on its way in."""
        near = min(0.35 * 2 * p.size / 100, 0.6 / p.count)
        return [h if abs(h := ((k + 0.5) / p.count) * 2 - 1) > 1e-9 else near for k in range(p.count)]

    def _paths(self, p, far=2.2):
        return [(math.copysign(1, h), *self.path(p.kind, abs(h), 2 * p.size / 100, far)) for h in self._heights(p)]

    def facts(self, p):
        turns = [turn for *_, turn in self._paths(p)]
        bent = [t for t in turns if t is not None]
        return {"straight": sum(t < 10 for t in bent), "bent": sum(10 <= t <= 90 for t in bent), "back": sum(t > 90 for t in bent), "stopped": turns.count(None), "furthest_turn": round(max(bent, default=0))}

    def sentence(self, p):
        return {"repels": {"en": "What comes from far off to the side flies on almost straight; the nearer one is aimed at the middle, the more it is turned.", "pl": "Co mija przeszkodę z daleka, leci prawie prosto; im bliżej środka ktoś celuje, tym mocniej zostaje odchylony."},
                "flows_round": {"en": "The stream parts in front of the obstacle, runs faster past its sides and closes behind it.", "pl": "Strumień rozdziela się przed przeszkodą, przyspiesza po bokach i zamyka się za nią."},
                "stops": {"en": "What hits the obstacle stays on it, so behind it there is a strip that nothing reaches.", "pl": "Co trafia w przeszkodę, zostaje na niej, więc za nią jest pas, do którego nic nie dociera."},
                "bounces": {"en": "What hits the obstacle bounces off it, the rest flies straight on.", "pl": "Co trafia w przeszkodę, odbija się od niej, reszta leci prosto dalej."}}[p.kind]

    def _setup(self, p):
        area = body(p)
        foot, self.field = area.cut("bottom", sized(0.36) * (2.9 if narrow() else 1.6), 0.12)
        f = self.field
        head, f = f.cut("top", sized(0.36) * 1.5, 0.05)
        self.field = f
        self.unit = f.h / 2.5
        far = f.w / 2 / self.unit
        self.center = np.array([f.cx, f.cy])
        self.paths = self._paths(p, far)
        # Most of a way is straight: drawn through its bends alone it looks the same and a film takes half as long.
        self.bends = [_bends(points) for _, _, points, _ in self.paths]
        self.end = 2 * far + 0.6
        r = 2 * p.size / 100 / 2 * self.unit
        r = max(r * (0.5 if p.kind == "repels" else 1), 0.07)
        there = [dot(self.center, r, ORANGE)] if p.kind != "repels" else [ellipse(self.center, 2.2 * r, color=ORANGE, opacity=0.18), dot(self.center, r, ORANGE)]
        self.back = [title(p.title)]
        self.front = [*there, *along([(p.stream_name, BLUE, (f.x0 + 0.15, f.cy + self.unit * (1 - 1 / p.count))), (p.obstacle_name, ORANGE, (f.cx, f.cy + r))], head, 0.36)]
        got = self.facts(p)
        if p.kind == "stops":
            told = [(p.stopped_name, got["stopped"], RED), (p.past_name, got["straight"], BLUE)]
        elif p.kind == "flows_round":
            told = [(p.past_name, p.count, BLUE)]
        else:
            told = [(p.straight_name, got["straight"], BLUE), (p.bent_name, got["bent"], YELLOW), (p.back_name, got["back"], RED)]
        rows = foot.rows(2) if narrow() and len(told) == 3 else [foot]
        places = [*rows[0].columns(2, 0.2), rows[1]] if len(rows) == 2 else foot.columns(len(told), 0.3)
        self.after = [reading(name, str(n), 0.36, color, at=a.center, width=a.w) for (name, n, color), a in zip(told, places)]

    def _draw(self, p, t):
        """The stream `t` after the first ones came in: the way they have made, and one after another along it."""
        f, lines, spots = self.field, {}, {}
        for (side, seconds, points, turn), bends in zip(self.paths, self.bends):
            color = RED if turn is None or turn > 90 else YELLOW if turn >= 10 else BLUE
            seen = self.center + points * (1, side) * self.unit
            now = min(t, seconds[-1])
            upto = bends[seconds[bends] < now]
            where = lambda s: np.array([np.interp(s, seconds, seen[:, k]) for k in (0, 1)])         # noqa: E731
            way = np.array([*seen[upto], where(now)])
            inside = (np.abs(way[:, 0] - f.cx) <= f.w / 2 + 1e-6) & (np.abs(way[:, 1] - f.cy) <= f.h / 2)
            pieces = [way] if inside.all() else [c for a, b in zip(way, way[1:]) if (c := clip_segment(tuple(a), tuple(b), f)) is not None]
            lines.setdefault(color, []).extend(pieces)
            for k in range(int(t / 0.75) + 1):
                s = t - 0.75 * k
                at = where(min(s, seconds[-1]))
                if abs(at[0] - f.cx) <= f.w / 2 + 1e-6 and abs(at[1] - f.cy) <= f.h / 2 and (s <= seconds[-1] or turn is None):
                    spots.setdefault(color, []).append(at)
        parts = [segments(found, color, 2.5, 0.55) for color, found in lines.items() if found]
        return [*parts, *self.front, *(dots(found, 0.07, color) for color, found in spots.items()), *(self.after if t >= self.end - 1e-6 else [])]

    def build(self, p):
        self._setup(p)
        return [*self.back, *self._draw(p, self.end)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.back, live)
        scene.play(live.to(self.end, 4.6, linear))


class PushedDivider(Box):
    sides = {"left_name": BLUE, "right_name": ORANGE, "divider_name": YELLOW}
    manifest = {
        "id": "pushed_divider",
        "title": {"en": "What stands between two rooms gives way", "pl": "Przegroda między dwiema komorami"},
        "says": {"en": "What stands between two rooms is pushed towards the one with less pressure.",
                 "pl": "Przegrodę między dwiema zamkniętymi komorami coś zawsze pcha tam, gdzie ciśnienie jest mniejsze."},
        "always": {"en": "two closed rooms; pressures are held, a piston evens them out",
                   "pl": "przekrój przez dwie zamknięte komory; ciśnienia są utrzymywane (tłok je wyrównuje); ściany się nie ruszają"},
        "regime": "valve: opens to the right while left > right, else shut; not for an open pipe",
        "good_for": ["eardrum", "pressure in the ears", "heart valve", "valve", "piston", "syringe", "pump", "diaphragm", "lid of a jar", "check valve", "engine cylinder", "inside of a thing", "cross-section",
                     "błona bębenkowa", "zatkane uszy", "zastawka serca", "zawór", "zawór zwrotny", "tłok", "strzykawka", "pompka", "przepona", "wieczko słoika", "ciśnienie", "przekrój", "co jest w środku"],
        "shape": ["cross-section", "two rooms", "moving part", "pressure"],
        "params": {
            "title": TITLE,
            "kind": choice(["membrane", "piston", "valve"], "membrane", "What stands between", "Co je dzieli"),
            "left": number(0, 100000, 100, "{left_name}: pressure", "{left_name}: ciśnienie", 1, wide=True),
            "right": number(0, 100000, 60, "{right_name}: pressure", "{right_name}: ciśnienie", 1, wide=True),
            "unit": words("", "Unit", "Jednostka", max=8),
            "left_name": words("left room", "Left room", "Lewa komora", max=22), "right_name": words("right room", "Right room", "Prawa komora", max=22),
            "divider_name": words("divider", "What is between", "Co jest między nimi", max=22),
        },
        "facts": {
            "goes": fact("which way it is pushed", "w którą stronę jest pchane"), "open": fact("something gets through", "coś przechodzi"),
            "difference": fact("left pressure less the right one, at the start", "ciśnienie po lewej minus po prawej, na początku"),
            "after": fact("pressure in both at the end (never = it stays unequal)", "ciśnienie w obu na końcu (nigdy = pozostaje różne)"),
        },
        "main": ["left", "right", "kind"], "ghost": [],
        "example": {"kind": "membrane", "left": 1013, "right": 750, "unit": "hPa", "left_name": "ear canal", "right_name": "middle ear", "divider_name": "eardrum"},
    }

    def _push(self, p):
        """-1 to 1: the difference as a part of the larger one, to the right when above 0."""
        most = max(p.left, p.right)
        return (p.left - p.right) / most if most > 0 else 0.0

    def _end(self, p):
        """What becomes of the two pressures: a piston lets them even out, behind a membrane and a valve they are held."""
        level = (p.left + p.right) / 2
        return (level, level) if p.kind == "piston" and level > 0 else (p.left, p.right)

    def facts(self, p):
        push, after = self._push(p), self._end(p)
        goes = "nowhere" if abs(push) < 1e-9 else "right" if push > 0 else "left"
        return {"goes": goes, "open": bool(p.kind == "valve" and push > 0), "difference": round(p.left - p.right, 3), "after": round(after[0], 3) if after[0] == after[1] else None}

    def sentence(self, p):
        push = self._push(p)
        if abs(push) < 1e-9:
            return {"en": "With the same pressure on both sides nothing pushes: the divider rests.", "pl": "Przy tym samym ciśnieniu po obu stronach nic nie pcha: przegroda stoi spokojnie."}
        if p.kind == "piston":
            return {"en": "The piston slides towards the lower pressure until both sides are equal.", "pl": "Tłok przesuwa się tam, gdzie ciśnienie jest mniejsze, aż po obu stronach będzie równe."}
        if p.kind == "valve":
            return {"en": "Higher pressure on the left pushes the valve open.", "pl": "Większe ciśnienie po lewej otwiera zawór."} if push > 0 else {"en": "Higher pressure on the right presses the valve shut.", "pl": "Większe ciśnienie po prawej dociska zawór i go zamyka."}
        return {"en": "The membrane bulges towards the side with less pressure.", "pl": "Błona wybrzusza się w stronę, po której ciśnienie jest mniejsze."}

    def _setup(self, p):
        area = body(p)
        head, rest = area.cut("top", sized(0.36) * 2.9, 0.15)
        low, room = rest.cut("bottom", sized(0.36) * 1.5, 0.35)
        self.room = room.inset(0.3 if narrow() else 0.8, 0.15)
        r, wall = self.room, 0.24
        self.inner = r.inset(wall)
        shell = [[(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y0 + wall), (r.x0, r.y0 + wall)], [(r.x0, r.y1 - wall), (r.x1, r.y1 - wall), (r.x1, r.y1), (r.x0, r.y1)],
                 [(r.x0, r.y0), (r.x0 + wall, r.y0), (r.x0 + wall, r.y1), (r.x0, r.y1)], [(r.x1 - wall, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x1 - wall, r.y1)]]
        self.base = [title(p.title), name_part("wall", polygons(shell, MUTED))]
        self.sides = head.columns(2, 0.4)
        self.low = low
        rng = np.random.RandomState(5)
        most = max(p.left, p.right, *(v for q in same_scale(self, p) for v in (q.left, q.right)), 1e-9)
        self.full = 90
        self.spots = [rng.uniform(0.04, 0.96, (int(round(self.full * v / most)), 2)) for v in (p.left, p.right)]
        self.turned = rng.uniform(0, 2 * np.pi, (2, self.full, 2))

    def _edge(self, p, u):
        """x of what stands between, for heights from 0 (below) to 1, and its drawing."""
        a, push = self.inner, self._push(p)
        if p.kind == "membrane":
            reach = 0.3 * a.w * push * u
            share = np.linspace(0, 1, 41)
            x = a.cx + reach * 4 * share * (1 - share)
            points = np.stack([x, a.y0 + share * a.h], 1)
            return (lambda y: a.cx + reach * 4 * y * (1 - y)), [name_part("divider", line(points, YELLOW, 9)), touching("divider", "wall")], points[20]
        if p.kind == "piston":
            total = p.left + p.right
            end = p.left / total if total > 0 else 0.5
            x = a.x0 + 0.25 + (a.w - 0.5) * (0.5 + (end - 0.5) * u)
            return (lambda y: np.full(np.shape(y), x)), [name_part("divider", card(Area(x - 0.2, a.y0, x + 0.2, a.y1), YELLOW, YELLOW, 0.85, 2, 0.04)), touching("divider", "wall")], (x, a.cy)
        half = a.h * 0.26              # the flap hangs from the upper half of the wall across the opening
        turn = math.radians(62) * (u if push > 0 else 0)
        top, length = (a.cx, a.cy + half), 2 * half + 0.06
        tip = (top[0] + length * math.sin(turn), top[1] - length * math.cos(turn))
        bars = [[(a.cx - 0.12, a.cy + half), (a.cx + 0.12, a.cy + half), (a.cx + 0.12, a.y1), (a.cx - 0.12, a.y1)], [(a.cx - 0.12, a.y0), (a.cx + 0.12, a.y0), (a.cx + 0.12, a.cy - half), (a.cx - 0.12, a.cy - half)],
                [(a.cx - 0.3, a.cy - half - 0.12), (a.cx - 0.05, a.cy - half - 0.12), (a.cx - 0.05, a.cy - half + 0.2), (a.cx - 0.3, a.cy - half + 0.2)]]
        drawn = [name_part("partition", polygons(bars, MUTED)), name_part("divider", line([top, tip], YELLOW, 10)), dot(top, 0.1, INK), touching("divider", "partition")]
        if push > 0 and u >= 0.6:
            y = a.cy - 0.45 * half
            drawn.append(arrow((a.cx - 0.9, y), (a.cx + 0.6 + 0.3 * a.w * 0.5, y - 0.1), GREEN, 7, tip=0.3))
        return (lambda y: np.full(np.shape(y), a.cx)), drawn, ((top[0] + tip[0]) / 2, (top[1] + tip[1]) / 2)

    def _draw(self, p, t):
        """t: 0 the divider in the middle, 1 at its end; later the particles only go on trembling."""
        a, u = self.inner, ease(min(t, 1))
        edge, drawn, middle = self._edge(p, u)
        parts, pad = [], 0.3 if p.kind != "membrane" else 0.17
        clouds = []
        for side, spots in enumerate(self.spots):
            n = len(spots)
            if not n:
                clouds.append(np.zeros((0, 2)))
                continue
            shake = 0.02 * np.sin(9 * t + self.turned[side, :n])
            x, y = np.clip(spots + shake, 0.03, 0.97).T
            y = 0.03 + 0.94 * y
            wall = edge(y)
            low, high = (a.x0 + 0.1, wall - pad) if side == 0 else (wall + pad, a.x1 - 0.1)
            clouds.append(np.stack([low + x * np.maximum(high - low, 0.02), a.y0 + y * a.h], 1))
        if p.kind == "valve" and self._push(p) > 0 and t > 0.8:       # a file of them on its way through the opening
            y = a.cy - 0.13 * a.h
            way = np.array([(a.cx - 0.3 * a.w, y + 0.5), (a.cx - 0.6, y), (a.cx, y), (a.cx + 0.6, y - 0.1), (a.cx + 0.38 * a.w, y - 0.3)])
            clouds[0] = np.concatenate([clouds[0], [point_along(way, (0.55 * t + k / 9) % 1) for k in range(9)]]) if len(clouds[0]) else clouds[0]
        parts += [dots(cloud, 0.065, color) for cloud, color in zip(clouds, (BLUE, ORANGE)) if len(cloud)]
        parts += drawn
        done, values = t >= 2 - 1e-6, (p.left, p.right)
        end = self._end(p)
        for place, name, before, after, color in zip(self.sides, (p.left_name, p.right_name), values, end, (BLUE, ORANGE)):
            top, low = place.rows(2)
            text = amount(before, p.unit) + (f" → {amount(after, p.unit)}" if done and abs(after - before) > 1e-9 else "")
            parts += [label(name, 0.38, color, at=top.center, width=top.w, weight="SemiBold"), label(text, 0.36, INK, at=low.center, width=low.w)]
        parts += along([(p.divider_name, YELLOW, tuple(middle))], self.low, 0.36)
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 2)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        scene.play(live.to(2, 3.6, linear))


class WheelAndCatch(Box):
    TEETH = 15
    MORE = 4          # teeth that a reel without its catch lets out beyond the others

    manifest = {
        "id": "wheel_and_catch",
        "title": {"en": "A wheel and its catch", "pl": "Koło z zapadką"},
        "says": {"en": "A catch between the teeth decides whether the wheel may turn.",
                 "pl": "Zapadka między zębami decyduje, czy koło może się obrócić."},
        "always": {"en": "what is caught stands; what trips the catch is not drawn",
                   "pl": "co złapane, to stoi, ząb oparty o zapadkę; nie widać, co ją uruchamia"},
        "regime": "WEIGHT on a rope: ratchet lifts it and lets go, escapement (clock) half a tooth a tick, rail (lift) its rope breaks; without catch it FALLS. reel: no weight, a hand pulls out a belt or cord, the catch STOPS it, else more comes out",
        "good_for": ["escapement", "pendulum clock", "what ticks in a clock", "ratchet", "winch", "jack", "lift brake", "elevator safety", "why the lift does not fall", "seat belt lock", "dog lead", "tape measure", "hose reel", "one-way mechanism", "zip tie",
                     "wychwyt", "zegar z wahadłem", "co tyka w zegarze", "kotwica", "zapadka", "grzechotka", "wciągarka", "podnośnik", "hamulec windy", "winda", "zerwana lina", "chwytacze", "opaska zaciskowa", "pas bezpieczeństwa", "smycz", "miarka", "zwijacz"],
        "shape": ["wheel", "catch", "load", "one way only", "step by step"],
        "params": {
            "title": TITLE,
            "kind": choice(["ratchet", "escapement", "rail", "reel"], "ratchet", "Which mechanism", "Który mechanizm"),
            "steps": integer(1, 8, 4, "Teeth moved, or ticks", "Ile zębów albo tyknięć"),
            "catch": switch(True, "In place", "Zapadka jest na miejscu"),
            "wheel_name": words("wheel", "The wheel or rail", "Koło albo szyna", max=18), "catch_name": words("catch", "The catch", "Zapadka", max=18), "load_name": words("load", "The weight, or the belt pulled out", "Ciężar albo wyciągany pas", max=18),
            "drive_name": words("", "The hand, pendulum or rope", "Ręka, wahadło albo lina", max=18),
            "held_name": _own("held", "Word: it is held", "Słowo: trzyma", {"catch": [True]}), "falls_name": _own("falls", "Word: it falls", "Słowo: spada", {"catch": [False], "kind": ["ratchet", "escapement", "rail"]}),
            "free_name": _own("comes out", "Word: more comes out", "Słowo: wychodzi dalej", {"catch": [False], "kind": ["reel"]}),
        },
        "facts": {
            "held": fact("the catch holds at the end", "na końcu zapadka trzyma"), "falls": fact("a weight falls to the ground", "ciężar spada na dół"), "comes_out": fact("it is pulled out freely to the end", "do końca wychodzi swobodnie"),
            "teeth": fact("teeth that have gone by", "ile zębów przeszło"), "load": fact("how far weight or belt has moved, in teeth (down = minus)", "o ile zębów przesunął się ciężar albo pas (w dół = minus)"),
        },
        "main": ["steps", "catch", "kind"], "ghost": [],
        "option_names": {"reel": {"en": "reel pulled by hand", "pl": "szpula ciągnięta ręką"}},
        "example": {"kind": "escapement", "steps": 4, "wheel_name": "toothed wheel", "catch_name": "anchor", "load_name": "weight", "drive_name": "pendulum"},
    }

    def facts(self, p):
        gone = p.steps / 2 if p.kind == "escapement" else p.steps
        if p.kind == "reel":
            gone = float(p.steps + (0 if p.catch else self.MORE))
            return {"held": p.catch, "falls": False, "comes_out": not p.catch, "teeth": gone, "load": gone}
        return {"held": p.catch, "falls": not p.catch, "comes_out": False, "teeth": float(gone) if p.catch or p.kind != "escapement" else None, "load": (-gone if p.kind == "escapement" else float(gone)) if p.catch else None}

    def sentence(self, p):
        if p.kind == "reel":
            return {"en": "The hand pulls it out until the catch drops into the teeth: then it stands, however hard the hand pulls.", "pl": "Ręka wyciąga, aż zapadka wpadnie w zęby: wtedy wszystko stoi, choć ręka ciągnie dalej."} if p.catch else {
                "en": "The catch stays off the teeth, so the wheel turns and more comes out.", "pl": "Zapadka nie dotyka zębów, więc koło się obraca i wychodzi coraz więcej."}
        if not p.catch:
            return {"en": "Without the catch nothing stops the load: it falls.", "pl": "Bez zapadki nic nie zatrzymuje ciężaru: spada."}
        return {"ratchet": {"en": "The catch slides over the teeth on the way up; let go, and a tooth leans on it and the load hangs.", "pl": "W górę zapadka ślizga się po zębach; gdy puścisz, ząb opiera się o nią i ciężar wisi."},
                "escapement": {"en": "The load wants to turn the wheel, the catch holds it and lets half a tooth by at each swing: that is the tick.", "pl": "Ciężar chce obrócić koło, kotwica je trzyma i przy każdym wahnięciu przepuszcza pół zęba: to jest tyknięcie."},
                "rail": {"en": "When the rope breaks, springs push the catches into the teeth of the rails, and the load hangs after less than one tooth.", "pl": "Gdy lina pęka, sprężyny wypychają chwytacze w zęby szyn i ciężar zawisa po mniej niż jednym zębie."}}[p.kind]

    # --- the places of things ----------------------------------------------------------------------

    def _setup(self, p):
        area = body(p)
        self.foot, self.stage = area.cut("bottom", sized(0.38) * 1.5, 0.1)
        s = self.stage
        self.names, place = s.cut("left", 2.3 if narrow() else 3.3, 0.25)
        self.side = None
        if p.kind in ("ratchet", "escapement"):      # the load hangs on the right, over a pulley, and has its name there
            self.side, place = place.cut("right", 1.75 if narrow() else 3.0, 0.2)
        self.place = place
        self.end = {"ratchet": p.steps * 0.62 + 1.6, "escapement": p.steps / 2 if p.catch else 2.0, "rail": p.steps * 0.5 + 1.6, "reel": p.steps * 0.45 + 1.2}[p.kind]
        self.r = min(place.h * 0.3, (place.w - 1.3) / 2.25)
        # Over the wheel of a ratchet there is room for the pawl when it is taken off.
        self.c = np.array([place.x0 + self.r * 1.1, place.y0 + place.h * (0.5 if p.kind == "ratchet" else 0.55)])
        self.hook = np.array([place.x1 - 0.65, self.c[1] + 0.42 * self.r])
        self.pitch = 2 * math.pi / self.TEETH
        self.drum = 0.42 * self.r
        if p.kind == "reel":                    # no weight, no ground; the drum is as thick as leaves room for the longest pull
            self.r = min(place.h * 0.32, place.w * 0.22)
            self.c = np.array([place.x0 + self.r * 1.1, place.y0 + place.h * 0.48])
            self.out = self.c[0] + 1.25 * self.r
            self.drum = min(0.42 * self.r, (place.x1 - 1.35 - self.out) / ((8 + self.MORE) * self.pitch))
            self.base = [title(p.title)]
            return
        self.base = [title(p.title), line([(place.x0, place.y0), (place.x1, place.y0)], MUTED, 4)]

    def _on(self, radius, angle):
        return self.c + radius * np.array([math.cos(angle), math.sin(angle)])

    def _wheel(self, turned, lead):
        """The toothed wheel: each tooth has a steep side, towards `lead` (1 against the clock, -1 with it), and a slope."""
        low, high, rim = 0.8 * self.r, self.r, []
        for k in range(self.TEETH):         # between two steep sides the rim falls (against the clock) or climbs
            face = turned + k * self.pitch
            rim += [self._on(low, face), self._on(high, face)] if lead > 0 else [self._on(low, face), self._on(high, face + 0.02)]
        spokes = segments([[self._on(self.drum, turned + a), self._on(0.72 * self.r, turned + a)] for a in np.arange(5) * 2 * math.pi / 5], MUTED, 4)
        return [name_part("wheel", polygon(rim, MUTED, 0.45, 3, INK)), spokes, dot(self.c, self.drum, PANEL), ring(self.c, self.drum, MUTED, 4), dot(self.c, 0.08, INK)]

    def _hung(self, y):
        """The load, its upper edge at y, on a rope that goes from the top of the drum over a pulley."""
        x, half = self.hook[0], 0.5
        y = max(y, self.place.y0 + 0.94)
        box_ = Area(x - half, y - 0.9, x + half, y)
        bend = [(x - 0.18 + 0.18 * math.sin(a), self.hook[1] - 0.18 + 0.18 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 7)]
        rope = line([(self.c[0], self.hook[1]), *bend, (x, y)], INK, 4)
        return [rope, ring((x - 0.18, self.hook[1] - 0.18), 0.18, MUTED, 4), name_part("load", card(box_, YELLOW, YELLOW, 0.85, 2, 0.06))], (x + half, y - 0.45)

    # --- the three mechanisms ----------------------------------------------------------------------

    def _pawl(self, turned):
        """Where the tip of a pawl lies that has fallen onto the teeth as far as it goes; it pushes against a steep side from the right."""
        low, high = 0.8 * self.r, self.r
        # Its axle lies level with the tip, so the tip goes straight up and down, and the bent arm passes over the teeth.
        rest = self._on(low, math.pi / 2)
        self.pivot = rest + (1.2 * self.r, 0)
        shape = np.array([(0, 0), (-0.8 * self.r, 0.42 * self.r), (-1.2 * self.r, 0)])

        def arm(lift):
            c, s = math.cos(-lift), math.sin(-lift)
            return self.pivot + shape @ np.array([[c, s], [-s, c]])

        def inside(lift):
            d = arm(lift)[-1] - self.c
            share = ((math.atan2(d[1], d[0]) - turned) / self.pitch) % 1
            return np.hypot(*d) < high - (high - low) * share

        lifts = np.linspace(0, math.radians(14), 200)
        deepest = max((k for k, v in enumerate(lifts) if inside(v)), default=-1)
        return arm(lifts[min(deepest + 1, len(lifts) - 1)]), arm

    def _ratchet(self, p, t):
        up = p.steps * 0.62
        rest = math.pi / 2 + 0.006         # a steep side just at the tip of the resting pawl
        over = 0.45 * self.pitch
        if t <= up:
            turned = (p.steps + 0.45) * self.pitch * t / up
        elif p.catch:
            turned = p.steps * self.pitch + over * max(1 - ((t - up - 0.25) / 0.2) ** 2 if t > up + 0.25 else 1, 0)
        else:
            turned = max((p.steps + 0.45) * self.pitch - 5 * max(t - up - 0.25, 0) ** 2, 0)
        turned = turned if p.catch or turned > 0 else 0.0
        load, spot = self._hung(self.place.y0 + 0.94 + turned * self.drum)
        parts = [*self._wheel(rest + turned, 1), *load]
        arm, lifted = self._pawl(rest + turned)
        if not p.catch:
            arm = next(up_ for up_ in (lifted(math.radians(a)) for a in range(40, 0, -1)) if up_[:, 1].max() <= self.place.y1 - 0.1)
        parts += [name_part("catch", line(arm, RED, 11)), dot(self.pivot, 0.1, INK)]
        still = t >= up + 0.45 - 1e-9 and p.catch
        if still:
            parts.append(touching("catch", "wheel"))
        hand = np.linspace(math.radians(200), math.radians(265), 20)
        if t <= up:
            parts.append(arrow_on(np.array([self._on(1.18 * self.r, a) for a in hand]), GREEN, 6, 0.28))
        names = [(p.wheel_name, INK, tuple(self._on(0.9 * self.r, math.pi))), (p.catch_name, RED, tuple(arm[1])), (p.load_name, YELLOW, spot)]
        if t <= up:
            names.append((p.drive_name, GREEN, tuple(self._on(1.18 * self.r, math.radians(200)))))
        return parts, names, still, not p.catch and turned <= 0

    def _reel(self, p, t):
        """A hand pulls a belt off the drum. The catch hangs just over the teeth and drops in after `steps` teeth, or is kept far off them."""
        fast, up = 1 / 0.45, p.steps * 0.45
        gone = t * fast if t <= up else p.steps if p.catch else min(p.steps + (t - up) * self.MORE / 0.9, p.steps + self.MORE)
        angle = math.pi / 2 + 0.006 - gone * self.pitch
        rest, lifted = self._pawl(angle)
        if p.catch:
            arm = lifted(math.radians(17) * (1 - ease((t - up + 0.06) / 0.06))) if t < up else rest
        else:
            arm = next(up_ for up_ in (lifted(math.radians(a)) for a in range(40, 0, -1)) if up_[:, 1].max() <= self.place.y1 - 0.1)
        x, y = self.out + gone * self.pitch * self.drum, self.c[1] + self.drum
        parts = [*self._wheel(angle, 1), name_part("load", line([(self.c[0], y), (x, y)], YELLOW, 9)), card(Area(x - 0.05, y - 0.28, x + 0.3, y + 0.28), YELLOW, YELLOW, 0.9, 2, 0.08),
                 arrow((x + 0.38, y), (x + 1.25, y), GREEN, 7, tip=0.28), name_part("catch", line(arm, RED, 11)), dot(self.pivot, 0.1, INK)]
        still = p.catch and t >= up
        if still:
            parts.append(touching("catch", "wheel"))
        names = [(p.wheel_name, INK, tuple(self._on(0.9 * self.r, math.pi))), (p.catch_name, RED, tuple(arm[1])), (p.load_name, YELLOW, (x - 0.15, y - 0.05)), (p.drive_name, GREEN, (x + 0.8, y - 0.05))]
        return parts, names, still, not p.catch and gone >= p.steps + self.MORE

    def _escapement(self, p, t):
        half = 3.5 * self.pitch / 2                         # between the pallets lie three teeth and a half
        away = self.r / math.cos(half)
        pivot = self.c + (0, away)
        reach, wide = self.r * math.tan(half), math.radians(9)
        deep = 0.2 * reach * wide                           # both pallets reach a little in when the pendulum hangs still
        tilt = wide * math.cos(2 * math.pi * t) if p.catch else 0.0

        def pallet(side, a):
            q = self._on(self.r - deep, math.pi / 2 - side * half) - pivot
            return pivot + (q[0] * math.cos(a) - q[1] * math.sin(a), q[0] * math.sin(a) + q[1] * math.cos(a))

        def angle(q):
            d = q - self.c
            return math.atan2(d[1], d[0])

        # A positive tilt pushes the left pallet in. It lets go when its tip is out of the teeth, on the way over.
        gone = 0.25 + math.asin(0.2) / (2 * math.pi)
        ticks = 0 if t < gone else int((t - gone) / 0.5) + 1
        since = t - (gone + (ticks - 1) * 0.5) if ticks else 1.0
        side = -1 if ticks % 2 == 0 else 1

        def held(n, a):
            """How the wheel stands when after n ticks a tooth leans on the pallet that is in."""
            here = angle(pallet(-1 if n % 2 == 0 else 1, a))
            goal = math.pi / 2 + half - n * self.pitch / 2
            return here + round((goal - here) / self.pitch) * self.pitch

        turned = held(ticks, tilt)
        jump = 0.07
        if ticks and since < jump:
            before = held(ticks - 1, wide * math.cos(2 * math.pi * (t - since)))
            turned = before + (turned - before) * (since / jump) ** 2
        start = held(0, wide)
        if not p.catch:
            turned = start - min(6 * t * t, (self.hook[1] - 0.6 - self.place.y0 - 0.94) / self.drum)
        load, spot = self._hung(self.hook[1] - 0.6 - (start - turned) * self.drum)
        long = pivot[1] - self.place.y0 - 0.5
        bob = pivot + long * np.array([math.sin(tilt), -math.cos(tilt)])
        parts = [line([pivot, bob], GREEN, 4), dot(bob, 0.24, GREEN), *load, *self._wheel(turned, -1)]
        names = [(p.wheel_name, INK, tuple(self._on(0.9 * self.r, math.pi * 1.05))), (p.load_name, YELLOW, spot), (p.drive_name, GREEN, tuple(bob))]
        if p.catch:
            tips = [pallet(-1, tilt), pallet(1, tilt)]
            parts.append(name_part("catch", line([tips[0], pivot, tips[1]], RED, 9)))
            names.append((p.catch_name, RED, tuple((tips[0] + pivot) / 2)))
        still = p.catch and since >= jump
        if still:
            parts += [touching("catch", "wheel"), ring(pallet(side, tilt), 0.2, RED, 3)]
        parts.append(dot(pivot, 0.1, INK))
        return parts, names, still, not p.catch and spot[1] <= self.place.y0 + 0.5

    def _rail(self, p, t):
        """A cabin between two rails with ledges. The rope holds the catches in; when it breaks, springs push them out."""
        a, broke = self.place, p.steps * 0.5
        middle, half = a.x0 + 0.4 * a.w, min(0.27 * a.w, 2.0)
        ledge = 0.34
        out = [half + 0.62, half + 0.62 + 0.18]
        high = min(1.5, 0.3 * a.h)
        step = (a.h - high - 0.8) / 9.9
        at0 = a.y0 + high + 0.1 + step                                      # of the catches, three quarters above a ledge: the cabin stands clear of the ground
        first = at0 - 0.75 * step
        first -= step * math.floor((first - a.y0 - 0.2) / step)
        y = at0 + step * p.steps * min(t / broke, 1)
        fall = 0.5 * 9 * step * max(t - broke - 0.1, 0) ** 2
        pushed = ease((t - broke - 0.05) / 0.12) if p.catch else 0.0
        floor = a.y0 + high + 0.1
        y = max(y - fall, y - 0.75 * step if p.catch else floor)
        still = p.catch and pushed >= 1 and fall >= 0.75 * step
        parts = []
        teeth = []
        for s in (-1, 1):
            x = middle + s * out[0]
            for k in range(int((a.y1 - 0.4 - first) / step) + 1):
                top = first + k * step
                teeth.append([(x, top), (x - s * ledge, top), (x, top - 0.6 * step)])
            teeth.append([(x, a.y0), (x + s * (out[1] - out[0]), a.y0), (x + s * (out[1] - out[0]), a.y1 - 0.1), (x, a.y1 - 0.1)])
        parts.append(name_part("wheel", polygons(teeth, MUTED)))
        cabin = Area(middle - half, y - high, middle + half, y - 0.12)
        parts.append(name_part("cabin", card(cabin, YELLOW, YELLOW, 0.75, 3, 0.08)))
        reach = 0.1 + (0.62 - 0.12 - 0.1) * pushed
        for s in (-1, 1):
            edge = middle + s * half
            parts.append(name_part("catch", polygon([(edge - s * 0.3, y), (edge + s * reach, y), (edge + s * (reach - 0.12), y - 0.2), (edge - s * 0.3, y - 0.2)], RED, 1, 2)))
        if t <= broke + 1e-9:
            parts.append(line([(middle, y - 0.12), (middle, a.y1)], INK, 5))
        else:                               # both ends of the broken rope
            parts += [line([(middle, a.y1), (middle, a.y1 - 0.5), (middle + 0.12, a.y1 - 0.62), (middle - 0.08, a.y1 - 0.75)], INK, 5), line([(middle, y - 0.12), (middle - 0.05, y + 0.18), (middle + 0.2, y + 0.3)], INK, 5)]
        if still:
            parts.append(touching("catch", "wheel"))
        rope = (middle, a.y1 - 0.4)
        names = [(p.wheel_name, INK, (middle - out[1] + 0.05, a.y0 + 0.62 * a.h)), (p.catch_name, RED, (middle - half - 0.05, y - 0.1)), (p.load_name, YELLOW, (cabin.x0 + 0.1, cabin.cy - 0.2)), (p.drive_name, INK, rope)]
        return parts, names, still, not p.catch and y <= floor + 1e-6 and t > broke

    def _draw(self, p, t):
        parts, names, still, down = {"ratchet": self._ratchet, "escapement": self._escapement, "rail": self._rail, "reel": self._reel}[p.kind](p, t)
        load = [one for one in names if one[1] == YELLOW] if self.side else []
        if p.kind == "reel":        # both stand under the belt, to the right of the wheel, and go out with it
            strip = Area(self.c[0] + 1.1 * self.r, self.c[1] - 0.75 - sized(0.36) * 2.6, self.place.x1, self.c[1] - 0.75)
            parts, names = [*parts, *along(names[2:], strip, 0.36)], names[:2]
        said = beside([one for one in names if one not in load], self.names, "left", 0.36) + beside(load, self.side, "right", 0.36) if self.side else beside(names, self.names, "left", 0.36)
        parts = [*parts, *said]
        if t >= self.end - 1e-6 and (still or down):
            parts.append(label(p.held_name if still else p.free_name if p.kind == "reel" else p.falls_name, 0.4, GREEN if still or p.kind == "reel" else RED, at=self.foot.center, width=self.foot.w, weight="SemiBold"))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.end)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(self.end, {"ratchet": 1.0, "escapement": 1.6, "rail": 1.0, "reel": 1.0}[p.kind] * min(self.end, 4.5), linear))
