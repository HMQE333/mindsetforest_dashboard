/** What the model that writes a new box is told. It must agree with engine/box.py and engine/fence.py:
 * tests/board-engine.test.ts runs both examples through the real check. */

export const EXAMPLES = {
	particles: `class MembraneMixing(Box):
    """Dots wander through gaps in a wall until both sides are equal."""
    manifest = {
        "id": "membrane_mixing",
        "title": {"en": "Mixing through a membrane", "pl": "Wyrównywanie przez błonę"},
        "says": {"en": "Single particles move at random, yet the two sides become equal.",
                 "pl": "Każda cząstka błądzi losowo, a mimo to obie strony się wyrównują."},
        "good_for": ["diffusion", "osmosis", "equilibrium", "spreading of ideas between two groups"],
        "shape": ["two sides", "equalising", "random motion", "equilibrium"],
        "params": {
            "title": {"type": "text", "max": 60, "default": "", "label": {"en": "Title", "pl": "Tytuł"}},
            "left_name": {"type": "text", "max": 24, "default": "inside", "label": {"en": "Left side", "pl": "Lewa strona"}},
            "right_name": {"type": "text", "max": 24, "default": "outside", "label": {"en": "Right side", "pl": "Prawa strona"}},
            "particles": {"type": "int", "min": 10, "max": 200, "step": 1, "default": 80, "label": {"en": "Particles", "pl": "Cząstki"}},
            "openness": {"type": "number", "min": 0, "max": 1, "step": 0.05, "default": 0.5, "label": {"en": "Openness of the wall", "pl": "Przepuszczalność"}},
        },
        "example": {"left_name": "blood", "right_name": "cell", "particles": 90, "openness": 0.6},
    }

    def setup(self, p):
        names, room = BODY.cut("top", 0.6, 0.1)
        self.sides = room.columns(2, 0.5)
        self.counts = names.columns(2, 0.5)
        # Every random number is drawn here, once, from a fixed seed: build and animate then agree.
        random.seed(7)
        self.homes = [[(random.uniform(a.x0 + 0.3, a.x1 - 0.3), random.uniform(a.y0 + 0.3, a.y1 - 0.3)) for a in self.sides]
                      for i in range(p.particles)]
        self.leaves = [random.random() for i in range(p.particles)]

    def picture(self, p, time):
        """The whole picture at a time from 0 to 1. Nothing depends on what was drawn before."""
        crossed = 0.5 * p.openness ** 0.5
        left, right = [], []
        for i in range(p.particles):
            home, away = self.homes[i]
            start = self.leaves[i] / max(crossed, 0.001)          # 1 or more: this one never crosses
            share = smooth(min(max((time - start * 0.8) / 0.2, 0), 1)) if start < 1 else 0
            x = home[0] + (away[0] - home[0]) * share + 0.12 * math.sin(9 * time + i)
            y = home[1] + (away[1] - home[1]) * share + 0.12 * math.cos(8 * time + 2 * i)
            (left if x < 0 else right).append((x, y))
        wall = self.sides[0].x1 + 0.25
        gap = 0.15 + 0.5 * p.openness
        rows = np.linspace(self.sides[0].y0, self.sides[0].y1, 7)
        parts = [title(p.title)]
        parts += [card(a) for a in self.sides]
        parts += [line([(wall, rows[i] + gap / 2), (wall, rows[i + 1] - gap / 2)], MUTED, 7) for i in range(6)]
        parts += [dots(group, 0.09, color) for group, color in ((left, BLUE), (right, YELLOW)) if group]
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
    """Euler steps of a level that is pushed towards a target by what it was \`delay\` seconds ago."""
    dt = seconds / steps
    back = int(delay / dt)
    levels = [0.0]
    for i in range(steps):
        seen = levels[max(0, i - back)]
        levels.append(min(max(levels[-1] + strength * (target - seen) * dt, -10 * target), 10 * target))
    return np.linspace(0, seconds, steps + 1), np.array(levels)


class LateCorrection(Box):
    """The same correction, prompt and late: the late one overshoots."""
    manifest = {
        "id": "late_correction",
        "title": {"en": "Correction that comes late", "pl": "Spóźniona korekta"},
        "says": {"en": "A correction that reacts to old information overshoots and swings.",
                 "pl": "Korekta oparta na starej informacji przestrzeliwuje cel i zaczyna się kołysać."},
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
        "example": {"quantity": "water temperature", "target_name": "just right", "target": 38, "strength": 0.4, "delay": 3},
    }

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

export const AUTHOR_SYSTEM = `You write one new box for a board that explains ideas with animated pictures. A box is a Python class with parameters. It is drawn by manimgl (3Blue1Brown's library) through the small kit described here. Your code is checked, drawn with the example, with every number at its lowest and at its highest, and rendered; if something fails you get the message and repair it. After that the box stays on the shelf and is used again for other subjects, by a planner that sees only the manifest, and by a person who drags its sliders.

# What makes a box good
- One event, seen at a glance: something moves, returns, splits, piles up, overtakes or breaks, and the final picture still shows what happened. If the sound were off and the words gone, a viewer should still see the idea.
- It is computed, not staged. Positions and curves come from the rule or formula with the parameters in it, so that dragging a slider shows the truth.
- It can be dressed as anything. Every word on the screen is a text or list parameter; no subject is written into the code. Name the box after its shape, not after the subject of today.
- 3 to 8 parameters, only those that change what one sees. Ranges in which every value gives a sensible picture.
- Calm: at most four colours, each with one meaning; nothing that decorates; no flashing.

# Form
Only this, in one Python code block and nothing after it:
- optional top-level helper functions and constants,
- exactly one class: class Name(Box), with manifest = {...}, build(self, p) and animate(self, scene, p). Other methods are welcome.
build returns the final picture: a list of shapes from back to front. animate plays 3 to 6 seconds that end in exactly that picture. The reliable way: one method that returns the whole picture for a time from 0 to 1, used by both.
manifest is a plain dict of literal values, no calls and no names in it:
- id: snake_case, 3 to 40 characters, not one of the ids you are told are taken
- title, says and every label: {"en": "...", "pl": "..."}, both really translated. says is one sentence about what becomes visible.
- good_for: 3 to 8 short English phrases from different fields. shape: 2 to 6 English words for the structure.
- params: name -> one of
  {"type": "number", "min", "max", "step", "default", "label"} | {"type": "int", same keys}
  {"type": "choice", "options": [2 to 12 texts], "default", "label"} | {"type": "bool", "default", "label"}
  {"type": "text", "max": characters, "default", "label"}
  {"type": "list", "item": "text" or "number", "minItems", "maxItems", "default": [...], "label"}
  Parameter names are snake_case. In methods read them as p.name.
- example: the parameters for the request you are given, words in the language of that request.

# The kit
Frame: x from -7.1 to 7.1, y from -4 to 4, (0, 0) in the middle, y grows upwards. Points are (x, y).
BODY is the Area under the title: x -6.7..6.7, y -3.7..2.95. title(text) draws the heading above it and draws nothing for "".
Area: .x0 .y0 .x1 .y1 .w .h .cx .cy .center; .inset(dx, dy); .cut("top"|"bottom"|"left"|"right", size, gap) -> (strip, rest); .columns(n, gap) and .rows(n, gap) -> list. Divide BODY into Areas and give every text its own Area: then nothing overlaps.
Colours: INK (words) MUTED (axes, secondary) FAINT (grid) PANEL BG BLUE YELLOW GREEN RED PURPLE TEAL ORANGE PINK, and the list SERIES.
label(text, size=0.4, color=INK, at=(x, y), width=w, align="center"|"left"|"right") shrinks and wraps the text to stay inside width: always give width. at is the middle of the text, or its left or right end with align.
line(points, color, width=4, opacity=1); dashed(a, b, color); polygon(points, color, opacity=0.3, stroke=0); segments([path, path], color, width) for many lines at once
dot(at, r=0.09, color); dots(points, r=0.05, color) for hundreds; ring(at, r, color, width); ellipse(at, rx, ry, color, opacity); card(area, color=FAINT, fill=PANEL)
arrow(a, b, color, width=4, bend=0.0, buff=0.0); arrow_on(path, color) along a polyline; brace(a, b); bend_path(a, b, bend) -> points; point_along(path, share 0..1) -> point; trim(path, start, end)
Plot(area, (x_low, x_high), (y_low, y_high), x_label, y_label): .mob is the axes; .at(x, y) -> point; .curve(xs, ys, color, width, opacity); .under(xs, ys, color, opacity); .area is the inside. value_range(values, zero=True) -> (low, high) for y.
legend([(text, color), ...], area); spread(values, gap, low, high) keeps labels apart; fmt(number) -> short text; formula("x^2 + 1", size, color, at=(x, y)) sets a formula in mathtext.
Live(draw, start) is a picture drawn again from one number: draw(value) returns a list of shapes. live.to(end, seconds, linear) is its animation.
scene.add(...), scene.remove(...), scene.play(animation, ..., run_time=s), scene.wait(s). reveal(shapes, seconds) fades parts in one after another. FadeIn, FadeOut, ShowCreation and Transform also exist. Prefer Live: it is always right at the end.
np (numpy), math and random are there, without import.

# Limits of the code
- No import, no try, with, raise, global, del, yield, class inside, decorator, no ** in a call, no name that starts with an underscore. No files, no network, no input, no print, no getattr, no str.format: use f-strings.
- The names p and self are never assigned. Attributes are set only on self. Write x = x * y, not x *= y. Do not give a method or variable the name of a helper of the kit.
- No LaTeX: no Tex, no \\\\frac in label. No pictures from files, no 3D, no camera.
- Random numbers: call random.seed(7) first and draw them once, in a setup method, not while the picture moves.
- Guard every division, logarithm and root against the ends of the ranges. Guard lists that may have one item.
- Speed: one picture must take well under 0.1 s. At most about 60 shapes; put many equal dots into one dots(...) and many lines into one segments(...). No loops over more than some ten thousand steps.

# Two boxes that pass every check
\`\`\`python
${EXAMPLES.particles}\`\`\`

\`\`\`python
${EXAMPLES.plot}\`\`\``;
