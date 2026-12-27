"""Boxes about light and bodies in space: what is lit, what is seen, where a ray goes, where a thrown thing lands."""

import math

import numpy as np

from box import *
from boxes.common import CurveNames, ghost_curve, other_side, plate, same_scale, two_words

# Bright and dark sides belong to the things themselves: they are the same on a light page.
LIT, UNLIT, NIGHT, SHADE = real("#F7E8B0"), real("#39414F"), real("#07090D"), real("#6E2E22")


def _half(at, r, toward):
    """Half of a disc, on the side of the direction `toward` (radians)."""
    angle = np.linspace(toward - np.pi / 2, toward + np.pi / 2, 25)
    return [(at[0] + r * math.cos(a), at[1] + r * math.sin(a)) for a in angle]


def _covered(apart, a, b):
    """Which part of a disc of radius a lies under a disc of radius b."""
    if apart >= a + b:
        return 0.0
    if apart <= abs(b - a):
        return 1.0 if b >= a else (b / a) ** 2
    u = math.acos((apart ** 2 + a * a - b * b) / (2 * apart * a))
    v = math.acos((apart ** 2 + b * b - a * a) / (2 * apart * b))
    return (a * a * (u - math.sin(2 * u) / 2) + b * b * (v - math.sin(2 * v) / 2)) / (math.pi * a * a)


class LightAndView(Box):
    manifest = {
        "id": "light_and_view",
        "title": {"en": "What is lit and what is seen", "pl": "Co jest oświetlone, a co widać"},
        "says": {"en": "Light comes from one side and always lights one half; how much of that half is seen depends on where one looks from.",
                 "pl": "Światło pada z jednej strony i zawsze oświetla połowę; ile z niej widać, zależy od tego, skąd się patrzy."},
        "always": {"en": "a far source, a round body going round an observer; half of it is lit, sizes not to scale",
                   "pl": "odległe źródło i okrągłe ciało krążące wokół obserwatora; połowa ciała jest oświetlona, rozmiary nie w skali"},
        "regime": "place 0 = between source and observer (dark side seen), 90 half, 180 opposite (full); shadows meet only if passes_above < 1",
        "good_for": ["phases of the Moon", "eclipse", "crescent", "phases of Venus", "day and night", "shadow", "side light in photography", "lit side", "point of view",
                     "fazy Księżyca", "zaćmienie", "sierp", "nów i pełnia", "dzień i noc", "cień", "światło boczne", "oświetlenie portretu", "punkt widzenia"],
        "shape": ["light and shadow", "point of view", "bodies in space"],
        "params": {
            "title": TITLE,
            "place": number(0, 360, 60, "{body_name}: place on its way, degrees", "{body_name}: miejsce na drodze, stopnie", 1),
            "passes_above": number(0, 5, 2, "{body_name}: how far above the line it passes, in its widths",
                                   "{body_name}: jak wysoko mija prostą, w swoich szerokościach", 0.1),
            "source_name": words("Sun", "Name of the source of light", "Nazwa źródła światła", max=20),
            "body_name": words("Moon", "Name of the lit body", "Nazwa oświetlonego ciała", max=20),
            "observer_name": words("Earth", "Where one looks from", "Skąd się patrzy", max=20),
            "seen_name": words("seen from there", "Words over the view", "Słowa nad widokiem", max=32),
        },
        "facts": {
            "lit_part_seen": fact("part of the seen face that is lit (0 = dark, 100 = full)", "oświetlona część widocznej tarczy (0 = ciemna, 100 = pełna)", unit="%"),
            "lit_side": fact("side on which the seen face is lit", "po której stronie widoczna tarcza jest jasna"),
            "growing": fact("the lit part seen is growing", "widoczna jasna część rośnie"),
            "body_in_shadow": fact("part of the body in the shadow of the observer's place", "część ciała w cieniu miejsca obserwatora", unit="%"),
            "source_covered": fact("part of the source that the body hides from the observer", "część źródła, którą ciało zasłania obserwatorowi", unit="%"),
        },
        "main": ["place", "passes_above"], "ghost": [],
        "example": {"place": 60, "source_name": "Sun", "body_name": "Moon", "observer_name": "Earth", "seen_name": "the Moon in the evening sky"},
    }
    WAY, BODY_R, HOME_R = 2.3, 0.3, 0.5       # the way round and the sizes, as they are drawn: everything is computed from them

    def _geometry(self, p, place):
        """(direction from the observer to the body, what the observer sees lit, side of the light, hidden source, body in shadow).
        The light comes from the left, the picture is seen from above, and the body goes round against the clock."""
        a = math.radians(place)
        d = np.array([-math.cos(a), -math.sin(a)])
        lit = (1 + d[0]) / 2                          # half of the body faces the source; this much of the seen face does
        across, above = self.WAY * abs(d[1]), p.passes_above * 2 * self.BODY_R
        miss = math.hypot(across, above)
        hidden = _covered(miss, self.BODY_R, self.BODY_R) if d[0] < 0 else 0.0
        shadow = _covered(miss, self.BODY_R, self.HOME_R) if d[0] > 0 else 0.0
        return d, float(lit), float(-d[1]), hidden, shadow

    def facts(self, p):
        d, lit, side, hidden, shadow = self._geometry(p, p.place)
        return {"lit_part_seen": round(100 * lit, 1), "lit_side": None if abs(side) < 0.02 else "right" if side > 0 else "left",
                "growing": 0 < p.place % 360 < 180, "body_in_shadow": round(100 * shadow, 1), "source_covered": round(100 * hidden, 1)}

    def _setup(self, p):
        area = body(p)
        plan, view = area.split(0.6 if not narrow() else 0.52, 0.35 if not narrow() else 0.2)
        self.unit = u = min((plan.h / 2 - 0.35) / (self.WAY + 0.4), (plan.w / 2 - 0.9) / (self.WAY + 0.4))
        self.c = np.array([plan.x1 - (self.WAY + 0.75) * u, plan.cy])
        self.view = view
        rows = [plan.cy + k * 0.62 * u * 1.35 for k in (-2, -1, 0, 1, 2)]
        x0 = plan.x0 + 0.15
        reach = self.c[0] - (self.WAY + 0.55) * u
        rays = [arrow((x0 + 0.5, y), (max(reach, x0 + 1.2), y), YELLOW, 3.5, tip=0.18) for y in rows]
        glow = polygon([(plan.x0 - 0.2, plan.cy - 1.9 * u), *[(plan.x0 - 0.2 + 0.55 * math.cos(a), plan.cy + 1.9 * u * math.sin(a)) for a in np.linspace(-np.pi / 2, np.pi / 2, 21)]], real("#FFD35C"), 1, 2, YELLOW)
        name = label(p.source_name, 0.34, YELLOW, at=(x0, plan.y1 - 0.22), width=plan.w * 0.42, align="left", weight="SemiBold")
        home = self.c
        r = self.HOME_R * u
        tail = polygon([(home[0], home[1] + r), (plan.x1, home[1] + 0.8 * r), (plan.x1, home[1] - 0.8 * r), (home[0], home[1] - r)], NIGHT, 0.75)
        air = Area(plan.x0, plan.y0, plan.x1, plan.y1)
        self.base = [title(p.title), card(air, YELLOW, YELLOW, 0.09, 0, 0.1), glow, *rays, ring(home, self.WAY * u, FAINT, 2.5), tail,
                     dot(home, r, UNLIT), polygon(_half(home, r, np.pi), LIT, 1), ring(home, r, BLUE, 3), name]
        self.home_name = lambda up: label(p.observer_name, 0.34, BLUE, at=(home[0], home[1] + (r + (0.32 if text_width(p.observer_name, 0.3) < 3 else 0.55)) * (1 if up else -1)), width=2 * (area.x1 - home[0]) - 0.1 if narrow() else 2 * (self.WAY - 0.35) * u, lines=2)
        # The other panel: a dark sky with the body as large as it goes.
        strip = sized(0.34) * 1.3
        if narrow():        # the words beside the sky: under each other they would leave a small coin of it
            aside, sky = view.cut("left", view.w * 0.36, 0.2)
            head, foot = aside.rows(2)
        else:
            head, sky = view.cut("top", strip if text_width(p.seen_name, 0.34) < view.w else 2 * strip, 0.05)
            foot, sky = sky.cut("bottom", strip, 0.08)
        self.sky, self.foot = sky, foot
        self.big = min(sky.h, sky.w) / 2 - (0.2 if narrow() else 0.45)
        self.base += [card(sky, FAINT, NIGHT, 1, 2, 0.1), label(p.seen_name, 0.34, INK, at=head.center, width=head.w, lines=3 if narrow() else 2)]

    def _draw(self, p, place):
        d, lit, side, hidden, shadow = self._geometry(p, place)
        u, c = self.unit, self.c
        at, r = c + d * self.WAY * u, self.BODY_R * u
        parts = []
        # Its shadow runs away from the light. Where it passes above or below the line the shadow misses the observer.
        end = min(at[0] + 2.2 * u, self.view.x0 - 0.35 if not narrow() else BODY.x1)
        if d[0] < 0 and abs(d[1]) * self.WAY < self.HOME_R and p.passes_above < 1:
            end = c[0] - math.sqrt(max((self.HOME_R * u) ** 2 - (at[1] - c[1]) ** 2, 0))
        parts.append(polygon([(at[0], at[1] + r), (end, at[1] + 0.75 * r), (end, at[1] - 0.75 * r), (at[0], at[1] - r)], NIGHT, 0.75))
        parts += [dashed(c + d * self.HOME_R * u * 1.1, at - d * r * 1.15, BLUE, 3), dot(at, r, UNLIT), polygon(_half(at, r, np.pi), LIT, 1)]
        if shadow > 0.02:
            parts.append(dot(at, r, SHADE, 0.35 + 0.6 * shadow))
        parts.append(ring(at, r, ORANGE, 3))
        away = d if abs(d[1]) > 0.35 else np.array([d[0], 0.9])
        name = label(p.body_name, 0.34, ORANGE, width=4.6)
        half = (max(name.get_width(), 0.1) / 2, 0.2)
        spot = [at[0] + away[0] * 0.2, at[1] + (r + 0.3) * (1 if away[1] > 0 else -1)]
        spot[0] = min(max(spot[0], self.view.x0 * 0 + BODY.x0 + half[0]), (self.view.x0 - 0.1 if not narrow() else BODY.x1) - half[0])
        parts += plate(name.shift(np.array([*spot, 0.0])))
        parts += plate(self.home_name(away[1] < 0))
        # What is seen: the lit limb on the side of the source, and the edge of the light, which is half an ellipse.
        o, big = np.array(self.sky.center), self.big
        if d[0] < -0.5:             # the source stands behind it, as far beside it as the straight line misses
            wide = 2 * self.BODY_R
            beside = np.array([side * self.WAY / wide, -p.passes_above]) * 2 * big
            sun = o + beside
            a = self.sky
            if a.x0 - big < sun[0] < a.x1 + big and a.y0 - big < sun[1] < a.y1 + big:
                parts.append(self._inside(sun, big))
        y = np.linspace(-1, 1, 49)
        limb = np.sqrt(1 - y * y)
        way = 1 if side >= 0 else -1
        parts += [dot(o, big, UNLIT)] * 2      # one layer of paint lets 5% of what is behind it through
        if lit > 0.002:
            shape = [(o[0] + way * big * x, o[1] + big * v) for x, v in zip(limb, y)] + [(o[0] - way * big * (2 * lit - 1) * x, o[1] + big * v) for x, v in zip(limb[::-1], y[::-1])]
            # Two halves, so that the crescent is filled from its own middle and not across the dark part.
            n = len(y)
            parts.append(band(*((shape[n:][::-1], shape[:n]) if way > 0 else (shape[:n], shape[n:][::-1])), LIT, 1))
        if shadow > 0.02:
            parts.append(dot(o, big, SHADE, 0.35 + 0.6 * shadow))
        parts += [ring(o, big, ORANGE, 3), label(f"{round(100 * lit)}%", 0.38, YELLOW, at=self.foot.center, width=self.foot.w, weight="SemiBold")]
        return parts

    def _inside(self, sun, r):
        """The source as a disc, cut off at the edge of the sky."""
        a = self.sky.inset(0.04)
        angle = np.linspace(0, 2 * np.pi, 73)
        x, y = np.clip(sun[0] + r * np.cos(angle), a.x0, a.x1), np.clip(sun[1] + r * np.sin(angle), a.y0, a.y1)
        return polygon(np.stack([x, y], 1)[:-1], real("#FFD35C"), 1)

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.place)]

    def animate(self, scene, p):
        self._setup(p)
        # From where the dark side is seen, once round when the goal is near.
        end = p.place if p.place >= 90 else p.place + 360
        scene.add(*self.base)
        scene.play(Live(lambda v: self._draw(p, v), 0).to(end, 2.4 + 2.4 * end / 360, linear))


class RayAtBorder(Box):
    manifest = {
        "id": "ray_at_border",
        "title": {"en": "A ray meets a border", "pl": "Promień na granicy"},
        "says": {"en": "Where a wave gets slower it turns towards the straight-in line; a part is thrown back, sometimes all of it.",
                 "pl": "Gdzie fala zwalnia, skręca ku prostopadłej; część odbija się od granicy, a czasem całość."},
        "always": {"en": "one straight ray meets a flat border between two materials",
                   "pl": "jeden prosty promień trafia na płaską granicę dwóch materiałów; w każdym ma jedną stałą prędkość"},
        "regime": "slowness: air 1, water 1.33, glass 1.5, diamond 2.4. Into a faster one it turns away; past the last angle nothing gets out",
        "good_for": ["refraction", "reflection", "mirror", "straw in water", "optical fibre", "lens", "diamond sparkle", "pool looks shallow", "speed of light in glass",
                     "załamanie światła", "odbicie", "lustro", "słomka w wodzie", "światłowód", "soczewka", "całkowite wewnętrzne odbicie", "basen wydaje się płytszy"],
        "shape": ["ray", "border between two materials", "bending"],
        "params": {
            "title": TITLE,
            "angle": number(0, 88, 45, "Angle from straight in, degrees", "Kąt od prostopadłej, stopnie", 1),
            "first_slow": number(1, 2.6, 1, "{first_name}: how many times slower than in a vacuum", "{first_name}: ile razy wolniej niż w próżni", 0.01),
            "second_slow": number(1, 2.6, 1.33, "{second_name}: times slower", "{second_name}: ile razy wolniej niż w próżni", 0.01),
            "first_name": words("air", "Where the ray comes from", "Skąd nadchodzi promień", max=24),
            "second_name": words("water", "What it meets", "Na co trafia", max=24),
        },
        "facts": {
            "goes_on_at": fact("angle after the border, from the straight-in line", "kąt za granicą, od prostopadłej", unit="degrees"),
            "turns_by": fact("how far it turns; above 0 towards the straight-in line", "o ile skręca; powyżej 0 ku prostopadłej", unit="degrees"),
            "thrown_back": fact("part of the light thrown back", "część światła odbita", unit="%"),
            "nothing_gets_out": fact("all of it is thrown back", "całość się odbija"),
            "last_angle": fact("angle above which all is thrown back", "kąt, powyżej którego całość się odbija", unit="degrees"),
        },
        "main": ["angle", "second_slow", "first_slow"], "ghost": [],
        "example": {"angle": 35, "first_slow": 1.33, "second_slow": 1, "first_name": "water", "second_name": "air"},
    }

    def _way(self, p):
        """(angle after the border or None, part thrown back), from Snell's and Fresnel's laws for ordinary light."""
        a = math.radians(p.angle)
        bent = p.first_slow * math.sin(a) / p.second_slow
        if bent >= 1:
            return None, 1.0
        b = math.asin(bent)
        n1, n2, ca, cb = p.first_slow, p.second_slow, math.cos(a), math.cos(b)
        s, q = (n1 * ca - n2 * cb) / (n1 * ca + n2 * cb), (n1 * cb - n2 * ca) / (n1 * cb + n2 * ca)
        return b, (s * s + q * q) / 2

    def facts(self, p):
        b, back = self._way(p)
        last = math.degrees(math.asin(p.second_slow / p.first_slow)) if p.second_slow < p.first_slow else None
        return {"goes_on_at": None if b is None else round(math.degrees(b), 1), "turns_by": None if b is None else round(p.angle - math.degrees(b), 1),
                "thrown_back": round(100 * back, 1), "nothing_gets_out": b is None, "last_angle": None if last is None else round(last, 1)}

    def _setup(self, p):
        self.area = a = body(p)
        self.o = np.array([a.cx, a.cy])
        self.bent, self.back = self._way(p)
        self.long = a.h / 2 - 0.8         # the names of the two sides have the strips at the edges
        upper, lower = Area(a.x0, a.cy, a.x1, a.y1), Area(a.x0, a.y0, a.x1, a.cy)
        # The slower material is the denser color.
        tone = lambda v: 0.05 + 0.3 * (v - 1) / 1.6           # noqa: E731
        self.base = [title(p.title), card(upper, BLUE, BLUE, tone(p.first_slow), 0, 0.05), card(lower, BLUE, BLUE, tone(p.second_slow), 0, 0.05),
                     line([(a.x0, a.cy), (a.x1, a.cy)], INK, 4), dashed((a.cx, a.y0 + 0.1), (a.cx, a.y1 - 0.1), MUTED, 3),
                     label(p.first_name, 0.36, INK, at=(a.x0 + 0.2, a.y1 - 0.4), width=a.w * 0.47, align="left"),
                     label(p.second_name, 0.36, INK, at=(a.x0 + 0.2, a.y0 + 0.4), width=a.w * 0.47, align="left")]

    def _beam(self, start, end, slow, color, opacity, shown, phase, width=6):
        """A beam with wave crests across it: they stand closer where the wave is slower."""
        start, end = np.array(start), np.array(end)
        whole = float(np.hypot(*(end - start)))
        way = (end - start) / whole
        side = np.array([-way[1], way[0]]) * 0.3
        tip = start + way * whole * shown
        if shown <= 0.01:
            return []
        gap = 0.62 / slow
        crests = [(start + way * s - side, start + way * s + side) for s in np.arange(phase % 1 * gap, whole * shown - 0.12, gap) if s > 0.05]
        return [segments(crests, color, 3, 0.75 * opacity), arrow(start, tip, color, width, tip=0.26, opacity=opacity)]

    def _draw(self, p, t):
        """0 to 1 the ray comes, 1 to 2 it goes on and back."""
        o, a, r = self.o, math.radians(p.angle), self.long
        first, second = min(t, 1), min(max(t - 1, 0), 1)
        far = min(r, (self.area.w / 2 - 0.3) / max(math.sin(a), 1e-6))
        come = o + far * np.array([-math.sin(a), math.cos(a)])
        parts = self._beam(come, o, p.first_slow, YELLOW, 1, first, 0)
        if second <= 0:
            return parts
        back = o + far * np.array([math.sin(a), math.cos(a)])
        seen = 0.25 + 0.75 * self.back
        parts += self._beam(o, back, p.first_slow, ORANGE, seen, second, 0.5, 2.5 + 3.5 * self.back)
        if self.bent is not None:
            b = self.bent
            on = min(r, (self.area.w / 2 - 0.3) / max(math.sin(b), 1e-6))
            parts += self._beam(o, o + on * np.array([math.sin(b), -math.cos(b)]), p.second_slow, YELLOW, 0.3 + 0.7 * (1 - self.back), second, 0.5)
        if t < 1.999:
            return parts
        taken = []
        for angle, up, way, color in ((a, 1, -1, YELLOW), (self.bent, -1, 1, YELLOW)):
            if angle is None:
                continue
            if angle > 0.06:
                turn = np.linspace(0, angle, 20)
                parts.append(line([(o[0] + way * 1.15 * math.sin(v), o[1] + up * 1.15 * math.cos(v)) for v in turn], INK, 3))
            # The number stands on the empty side of the straight-in line.
            word = label(f"{math.degrees(angle):.0f}°", 0.4, INK, at=(o[0] - way * 0.2, o[1] + up * 1.05), width=1.4, align="left" if way < 0 else "right", weight="SemiBold")
            taken += plate(word)
        # How much is thrown back stands at the end of the ray that is.
        end = back + np.array([0.15, 0.25]) if p.angle < 70 else back + np.array([-0.5, 0.45])
        end[0] = min(end[0], self.area.x1 - 1.3)
        parts += [*taken, *plate(label(f"{100 * self.back:.0f}%", 0.38, ORANGE, at=end, width=1.6, align="left", weight="SemiBold"))]
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 2)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(1, 1.5, linear))
        scene.play(live.to(2, 1.9, linear))


class ThrownBody(Box):
    manifest = {
        "id": "thrown_body",
        "title": {"en": "Where a thrown thing lands", "pl": "Gdzie spadnie rzucony przedmiot"},
        "says": {"en": "It keeps its speed forward while gravity pulls it down faster and faster; both together make the arc.",
                 "pl": "Do przodu leci swoim tempem, a w dół ciążenie ciągnie je coraz szybciej; z obu ruchów robi się łuk."},
        "always": {"en": "one thing thrown once, then only gravity and air act on it",
                   "pl": "jedna rzecz rzucona raz, potem działa na nią tylko ciążenie i powietrze; skala w górę i w bok jest ta sama"},
        "regime": "without air 45 degrees goes furthest; with air a lower angle does, and it falls steeper than it rose",
        "good_for": ["projectile", "ball throw", "basketball shot", "free kick", "cannon", "free fall", "parabola in sport", "long jump", "jump on the Moon",
                     "rzut ukośny", "rzut piłką", "rzut wolny", "armata", "spadek swobodny", "skok w dal", "tor lotu", "skok na Księżycu", "opór powietrza"],
        "shape": ["path", "two motions at once", "gravity"],
        "params": {
            "title": TITLE,
            "speed": number(1, 1000, 15, "Speed, m/s", "Prędkość na starcie, m/s", 0.5, wide=True),
            "angle": number(0, 90, 50, "Angle, degrees", "Kąt, stopnie", 1),
            "height": number(0, 10000, 0, "Start height, m", "Wysokość na starcie, m", 0.5, wide=True),
            "gravity": number(1, 25, 9.81, "Gravity, m/s²", "Grawitacja, m/s²", 0.1),
            "air": number(0, 1, 0, "Air resistance (0 none, 0.3 football)", "Opór powietrza (0 = brak, 0.3 = piłka nożna, 1 = piłeczka)", 0.02),
            "body_name": words("ball", "Name of the thing", "Nazwa przedmiotu", max=24),
            "x_label": words("distance, m", "Horizontal axis", "Oś pozioma", max=32), "y_label": words("height, m", "Vertical axis", "Oś pionowa", max=32),
        },
        "facts": {
            "lands_at": fact("distance where it lands", "odległość, w której ląduje", unit="m"), "highest": fact("greatest height", "największa wysokość", unit="m"),
            "time": fact("time in the air", "czas lotu", unit="s"), "speed_at_landing": fact("speed at landing", "prędkość przy lądowaniu", unit="m/s"),
            "falls_at": fact("angle at which it comes down", "kąt, pod jakim spada", unit="degrees"),
        },
        "main": ["angle", "speed", "air"], "ghost": ["speed", "angle", "height", "gravity", "air"],
        "example": {"speed": 12, "angle": 55, "height": 2, "air": 0.1, "body_name": "basketball"},
    }

    def _flight(self, p):
        """(times, x, y, vx, vy) down to the ground, by small Runge-Kutta steps. The air holds back with the square of the speed."""
        g, k = p.gravity, 0.05 * p.air          # 0.3 falls no faster than 26 m/s, like a football
        a = math.radians(p.angle)
        state = np.array([0.0, p.height, p.speed * math.cos(a), p.speed * math.sin(a)])
        # The time without air is the longest it can take on the way up, and nearly so in all.
        whole = (state[3] + math.sqrt(state[3] ** 2 + 2 * g * p.height)) / g
        longest = max(whole, 0.02) / 300

        def rate(s):
            v = math.hypot(s[2], s[3])
            return np.array([s[2], s[3], -k * v * s[2], -g - k * v * s[3]])

        out, t = [(0.0, *state)], 0.0
        while len(out) < 4000:
            # Where the air brakes hard, a step is short against the time in which it does so.
            h = min(longest, 0.2 / max(k * math.hypot(state[2], state[3]), 1e-9))
            k1 = rate(state)
            k2 = rate(state + h / 2 * k1)
            k3 = rate(state + h / 2 * k2)
            new = state + h / 6 * (k1 + 2 * k2 + 2 * k3 + rate(state + h * k3))
            if new[1] <= 0 and (new[3] < 0 or p.speed * math.sin(a) == 0):
                share = state[1] / max(state[1] - new[1], 1e-12)
                out.append((t + share * h, *(state + (new - state) * share)))
                break
            state, t = new, t + h
            out.append((t, *state))
        out = np.array(out).T
        if longest * k * p.speed <= 0.2:
            return out
        even = np.linspace(0, out[0][-1], 301)      # steps of different length: the film shows equal ones
        return np.array([even, *(np.interp(even, out[0], row) for row in out[1:])])

    def facts(self, p):
        t, x, y, vx, vy = self._flight(p)
        return {"lands_at": round(float(x[-1]), 2), "highest": round(float(y.max()), 2), "time": round(float(t[-1]), 2),
                "speed_at_landing": round(float(math.hypot(vx[-1], vy[-1])), 2), "falls_at": round(math.degrees(math.atan2(-vy[-1], max(abs(vx[-1]), 1e-9))), 1)}

    def _setup(self, p):
        self.t, self.x, self.y, self.vx, self.vy = self._flight(p)
        flights = [self._flight(q) for q in same_scale(self, p)]
        (first, second), area = two_words(body(p), "→ 100 m", "↑ 100 m", 0.36, ends=False)
        self.slots = first, second
        # The same scale both ways, or 45 degrees would not look like 45: the axis with room to spare goes on further.
        far, high = max(max(float(f[1].max()) for f in flights), 0.5) * 1.06, max(max(float(f[2].max()) for f in flights), 0.5) * 1.12
        rough = Plot(area, (0, 1), (0, 1), p.x_label, p.y_label)
        unit = min(rough.area.w / far, rough.area.h / high)
        self.plot = Plot(area, (0, rough.area.w / unit), (0, rough.area.h / unit), p.x_label, p.y_label, margin=1.0)
        # The margin may have moved: once more, now with the place it really has.
        a = self.plot.area
        unit = min(a.w / far, a.h / high)
        self.plot = Plot(area, (0, a.w / unit), (0, a.h / unit), p.x_label, p.y_label, margin=self.plot.margin)
        self.unit = self.plot.area.w / self.plot.x[1]
        self.fast = max(p.speed, float(np.hypot(self.vx, self.vy).max()))
        self.base = [title(p.title), self.plot.mob]
        q = other_side(self)
        other = self._flight(q)[1:3] if q else None
        self.names = CurveNames(self, self.plot, (self.x, self.y), other, BLUE)
        if q:
            self.base += [ghost_curve(self.plot, *other), *self.names.still]

    def _arrows(self, k):
        """The two motions at one moment: steady forward, changing up and down."""
        at = np.array(self.plot.at(self.x[k], self.y[k]))
        scale = 1.5 / self.fast
        return [arrow(at, at + (self.vx[k] * scale, 0), GREEN, 5, tip=0.18), arrow(at, at + (0, self.vy[k] * scale), RED, 5, tip=0.18)]

    def _draw(self, p, u):
        n = max(2, int(round(u * (len(self.x) - 1))) + 1)
        k = n - 1
        at = self.plot.at(self.x[k], self.y[k])
        parts = [self.plot.curve(self.x[:n], self.y[:n], BLUE)]
        top = int(np.argmax(self.y))
        # A ghost of the two arrows stays at three places, so that the still picture tells them apart too.
        for j in sorted({0, int(0.8 * (len(self.x) - 1)), *([top] if top > 0.12 * len(self.x) else [])}):
            if j < k:
                parts += self._arrows(j)
        parts += [*(self._arrows(k) if u < 1 else []), *self.names.own(self.x[k] if u < 1 else np.inf), dot(at, 0.16, YELLOW)]
        if u >= 1:
            parts += [label(f"→ {fmt(self.x[-1])} m", 0.36, GREEN, **self.slots[0]), label(f"↑ {fmt(self.y.max())} m", 0.36, RED, **self.slots[1])]
        if u < 1:
            name = label(p.body_name, 0.32, YELLOW, width=3.5)
            half = max(name.get_width(), 0.1) / 2
            a = self.plot.area
            parts += plate(name.shift(np.array([min(max(at[0], a.x0 + half), a.x1 - half), min(at[1] + 0.45, a.y1 - 0.1), 0.0])))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        scene.add(*self.base)
        scene.play(Live(lambda u: self._draw(p, u), 0).to(1, 3.8, linear))
