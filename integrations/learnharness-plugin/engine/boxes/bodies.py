"""Boxes about bodies: one scaled up, one cut open, one afloat, and air that rises through layers."""

import math

import numpy as np

from box import *
from boxes.common import SKETCH, colors_of, ease, said_a_sketch, same_scale
from boxes.placing import along, beside

def _power(unit, n):
    """cm, cm², cm³."""
    unit = clean(unit)
    return unit + {1: "", 2: "²", 3: "³"}[n] if unit else ""


class ScaledSolid(Box):
    sides = {"small_name": BLUE, "big_name": ORANGE, None: (YELLOW, PINK, GREEN)}
    manifest = {
        "id": "scaled_solid",
        "title": {"en": "A body scaled up", "pl": "Ciało powiększone"},
        "says": {"en": "Make a body so many times longer: its surface grows with the square, its inside with the cube.",
                 "pl": "Gdy ciało jest kilka razy dłuższe, jego powierzchnia rośnie z kwadratem, a wnętrze z sześcianem."},
        "always": {"en": "two cubes to scale, true of any shape",
                   "pl": "dwa sześciany narysowane w skali; to samo zachodzi dla każdego kształtu powiększonego równo we wszystkie strony"},
        "regime": "surface x times², inside x times³; not for flat things",
        "good_for": ["surface to volume", "why cells are small", "small animals freeze", "elephant legs", "ant strength", "crushed ice melts faster", "cooling of a big pot", "baby loses heat", "powder", "square-cube law",
                     "powierzchnia i objętość", "dlaczego komórki są małe", "małe zwierzęta marzną", "słoń i mrówka", "kruszony lód", "stygnięcie zupy", "niemowlę marznie", "sześcian"],
        "shape": ["scaling", "surface against inside", "square and cube"],
        "params": {
            "title": TITLE,
            "small": number(0.01, 1000, 1, "{small_name}: {edge_name}", "{small_name}: {edge_name}", 0.1, wide=True),
            "times": integer(1, 8, 3, "How many times longer", "Ile razy dłuższe"), "cut": switch(False, "Big one cut up", "Duże pocięte na małe"),
            "unit": words("cm", "Unit", "Jednostka długości", max=4),
            "small_name": words("small", "The small one", "Małe", max=16), "big_name": words("big", "The big one", "Duże", max=16),
            "edge_name": words("edge", "Word for the edge", "Słowo: krawędź", max=14), "surface_name": words("surface", "Word for the surface", "Słowo: powierzchnia", max=16),
            "inside_name": words("volume", "Word for the inside", "Słowo: objętość", max=16), "each_name": words("surface per bit", "Surface for each bit inside", "Powierzchnia na cząstkę wnętrza", max=16),
        },
        "facts": {
            "surface_small": fact("surface of the small one", "powierzchnia małego"), "surface_big": fact("surface of the big one, all pieces", "powierzchnia dużego, ze wszystkimi kawałkami"),
            "surface_times": fact("times the surface", "ile razy większa powierzchnia"), "inside_times": fact("times the inside", "ile razy większe wnętrze"),
            "each_times": fact("surface per bit of the inside, times that of the small one", "powierzchnia na cząstkę wnętrza, ile razy tyle co w małym"),
        },
        "main": ["times", "cut"], "ghost": [],
        "example": {"small": 2, "times": 4, "small_name": "mouse", "big_name": "rabbit", "edge_name": "length", "surface_name": "skin", "inside_name": "warm inside", "each_name": "skin per bit"},
    }

    def sentence(self, p):
        said = super().sentence(p)
        if p.cut:
            return {"en": said["en"][:-1] + "; cut up into small ones it has as much surface as they have.", "pl": said["pl"][:-1] + "; pocięte na małe ma tyle powierzchni co one razem."}
        return said

    @staticmethod
    def _times(p):
        """(edge, surface, inside, surface per inside), each as a multiple of the small one."""
        surface = p.times ** 3 if p.cut else p.times ** 2
        return p.times, surface, p.times ** 3, surface / p.times ** 3

    def facts(self, p):
        _, surface, inside, each = self._times(p)
        one = 6 * p.small ** 2
        return {"surface_small": round(one, 6), "surface_big": round(one * surface, 6), "surface_times": surface, "inside_times": inside, "each_times": round(each, 4)}

    def _setup(self, p):
        area = body(p)
        self.left, self.right = area.split(0.6 if not narrow() else 0.58, 0.4 if not narrow() else 0.2)
        strip = sized(0.34) * 1.45
        self.names, self.room = self.left.cut("bottom", strip * (2 if narrow() else 2), 0.1)
        a, k = self.room, p.times
        aside = max(0.24 * a.w, 0)
        most = max(q.times for q in same_scale(self, p))
        self.unit = min((a.w - aside - 0.3) / (1.36 * most), (a.h - 0.1) / (1.27 * most), (aside + 0.2) / 1.36, 1.9)
        self.x_small = a.x0 + max(aside - 1.36 * self.unit, 0) / 2
        self.x_big = a.x0 + aside + 0.3 + max(a.w - aside - 0.3 - 1.36 * k * self.unit, 0) / 2
        self.aside = aside
        self.base = [title(p.title)]

    def _cube(self, x, y, edge, cells, color, gap=0.0):
        """Seen a little from the right and from above; squares of the size of the small one on it, with gaps when it is cut."""
        back = np.array([0.36, 0.27])
        faces = []
        for (o, u, v), shade in ((((0, 0), (1, 0), (0, 1)), 0.62), (((1, 0), tuple(back), (0, 1)), 0.38), (((0, 1), (1, 0), tuple(back)), 0.85)):
            o, u, v = (np.array(q, dtype=float) for q in (o, u, v))
            n, g = max(int(cells), 1), gap
            tiles = []
            for i in range(n):
                for j in range(n):
                    a, b, c, d = (i + g) / n, (i + 1 - g) / n, (j + g) / n, (j + 1 - g) / n
                    tiles.append([(x + edge * q[0], y + edge * q[1]) for q in (o + u * a + v * c, o + u * b + v * c, o + u * b + v * d, o + u * a + v * d)])
            whole = [(x + edge * q[0], y + edge * q[1]) for q in (o, o + u, o + u + v, o + v)]
            tone = mix(BG, color, shade)
            if gap:
                faces.append(polygons(tiles, tone))
            else:
                faces.append(polygon(whole, tone, 1))
                lines = [[whole[0] + (np.array(whole[1]) - whole[0]) * f, whole[3] + (np.array(whole[2]) - whole[3]) * f] for f in np.arange(1, n) / n]
                lines += [[whole[0] + (np.array(whole[3]) - whole[0]) * f, whole[1] + (np.array(whole[2]) - whole[1]) * f] for f in np.arange(1, n) / n]
                if lines:
                    faces.append(segments([np.array(q) for q in lines], BG, 2))
                faces.append(line([*whole, whole[0]], color, 3))
        return faces

    def _draw(self, p, size, apart):
        """size: how many times longer the big one is by now; apart 0 to 1: the pieces have moved away from each other."""
        a, u = self.room, self.unit
        k = size
        parts = self._cube(self.x_small, a.y0, u, 1, BLUE)
        whole = abs(k - round(k)) < 1e-6
        if p.cut and whole and round(k) > 1 and apart > 0:
            parts += self._cube(self.x_big, a.y0, u * k, round(k), ORANGE, 0.09 * apart)
        else:
            parts += self._cube(self.x_big, a.y0, u * k, round(k) if whole else 1, ORANGE)
        small, big = Area(a.x0, self.names.y0, a.x0 + max(self.aside + 0.15, self.left.w * 0.38), self.names.y1), Area(0, self.names.y0, self.left.x1, self.names.y1)
        big.x0 = small.x1 + 0.2
        for place, name, edge, color in ((small, p.small_name, p.small, BLUE), (big, p.big_name, p.small * k, ORANGE)):
            rows = place.rows(2)
            parts.append(label(name, 0.36, color, at=(place.x0, rows[0].cy) if place is small else (place.cx, rows[0].cy), width=place.w, align="left" if place is small else "center", weight="SemiBold"))
            if place is big and abs(k - p.times) > 1e-6:
                continue        # still growing: that is not its size
            parts.append(label(f"{fmt(edge, 3)} {p.unit}".strip(), 0.36, INK, at=(place.x0, rows[1].cy) if place is small else (place.cx, rows[1].cy), width=place.w, align="left" if place is small else "center"))
        done = abs(k - p.times) < 1e-6 and (not p.cut or apart >= 1)
        rows = self.right.rows(4, 0.1)

        def amounts(one, other, n, width):
            """From how much to how much; where both do not stand in a line, only what it is now."""
            unit = _power(p.unit, n)
            texts = [f"{fmt(one, 3)} → {fmt(other, 3)} {unit}", f"→ {fmt(other, 3)} {unit}", f"→ {fmt(other, 3)}"] if done else [f"{fmt(one, 3)} {unit}", fmt(one, 3)]
            return next((t for t in texts if text_width(t.strip(), 0.32) < width - 0.05), texts[-1]).strip()

        _, surface, inside, each = self._times(p)
        shown = [(p.edge_name, 1, p.small, p.small * p.times, p.times, INK), (p.surface_name, 2, 6 * p.small ** 2, 6 * p.small ** 2 * surface, surface, YELLOW),
                 (p.inside_name, 3, p.small ** 3, p.small ** 3 * inside, inside, PINK), (p.each_name, 0, None, None, each, GREEN)]
        for r, (name, n, one, other, times, color) in zip(rows, shown):
            much = 1.75 if narrow() else 1.9
            text = f"×{fmt(times)}" if times >= 1 or not times else f"1/{fmt(1 / times)}"
            if done:
                parts.append(label(text, 0.52, color, at=(r.x1, r.cy), width=much, align="right", weight="SemiBold"))
            room = r.w - much - 0.15
            values = amounts(one, other, n, room * 0.5 if narrow() else room) if n else ""
            if narrow():
                left = room * (0.5 if values else 1)
                parts.append(label(name, 0.34, color, at=(r.x0, r.cy), width=left - 0.1, align="left", weight="SemiBold"))
                if values:
                    parts.append(label(values, 0.32, MUTED, at=(r.x0 + left, r.cy), width=room - left, align="left"))
            else:
                parts.append(label(name, 0.36, color, at=(r.x0, r.cy + (0.27 if values else 0)), width=room, align="left", weight="SemiBold"))
                if values:
                    parts.append(label(values, 0.32, MUTED, at=(r.x0, r.cy - 0.27), width=room, align="left"))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.times, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, 1 + (p.times - 1) * min(t, 1), max(t - 1, 0)), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        scene.play(live.to(1, 2.8))
        scene.play(live.to(2, 1.0 if p.cut else 0.2, linear))


class CutOpen(Box):
    manifest = {
        "id": "cut_open",
        "title": {"en": "Cut open: what lies inside", "pl": "Przekrój: co jest w środku"},
        "says": {"en": "A body cut through: its layers from the outside in, each as thick as it is.",
                 "pl": "Przecięte ciało: warstwy od zewnątrz do środka, każda tak gruba, jak jest."},
        "always": {"en": "it truly has these layers, no gaps, equally thick all round, to scale",
                   "pl": "rzecz naprawdę składa się z takich warstw; leżą jedna pod drugą bez przerw, każda wszędzie jednakowo gruba"},
        "regime": "ball=false: flat, from the top; not for a body alike inside, nor parts side by side",
        "good_for": ["inside of the Earth", "layers of the skin", "tree trunk", "tooth", "onion", "cable", "soil", "roof", "wall insulation", "ocean depth", "atmosphere", "planet", "artery", "egg", "how deep",
                     "wnętrze Ziemi", "warstwy skóry", "pień drzewa", "ząb", "cebula", "kabel", "gleba", "dach", "ocieplenie ściany", "głębokość oceanu", "atmosfera", "tętnica", "jajko", "przekrój", "co jest w środku"],
        "shape": ["cross-section", "layers inside", "depth"],
        "params": {
            "title": TITLE,
            "ball": switch(True, "Round", "Okrągłe, przecięte przez środek"),
            "layers": items(["crust", "mantle", "outer core", "inner core"], "Layers from the outside in", "Warstwy od zewnątrz", 1, 7, max=18),
            "thick": items([35, 2855, 2260, 1220], "How thick", "Jak gruba jest każda", 1, 7, item="number"),
            "unit": words("km", "Unit", "Jednostka", max=6),
            "reaches": number(0, 100000, 0, "{reach_name}: how deep", "{reach_name}: jak głęboko (0 = nic)", 0.1, wide=True),
            "reach_name": words("reaches here", "What goes in", "Co wchodzi do środka", max=20),
            "highlight": integer(0, 7, 0, "Layer stressed (0 = none)", "Wyróżniona warstwa (0 = żadna)"),
            **SKETCH,
        },
        "facts": {
            "total": fact("from the outside to the end", "od zewnątrz do końca"), "thickest": fact("the thickest layer", "najgrubsza warstwa"),
            "ends_in": fact("the layer in which it ends", "warstwa, w której się kończy"), "goes_through": fact("layers it goes right through", "ile warstw przebija na wylot"),
            "depth_share": fact("part of the whole way it goes", "jaką część całej drogi przebywa", unit="%"),
        },
        "main": ["reaches", "highlight"], "ghost": [],
        "example": {"ball": False, "layers": ["outer skin", "skin with nerves", "fat", "muscle"], "thick": [0.1, 2, 10, 15], "unit": "mm", "reaches": 25, "reach_name": "vaccine needle", "highlight": 0},
    }

    def sentence(self, p):
        said = super().sentence(p)
        if p.reaches > 0 and p.reach_name:
            return {"en": said["en"][:-1] + ", and how deep something reaches.", "pl": said["pl"][:-1] + ", i jak głęboko coś sięga."}
        return said

    @staticmethod
    def _sizes(p):
        n = min(len(p.layers), len(p.thick))
        return [max(float(v), 0.0) for v in p.thick[:n]]

    def facts(self, p):
        sizes = self._sizes(p)
        total = sum(sizes)
        # The whole way: into a ball and out on the other side, or down through flat layers.
        names, way = list(p.layers[:len(sizes)]), list(sizes)
        if p.ball:
            names, way = names + names[-2::-1], way[:-1] + [2 * way[-1]] + way[-2::-1]
        edges = np.cumsum(way)
        deep = min(p.reaches, edges[-1])
        k = int(np.searchsorted(edges, deep - 1e-9)) if 0 < p.reaches <= edges[-1] else None
        return {"total": round(total, 4), "thickest": p.layers[int(np.argmax(sizes))] if total else None, "ends_in": None if k is None else names[k],
                "goes_through": int((edges < deep - 1e-9).sum()) if k is not None or not deep else len(way), "depth_share": round(100 * deep / total, 1) if total else 0}

    def remarks(self, p):
        total = sum(self._sizes(p))
        return [f"reaches is {p.reaches:g}, but all layers together are only {total:g} thick"] if p.reaches > total * 1.0001 else []

    COLORS = (ORANGE, YELLOW, PINK, RED, PURPLE, TEAL, GREEN)

    def _setup(self, p):
        said, area = said_a_sketch(p, body(p).inset(0, 0.05))
        self.tints = colors_of(self, p, "layers", palette=[*self.COLORS, BLUE])
        self.sizes = sizes = self._sizes(p)
        total = sum(sizes) or 1.0
        self.edges = np.concatenate([[0], np.cumsum(sizes)]) / total
        self.total = total
        column = 3.3 if narrow() else 4.6
        reach, area = area.cut("left", (2.2 if narrow() else 3.0) if p.reaches else 0.4, 0.2)
        names, area = area.cut("right", column if narrow() else column - 0.4, 0.45)
        self.reach, self.names, self.area = reach, names, area
        self.base = [title(p.title), *said]
        share = total / one_axis(p.unit, 0, total)[1]        # in a comparison a thinner body is drawn thinner
        self.area = area if p.ball else Area(area.x0, area.y1 - area.h * share, area.x1, area.y1)
        if p.ball:
            self.r = min(area.h / 2, area.w * (0.98 if not narrow() else 1.0)) * share
            self.o = (area.x0 + max((area.w - self.r) * 0.35, 0), area.cy)
        self.bright = [not p.highlight or p.highlight > len(sizes) or p.highlight == k + 1 for k in range(len(sizes))]

    def _slab(self, p, k, shown):
        """One layer, from its outer edge as far in as `shown` lets it."""
        a, b = self.edges[k], min(self.edges[k + 1], shown)
        if b <= a:
            return []
        color = self.tints[k]
        own = isinstance(color, type(real("")))        # the color of its name stays itself, on a light page too
        tone = (color if self.bright[k] else faded(color)) if own else mix(BG, color, 0.72 if self.bright[k] else 0.3)
        gone = color is EMPTY
        if not p.ball:
            f = self.area
            y0, y1 = f.y1 - f.h * a, f.y1 - f.h * b
            if gone:
                return [part_fill([(f.x0, y0), (f.x1, y0), (f.x1, y1), (f.x0, y1)], color)]
            return [polygon([(f.x0, y0), (f.x1, y0), (f.x1, y1), (f.x0, y1)], tone, 1), line([(f.x0, y0), (f.x1, y0)], readable(color), 3)]
        r0, r1 = self.r * (1 - a), self.r * (1 - b)
        turn = np.linspace(-np.pi / 2, np.pi / 2, 61)
        ways = np.stack([np.cos(turn), np.sin(turn)], 1)
        if gone:
            rim = np.array(self.o) + ways * r0
            return [segments([rim[i:i + 2] for i in range(0, 60, 3)], color, 2.5)]
        return [band(np.array(self.o) + ways * r0, np.array(self.o) + ways * r1, tone, 1), line(np.array(self.o) + ways * r0, readable(color), 3)]

    def _middle(self, p, k):
        """A place in the layer for the line of its name."""
        a, b = self.edges[k], self.edges[k + 1]
        if not p.ball:
            return self.area.x1 - 0.18, self.area.y1 - self.area.h * (a + b) / 2
        r = self.r * (1 - (a + b) / 2)
        # On one line from the middle: an outer layer is touched higher up than an inner one, and no line of a name crosses another.
        angle = math.radians(48)
        return self.o[0] + r * math.cos(angle), self.o[1] + r * math.sin(angle)

    def _draw(self, p, shown, deep):
        """shown: how much of the way in is laid open; deep: how far the thing has gone in, both as shares of the whole."""
        parts = [m for k in range(len(self.sizes)) for m in self._slab(p, k, shown)]
        names = []
        for k, size in enumerate(self.sizes):
            if shown >= self.edges[k + 1] - 1e-9 and size > 0:
                color = self.tints[k] if not isinstance(self.tints[k], type(real(""))) else INK
                names.append((p.layers[k] if p.sketch else f"{p.layers[k]}: {amount(size, p.unit)}", color if self.bright[k] else MUTED, self._middle(p, k)))
        parts += beside(names, self.names, "right", 0.34, 0.1)
        goal = self._goal(p)
        if deep > 0:
            if p.ball:          # drilled in from above, along the flat side of the cut
                x, top, low = self.o[0] + 0.13, self.o[1] + self.r, self.o[1] + self.r * (1 - deep)
            else:
                x, top, low = self.area.x0 + 0.25 * self.area.w, self.area.y1, self.area.y1 - self.area.h * deep
            parts += [line([(x, min(top + 0.25, 3.9)), (x, low)], BG, 13), line([(x, min(top + 0.25, 3.9)), (x, low)], INK, 7)]
            # Further than the whole body: an arrow that leaves it, no point that lies in it.
            out = p.reaches > self.total * (2 if p.ball else 1) * 1.0001 and deep >= goal - 1e-9
            parts.append(polygon([(x - 0.17, low + 0.02), (x + 0.17, low + 0.02), (x, low - 0.2)], INK, 1) if out else dot((x, low), 0.12, INK))
            if deep >= goal - 1e-9:
                parts += beside([(p.reach_name if p.sketch else f"{p.reach_name}: {amount(p.reaches, p.unit)}" if clean(p.reach_name) else amount(p.reaches, p.unit), INK, (x, low))], self.reach, "left", 0.36)
        return parts

    def _goal(self, p):
        return min(p.reaches / self.total, 2 if p.ball else 1)

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1, self._goal(p))]

    def animate(self, scene, p):
        self._setup(p)
        goal = self._goal(p)
        live = Live(lambda t: self._draw(p, min(0.02 + t, 1), goal * max(t - 1, 0)), 0)
        scene.add(*self.base, live)
        scene.wait(0.2)
        scene.play(live.to(1, 2.6))
        scene.play(live.to(2, 1.6 if goal else 0.3))


class FloatingBody(Box):
    sides = {"body_name": ORANGE, "liquid_name": BLUE, None: (RED, GREEN)}
    manifest = {
        "id": "floating_body",
        "title": {"en": "How deep it floats", "pl": "Jak głęboko pływa"},
        "says": {"en": "A body sinks in until it has pushed aside its own weight of liquid; if that never happens, it goes to the bottom.",
                 "pl": "Ciało zanurza się, aż wyparta przez nie ciecz waży tyle co ono; jeśli to się nie stanie, idzie na dno."},
        "always": {"en": "still liquid; a watertight block",
                   "pl": "spokojna ciecz z otwartą powierzchnią; prosty klocek, pełny albo pusty w środku, szczelny"},
        "regime": "floats when density x (1 - hollow/100) < liquid; sea 1.03, ice 0.92, steel 7.8; not for balloons",
        "good_for": ["why ships float", "iceberg", "egg in salt water", "Archimedes", "buoyancy", "submarine", "swimming in the Dead Sea", "wood on water", "oil on water", "density",
                     "dlaczego statek pływa", "góra lodowa", "jajko w słonej wodzie", "Archimedes", "wyporność", "okręt podwodny", "Morze Martwe", "drewno na wodzie", "olej na wodzie", "gęstość"],
        "shape": ["floating", "two forces in balance", "density"],
        "params": {
            "title": TITLE,
            "density": number(0.02, 20, 0.92, "{body_name}: density (water = 1)", "{body_name}: gęstość (woda = 1)", 0.01),
            "hollow": number(0, 99, 0, "Empty inside, %", "Puste w środku, %", 1), "liquid": number(0.5, 14, 1.03, "{liquid_name}: density (water = 1)", "{liquid_name}: gęstość (woda = 1)", 0.01),
            "body_name": words("body", "What floats", "Co pływa", max=20), "liquid_name": words("liquid", "The liquid", "Ciecz", max=20),
            "down_name": words("weight", "The pull down", "Siła w dół", max=16), "up_name": words("push up", "The push up", "Siła w górę", max=16),
        },
        "facts": {
            "floats": fact("it floats", "pływa"), "under": fact("part of it below the surface", "jaka część jest pod powierzchnią", unit="%"),
            "whole_density": fact("density with the empty space counted in", "gęstość razem z pustym miejscem"),
            "push_share": fact("push up as a part of the weight", "siła w górę jako część ciężaru", unit="%"),
        },
        "main": ["hollow", "density", "liquid"], "ghost": [],
        "example": {"density": 7.8, "hollow": 92, "liquid": 1.03, "body_name": "steel ship", "liquid_name": "sea water"},
    }

    @staticmethod
    def _state(p):
        whole = p.density * (1 - p.hollow / 100)
        return whole, whole / p.liquid

    def facts(self, p):
        whole, share = self._state(p)
        return {"floats": share <= 1, "under": round(100 * min(share, 1), 1), "whole_density": round(whole, 3), "push_share": round(100 * min(1 / share, 1), 1)}

    def _setup(self, p):
        area = body(p)
        side = 2.6 if not narrow() else 2.05
        self.left, area = area.cut("left", side, 0.3)
        self.right, area = area.cut("right", side, 0.3)
        self.area = area
        self.share = self._state(p)[1]
        self.size = min(area.h * 0.385, area.w * 0.6)
        self.surface = area.y0 + area.h * 0.6
        self.base = [title(p.title)]

    def _draw(self, p, under):
        """under: how much of the body is below the surface; above 1 it is on its way down."""
        a, s, y = self.area, self.size, self.surface
        low = y - under * s
        x0, x1 = a.cx - s / 2, a.cx + s / 2
        # The level rises by what is pushed aside, a little: the vessel is wide.
        parts = [polygon([(a.x0, a.y0), (a.x1, a.y0), (a.x1, y), (a.x0, y)], BLUE, 0.28), line([(a.x0, y + 0.8), (a.x0, a.y0), (a.x1, a.y0), (a.x1, y + 0.8)], MUTED, 6)]
        whole = Area(x0, low, x1, low + s)
        solid = mix(BG, ORANGE, 0.75)
        parts.append(card(whole, ORANGE, solid, 1, 4, 0.06))
        parts.append(line([(a.x0, y), (x0, y)], BLUE, 5))
        parts.append(line([(x1, y), (a.x1, y)], BLUE, 5))
        if low + s < y:
            parts.append(line([(x0, y), (x1, y)], BLUE, 5))
        if 0 < under:
            parts.append(polygon([(x0, low), (x1, low), (x1, min(y, low + s)), (x0, min(y, low + s))], BLUE, 0.3))
        if p.hollow > 0:        # dry inside; the wall is as thick as the part that is not empty asks for
            wall = s * (1 - math.sqrt(p.hollow / 100)) / 2
            parts.append(card(whole.inset(wall), ORANGE, BG, 1, 2, 0.04))
        # Two forces, as long as they are: the larger one has the whole length.
        weight, push = self.share, min(under, 1.0)
        most, long = max(weight, push, 1e-9), s * 0.42
        c = whole.cy
        down, up = long * weight / most, long * push / most
        parts.append(arrow((a.cx - 0.3, c), (a.cx - 0.3, c - max(down, 0.02)), RED, 9, tip=0.28))
        if push > 0.01:
            parts.append(arrow((a.cx + 0.3, c), (a.cx + 0.3, c + up), GREEN, 9, tip=0.28))
        # The percent is that of the side with this mark: what is under the surface.
        side, top = x1 + 0.14, min(y, low + s)
        if top - low > 0.05:
            parts += [line([(side, low), (side, top)], BLUE, 5), segments([[(side - 0.07, v), (side + 0.07, v)] for v in (low, top)], BLUE, 4)]
        percent = f"{fmt(round(100 * min(under, 1)))}%"
        parts += beside([(f"{p.body_name}: {fmt(self._state(p)[0], 3)}" if clean(p.body_name) else fmt(self._state(p)[0], 3), ORANGE, (x0 + 0.02, low + s * 0.86)), (p.down_name, RED, (a.cx - 0.3, c - down * 0.5))], self.left, "left")
        parts += beside([(p.up_name, GREEN, (a.cx + (0.3 if up > 0.3 else 0.45), c + up * 0.5)), (percent, BLUE, (side, (low + top) / 2)),
                         (f"{p.liquid_name}: {fmt(p.liquid, 4)}" if clean(p.liquid_name) else fmt(p.liquid, 4), BLUE, (a.x1 - 0.25, a.y0 + 0.35))], self.right)
        return parts

    def _end(self):
        """Afloat at its share, else on the bottom."""
        return self.share if self.share <= 1 else (self.surface - self.area.y0 - 0.05) / self.size

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self._end())]

    def animate(self, scene, p):
        self._setup(p)
        end = self._end()
        if self.share <= 1:         # it bobs and comes to rest; never deeper than there is water, never out of the picture
            reach = min(end + 0.35, 1.0) if end < 1 else 1.0
            way = lambda t: end + (reach - end) * math.sin(3 * math.pi * t) * (1 - t) ** 2 if t > 0 else 0.0        # noqa: E731
            draw = lambda t: self._draw(p, min(max(ease(min(t * 5, 1)) * way(max(t, 1e-9)), 0), (self.surface - self.area.y0 - 0.05) / self.size))      # noqa: E731
        else:
            draw = lambda t: self._draw(p, end * t)         # noqa: E731
        live = Live(draw, 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(1, 3.4, linear if self.share <= 1 else smooth))


class RisingParcel(Box):
    manifest = {
        "id": "rising_parcel",
        "title": {"en": "Air rises, spreads and cools", "pl": "Powietrze wznosi się, rozpręża i stygnie"},
        "says": {"en": "Rising air spreads out and cools by that alone; where it is cold enough, cloud forms.",
                 "pl": "Wyżej ciśnienie jest mniejsze, więc wznoszące się powietrze rozpręża się i samo od tego stygnie; gdzie jest dość zimne, powstaje chmura."},
        "always": {"en": "takes no heat from around",
                   "pl": "jedna porcja powietrza idzie w górę i nie bierze ciepła z otoczenia; do chmury stygnie o prawie 10 stopni na kilometr, potem wolniej"},
        "regime": "9.8 degrees per km, less in cloud; STOPS where it is no longer warmer unless pushed; not for what is heated",
        "good_for": ["why it is colder in the mountains", "clouds", "thunderstorm", "rain on one side of the mountains", "foehn", "hot air", "inversion", "smog", "weather", "adiabatic",
                     "dlaczego w górach jest zimniej", "chmury", "burza", "deszcz po jednej stronie gór", "halny", "inwersja", "smog", "pogoda", "powietrze się rozpręża"],
        "shape": ["rising through layers", "expanding and cooling", "warmer than the surroundings"],
        "params": {
            "title": TITLE,
            "ground": number(-30, 45, 20, "At the ground, °C", "Przy ziemi, stopnie C", 1), "warmer": number(0, 10, 2, "{parcel_name}: warmer by", "{parcel_name}: o ile cieplejsze na starcie", 0.5),
            "dew": number(-40, 40, 15, "Dew point, °C", "Punkt rosy przy ziemi, stopnie C", 1),
            "around_drop": number(-8, 12, 8, "{around_name}: colder per km", "{around_name}: o ile zimniej na każdy km", 0.5),
            "height": number(0.5, 10, 3, "At most this high, km", "Najwyżej dotąd, km", 0.1),
            "pushed": switch(False, "Lifted on by wind or a slope", "Dalej wypycha je wiatr albo zbocze"),
            "parcel_name": words("rising air", "What rises", "Co się wznosi", max=20), "around_name": words("air around", "What is around it", "Co jest dookoła", max=20),
            "cloud_name": words("cloud from here", "Where cloud begins", "Gdzie zaczyna się chmura", max=20),
            "larger_name": words("larger", "Word for its size", "Słowo: większe", max=10),
            "push_name": words("no longer warmer", "Where it is no longer warmer", "Gdzie przestaje być cieplejsza", max=20),
        },
        "facts": {
            "colder_by": fact("so much colder it is there than at the start", "o ile jest tam zimniejsza niż na starcie", unit="degrees"), "temperature": fact("its temperature there", "jej temperatura na tej wysokości", unit="degrees"),
            "around": fact("temperature around it there", "temperatura otoczenia na tej wysokości", unit="degrees"), "times_larger": fact("times its room at the start", "ile razy większa niż na starcie"),
            "cloud_from": fact("height at which cloud begins", "wysokość, od której jest chmura", unit="km"), "goes_on_by_itself": fact("it is still warmer than the air around", "nadal jest cieplejsza niż otoczenie"),
            "stops_at": fact("height at which it is no longer warmer", "wysokość, na której przestaje być cieplejsza", unit="km"),
            "reached": fact("height at which it ends", "wysokość, na której kończy", unit="km"),
        },
        "main": ["height", "dew", "around_drop"], "ghost": [],
        "example": {"ground": 24, "warmer": 2, "dew": 14, "around_drop": 7, "height": 4, "pushed": True, "parcel_name": "air over the slope", "around_name": "air beside it", "cloud_name": "cloud begins", "push_name": "the wind must push"},
    }

    def _climb(self, p):
        """Every 50 m up to 14 km: (height in km, temperature of the parcel, of the air around, pressure as a share of that on the
        ground, whether there is cloud). Dry air cools by g/cp; in cloud the water that forms gives its heat back."""
        g, cp, gas, heat, steps = 9.81, 1004.0, 287.0, 2.5e6, 280
        dz = 14000 / steps
        z = np.arange(steps + 1) * dz
        around = p.ground - p.around_drop * z / 1000
        start = p.ground + p.warmer
        air, pressure, cloud = np.empty(steps + 1), np.empty(steps + 1), np.zeros(steps + 1, bool)
        air[0], pressure[0] = start, 1.0
        dew = min(p.dew, start)
        cloud[0] = dew >= start
        for k in range(steps):
            t = air[k] + 273.15
            if cloud[k]:
                wet = 6.112 * math.exp(17.67 * air[k] / (air[k] + 243.5)) if air[k] > -200 else 0.0
                r = 0.622 * wet / max(1013.25 * pressure[k] - wet, 1.0)
                fall = g * (1 + heat * r / (gas * t)) / (cp + heat ** 2 * r * 0.622 / (gas * t * t))
            else:
                fall = g / cp
            air[k + 1] = air[k] - fall * dz
            pressure[k + 1] = pressure[k] * math.exp(-g * dz / (gas * max((around[k] + around[k + 1]) / 2 + 273.15, 50.0)))
            cloud[k + 1] = cloud[k] or air[k + 1] <= dew - 0.0018 * z[k + 1]
        return z / 1000, air, around, pressure, cloud

    def _at(self, p, km):
        """(temperature, around, times larger) at a height."""
        z, air, around, pressure, _ = self.climb
        t, e, q = (float(np.interp(km, z, v)) for v in (air, around, pressure))
        return t, e, (t + 273.15) / (float(air[0]) + 273.15) / q

    def facts(self, p):
        self.climb = z, air, around, _, cloud = self._climb(p)
        end = self._goal(p)
        t, e, times = self._at(p, end)
        first = float(z[int(np.argmax(cloud))]) if cloud.any() else None
        stops = self._stops(p)
        return {"colder_by": round(float(air[0]) - t, 1), "temperature": round(t, 1), "around": round(e, 1), "times_larger": round(times, 2),
                "cloud_from": None if first is None or first > end else round(first, 2), "goes_on_by_itself": bool(t > e),
                "stops_at": None if stops is None else round(stops, 2), "reached": round(end, 2)}

    def _stops(self, p):
        """The height at which it is no longer warmer than the air around: without a push it goes no further."""
        z, air, around, _, _ = self.climb
        below = np.nonzero(air[1:] <= around[1:])[0]
        return None if not len(below) else float(z[1:][below[0]]) if p.warmer else 0.0

    def _goal(self, p):
        """Where it ends: at the height, or where it is no longer warmer. What starts no warmer than the air around only rises because something lifts it."""
        stops = self._stops(p)
        return p.height if stops is None or p.pushed or not p.warmer else min(stops, p.height)

    def sentence(self, p):
        self.climb = self._climb(p)
        if self._goal(p) < p.height:
            return {"en": "Rising air cools by spreading out, and stops where it is no warmer than the air around it.", "pl": "Wznoszące się powietrze stygnie, bo się rozpręża, i staje tam, gdzie nie jest już cieplejsze od otoczenia."}
        return self.manifest["says"]

    def _setup(self, p):
        highest = max(q.height for q in same_scale(self, p))      # one ruler for both halves of a comparison
        most = 1.0
        for q in reversed(same_scale(self, p)):
            self.climb = self._climb(q)
            most = max(most, self._at(q, self._goal(q))[2] ** (1 / 3))
        self.goal, self.highest = self._goal(p), highest
        area = body(p)
        head, area = area.cut("top", 1.0 if narrow() else sized(0.34) * 1.5, 0.08)
        ticks, area = area.cut("left", 1.5 if narrow() else 1.7, 0.1)
        right, sky = area.cut("right", 2.5 if narrow() else 3.6, 0.0)
        self.sky, self.ticks, self.right = sky, ticks, right
        self.whole = Area(sky.x0, sky.y0, right.x1, sky.y1)
        self.base = [title(p.title)]
        n = 24
        w = self.whole
        for k in range(n):          # thinner air, darker sky
            self.base.append(polygon([(w.x0, w.y0 + w.h * k / n), (w.x1, w.y0 + w.h * k / n), (w.x1, w.y0 + w.h * (k + 1) / n), (w.x0, w.y0 + w.h * (k + 1) / n)], BLUE, 0.34 - 0.24 * k / n))
        self.base.append(line([(w.x0, w.y0), (w.x1, w.y0)], GREEN, 7))
        self.small = 0.115 * sky.h
        self.r0 = min(0.54 if narrow() else 0.48, sky.h * 0.13 / most)
        self.r = lambda times: self.r0 * times ** (1 / 3)         # noqa: E731
        low, high = sky.y0 + self.r0 + 0.08, sky.y1 - self.r0 * most - 0.08
        self.y = lambda km: low + (high - low) * km / highest       # noqa: E731
        self.x = sky.x0 + sky.w * (0.55 if narrow() else 0.5)
        self.levels = [highest * k / 3 for k in range(4)]
        for km in self.levels:
            self.base += [line([(w.x0 - 0.1, self.y(km)), (w.x0 + 0.1, self.y(km))], MUTED, 3), label(f"{fmt(km, 2)} km", 0.32, MUTED, at=(ticks.x1 - 0.12, self.y(km)), width=ticks.w - 0.12, align="right")]
            self.base.append(label(self._degrees(self._at(p, km)[1]), 0.38, BLUE, at=(right.cx, self.y(km)), width=right.w - 0.2))
        z, *_, cloud = self.climb
        self.cloud = float(z[int(np.argmax(cloud))]) if cloud.any() else None
        self.stops = self._stops(p)
        a, b = Area(area.x0 - (ticks.w * 0.8), head.y0, right.x0 - 0.1, head.y1), Area(right.x0, head.y0, right.x1, head.y1)
        self.base += [label(p.parcel_name, 0.36, ORANGE, at=(self.x, a.cy), width=2 * min(self.x - a.x0, a.x1 - self.x), lines=2, weight="SemiBold"), label(p.around_name, 0.36, BLUE, at=b.center, width=b.w, lines=2, weight="SemiBold")]

    @staticmethod
    def _degrees(t):
        return f"{fmt(round(t) + 0.0)}°"

    def _draw(self, p, km):
        parts, s = [], self.sky
        if self.cloud is not None and km >= self.cloud:
            y = self.y(self.cloud)
            parts.append(dashed((self.whole.x0, y), (self.x + 1.3 * (1 if not narrow() else 0.7), y), INK, 3))
        path = [(self.x, self.y(0)), (self.x, self.y(km))]
        if km > 0:
            parts.append(line(path, ORANGE, 3, 0.6))
        shown = [v for v in self.levels if v < km - 1e-9 and self.y(km) - self.y(v) > 1.9 * self.r0] + [km]
        for v in shown:
            t, _, times = self._at(p, v)
            r, at = self.r(times), (self.x, self.y(v))
            wet = self.cloud is not None and v >= self.cloud
            now = v == km
            tone = mix(BLUE, RED, min(max((t + 25) / 60, 0), 1))
            parts += [dot(at, r, BG), dot(at, r, mix(BG, tone, 0.75 if now else 0.5)), ring(at, r, INK if now else MUTED, 4 if now else 2)]
            if wet:             # drops
                turn = np.linspace(0, 2 * np.pi, 9)[:-1] + 0.4
                parts.append(dots([(at[0] + 0.86 * r * math.cos(a), at[1] + 0.86 * r * math.sin(a)) for a in turn], 0.045, INK))
            parts.append(label(self._degrees(t), 0.34, INK, at=at, width=1.62 * r, weight="SemiBold"))
        times = self._at(p, km)[2]
        if times >= 1.05:       # how much room it takes by now, beside it
            r, y = self.r(times), self.y(km)
            x0, x1 = (self.x + r + 0.08, self.right.x0 + 0.35) if narrow() else (self.whole.x0 + 0.15, self.x - r - 0.15)
            word = label(f"{p.larger_name} ×{fmt(times, 2 if narrow() else 3)}".strip(), 0.34, ORANGE, at=(x0, y) if narrow() else (x1, y), width=x1 - x0, lines=2, align="left" if narrow() else "right", weight="SemiBold")
            if self.goal < p.height and self.goal == self.stops:        # the line at which it stops goes under it
                word.shift(np.array([0, (0.1 + word.get_height() / 2) * min(km / self.goal, 1), 0]))
            parts.append(word)
        if self.cloud is not None and km >= self.cloud and clean(p.cloud_name):
            # Beside the line, on the side where there is no bubble.
            x0, x1 = self.x + self.r(self._at(p, self.goal)[2]) + 0.12, self.right.x0 + (0.45 if narrow() else 0.8)
            if narrow():
                x0, x1 = self.whole.x0 + 0.08, self.x - self.r(self._at(p, self.goal)[2]) - 0.1
            word = label(p.cloud_name, 0.32, INK, width=x1 - x0, height=1.6, align="left", weight="SemiBold")
            h = word.get_height()
            y = self.y(self.cloud) + 0.1 + h / 2
            if y + h / 2 > self.whole.y1 - 0.05:
                y = self.y(self.cloud) - 0.1 - h / 2
            parts.append(word.shift(np.array([x0, y, 0])))
        if self.stops is not None and (self.stops < p.height) and km >= self.stops:
            # From here up the air around is as warm or warmer. On the other side than the cloud, under its line where there is room.
            r, y = self.r(self._at(p, self.goal)[2]), self.y(self.stops)
            x0, x1 = (self.x + r + 0.08, self.right.x0 + 0.35) if narrow() else (self.whole.x0 + 0.15, self.x - r - 0.12)
            parts.append(dashed((x0, y), (x1, y), YELLOW, 3))
            if clean(p.push_name):
                word = label(p.push_name, 0.32, YELLOW, width=x1 - x0, height=1.2, align="left", weight="SemiBold")
                h = word.get_height()
                y += -(0.1 + h / 2) if y - h - 0.1 > self.whole.y0 + 0.1 else 0.1 + h / 2
                parts.append(word.shift(np.array([x0, y, 0])))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.goal)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda km: self._draw(p, km), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        if self.goal > 0:
            scene.play(live.to(self.goal, min(max(4.5 * self.goal / self.highest, 1.2), 3.8), linear))
