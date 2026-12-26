# Writing a box for the board

A box is one Python class that draws one idea and lets its numbers and words change. This page is the
whole interface: it goes into the prompt when a model writes a box, and the engine checks the result
(`fence.py`: what the code may touch; `studio.py`: does it load, draw and animate).

## The shape of a box

```python
class SpringLoad(Box):
    manifest = {
        "id": "spring_load",
        "title": {"en": "Spring under load", "pl": "Sprężyna pod obciążeniem"},
        "says": {"en": "Twice the weight, twice the stretch.", "pl": "Dwa razy większy ciężar, dwa razy większe wydłużenie."},
        "good_for": ["Hooke's law", "proportional response"],
        "shape": ["proportionality"],
        "params": {
            "title": {"type": "text", "max": 70, "default": "", "label": {"en": "Title", "pl": "Tytuł"}},
            "load": {"type": "number", "min": 0, "max": 10, "step": 0.1, "default": 5, "label": {"en": "Load", "pl": "Obciążenie"}},
            "load_name": {"type": "text", "max": 24, "default": "load", "label": {"en": "Name of the load", "pl": "Nazwa obciążenia"}},
        },
        "example": {"load": 7, "load_name": "pressure"},
    }

    def picture(self, p, load):
        area = body(p)
        left, right = area.cut("left", 4.0, 0.4)
        plot = Plot(right, (0, 10), (0, 10), p.load_name, "")
        stretch = 0.4 * load
        y = left.y1 - 1.5 - stretch
        turns = [(left.cx + (0.3 if k % 2 else -0.3), left.y1 - (left.y1 - y) * k / 16) for k in range(17)]
        x = np.linspace(0, load, 40)
        return [
            title(p.title), plot.mob, line(turns, INK, 4),
            card(Area(left.cx - 0.5, y - 0.8, left.cx + 0.5, y), BLUE, BLUE, 0.8),
            reading(p.load_name, fmt(load), 0.36, YELLOW, at=(left.cx, left.y0 + 0.3), width=left.w),
            plot.curve(x, x, BLUE), dot(plot.at(load, load), 0.12, YELLOW),
        ]

    def build(self, p):
        return self.picture(p, p.load)

    def animate(self, scene, p):
        scene.play(Live(lambda load: self.picture(p, load), 0).to(p.load, 3))
```

`build(self, p)` returns the final picture: a mobject or a list, back to front. `animate(self, scene, p)`
plays 3 to 6 seconds and ends in that picture. The usual way is the one above: a method that draws the
picture for any moment, `Live(draw, start)` and `.to(end, seconds, rate_func)`.

Rules for a good box: one idea; motion that carries the meaning; correct mathematics; every word a
`text` or `list` parameter; numbers with ranges in which the picture stays readable, because each one
becomes a slider. All numbers at their minimum and at their maximum must draw without overlap.

## Manifest

- `id`: snake_case, 3 to 40 characters, not the id of an existing box.
- `title`, `says`, every `label`: `{"en": ..., "pl": ...}`. `good_for`, `shape`: lists of short strings.
- `params` (at most 16): `number` and `int` (min, max, step, default), `choice` (options, default),
  `text` (max, default), `list` (item "text" or "number", minItems, maxItems, default), `bool` (default).
- `example`: a different skin of the same box, using only its own parameters.
- It must be a plain literal: no names, no calls.

## Frame

14.2 wide, 8 high, (0, 0) in the middle; x from -7.1 to 7.1, y from -4 to 4. Points are `(x, y)`.

- `body(p)` the area for the picture (needs a `title` parameter). `Area(x0, y0, x1, y1)` has
  `.x0 .y0 .x1 .y1 .w .h .cx .cy .center`, `.inset(dx, dy)`, `.cut(side, size, gap)` -> (strip, rest) with side
  "top", "bottom", "left" or "right", `.columns(n, gap)`, `.rows(n, gap)`.
- `spread(values, gap, lo, hi)` pushes values apart so that labels next to them do not collide.

## Text

- `label(text, size=0.34, color=INK, at=(0, 0), width=None, lines=1, align="center", weight="Regular", smallest=0.24)`
  Always give `width`: the text then wraps to `lines`, shrinks to `smallest`, and is cut at the end. `align="left"`
  puts the left edge at `at`. `weight="SemiBold"` for headings.
- `reading(name, value, size, color, at, width)` "name: value" that never cuts the value. `title(p.title)`.
- `formula(r"\frac{a}{b}", size, color, at, width)` everyday TeX without environments.
- `fmt(number)` a short number.

## Shapes

Colors: `INK MUTED FAINT PANEL BG BLUE YELLOW GREEN RED PURPLE TEAL ORANGE PINK`, and the list `SERIES`.

- `line(points, color, width=4, opacity=1)`, `segments([points, points], ...)`, `dashed(a, b, color, width)`
- `arrow(a, b, color, width, bend=0, buff=0, tip=0.2)`, `arrow_on(points, color, width)`, `brace(a, b)`
- `dot(at, r, color)`, `dots(points, r, color)` for many, `ring(at, r, color, width)`, `ellipse(at, rx, ry, color, opacity, stroke)`
- `polygon(points, color, opacity, stroke)`, `polygons([points, ...], color, opacity)`, `band(top, bottom, color, opacity)`
- `card(area, stroke_color, fill=PANEL, opacity=1, stroke=2.5, radius=0.16)` a rounded box
- `point_along(points, share)`, `bend_path(a, b, bend)`, `trim(points, start, end)` give points
- `Plot(area, (x0, x1), (y0, y1), x_label, y_label, ticks=True, grid=True)`: `.mob`, `.at(x, y)` a place,
  `.curve(xs, ys, color, width)`, `.under(xs, ys, color, opacity, base=0)`, `.px(x)`, `.py(y)`, `.area`.
  `steady_range(values, zero=True)` picks a y range that does not jump when a slider moves.
- Also there: `np` (array math), `math`, `random` (seeded), and manimgl's `Circle Square Rectangle Polygon Line Arrow Axes
  VGroup ParametricCurve ShowCreation FadeIn FadeOut Transform ReplacementTransform GrowArrow Indicate LaggedStart
  AnimationGroup UpdateFromAlphaFunc ValueTracker` and more, with their usual methods. Rate functions: `linear smooth
  there_and_back rush_into rush_from`.
- `scene` has `play(*animations, run_time=)`, `wait(seconds)`, `add(...)`, `remove(...)`.

## Not allowed

Imports (everything above is already there), names or attributes with a leading underscore, `try`, `with`, `raise`, `global`, `del`, decorators, `match`,
`yield`, `*=` and `**=`, `**kwargs` in a call, `"...".format()` (use f-strings), setting attributes on anything but `self`,
`self` or `p` as anything but a method's own. A method is reached as `self.name`, and its name may not be the
name of a helper above. Helpers may be plain functions next to the class. 20,000 characters, 10 s for a frame, 12 s of film.
