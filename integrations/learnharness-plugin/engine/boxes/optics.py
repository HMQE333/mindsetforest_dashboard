"""Boxes about light on its way: where a lens brings it together, how air that is not everywhere alike bends it, how it thins out."""

import math

import numpy as np

from box import *
from boxes.common import ease
from boxes.placing import along, beside, eye


class LensFocus(Box):
    NEAR = 0.005            # so little of the opening is still seen as a point: 0.3 dioptres in an eye

    manifest = {
        "id": "lens_focus",
        "title": {"en": "Where a lens brings light together", "pl": "Gdzie soczewka skupia światło"},
        "says": {"en": "Light from one point meets again before the screen, on it or behind it; only on it is the picture sharp.",
                 "pl": "Światło z jednego punktu spotyka się przed ekranem, na nim albo za nim; ostro jest tylko wtedy, gdy na nim."},
        "always": {"en": "one point, one lens, one screen; how far the focus misses is drawn larger",
                   "pl": "jeden punkt rzeczy, jedna soczewka, jeden ekran; odległość ogniska od ekranu jest narysowana z przesadą"},
        "regime": "eye: focal 17, screen 17, short-sighted 18, long-sighted 16.3; adjusts 12 at age 10, 4 at 45, 1 at 60; not for a flat surface",
        "good_for": ["eye", "glasses", "short-sighted", "long-sighted", "reading glasses", "camera focus", "blurred photo", "projector", "magnifying glass", "contact lens", "lens",
                     "oko", "okulary", "krótkowzroczność", "dalekowzroczność", "starczowzroczność", "ostrość", "aparat", "rozmazane zdjęcie", "rzutnik", "lupa", "soczewka"],
        "shape": ["focus", "coming together at one point", "sharp or blurred"],
        "params": {
            "title": TITLE,
            "distance": number(0.05, 100, 0.4, "{thing_name}: distance, m", "{thing_name}: odległość, m", 0.05, wide=True),
            "focal": number(5, 300, 17, "Focal length, mm", "Ogniskowa soczewki, mm", 0.1),
            "screen": number(5, 400, 17, "Lens to {screen_name}, mm", "Od soczewki do: {screen_name}, mm", 0.1),
            "adjusts": number(0, 15, 4, "Lens adds, dioptres", "O ile soczewka sama się dostraja, dioptrie", 0.5),
            "helper": number(-20, 20, 0, "{helper_name}, dioptres", "{helper_name}, dioptrie", 0.25),
            "eye": switch(True, "Eye", "Rysuj oko"),
            "thing_name": words("thing", "What is looked at", "Na co się patrzy", max=20), "lens_name": words("lens", "The lens", "Soczewka", max=20),
            "screen_name": words("screen", "Where the picture lands", "Gdzie pada obraz", max=20), "helper_name": words("glasses", "The lens in front", "Szkło z przodu", max=20),
            "sharp_name": words("sharp", "When it is sharp", "Gdy jest ostro", max=20), "blurred_name": words("blurred", "When it is not", "Gdy nie jest", max=20),
        },
        "facts": {
            "focus": fact("where the light meets", "gdzie spotyka się światło"), "sharp": fact("the picture is sharp", "obraz jest ostry"),
            "blur": fact("spot on the screen, as a part of the opening of the lens", "plama na ekranie, jako część otworu soczewki", unit="%"),
            "adds": fact("what the lens adds by itself", "ile soczewka dodaje sama", unit="dioptres"),
            "sharp_from": fact("nearest distance that is sharp", "najbliższa ostra odległość", unit="m"),
            "sharp_far": fact("far things are sharp", "dalekie rzeczy są ostre"),
        },
        "main": ["distance", "screen", "helper"], "ghost": [],
        "example": {"distance": 0.35, "adjusts": 1.5, "helper": 0, "thing_name": "newspaper", "lens_name": "lens of the eye", "screen_name": "retina",
                    "helper_name": "reading glasses"},
    }

    def _light(self, p, distance=None):
        """(power that the light still has behind the lens, as a multiple of what the screen needs; what the lens has added)."""
        far = 1 / (distance or p.distance)
        need, have = 1000 / p.screen, 1000 / p.focal + p.helper
        adds = min(max(need + far - have, 0.0), p.adjusts)
        return (have + adds - far) / need, adds

    def facts(self, p):
        meets, adds = self._light(p)
        need, have = 1000 / p.screen, 1000 / p.focal + p.helper
        nearest = have + p.adjusts - need + self.NEAR * need
        off = meets - 1
        sees_far = abs(self._light(p, 1e6)[0] - 1) <= self.NEAR
        return {"focus": "on the screen" if abs(off) <= self.NEAR else "before the screen" if off > 0 else "behind the screen" if meets > 0.02 else "nowhere",
                "sharp": abs(off) <= self.NEAR, "blur": round(100 * min(abs(off), 1), 1), "adds": round(adds, 2),
                "sharp_from": round(1 / nearest, 3) if nearest > 1e-3 else None, "sharp_far": sees_far}

    def _setup(self, p):
        area = body(p)
        if narrow():
            self.foot, area = area.cut("bottom", 1.7, 0.1)
            seen, self.foot = self.foot.cut("right", 1.7, 0.25)
        else:
            right, area = area.cut("right", 2.6, 0.3)
            seen = Area(right.x0, right.cy - 1.3, right.x1, right.cy + 1.3)
            self.foot, area = area.cut("bottom", 1.0, 0.1)
        self.seen = seen
        self.head, area = area.cut("top", 1.0 if not narrow() else 1.05, 0.12)
        self.cy = area.cy
        self.r = min(area.h / 2, area.w * 0.225)
        self.x_lens = area.x0 + area.w * (0.31 if narrow() else 0.33)
        self.gone = area.x1
        self.long = 2 * self.r * 0.93           # from the lens to the screen
        self.x_screen = self.x_lens + self.long
        self.open = 0.6 * self.r
        self.left = area.x0 + 0.15
        # Near things stand near the lens; what is more than 6 m away sends rays that are as good as parallel.
        near = min(max(math.log(p.distance / 0.05) / math.log(6 / 0.05), 0), 1)
        front = self.x_lens - (1.0 if p.helper else 0.55)
        self.x_thing = front - 0.35 - (front - 0.35 - self.left) * near
        self.base = [title(p.title)]

    def _spot(self, meets):
        """How far behind the lens the rays are drawn to meet: the miss is a few percent, so it is drawn larger."""
        off = meets - 1
        if meets <= 0.02:
            return 40 * self.long
        return self.long * (1 - 0.42 * (1 - math.exp(-7 * off)) if off > 0 else 1 + min(0.75, (self.gone - self.x_screen - 0.2) / self.long) * (1 - math.exp(-7 * -off)))

    def _draw(self, p, t):
        """0 to 0.85: the light goes through the lens and on to the screen; then one sees what it gives there."""
        t = t / 0.85
        meets, adds = self._light(p)
        sharp = abs(meets - 1) <= self.NEAR
        cy, xl, xs, r = self.cy, self.x_lens, self.x_screen, self.r
        spot = self.long if sharp else self._spot(meets)
        parts = []
        if p.eye:
            parts += [ellipse((xl + r * 0.96, cy), r, color=PANEL, opacity=1, stroke=4, stroke_color=MUTED)]
        else:
            parts += [card(Area(xl, cy - r * 0.95, xs, cy + r * 0.95), MUTED, PANEL, 1, 3.5, 0.05)]
        # The screen at the back.
        turn = np.linspace(-0.75, 0.75, 25)
        back = [(xl + r * 0.96 + r * 0.97 * math.cos(a), cy + r * 0.97 * math.sin(a)) for a in turn] if p.eye else [(xs, cy - r * 0.9), (xs, cy + r * 0.9)]
        parts.append(line(back, PURPLE, 9))
        far = p.distance >= 6
        lift = 1 + min(max(0.05 * p.helper, -0.35), 0.35) if p.helper else 1
        xh = xl - 0.75
        start_x = self.left if far else self.x_thing
        whole = xs - start_x
        front_x = start_x + whole * min(t, 1)
        for s in (1, 0, -1):
            y = cy + s * self.open
            turn_y = cy + s * self.open * lift
            way = [(start_x, turn_y if far else cy)]
            if p.helper:
                way.append((xh, turn_y))
            elif far:
                way[0] = (start_x, y)
            way.append((xl, y))
            at = lambda x: cy + s * self.open * (1 - (x - xl) / spot)       # noqa: E731
            way.append((xs, at(xs)))
            way = np.array(way, dtype=float)
            shown = way[:, 0] <= front_x
            cut = [*way[shown], (front_x, float(np.interp(front_x, way[:, 0], way[:, 1])))]
            parts.append(line(cut, YELLOW, 5))
            if t >= 1 and meets > 0.02 and spot > self.long * 1.001 and s:
                parts.append(dashed((xs, at(xs)), (min(xl + spot, self.gone), at(min(xl + spot, self.gone))), YELLOW, 3, opacity=0.75))
        # The lens, thicker where it bends more; what stands before it is drawn over the rays, lightly.
        fat = r * (0.13 + 0.012 * adds)
        parts.append(ellipse((xl, cy), fat, self.open * 1.22, BLUE, 0.45, 3, BLUE))
        if p.helper:
            parts.append(self._glass(xh, cy, self.open * 1.35, p.helper))
        if not far:
            parts.append(dot((self.x_thing, cy), 0.14, YELLOW))
        done = t >= 1
        if done:
            wide = abs(self.open * (1 - self.long / spot))
            if sharp:
                parts.append(dot((xs, cy), 0.15, GREEN))
            else:
                parts += [line([(xs, cy - wide), (xs, cy + wide)], RED, 13)]
                if 0.02 < meets:
                    parts.append(ring((xl + spot, cy), 0.13, INK, 3.5))
        names = [(p.lens_name, BLUE, (xl, cy + self.open * 1.22)), (p.screen_name, PURPLE, back[-3] if p.eye else back[-1])]
        if p.helper:
            names.append((p.helper_name, TEAL, (xh, cy + self.open * 1.35)))
        parts += along(names, Area(self.head.x0, self.head.y0, self.head.x1 if narrow() else self.head.x1 + 2.9, self.head.y1))
        a, b = self.foot.columns(2, 0.3)
        said = f"{p.thing_name}: {amount(p.distance, 'm')}" if clean(p.thing_name) else amount(p.distance, "m")
        parts += along([(said, YELLOW, (self.left + 0.4, cy - self.open * lift) if far else (self.x_thing, cy - 0.14))], a, 0.36)
        if done:
            word, color = (p.sharp_name, GREEN) if sharp else (p.blurred_name, RED)
            place = b if narrow() else Area(self.seen.x0, self.seen.y0 - 1.2, self.seen.x1, self.seen.y0 - 0.12)
            parts.append(label(word, 0.38, color, at=(b.x1, b.cy) if narrow() else (place.cx, place.y1 - 0.4), width=place.w, lines=2, align="right" if narrow() else "center", weight="SemiBold"))
        parts += self._picture(0 if sharp else min(0.04 + 1.6 * min(abs(meets - 1), 0.15), 0.3) if done else None)
        return parts

    @staticmethod
    def _glass(x, y, high, power):
        """Thick in the middle for a plus, thin in the middle for a minus."""
        s = np.linspace(-1, 1, 21)
        thick = 0.07 + 0.13 * (1 - s * s) if power > 0 else 0.07 + 0.13 * s * s
        return polygon([*zip(x + thick, y + high * s), *zip((x - thick)[::-1], (y + high * s)[::-1])], TEAL, 0.75, 2, TEAL)

    def _picture(self, blur):
        """A letter as it is seen: the same letter laid over itself, as far apart as the spot is wide."""
        a = self.seen
        parts = [card(a, FAINT, PANEL, 1, 2.5, 0.1)]
        if blur is None:
            return parts
        s = a.w * 0.3
        bars = [(-1, -1, -0.5, 1), (-0.5, 0.62, 0.9, 1), (-0.5, -0.19, 0.6, 0.19), (-0.5, -1, 0.9, -0.62)]
        spots = [(0, 0)] if blur == 0 else [(k * math.cos(v) * blur * a.w * 0.5, k * math.sin(v) * blur * a.w * 0.5) for k, n in ((0, 1), (0.5, 6), (1, 11)) for v in np.linspace(0, 2 * np.pi, n, endpoint=False)]
        for dx, dy in spots:
            shapes = [[(a.cx + dx + s * x, a.cy + dy + s * y) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))] for x0, y0, x1, y1 in bars]
            parts.append(polygons(shapes, INK, 1 if blur == 0 else 0.13))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.3)
        scene.play(live.to(1, 3, linear))


BEND = 0.0013           # how much slower, a unit of height further up, for one percent of the slider


class BentSight(Box):
    FAR, HIGH = 10.0, 3.2           # the way across, and how high "10" stands above the ground, in the same measure

    manifest = {
        "id": "bent_sight",
        "title": {"en": "A ray bends through layers", "pl": "Promień skręca w warstwach"},
        "says": {"en": "A ray bends towards the layers in which it is slower; the eye looks straight back along its end and sees the thing in another place.",
                 "pl": "Promień skręca ku warstwom, w których biegnie wolniej; oko patrzy prosto wzdłuż jego końca i widzi rzecz w innym miejscu."},
        "always": {"en": "speed changes steadily with height; one ray; bend drawn far stronger than in air",
                   "pl": "prędkość zmienia się stale z wysokością; jeden promień od rzeczy do oka; skręt narysowany z dużą przesadą"},
        "regime": "faster_low > 0 (hot road): seen lower, as in a puddle; < 0: higher; not for one sharp border",
        "good_for": ["mirage", "hot road", "water on the road", "fata morgana", "stars near the horizon", "sunset", "sound carries at night over a lake", "earthquake waves", "radio beyond the horizon", "sonar",
                     "miraż", "fatamorgana", "kałuża na gorącej szosie", "gwiazdy nad horyzontem", "zachód słońca", "dźwięk niesie się nad wodą", "fale sejsmiczne"],
        "shape": ["bent path", "layers", "seen in another place"],
        "params": {
            "title": TITLE,
            "faster_low": number(-100, 100, 60, "Faster below, %", "Szybciej na dole (+) czy w górze (-), %", 5),
            "thing_high": number(0, 10, 6, "{thing_name}: height", "{thing_name}: wysokość, 0 do 10", 0.5),
            "eye_high": number(0.5, 10, 5, "{eye_name}: height", "{eye_name}: wysokość, 0 do 10", 0.5),
            "thing_name": words("thing", "What is seen", "Co się widzi", max=20), "seen_name": words("seen here", "Where it seems to be", "Gdzie zdaje się być", max=20),
            "eye_name": words("eye", "Who sees or hears", "Kto widzi albo słyszy", max=16),
            "low_name": words("lower layers", "The lower layers", "Warstwy na dole", max=28), "high_name": words("upper layers", "The upper layers", "Warstwy w górze", max=28),
            "ground_name": words("", "The ground", "Podłoże", max=14),
        },
        "facts": {
            "arrives": fact("the ray reaches the eye", "promień dociera do oka"), "bends": fact("which way the ray bends", "w którą stronę skręca"),
            "lowest": fact("lowest place of the ray, on the scale 0 to 10", "najniższe miejsce promienia, w skali 0 do 10"),
            "seems_higher": fact("so much higher (below 0: lower) it seems to be, on the same scale", "o tyle wyżej (poniżej 0: niżej) zdaje się być, w tej samej skali"),
            "seen_below_ground": fact("it seems to lie below the ground line", "zdaje się leżeć poniżej linii ziemi"),
        },
        "main": ["faster_low", "thing_high", "eye_high"], "ghost": [],
        "example": {"faster_low": 75, "thing_high": 7, "eye_high": 5, "thing_name": "blue sky", "seen_name": "looks like water", "eye_name": "driver",
                    "low_name": "hot air", "high_name": "cooler air", "ground_name": "road"},
    }

    def _path(self, p):
        """The ray from the thing (x = 0) to the eye (x = 10) as (x, height, slope). Its direction turns by n'/n for each bit of
        its way (across): with a slowness n that grows by the same share for each step up, angle = g x + c, so the height is
        -log(cos(angle)) / g, and c follows from the height of the eye."""
        g = BEND * p.faster_low
        x = np.linspace(0, self.FAR, 161)
        y0, y1 = p.thing_high * self.HIGH / 10, p.eye_high * self.HIGH / 10
        if abs(g) < 1e-9:
            return np.stack([x, y0 + (y1 - y0) * x / self.FAR, np.full(161, (y1 - y0) / self.FAR)], 1)
        c = math.atan((math.cos(g * self.FAR) - math.exp(-g * (y1 - y0))) / math.sin(g * self.FAR))
        return np.stack([x, y0 - np.log(np.cos(g * x + c) / math.cos(c)) / g, np.tan(g * x + c)], 1)

    def _state(self, p):
        way = self._path(p)
        low = float(way[:, 1].min())
        seen = float(way[-1, 1] - way[-1, 2] * self.FAR)        # straight back along the last bit of the ray, as far as the thing is
        return way, bool(low >= -1e-6), low, seen

    def facts(self, p):
        way, arrives, low, seen = self._state(p)
        k = 10 / self.HIGH
        off = round(float(seen - way[0, 1]) * k, 2)
        return {"arrives": arrives, "bends": "not" if not p.faster_low else "up" if p.faster_low > 0 else "down", "lowest": round(max(low, 0) * k, 2),
                "seems_higher": off + 0.0 if arrives else None, "seen_below_ground": bool(arrives and seen < -1e-6)}

    def _setup(self, p):
        area = body(p)
        self.way, self.arrives, _, self.seen = self._state(p)
        strip = sized(0.34) * 1.45
        top, area = area.cut("top", strip, 0.08)
        low, area = area.cut("bottom", strip, 0.08)
        left, area = area.cut("left", 2.1 if narrow() else 2.7, 0.55)
        right, area = area.cut("right", 1.5 if narrow() else 2.0, 0.55)
        self.left, self.right, self.field = left, right, area
        earth = (2.6 if narrow() else 1.4) * sized(0.34) if clean(p.ground_name) else 0.5
        hi = max(self.HIGH + 0.2, float(self.way[:, 1].max()) + 0.3, (self.seen if self.arrives else 0) + 0.45)
        lo = min(-earth / (area.h - earth) * hi, (self.seen if self.arrives else 0) - 0.45)
        self.at = lambda x, y: (area.x0 + area.w * x / self.FAR, area.y0 + area.h * (y - lo) / (hi - lo))
        x0, x1 = left.x1 + 0.12, right.x0 - 0.12
        g = BEND * p.faster_low
        self.base = [title(p.title)]
        n = 9
        for k in range(n):          # the slower, the denser the color, as at a border of two materials
            y = hi * k / n
            slow = g * (hi * (k + 0.5) / n - self.HIGH / 2) / (100 * BEND * self.HIGH / 2)
            a, b = self.at(0, y)[1], self.at(0, hi * (k + 1) / n)[1]
            self.base.append(polygon([(x0, a), (x1, a), (x1, b), (x0, b)], BLUE, 0.2 + 0.15 * min(max(slow, -1.1), 1.1)))
        ground = self.at(0, 0)[1]
        self.base += [polygon([(x0, area.y0), (x1, area.y0), (x1, ground), (x0, ground)], FAINT, 0.65), line([(x0, ground), (x1, ground)], INK, 4)]
        across = lambda strip: Area(x0, strip.y0, x1, strip.y1)        # noqa: E731
        self.base += along([(p.high_name, BLUE, (area.cx, self.at(0, hi)[1] - 0.25))], across(top))
        # The lines of the lower name pass the ground on the right, its own name stands on the left.
        self.base += along([(p.low_name, ORANGE, (area.x0 + 0.86 * area.w, ground + 0.22))], across(low))
        self.base.append(label(p.ground_name, 0.34, INK, at=(area.x0 + 0.1, ground - earth / 2), width=0.46 * area.w, lines=2 if narrow() else 1, align="left"))

    def _draw(self, p, t):
        """0 to 1 the ray runs, 1 to 2 the eye looks straight back."""
        way = np.array([self.at(x, y) for x, y, _ in self.way])
        thing, eye_at = self.at(0, self.way[0, 1]), self.at(self.FAR, self.way[-1, 1])
        n = len(way) if self.arrives else int(np.argmax(self.way[:, 1] < 0)) + 1
        shown = max(2, int(n * min(t, 1)))
        parts = [line([thing, eye_at], MUTED, 2, 0.5), line(way[:shown], YELLOW, 7)]
        if not self.arrives and t >= 1:
            x, y = way[n - 1]
            parts.append(segments([[(x - 0.2, y - 0.2), (x + 0.2, y + 0.2)], [(x - 0.2, y + 0.2), (x + 0.2, y - 0.2)]], RED, 7))
        back = min(max(t - 1, 0), 1)
        names = [(p.thing_name, YELLOW, thing)]
        if self.arrives and back > 0:
            goal = self.at(0, self.seen)
            tip = (eye_at[0] + (goal[0] - eye_at[0]) * back, eye_at[1] + (goal[1] - eye_at[1]) * back)
            parts.append(dashed(eye_at, tip, PINK, 5, 0.16))
            if back >= 1:
                parts.append(ring(goal, 0.24, PINK, 5))
                if abs(self.seen - self.way[0, 1]) > 0.03:
                    names.append((p.seen_name, PINK, goal))
        parts.append(dot(thing, 0.2, YELLOW))
        parts += eye(eye_at, 0.36)
        parts += beside(names, self.left, "left")
        parts += beside([(p.eye_name, INK, (eye_at[0] + 0.4, eye_at[1]))], self.right)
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
        scene.play(live.to(2, 1.6, smooth))


class SpreadingOut(Box):
    DOTS = 144              # in the nearer window; the other one gets its part of them

    manifest = {
        "id": "spreading_out",
        "title": {"en": "The same amount over a larger area", "pl": "To samo na coraz większej powierzchni"},
        "says": {"en": "What leaves one point thins out: twice as far it covers four times the area, so each place gets a quarter.",
                 "pl": "To, co wychodzi z jednego punktu, rzednie: dwa razy dalej pokrywa cztery razy większe pole, więc każde miejsce dostaje ćwierć."},
        "always": {"en": "one small source, evenly to all sides, nothing swallowed",
                   "pl": "z jednego małego źródła równo na wszystkie strony i nic nie ginie po drodze"},
        "regime": "each place gets 1 / times squared; not for a laser, a pipe or fog",
        "good_for": ["inverse square law", "lamp further away", "light on a plant", "loudness with distance", "wifi signal", "radio", "heat of a fire", "Sun on other planets", "flash in photography", "radiation",
                     "kwadrat odległości", "lampa dalej od biurka", "światło dla roślin", "głośność z odległością", "zasięg wifi", "ciepło ogniska", "Słońce na innych planetach", "lampa błyskowa", "promieniowanie"],
        "shape": ["thinning out", "distance", "area grows with the square"],
        "params": {
            "title": TITLE,
            "times": number(1, 6, 3, "Times further", "Ile razy dalej", 0.5),
            "near_amount": number(0, 100000, 100, "Amount near by", "Ile dostaje bliższe miejsce", 1, wide=True),
            "unit": words("%", "Unit", "Jednostka", max=8),
            "source_name": words("source", "The source", "Źródło", max=20), "near_name": words("near", "The nearer place", "Bliższe miejsce", max=20),
            "far_name": words("far", "The further place", "Dalsze miejsce", max=20),
        },
        "facts": {
            "area_times": fact("times the area it covers there", "na ile razy większe pole się rozkłada"),
            "far_amount": fact("amount in the further place", "ile dostaje dalsze miejsce"),
            "part_left": fact("part of the nearer amount", "jaka to część tego, co bliżej", unit="%"),
        },
        "main": ["times", "near_amount"], "ghost": [],
        "example": {"times": 2, "near_amount": 800, "unit": "lux", "source_name": "lamp", "near_name": "30 cm away", "far_name": "60 cm away"},
    }

    def facts(self, p):
        return {"area_times": round(p.times ** 2, 2), "far_amount": round(p.near_amount / p.times ** 2, 3), "part_left": round(100 / p.times ** 2, 1)}

    def _setup(self, p):
        area = body(p)
        self.cone, side = area.split(0.62 if not narrow() else 0.56, 0.35)
        self.base = [title(p.title)]
        a = self.cone
        strip = sized(0.34) * 2.6
        self.head, a = a.cut("top", sized(0.34) * 1.5, 0.1)
        self.room = a
        # What one and the same small window catches in both places.
        self.windows = side.rows(2, 0.3) if not narrow() else side.columns(2, 0.4)
        self.strip = strip

    def _sheet(self, share, times):
        """The four corners of what the light covers at `times` the near distance, a square seen from the side."""
        a = self.room
        most = self.most
        x = a.x0 + 0.35 + (a.w - 0.35 - 0.42 * self.side * most) * times / most
        s = self.side * times * share
        return [(x + 0.42 * s * u, a.cy + s * (v + 0.22 * u)) for u, v in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5))]

    def _draw(self, p, times, done):
        a = self.room
        self.most = max(p.times, 1.6)
        self.side = a.h / (1.24 * self.most)
        source = (a.x0 + 0.35, a.cy)
        parts = []
        far, near = self._sheet(1, times), self._sheet(1, 1)
        for c in far:
            parts.append(line([source, c], YELLOW, 2.5, 0.8))
        parts.append(polygon([source, far[0], far[3]], YELLOW, 0.1))
        sheets = [(far, times)] if times < 1.02 else [(far, times), (near, 1.0)]
        for sheet, k in sheets:
            c = np.array(sheet)
            color = ORANGE if k > 1.02 else GREEN
            parts.append(polygon(sheet, color, 0.7 / k ** 1.1 + 0.08, 4, color))
            lines = []
            for j in np.arange(1, k - 0.02):        # squares as large as the near one
                f = j / k
                lines += [[c[0] + (c[1] - c[0]) * f, c[3] + (c[2] - c[3]) * f], [c[0] + (c[3] - c[0]) * f, c[1] + (c[2] - c[1]) * f]]
            if lines:
                parts.append(segments(lines, color, 2.5))
        parts += [dot(source, 0.42, YELLOW, 0.25), dot(source, 0.22, YELLOW)]
        names = [(p.source_name, YELLOW, (source[0], source[1] + 0.3))]
        parts += along([*names, ("×1", GREEN, tuple(near[3])), *([(f"×{fmt(times ** 2)}", ORANGE, tuple(far[3]))] if times > 1.02 else [])], self.head)
        for place, name, k, color in ((self.windows[0], p.near_name, 1.0, GREEN), (self.windows[1], p.far_name if done else "", times, ORANGE)):       # a place on the way is not yet that place
            parts += self._window(place, name, p, k, color)
        return parts

    def _window(self, place, name, p, k, color):
        """A window of one size: the dots in it stand as far apart as the light has spread."""
        high = sized(0.34) * 1.45
        if narrow():
            head, rest = place.cut("top", high * 1.75, 0.05)
            foot, rest = rest.cut("bottom", high, 0.05)
            s = min(rest.h, rest.w)
            box = Area(rest.cx - s / 2, rest.cy - s / 2, rest.cx + s / 2, rest.cy + s / 2)
            words_ = [label(name, 0.34, color, at=head.center, width=head.w, lines=2, weight="SemiBold"),
                      label(amount(p.near_amount / k ** 2, p.unit), 0.4, INK, at=foot.center, width=foot.w, weight="SemiBold")]
        else:
            s = min(place.h, place.w * 0.55)
            box = Area(place.x0, place.cy - s / 2, place.x0 + s, place.cy + s / 2)
            aside = Area(box.x1 + 0.2, box.y0, place.x1, box.y1)
            words_ = [label(name, 0.34, color, at=(aside.x0, aside.cy + 0.5), width=aside.w, height=1.5, align="left", weight="SemiBold"),
                      label(amount(p.near_amount / k ** 2, p.unit), 0.4, INK, at=(aside.x0, aside.cy - 0.75), width=aside.w, align="left", weight="SemiBold", height=1.1)]
        # Evenly strewn, never in rows: any number of them fills the window alike.
        count = round(self.DOTS / k ** 2) if p.near_amount > 0 else 0
        spots = [(box.x0 + 0.08 + ((0.5 + 0.7548776662 * i) % 1) * (box.w - 0.16), box.y0 + 0.08 + ((0.5 + 0.5698402910 * i) % 1) * (box.h - 0.16)) for i in range(count)]
        return [card(box, color, PANEL, 1, 3.5, 0.06), dots(spots, min(0.05, 0.018 * box.w), YELLOW), *words_]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.times, True)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t, t >= p.times - 1e-6), 1)
        scene.add(*self.base, live)
        scene.wait(0.6)
        scene.play(live.to(p.times, 3.2))
