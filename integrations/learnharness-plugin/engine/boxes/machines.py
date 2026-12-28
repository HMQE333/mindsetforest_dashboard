"""Boxes about things that hold, turn, weigh and let through: two rows joined by a slider, a lever, two wheels, a sieve."""

import math

import numpy as np

from box import *
from boxes.common import ease, same_scale
from boxes.placing import along


class MeshingRows(Box):
    LONG = 3.4              # of the slider, in the unit that everything here is drawn in

    manifest = {
        "id": "meshing_rows",
        "title": {"en": "A slider joins two rows", "pl": "Suwak spina dwa rzędy"},
        "says": {"en": "A slider joins two rows: a wedge in it spreads them, its walls press them together, and each part hooks between two others.",
                 "pl": "W środku suwaka klin rozchyla dwa rzędy, a ścianki je ściskają, więc każda część zaczepia się między dwiema z drugiego rzędu."},
        "always": {"en": "hooked behind the slider, apart ahead of it; no sideways pull frees them",
                   "pl": "za suwakiem części są spięte, przed nim osobno; ciągnięcie w bok nie wyrywa spiętej części"},
        "regime": "position > start joins, < opens; not for pairs that fit: template_copy",
        "good_for": ["zip", "zipper", "zip bag", "seam", "interlocking", "what is inside the slider", "opening and closing",
                     "suwak", "zamek błyskawiczny", "ekspres w kurtce", "woreczek strunowy", "zazębienie", "co jest w środku suwaka", "rozpinanie"],
        "shape": ["two rows joined", "moving part", "wedge", "inside of a thing"],
        "params": {
            "title": TITLE,
            "start": number(0, 100, 0, "{slider_name}: starts at, %", "{slider_name}: skąd rusza, %", 5),
            "position": number(0, 100, 60, "{slider_name}: place, %", "{slider_name}: miejsce, %", 1),
            "pull": number(0, 100, 0, "{pull_name}, %", "{pull_name}, %", 5),
            "joined_name": words("joined", "The rows behind it", "Rzędy za nim", max=22), "slider_name": words("slider", "The slider", "Suwak", max=22),
            "wedge_name": words("wedge", "What spreads them", "Co je rozchyla", max=22), "apart_name": words("apart", "The rows ahead", "Rzędy przed nim", max=22),
            "pull_name": words("pull sideways", "Pull across", "Ciągnięcie w bok", max=22),
        },
        "facts": {
            "joined": fact("hooked parts", "ile części jest spiętych"), "apart": fact("parts still apart", "ile części jest osobno"),
            "does": fact("what the slider does on its way", "co suwak robi po drodze"), "pulled_out": fact("parts that the pull frees", "ile części wyrywa ciągnięcie"),
        },
        "main": ["position", "pull"], "ghost": [],
        "example": {"position": 55, "pull": 60, "joined_name": "bump in hollow", "slider_name": "walls press", "wedge_name": "wedge spreads", "apart_name": "still open",
                    "pull_name": "tugging"},
    }
    PARTS = 30              # in both rows together, whatever the view

    def _where(self, p, position):
        """(place of every part along the rows as a share, where the slider begins and ends), all as shares of the length."""
        long = 0.29
        rear = (1 - long) * position / 100
        return (np.arange(self.PARTS) + 0.5) / self.PARTS, rear, rear + long

    @staticmethod
    def _open(share):
        """How far apart the rows are, 0 to 1, at a share of the way through the slider from its narrow end."""
        s = np.clip((np.asarray(share, dtype=float) - 0.3) / 0.6, 0, 1)
        return s * s * (3 - 2 * s)

    def facts(self, p):
        at, rear, front = self._where(p, p.position)
        gap = self._open((at - rear) / (front - rear))
        joined = int((gap <= 1e-9).sum())
        return {"joined": joined, "apart": self.PARTS - joined, "does": "joins" if p.position > p.start else "opens" if p.position < p.start else "stands still", "pulled_out": 0}

    def _setup(self, p):
        area = body(p)
        self.top, area = area.cut("top", 1.05, 0.15)
        self.low, area = area.cut("bottom", 1.05, 0.15)
        self.area = area
        self.u = min(area.h / 4.2, area.w / 7.5)            # rows apart, walls and all
        self.base = [title(p.title)]

    def _draw(self, p, position, pull):
        a, u, c = self.area, self.u, self.area.cy
        at, rear, front = self._where(p, position)
        x0, x1 = a.x0 + a.w * rear, a.x0 + a.w * front
        wide = 1.0 * u
        gap = lambda x: wide * self._open((np.asarray(x) - x0) / (x1 - x0))        # noqa: E731
        along_x = np.linspace(a.x0, a.x1, 121)
        inside = np.linspace(x0, x1, 41)
        parts = []
        body_top = np.stack([inside, c + 0.95 * u + gap(inside)], 1)
        body_low = np.stack([inside, c - 0.95 * u - gap(inside)], 1)
        parts.append(band(body_top, body_low, BLUE, 0.16))
        pitch = a.w / self.PARTS * 2
        for s in (1, -1):
            tape = np.stack([along_x, c + s * (0.62 * u + gap(along_x))], 1)
            parts += [band(tape + (0, s * 0.3 * u), tape, MUTED, 0.45), line(tape, MUTED, 4)]
        half = 0.205 * pitch
        shapes = {1: [], -1: []}
        for k, share in enumerate(at):
            s = 1 if k % 2 else -1
            x = a.x0 + a.w * share
            tilt = math.atan(float(gap(x + 0.03) - gap(x - 0.03)) / 0.06)
            # From the tape inwards; a bump on one side near the end, a hollow for the bump of the next one on the other.
            bump = 0.13 * pitch
            shape = [(0, -half), (0.4, -half), (0.5, -half + bump * 0.8), (0.6, -half), (0.82, -half * 0.75), (0.82, half * 0.75), (0.72, half + bump), (0.6, half), (0, half)]
            y = c + s * (0.62 * u + float(gap(x)))
            spun = []
            for d, w in shape:
                dx, dy = w, -s * d * u
                spun.append((x + dx * math.cos(s * tilt) - dy * math.sin(s * tilt), y + dx * math.sin(s * tilt) + dy * math.cos(s * tilt)))
            shapes[s].append(spun)
        parts += [polygons(shapes[1], YELLOW), polygons(shapes[-1], ORANGE)]
        # The walls press from outside, the wedge spreads from inside.
        for edge in (body_top, body_low):
            parts.append(line(edge - (0, 0.03 * np.sign(edge[0, 1] - c)), BLUE, 10))
        tip = [(x, max(float(gap(x)) - 0.34 * u, 0)) for x in inside]
        tip = [(x, h) for x, h in tip if h > 0]
        if len(tip) > 1:
            parts.append(polygon([(tip[0][0] - 0.1 * u, c), *[(x, c + h) for x, h in tip], *[(x, c - h) for x, h in tip[::-1]]], BLUE, 0.8, 3, BLUE))
        joined = (self._open((at - rear) / (front - rear)) <= 1e-9).sum() >= 3
        names = [(p.slider_name, BLUE, (x0 + 0.45 * (x1 - x0), float(body_top[18, 1])))]
        under = [(p.wedge_name, BLUE, (x1 - 0.12 * u, c - max(tip[-1][1] - 0.1, 0) if tip else c))]
        if joined:
            names.append((p.joined_name, YELLOW, (a.x0 + 0.72 * (x0 - a.x0) + 0.1, c + 0.3 * u)))
        if front < 0.985:
            names.append((p.apart_name, INK, ((x1 + a.x1) / 2, c + 0.62 * u + wide)))
        if pull > 0 and joined and x0 - a.x0 > 0.9:
            x, long = a.x0 + 0.35 * (x0 - a.x0) + 0.1, (0.25 + 0.75 * pull / 100) * u
            for s in (1, -1):
                parts.append(arrow((x, c + s * 0.95 * u), (x, c + s * (0.95 * u + long)), RED, 9, tip=0.3))
            under.append((p.pull_name, RED, (x, c - 0.95 * u - long)))
        return parts + along(names, self.top) + along(under, self.low)

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, p.position, p.pull)]

    def animate(self, scene, p):
        self._setup(p)
        start = p.start if abs(p.start - p.position) > 3 else 0 if p.position > 3 else 100
        live = Live(lambda v: self._draw(p, start + (p.position - start) * min(v, 1), p.pull * max(v - 1, 0)), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(1, 3.4, linear))
        scene.play(live.to(2, 1.0 if p.pull else 0.2, linear))


class LeverBalance(Box):
    sides = {"left_name": BLUE, "right_name": ORANGE, None: (YELLOW,)}
    manifest = {
        "id": "lever_balance",
        "title": {"en": "A lever: weight times distance", "pl": "Dźwignia: ciężar razy odległość"},
        "says": {"en": "What counts is weight times distance from the pivot: the side with more of it goes down, equal sides stay level.",
                 "pl": "Liczy się ciężar razy odległość od podpory: strona, która ma tego więcej, opada, a równe trzymają poziom."},
        "always": {"en": "a weightless beam, one weight or push on each side",
                   "pl": "sztywna belka na jednej podporze, po jednym ciężarze z każdej strony; sama belka nic nie waży"},
        "regime": "TIPS to the larger weight x arm, level when equal; not for both on one side",
        "good_for": ["seesaw", "lever", "crowbar", "scales", "scissors", "pliers", "crane counterweight", "torque", "moment of force", "Archimedes",
                     "huśtawka", "dźwignia", "łom", "waga", "nożyczki", "obcęgi", "żuraw", "przeciwwaga", "moment siły", "Archimedes"],
        "shape": ["balance", "turning around a point", "weight times distance"],
        "params": {
            "title": TITLE,
            "left_weight": number(0, 1000, 60, "{left_name}: weight", "{left_name}: ciężar", 1, wide=True), "left_arm": number(0, 100, 1, "{left_name}: distance", "{left_name}: odległość", 0.05, wide=True),
            "right_weight": number(0, 1000, 20, "{right_name}: weight", "{right_name}: ciężar", 1, wide=True), "right_arm": number(0, 100, 3, "{right_name}: distance", "{right_name}: odległość", 0.05, wide=True),
            "left_name": words("large weight", "On the left", "Po lewej", max=20), "right_name": words("small weight", "On the right", "Po prawej", max=20),
            "pivot_name": words("pivot", "What it turns on", "Na czym się obraca", max=18),
            "weight_unit": words("kg", "Unit", "Jednostka ciężaru", max=5), "arm_unit": words("m", "Unit", "Jednostka odległości", max=5),
        },
        "facts": {
            "left_turns": fact("weight x distance on the left", "ciężar x odległość po lewej"), "right_turns": fact("weight x distance on the right", "ciężar x odległość po prawej"),
            "level": fact("it stays level", "stoi poziomo"), "goes_down": fact("the side that goes down", "strona, która opada"),
            "level_at": fact("distance on the right at which it would be level", "odległość po prawej, przy której stałaby poziomo"),
        },
        "main": ["right_arm", "right_weight", "left_weight"], "ghost": [],
        "example": {"left_weight": 80, "left_arm": 1, "right_weight": 25, "right_arm": 3.2, "left_name": "dad", "right_name": "daughter", "pivot_name": "axle of the seesaw"},
    }

    def _turns(self, p):
        return p.left_weight * p.left_arm, p.right_weight * p.right_arm

    def _side(self, p):
        """-1 the left goes down, 1 the right, 0 level: two efforts within a hundredth of each other are the same to the eye."""
        a, b = self._turns(p)
        return 0 if abs(a - b) <= 0.01 * max(a, b) else 1 if b > a else -1

    def facts(self, p):
        a, b = self._turns(p)
        side = self._side(p)
        return {"left_turns": round(a, 2), "right_turns": round(b, 2), "level": side == 0, "goes_down": {0: None, 1: "right", -1: "left"}[side],
                "level_at": round(a / p.right_weight, 2) if p.right_weight else None}

    def _setup(self, p):
        area = body(p)
        self.head, area = area.cut("top", 1.0, 0.1)
        self.turns, self.stage = area.cut("bottom", area.h * 0.4, 0.05)
        under, self.stage = self.stage.cut("bottom", sized(0.32) * 1.45, 0.0)
        far = max(*(v for q in same_scale(self, p) for v in (q.left_arm, q.right_arm)), 1e-9)
        self.x = area.w / 2 - 0.75
        self.per = self.x / far                    # drawn length of one unit of distance
        self.most = max(*(v for q in same_scale(self, p) for v in (q.left_weight, q.right_weight)), 1e-9)
        self.floor = self.stage.y0 + 0.05
        self.pivot = (area.cx, self.floor + (self.stage.h * 0.42))
        x, y = self.pivot
        self.base = [title(p.title), line([(area.x0, self.floor), (area.x1, self.floor)], MUTED, 3), polygon([(x, y), (x - 0.42, self.floor), (x + 0.42, self.floor)], MUTED, 1),
                     label(p.pivot_name, 0.32, YELLOW, at=(x, under.cy), width=under.w * 0.6),
                     *self._effort(p)]
        self.tip = math.asin(min((y - self.floor - 0.12) / (self.x + 0.4), 0.9))

    def _effort(self, p):
        """Under each arm a sheet as long as the arm and as high as the weight: what turns the beam is its area."""
        a = self.turns
        row = sized(0.36) * 1.5
        words_, sheets = a.cut("bottom", row, 0.08)
        parts = []
        for s, weight, arm, color in ((-1, p.left_weight, p.left_arm, BLUE), (1, p.right_weight, p.right_arm, ORANGE)):
            x0, x1 = a.cx + s * 0.03, a.cx + s * (0.03 + arm * self.per)
            high = sheets.h * weight / self.most
            if weight * arm > 0:
                parts.append(polygon([(x0, sheets.y1), (x1, sheets.y1), (x1, sheets.y1 - high), (x0, sheets.y1 - high)], color, 0.45, 3, color))
            text = written_sum("{} × {}", (weight, arm), lambda a, b: a * b)
            parts.append(label(text, 0.4, color, at=(a.cx + s * a.w / 4, words_.cy), width=a.w / 2 - 0.2, weight="SemiBold"))
        return parts

    def _draw(self, p, tilt):
        """tilt: -1 the left side lies on the ground, 1 the right one."""
        x, y = self.pivot
        v = -tilt * self.tip
        way, up = np.array([math.cos(v), math.sin(v)]), np.array([-math.sin(v), math.cos(v)])
        o = np.array([x, y + 0.08])
        parts = [line([o - way * (self.x + 0.4), o + way * (self.x + 0.4)], INK, 12)]
        names = []
        for s, weight, arm, name, color in ((-1, p.left_weight, p.left_arm, p.left_name, BLUE), (1, p.right_weight, p.right_arm, p.right_name, ORANGE)):
            at = o + s * way * arm * self.per
            half = 0.14 + 0.5 * math.sqrt(weight / self.most) if weight else 0.0
            half = min(half, 0.62 if not narrow() else 0.55)
            if weight:
                foot = at + up * 0.08
                parts.append(polygon([foot - way * half, foot + way * half, foot + way * half + up * 2 * half * 0.85, foot - way * half + up * 2 * half * 0.85], color, 1))
            if clean(name):
                word = f"{name}: {amount(weight, p.weight_unit)}"
                names.append((word, color, tuple(at + up * (2 * half * 0.85 + 0.1))))
            # The arm, measured below the beam.
            if arm * self.per > 0.5:
                a, b = o - up * 0.24 + s * way * 0.12, at - up * 0.24
                parts.append(line([a, b], color, 4))
                middle = (a + b) / 2 - up * 0.34
                text = amount(arm, p.arm_unit)
                if text_width(text, 0.34, "SemiBold") < arm * self.per - 0.3:
                    parts.append(label(text, 0.34, color, at=middle, width=arm * self.per, weight="SemiBold"))
        left, right = self.head.columns(2, 0.3)
        parts += along(names[:1], left) + along(names[1:], right)
        parts.append(dot(self.pivot, 0.13, YELLOW))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self._side(p))]

    def animate(self, scene, p):
        self._setup(p)
        side = self._side(p)
        live = Live(lambda v: self._draw(p, v), 0)
        scene.add(*self.base, live)
        scene.wait(0.8)
        if side:
            scene.play(live.to(side, 2.4, smooth))
        else:               # it sways a little and comes back
            sway = Live(lambda v: self._draw(p, 0.35 * math.sin(2 * math.pi * 2 * v) * (1 - v)), 0)
            scene.remove(live)
            scene.add(sway)
            scene.play(sway.to(1, 2.6, linear))


class TurningWheels(Box):
    sides = {"first_name": BLUE, "second_name": ORANGE}
    manifest = {
        "id": "turning_wheels",
        "title": {"en": "Two wheels turn each other", "pl": "Dwa koła obracają się nawzajem"},
        "says": {"en": "Fewer teeth turn faster and with less force; what is gained in speed is lost in force.",
                 "pl": "Koło, które ma mniej zębów, obraca się szybciej, ale słabiej; ile zyskuje na szybkości, tyle traci na sile."},
        "always": {"en": "nothing slips; speed x force is the same on both",
                   "pl": "ząb za ząb, nic się nie ślizga; szybkość razy siła jest na obu taka sama, tarcie pominięte"},
        "regime": "chain: same way round, else opposite; not for one wheel",
        "good_for": ["gears", "bicycle gears", "gearbox", "clock wheels", "hill on a bike", "belt drive", "hand drill", "winch", "transmission", "watermill",
                     "przerzutki", "rower pod górę", "skrzynia biegów", "zębatki", "przekładnia", "zegar", "łańcuch", "pasek klinowy", "wiertarka", "młyn"],
        "shape": ["turning", "ratio", "speed against force"],
        "params": {
            "title": TITLE,
            "first_teeth": integer(8, 60, 40, "{first_name}: teeth", "{first_name}: zęby"), "second_teeth": integer(8, 60, 20, "{second_name}: teeth", "{second_name}: zęby"),
            "first_turns": number(0, 10000, 60, "{first_name}: turns", "{first_name}: obroty", 1, wide=True), "chain": switch(False, "Chain or belt", "Łączy je łańcuch albo pasek"),
            "first_name": words("first wheel", "The wheel that drives", "Koło, które napędza", max=20), "second_name": words("second wheel", "The wheel that is driven", "Koło napędzane", max=20),
            "turns_name": words("turns", "Word for turns", "Słowo: obroty", max=16), "force_name": words("turning force", "Word for the turning force", "Słowo: siła obrotu", max=16),
        },
        "facts": {
            "second_turns": fact("turns of the second wheel", "obroty drugiego koła"), "faster": fact("times faster than the first", "ile razy szybciej niż pierwsze"),
            "force_times": fact("times the turning force of the first", "ile razy większa siła obrotu niż na pierwszym"), "same_way": fact("both turn the same way", "oba kręcą się w tę samą stronę"),
        },
        "main": ["second_teeth", "first_teeth", "first_turns"], "ghost": [],
        "example": {"first_teeth": 44, "second_teeth": 16, "first_turns": 60, "chain": True, "first_name": "at the pedals", "second_name": "at the wheel", "turns_name": "turns a minute",
                    "force_name": "turning force"},
    }

    def _ratio(self, p):
        return p.first_teeth / p.second_teeth

    def facts(self, p):
        k = self._ratio(p)
        return {"second_turns": round(p.first_turns * k, 2), "faster": round(k, 3), "force_times": round(1 / k, 3), "same_way": p.chain}

    def _setup(self, p):
        area = body(p)
        self.foot, area = area.cut("bottom", 2.0 if narrow() else 1.75, 0.15)
        self.ratio = self._ratio(p)
        # One tooth is as wide on both wheels, or they would not fit.
        apart = 1.3 if p.chain else 0.0             # clear space between the wheels, in the picture
        pairs = [(q.first_teeth, q.second_teeth) for q in same_scale(self, p)]
        size = min(min((area.h / 2 - 0.12) / (max(pair) / 2 + 1), (area.w - apart - 0.2) / (sum(pair) + 2)) for pair in pairs)
        self.size = size = min(size, 0.26)
        self.r1, self.r2 = p.first_teeth * size / 2, p.second_teeth * size / 2
        long = 2 * self.r1 + 2 * self.r2 + apart + 2 * size
        if p.chain:
            apart += max(area.w * 0.7 - long, 0) * 0.6
            long = 2 * self.r1 + 2 * self.r2 + apart + 2 * size
        x = area.cx - long / 2 + size + self.r1
        self.o1, self.o2 = np.array([x, area.cy]), np.array([x + self.r1 + self.r2 + apart, area.cy])
        self.base = [title(p.title)]

    def _wheel(self, o, r, teeth, turn, color):
        """A toothed wheel with spokes, and one mark on it by which its turns are counted."""
        m = self.size
        out = []
        for k in range(teeth):
            a = turn + 2 * math.pi * k / teeth
            for share, height in ((-0.27, -0.95), (-0.13, 0.85), (0.13, 0.85), (0.27, -0.95)):
                v = a + 2 * math.pi * share / teeth
                out.append((o[0] + (r + height * m) * math.cos(v), o[1] + (r + height * m) * math.sin(v)))
        # Filled from the middle outwards: one polygon with a hundred corners would be a pile of long triangles.
        fine = np.linspace(0, 2 * np.pi, 73)
        disc = np.stack([o[0] + (r - 0.9 * m) * np.cos(fine), o[1] + (r - 0.9 * m) * np.sin(fine)], 1)
        teeth_ = [out[4 * k:4 * k + 4] for k in range(teeth)]
        dull = mix(BG, color, 0.55)
        inner = r - 0.9 * m
        mark = np.array([math.cos(turn), math.sin(turn)])
        return [polygons(teeth_, dull), ellipse(o, inner, color=dull, opacity=1), line(disc, color, 2.5), line([o, o + mark * inner * 0.92], INK, 8), dot(o + mark * inner * 0.8, max(inner * 0.13, 0.06), INK),
                dot(o, max(inner * 0.12, 0.06), INK)]

    def _turned(self, p, turn):
        """The angles at which both wheels stand once the first one has gone so far. Where they touch, a tooth of one stands in a
        gap of the other; the mark of the second starts at the tooth nearest to its top."""
        k, z2, first = self.ratio, p.second_teeth, math.pi / 2 - turn
        if p.chain:
            return first, math.pi / 2 - turn * k
        step, zero = 2 * math.pi / z2, math.pi + math.pi / z2 - k * math.pi / 2
        return first, math.pi + math.pi / z2 - k * first + step * round((math.pi / 2 - zero) / step)

    def _draw(self, p, turn, done):
        """turn: how far the first wheel has gone, in radians, with the clock."""
        k, z2 = self.ratio, p.second_teeth
        first, second = self._turned(p, turn)
        parts = self._chain(turn) if p.chain else []
        parts += self._wheel(self.o1, self.r1, p.first_teeth, first, BLUE) + self._wheel(self.o2, self.r2, z2, second, ORANGE)
        ways = ((self.o1, self.r1, BLUE, -1), (self.o2, self.r2, ORANGE, -1 if p.chain else 1))
        for o, r, color, way in ways:
            reach = r * 0.55
            angle = np.linspace(-0.55, -2.4, 24) if way < 0 else np.linspace(-2.4, -0.55, 24)
            if reach > 0.25:
                parts.append(arrow_on([(o[0] + reach * math.cos(v), o[1] + reach * math.sin(v)) for v in angle], INK, 4, 0.2))
        a, b = self.foot.columns(2, 0.3)
        speed = lambda v: fmt(v)          # noqa: E731
        for place, name, color, turns, force in ((a, p.first_name, BLUE, p.first_turns, 1.0), (b, p.second_name, ORANGE, p.first_turns * k, 1 / k)):
            rows = place.rows(3)
            parts.append(label(name, 0.38, color, at=rows[0].center, width=place.w, weight="SemiBold"))
            parts.append(reading(p.turns_name, speed(turns), 0.36, INK, at=rows[1].center, width=place.w))
            parts.append(reading(p.force_name, f"×{fmt(force)}", 0.36, INK, at=rows[2].center, width=place.w))
        return parts

    def _chain(self, turn):
        """The two straight parts and the ways round the wheels, with links that run along."""
        d = float(self.o2[0] - self.o1[0])
        v = math.asin(min(max((self.r1 - self.r2) / d, -1), 1))
        m = self.size
        angles1, angles2 = np.linspace(math.pi / 2 - v, 3 * math.pi / 2 + v, 30), np.linspace(-math.pi / 2 + v, math.pi / 2 - v, 20)
        loop = [self.o1 + (self.r1 + 0.35 * m) * np.array([math.cos(a), math.sin(a)]) for a in angles1] + [self.o2 + (self.r2 + 0.35 * m) * np.array([math.cos(a), math.sin(a)]) for a in angles2]
        loop = np.array([*loop, loop[0]])
        at = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(loop, axis=0).T))])
        n = max(8, int(at[-1] / 0.3))
        # The loop is listed against the clock and the wheels turn with it.
        run = (np.arange(n) / n * at[-1] - turn * self.r1) % at[-1]
        links = [(float(np.interp(s, at, loop[:, 0])), float(np.interp(s, at, loop[:, 1]))) for s in run]
        return [line(loop, MUTED, 9), dots(links, 0.065, YELLOW)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 2 * math.pi * self._rounds(p), True)]

    def _rounds(self, p):
        """So many rounds of the first wheel that neither one races in the film."""
        return 0.0 if p.first_turns == 0 else 1.0 if self._ratio(p) <= 3 else 0.5

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda v: self._draw(p, v, False), 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        scene.play(live.to(2 * math.pi * self._rounds(p), 4, linear))


class SieveBySize(Box):
    manifest = {
        "id": "sieve_by_size",
        "title": {"en": "What fits through the holes", "pl": "Co mieści się w otworach"},
        "says": {"en": "A wall with holes: what is smaller than a hole goes through, what is larger stays in front of it.",
                 "pl": "Ściana z otworami: co mniejsze od otworu, przechodzi, co większe, zostaje przed nią."},
        "always": {"en": "only size decides",
                   "pl": "decyduje tylko wielkość, nie rodzaj ani ładunek; nic się nie zmienia; bardzo różne wielkości są narysowane bliżej siebie"},
        "regime": "through when size < hole; not for a wall that chooses by kind",
        "good_for": ["filter", "sieve", "kidney", "coffee filter", "face mask", "water filter", "membrane", "gut wall", "dialysis", "spaghetti strainer", "dust",
                     "filtr", "sito", "nerka", "filtr do kawy", "maseczka", "filtr do wody", "membrana", "błona", "dializa", "durszlak", "kurz"],
        "shape": ["filter", "barrier", "sorting by size"],
        "params": {
            "title": TITLE,
            "hole": number(0.001, 10000, 5, "{wall_name}: hole", "{wall_name}: wielkość otworu", 0.1, wide=True),
            "names": items(["water", "salt", "protein", "cell"], "What comes", "Co nadpływa", 1, 5, max=16),
            "sizes": items([0.3, 0.7, 7, 70], "Their sizes", "Jak duże są", 1, 5, item="number"),
            "unit": words("", "Unit", "Jednostka", max=6),
            "wall_name": words("filter", "The wall with holes", "Ściana z otworami", max=14), "stays_name": words("stays", "What does not pass", "Co nie przechodzi", max=16),
            "passes_name": words("passes", "What passes", "Co przechodzi", max=12),
        },
        "facts": {
            "passes": fact("what goes through", "co przechodzi"), "stays": fact("what stays in front", "co zostaje przed ścianą"),
            "kinds_through": fact("kinds that go through", "ile rodzajów przechodzi"), "largest_through": fact("size of the largest that passes", "wielkość największego, które przechodzi"),
        },
        "main": ["hole"], "ghost": [],
        "example": {"hole": 6, "names": ["water", "sugar", "protein", "blood cell"], "sizes": [0.3, 0.9, 7, 7000], "unit": "nm", "wall_name": "kidney sieve", "stays_name": "stays in blood",
                    "passes_name": "goes on"},
    }

    @staticmethod
    def _things(p):
        n = min(len(p.names), len(p.sizes))
        return [(p.names[k], max(float(p.sizes[k]), 0.0)) for k in range(n)]

    def facts(self, p):
        things = self._things(p)
        through = [(n, s) for n, s in things if s < p.hole]
        return {"passes": ", ".join(n for n, _ in through) or None, "stays": ", ".join(n for n, s in things if s >= p.hole) or None,
                "kinds_through": len(through), "largest_through": max((s for _, s in through), default=None)}

    def _setup(self, p):
        area = body(p)
        self.things = self._things(p)
        head, area = area.cut("top", sized(0.36) * 1.5, 0.1)
        foot, area = area.cut("bottom", sized(0.36) * 1.5, 0.1)
        names, field = area.cut("left", area.w * (0.34 if narrow() else 0.22), 0.1)
        self.lanes = field.rows(len(self.things), 0.1)
        self.wall = field.x0 + field.w * 0.56
        lane = self.lanes[0].h
        # Drawn sizes: true to scale while that can be seen, else all closer together, in their order.
        given = [v for q in same_scale(self, p) for v in [s for _, s in self._things(q) if s > 0] + [q.hole]]
        big, small = max(given), min(given)
        most, least = min(lane * 0.74, 1.25), 0.13
        power = min(1.0, math.log(most / least) / math.log(big / small)) if big / small > most / least else 1.0
        self.drawn = lambda s: most * (max(s, small * 0.5) / big) ** power        # noqa: E731
        self.base, self.tints = [title(p.title)], named_colors([name for name, _ in self.things], self.versus.p.names if self.versus and self.versus.halves else ())
        hole = self.drawn(p.hole)
        half = 0.14
        for r in self.lanes:
            low, high = r.y0 - 0.05, r.y1 + 0.05
            self.base += [card(Area(self.wall - half, r.cy + hole / 2, self.wall + half, high), MUTED, MUTED, 1, 0, 0.05), card(Area(self.wall - half, low, self.wall + half, r.cy - hole / 2), MUTED, MUTED, 1, 0, 0.05)]
        for (name, size), r, k in zip(self.things, self.lanes, range(9)):
            row = Area(names.x0, r.y0, names.x1, r.y1)
            text = label(name, 0.36, readable(self.tints[k]), width=row.w, height=max(r.h - sized(0.32) * 1.35, 0.45), align="left", weight="SemiBold")
            value = label(amount(size, p.unit), 0.32, MUTED, width=row.w, align="left")
            high = text.get_height() + 0.1 + value.get_height()
            text.shift(np.array([row.x0, r.cy + high / 2 - text.get_height() / 2, 0]))
            value.shift(np.array([row.x0, r.cy - high / 2 + value.get_height() / 2, 0]))
            self.base += [text, value]
        self.field = field
        hole_text = f"{p.wall_name}: {amount(p.hole, p.unit)}" if clean(p.wall_name) else amount(p.hole, p.unit)
        reach = 2 * min(self.wall - foot.x0, foot.x1 - self.wall)
        self.base += [label(p.stays_name, 0.36, RED, at=(self.wall - 0.4, head.cy), width=self.wall - 0.4 - head.x0, align="right", weight="SemiBold"),
                      label(p.passes_name, 0.36, GREEN, at=(self.wall + 0.4, head.cy), width=head.x1 - self.wall - 0.4, align="left", weight="SemiBold"),
                      label(hole_text, 0.36, INK, at=(self.wall, foot.cy), width=reach, weight="SemiBold")]

    def _draw(self, p, t):
        """0 to 1: everything drifts to the right."""
        f, parts = self.field, []
        for k, ((_, size), r) in enumerate(zip(self.things, self.lanes)):
            d = self.drawn(size)
            step = max(d * 1.04, 0.3)
            count = min(6, max(2, int((self.wall - 0.14 - f.x0) / step)))
            passes = size < p.hole
            spots = []
            for j in range(count):          # j = 0 is in front
                # On the way they keep clear of each other too.
                apart = max((self.wall - f.x0 - d - 0.4) * 0.6 / max(count - 1, 1), step)
                start = f.x0 + d / 2 + 0.03 + min(apart, (self.wall - 0.2 - f.x0 - d) / max(count - 1, 1)) * (count - 1 - j)
                if passes:
                    room = f.x1 - self.wall - 0.3 - d
                    end = f.x1 - d / 2 - 0.08 - min(room / max(count - 1, 1), max(step, 0.42)) * j
                else:
                    end = self.wall - 0.17 - d / 2 - step * j
                x = start + (end - start) * ease(min(max(t * 1.35 - 0.35 * j / count, 0), 1))
                spots.append((max(x, f.x0 + d / 2), r.cy))
            parts.append(dots(spots, d / 2, seen_tone(self.tints[k])))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 1)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.6)
        scene.play(live.to(1, 3.2, linear))
