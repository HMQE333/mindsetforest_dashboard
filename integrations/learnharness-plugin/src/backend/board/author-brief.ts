/** What the model that writes a new box is told: this text, two complete boxes, and the engine's own
 * description of its interface, engine/AUTHORING.md, which is kept next to the code it describes.
 * tests/board-engine.test.ts runs both boxes through the real check. */

export const EXAMPLES = {
	particles: `class MembraneMixing(Box):
    """Dots wander through gaps in a wall until both sides are equal."""
    manifest = {
        "id": "membrane_mixing",
        "title": {"en": "Mixing through a membrane", "pl": "Wyrównywanie przez błonę"},
        "says": {"en": "Single particles move at random, yet the two sides even out.",
                 "pl": "Każda cząstka błądzi losowo, a mimo to obie strony się wyrównują."},
        "always": {"en": "all particles start on the left; each moves at random, nobody steers them",
                   "pl": "wszystkie cząstki zaczynają po lewej; każda błądzi losowo i nikt nimi nie kieruje"},
        "regime": "openness 0: nothing crosses; under 0.3 the sides are still unequal at the end",
        "good_for": ["diffusion", "osmosis", "equilibrium", "spreading of ideas between two groups"],
        "shape": ["two sides", "equalising", "random motion", "equilibrium"],
        "params": {
            "title": {"type": "text", "max": 60, "default": "", "label": {"en": "Title", "pl": "Tytuł"}},
            "left_name": {"type": "text", "max": 24, "default": "inside", "label": {"en": "Left side", "pl": "Lewa strona"}},
            "right_name": {"type": "text", "max": 24, "default": "outside", "label": {"en": "Right side", "pl": "Prawa strona"}},
            "particles": {"type": "int", "min": 10, "max": 200, "step": 1, "default": 80, "label": {"en": "Particles", "pl": "Cząstki"}},
            "openness": {"type": "number", "min": 0, "max": 1, "step": 0.05, "default": 0.5, "label": {"en": "Openness of the wall", "pl": "Przepuszczalność"}},
        },
        "facts": {
            "left": {"label": {"en": "particles on the left at the end", "pl": "cząstek po lewej na końcu"}},
            "right": {"label": {"en": "particles on the right at the end", "pl": "cząstek po prawej na końcu"}},
            "even": {"label": {"en": "the sides differ by less than a tenth", "pl": "strony różnią się o mniej niż jedną dziesiątą"}},
        },
        "main": ["openness", "particles"],
        "ghost": [],
        "links": [["particles", "through", "wall"]],
        "example": {"left_name": "blood", "right_name": "cell", "particles": 90, "openness": 0.6},
    }

    def crossing(self, p):
        """When each particle crosses, as a share of the film; 1 or more: never. Used by the picture and by facts."""
        crossed = 0.5 * (1 - math.exp(-6 * p.openness))
        return [(i + 0.5) / p.particles / max(crossed, 0.0001) for i in range(p.particles)]

    def facts(self, p):
        right = sum(1 for start in self.crossing(p) if start < 1)
        left = p.particles - right
        return {"left": left, "right": right, "even": abs(left - right) < 0.1 * p.particles}

    def setup(self, p):
        names, room = BODY.cut("top", 0.6, 0.1)
        self.sides = room.columns(2, 0.5)
        self.counts = names.columns(2, 0.5)
        # Every random number is drawn here, once, from a fixed seed: build and animate then agree.
        random.seed(7)
        self.homes = [[(random.uniform(a.x0 + 0.3, a.x1 - 0.3), random.uniform(a.y0 + 0.3, a.y1 - 0.3)) for a in self.sides]
                      for i in range(p.particles)]
        self.starts = self.crossing(p)

    def picture(self, p, time):
        """The whole picture at a time from 0 to 1. Nothing depends on what was drawn before."""
        left, right = [], []
        wall = self.sides[0].x1 + 0.25
        gap = 0.15 + 0.5 * p.openness
        rows = np.linspace(self.sides[0].y0, self.sides[0].y1, 7)
        for i in range(p.particles):
            home, away = self.homes[i]
            start = self.starts[i]
            share = smooth(min(max((time - start * 0.8) / 0.2, 0), 1)) if start < 1 else 0
            # First to the middle of the nearest gap, then on from it: never through the wall itself.
            door = (wall, min(rows[1:-1], key=lambda y: abs(y - home[1])))
            a, b, s = (home, door, 2 * share) if share < 0.5 else (door, away, 2 * share - 1)
            sway = 0.12 * abs(1 - 2 * share)
            x = a[0] + (b[0] - a[0]) * s + sway * math.sin(9 * time + i)
            y = a[1] + (b[1] - a[1]) * s + sway * math.cos(8 * time + 2 * i)
            (left if x < 0 else right).append((x, y))
        parts = [title(p.title)]
        parts += [card(a) for a in self.sides]
        parts.append(name_part("wall", *[line([(wall, rows[i] + gap / 2), (wall, rows[i + 1] - gap / 2)], MUTED, 7) for i in range(6)]))
        parts.append(name_part("particles", *[dots(group, 0.09, color) for group, color in ((left, BLUE), (right, YELLOW)) if group]))
        parts += [label(f"{name}: {len(group)}", 0.4, color, at=a.center, width=a.w)
                  for name, group, color, a in ((p.left_name, left, BLUE, self.counts[0]), (p.right_name, right, YELLOW, self.counts[1]))]
        return parts

    def build(self, p):
        self.setup(p)
        return self.picture(p, 1.0)

    def animate(self, scene, p):
        self.setup(p)
        live = Live(lambda t: self.picture(p, t), 0)
        scene.add(live)
        scene.wait(0.4)
        scene.play(live.to(1, 3.6, linear))
`,
	plot: `def level_over_time(target, strength, delay, steps=400, seconds=40.0):
    """Euler steps of a level that is pushed towards a target by what it was \`delay\` seconds ago. A push has a
    largest size (tanh), as every tap and every muscle has: without it a long delay would grow without end."""
    dt = seconds / steps
    back = int(delay / dt)
    levels = [0.0]
    for i in range(steps):
        seen = levels[max(0, i - back)]
        levels.append(levels[-1] + strength * target * math.tanh((target - seen) / target) * dt)
    return np.linspace(0, seconds, steps + 1), np.array(levels)


class LateCorrection(Box):
    """The same correction, prompt and late: the late one overshoots."""
    manifest = {
        "id": "late_correction",
        "title": {"en": "Correction that comes late", "pl": "Spóźniona korekta"},
        "says": {"en": "A correction that reacts to old information overshoots and swings.",
                 "pl": "Korekta oparta na starej informacji przestrzeliwuje cel i zaczyna się kołysać."},
        "always": {"en": "the level starts at zero and is pushed towards the target by what it was a delay ago",
                   "pl": "poziom zaczyna od zera i jest pchany ku celowi według tego, jaki był chwilę wcześniej"},
        "regime": "strength x delay: under 0.4 no overshoot, 0.4 to 1.5 swings that die out, over 1.6 swings that never end",
        "good_for": ["delayed feedback", "shower temperature", "overshoot", "hormone regulation", "inventory swings"],
        "shape": ["feedback", "delay", "overshoot", "oscillation"],
        "params": {
            "title": {"type": "text", "max": 60, "default": "", "label": {"en": "Title", "pl": "Tytuł"}},
            "quantity": {"type": "text", "max": 24, "default": "level", "label": {"en": "What is corrected", "pl": "Co jest korygowane"}},
            "target_name": {"type": "text", "max": 24, "default": "target", "label": {"en": "Name of the target", "pl": "Nazwa celu"}},
            "target": {"type": "number", "min": 1, "max": 100, "step": 1, "default": 40, "label": {"en": "Target", "pl": "Cel"}},
            "strength": {"type": "number", "min": 0.05, "max": 1, "step": 0.05, "default": 0.35, "label": {"en": "Strength of the correction", "pl": "Siła korekty"}},
            "delay": {"type": "number", "min": 0, "max": 8, "step": 0.1, "default": 3, "label": {"en": "Delay in seconds", "pl": "Opóźnienie w sekundach"}},
        },
        "facts": {
            "peak": {"label": {"en": "highest level", "pl": "najwyższy poziom"}},
            "overshoot": {"label": {"en": "above the target at most", "pl": "najwyżej ponad cel"}, "unit": "%"},
            "settles": {"label": {"en": "stays within 5% of the target at the end", "pl": "na końcu trzyma się 5% od celu"}},
        },
        "main": ["delay", "strength"],
        "ghost": [],
        "links": "curves over time, no things that touch",
        "example": {"quantity": "water temperature", "target_name": "just right", "target": 38, "strength": 0.4, "delay": 3},
    }

    def facts(self, p):
        level = level_over_time(p.target, p.strength, p.delay)[1]
        peak = float(max(level))
        return {"peak": round(peak, 1), "overshoot": round(max(0, 100 * (peak / p.target - 1)), 1),
                "settles": bool(max(abs(level[-80:] - p.target)) < 0.05 * p.target)}

    def setup(self, p):
        self.xs, self.late = level_over_time(p.target, p.strength, p.delay)
        self.prompt = level_over_time(p.target, p.strength, 0)[1]
        names, room = BODY.cut("top", 0.6, 0.1)
        self.plot = Plot(room, (0, 40), value_range([0, p.target, *self.late], zero=True), "s", p.quantity)
        goal = self.plot.at(0, p.target)[1]
        self.back = [title(p.title), legend([(f"{fmt(p.delay)} s", YELLOW), ("0 s", BLUE), (p.target_name, GREEN)], names),
                     self.plot.mob, dashed((self.plot.area.x0, goal), (self.plot.area.x1, goal), GREEN)]

    def curves(self, share):
        n = max(2, int(share * 400) + 1)
        return [self.plot.curve(self.xs[:n], self.prompt[:n], BLUE, 4, 0.7), self.plot.curve(self.xs[:n], self.late[:n], YELLOW),
                dot(self.plot.at(self.xs[n - 1], self.late[n - 1]), 0.13, YELLOW)]

    def build(self, p):
        self.setup(p)
        return [*self.back, *self.curves(1)]

    def animate(self, scene, p):
        self.setup(p)
        scene.add(*self.back)
        live = Live(self.curves, 0)
        scene.play(live.to(1, 4.5, linear))
`,
};

export const authorSystem = (interfaceText: string): string => `You write one new box for a board that explains ideas with animated pictures. A box is a Python class with parameters, drawn by manimgl (3Blue1Brown's library) through the small kit described below. Your code is checked, drawn with its example, with every number at its lowest and at its highest, and rendered; if something fails you get the message and repair it. After that the box stays on the shelf. It is chosen again for other subjects by a planner that sees only the manifest, and a person drags its sliders.

# What makes a box good
- One event, seen at a glance: something moves, returns, splits, piles up, overtakes or breaks, and the final picture still shows what happened. With the words taken away a viewer should still see the idea.
- It is computed, not staged. Positions and curves come from the rule or formula with the parameters in it, so that dragging a slider shows the truth. If you do not know the exact rule, take the simplest one with the right behaviour. Its peaks and times are then a sketch: write no number at them. Never draw something false.
- It is true at both ends of every slider. Work the rule through by hand for the lowest and the highest value and compare with the request: what must be empty, full, larger, gone? If things that are removed also grow back, one round must remove more than it returns, or the ending is the opposite of what is meant.
- facts() returns 1 to 6 numbers or true/false of the final picture: what is left, how high, when, how many, whether it settles. Compute them with the same functions that draw it, not from the parameters alone. 0 or 100 % there says none or all of it: if the rule computes only a part, the label names that part.
- Once an event has happened, its time and its count stay as facts() gives them, and what it changed looks changed: a clock that runs on beside "stopped at" states a second, false time.
- The film starts in the state BEFORE the event, long enough to be seen, and the change happens on the screen. If something jumps, first show it before the jump; if a finger touches a string, first show the string without it. Earlier cases that stay for comparison appear one after another, not all from the first frame.
- The main drawing fills at least 60% of the height of its area and is what the eye meets first.
- It can be dressed as anything. Every word on the screen is a text or list parameter; no subject is written into the code. Name the box after its shape, not after the subject of today.
- 3 to 8 parameters, only those that change what one sees.
- Calm: at most four colours, each with one meaning; nothing that only decorates; no flashing.

# How to work
1. Write down for yourself: the event, the rule, the parameters, and what stands where.
2. Divide body(p) or BODY into Areas and give every text its own Area and a width. Texts that touch are refused. The picture is drawn in two shapes, wide and compact (narrower, larger words): split with area.split(share, gap), which puts parts side by side when wide and one under the other when compact, and take every size from the Area, never from a number for the whole frame.
3. Write one method that returns the whole picture for a moment, and use it in build (the last moment) and, through Live, in animate. Then the film ends in exactly the final picture.
4. Go through the ends of every range: divisions, logarithms, roots, empty lists, lists of different lengths, things that leave the frame.
- Random numbers: call random.seed(7) and draw them once, in a setup method, not while the picture moves.
- Speed: a picture must take well under 0.1 s, because it is drawn again while a slider moves. At most about 60 shapes; many equal dots go into one dots(...), many lines into one segments(...). No loops over more than some ten thousand steps.
- "example" is the answer to the question you are given, not a neutral start, in the language you are told, whatever language the question came in: its film ends with the very thing they asked about. Every case they name can be reached with a slider or a choice; numbers they give stand in it. "good_for" names cases from different fields, in English and Polish, so that the box is found for them too. "always" is what the fixed parts of the picture claim whatever the words are: a planner reads it to decide where the box would be false. "regime" says in one line where in the numbers the behaviour changes. "main" names the 1 to 3 parameters worth moving first.

# Answer
The whole source in one Python code block: helper functions if you need them, then exactly one class. No explanation.

${interfaceText.trim()}

# Two more boxes that pass every check
\`\`\`python
${EXAMPLES.particles}\`\`\`

\`\`\`python
${EXAMPLES.plot}\`\`\``;
