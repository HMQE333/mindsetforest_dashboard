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
        "always": {"en": "the stretch grows evenly with the load; the spring never gives way",
                   "pl": "wydłużenie rośnie równo z obciążeniem; sprężyna nigdy nie puszcza"},
        "good_for": ["Hooke's law", "proportional response", "sprężyna", "siła"],
        "shape": ["proportionality"],
        "params": {
            "title": {"type": "text", "max": 70, "default": "", "label": {"en": "Title", "pl": "Tytuł"}},
            "load": {"type": "number", "min": 0, "max": 10, "step": 0.1, "default": 5, "label": {"en": "Load", "pl": "Obciążenie"}},
            "load_name": {"type": "text", "max": 24, "default": "load", "label": {"en": "Name of the load", "pl": "Nazwa obciążenia"}},
        },
        "facts": {"stretch": {"label": {"en": "how far it stretches", "pl": "o ile się wydłuża"}, "unit": "cm"}},
        "main": ["load"], "ghost": [],
        "links": [["weight", "joined to", "spring"]],
        "example": {"load": 7, "load_name": "pressure"},
    }

    def stretch(self, load):
        return 2 * load

    def facts(self, p):
        return {"stretch": round(self.stretch(p.load), 2)}

    def picture(self, p, load):
        left, right = body(p).split(0.35, 0.4)
        plot = Plot(right, (0, 10), (0, 20), p.load_name, "cm")
        room = left.h - 2.1                      # what the longest stretch may take, in either view
        y = left.y1 - 0.6 - room * self.stretch(load) / 20
        turns = [(left.cx + (0.3 if k % 2 else -0.3), left.y1 - (left.y1 - y) * k / 16) for k in range(17)]
        x = np.linspace(0, load, 40)
        return [
            title(p.title), plot.mob, name_part("spring", line(turns, INK, 4)),
            name_part("weight", card(Area(left.cx - 0.5, y - 0.8, left.cx + 0.5, y), BLUE, BLUE, 0.8)),
            reading(p.load_name, fmt(load), 0.36, YELLOW, at=(left.cx, left.y0 + 0.3), width=left.w),
            plot.curve(x, self.stretch(x), BLUE), dot(plot.at(load, self.stretch(load)), 0.12, YELLOW),
            shows_state(load=load),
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
becomes a slider. All numbers at their minimum and at their maximum must draw without overlap, in both views.
Never write "on the right" or "at the top" (po prawej, na górze), neither in the box nor in a caption: in the other view it stands elsewhere. Name the thing.
In compact give the picture the top two thirds and at most one small plot, at least 1.2 high. No solid disc may hide another.
The place that answers the question fills at least a third of the picture, in a comparison of each half: choose the scale for these numbers,
not for the largest ones. Many lines within half a unit are refused. A part has its name right at it, not in a list beside the drawing, and every number that the rule uses is written.
Ask of everything the box does by itself (returns to zero, starts full, starts empty, both sides alike, runs smoothly, one falls as the other rises): in which case
that somebody would bring here is it untrue? Give that a parameter, or say it in `always` and say in `regime` what the box is "not for". What was not given is not drawn as a number:
no "100%" before the first step. A small rest above zero is visibly more than nothing, and a color never contradicts the word beside it.
The box is also shown twice, side by side, with one setting changed: what is chosen (a kind, a viewpoint, a switch) shows from the first picture of the film, and only what both sides share moves.
A half that begins as the other one tells the wrong story for as long as it does.
The whole film is checked, not only its end: words must not run over words on the way. Start the film before the event it explains. Never write a number that is true only at the end while something still grows.

## One moment, one value

Whoever stops the film anywhere reads what stands there. So all numbers of a moment, and the drawing, come from ONE value: with `now = round(t)` write the clock, the count and
the sum from `now` and draw the step `now` too, or let all of them run smoothly. Never `round(t)` in one place and `int(t)` in another. Stepped words change together, and the drawing rests there for a moment.
Put `shows_state(load=load)` into the list: this picture is the one for that value of the parameter. The check then compares, at ten moments, every number that is written with what `facts` gives for it.
A read-out stands beside the thing it measures, in its half or its row, and names it ("hybrid: goes back 33 %"); of two things that are compared each has its own number, 0 too. If words say "nothing", the number there is 0.

## Manifest

- `id`: snake_case, 3 to 40 characters, not the id of an existing box.
- `title`, `says`, `always`, every `label`: `{"en": ..., "pl": ...}`. `good_for` (Polish words too), `shape`: lists of short strings.
- `always` (English at most 110 characters): what the fixed parts of the picture claim whatever the words are. Another
  subject may use the box only where this is true.
- `regime` (optional, English): where in the numbers the behaviour changes and what the box is not for: `"gain x delay from 2 swings on; not for a lasting load"`.
- `facts`: 1 to 8 entries `name: {"label": ..., "unit": ""}`, and `def facts(self, p)` returning exactly these names: numbers,
  True or False, a short text, or None for what never happens. They describe the FINAL picture and come from the same methods that
  draw it. A yes or no and a word such as "grows" say what is seen there, not what would happen after the end. They do not depend on the view or on words, and at least one changes with the sliders. Where numbers make the picture
  misleading, add `"min"`, `"max"` or `"is"` and `"why"`: `{"label": ..., "max": 0.05, "why": "cut flat at its limit; lower gain"}`.
- `main`: 1 to 3 parameters worth moving first (numbers, choices, switches). `ghost`: `[]`, unless the box draws `self.versus`.
- `links`: what the parts do to each other, measured on the film: see "What touches what". Never leave it out.
- `option_names`: words for every option of every `choice`, in both languages, for the page: `"option_names": {"steep": {"en": "steep slope", "pl": "stromy stok"}, ...}`.
- A number's label may name a text parameter: `"{load_name}, kg"` becomes "pressure, kg".
- `params` (at most 16): `number` and `int` (min, max, step, default), `choice` (options, default),
  `text` (max, default), `list` (item "text" or "number", minItems, maxItems, default, for texts also max), `bool` (default).
- `example`: a different skin of the same box, using only its own parameters.
- It must be a plain literal: no names, no calls.

## Frame: two views of one box

Wide is 14.2 x 8, compact (a narrow panel) is 9.6 x 8; (0, 0) is the middle, y runs from -4 to 4. Points are `(x, y)`. The same
code draws both, so take every place from `body(p)` or `BODY` and never write an x of your own such as 6.5.

- `area.split(share, gap)` two parts: side by side when wide, one under the other when compact. The usual first line.
- `narrow()` is True in the compact view: use it for a row that has to become two, or fewer columns.
- Compact has two thirds of the width and words 15% larger. A legend or two readings in one row often need two rows there.
- `body(p)` the area for the picture (needs a `title` parameter). `Area(x0, y0, x1, y1)` has
  `.x0 .y0 .x1 .y1 .w .h .cx .cy .center`, `.inset(dx, dy)`, `.cut(side, size, gap)` -> (strip, rest) with side
  "top", "bottom", "left" or "right", `.columns(n, gap)`, `.rows(n, gap)`.
- `spread(values, gap, lo, hi)` pushes values apart so that labels next to them do not collide.

## Text

- `label(text, size=0.34, color=INK, at=(0, 0), width=None, lines=1, align="center", weight="Regular", smallest=0.28)`
  Always give `width`: the text then wraps to `lines`, or to as many lines as stand in `height`, shrinks to `smallest` (nothing gets
  smaller than can be read), and is cut at the end; a cut word in the example is refused. Then give it a second line (`lines=2` and the height for it), or write what several labels share once
  above them, as a heading; never drop the noun: "driver: pressure fell" may not become "driver: fell". Give every text parameter the `max` that fits. One line takes about 1.3 x size. `align="left"`
  puts the left edge at `at`. `weight="SemiBold"` for headings.
- `reading(name, value, size, color, at, width)` "name: value" that never cuts the value. `title(p.title)`.
- `formula(r"\frac{a}{b}", size, color, at, width)` everyday TeX without environments.
- `fmt(number)` a short number and `amount(number, unit)` with its unit, written as the language of the picture does (109 200 and 3,5 in Polish). Never build "k" or "M" yourself. Polish units
  get their right form by themselves (1 łyżeczka, 3 łyżeczki, 6 łyżeczek), so write any form. Once something has happened, its time stays as it is in the last frame.

- A sum in the picture must hold with the numbers as they are written: `written_sum("{} × {}", (4, 36524.25), lambda a, b: a * b, "days")` gives "4 × 36,524.25 = 146,097 days", with as many
  digits as that takes, or "≈". Never write more digits than are known: a value read off a rough curve has two, "about 7 %", not "7.18 %".

## Shapes

Colors are roles, never write a hex: on a light page the same names mean dark versions. `INK MUTED FAINT PANEL BG BLUE YELLOW GREEN RED PURPLE TEAL ORANGE PINK`, and the list `SERIES`. `mix(a, b, share)`
between two. Only what is bright or dark by nature (sunlight, a shadow) is `real("#FFF3C4")`, the same in both. `GHOST` is only for `self.versus`.

- `line(points, color, width=4, opacity=1)`, `segments([points, points], ...)`, `dashed(a, b, color, width)`
- `arrow(a, b, color, width, bend=0, buff=0, tip=0.2)`, `arrow_on(points, color, width)`, `brace(a, b)`
- `dot(at, r, color)`, `dots(points, r, color)` for many, `ring(at, r, color, width)`, `ellipse(at, rx, ry, color, opacity, stroke)`
- `named_colors([names], others=())` a color for each named part: "red light" is red, "darkness" nearly black, what is gone or missing is `EMPTY`, the others follow the palette. `part_fill(points, color)` draws it: `EMPTY`
  as a dashed outline, black with an edge. `ink_on(color)` for words on it. A part named after a color never has another one; the same thing has the same color everywhere; a color in the legend means only that,
  so before the first step and after the last one things are `MUTED`, not one of its colors.
- `polygon(points, color, opacity, stroke)`, `polygons([points, ...], color, opacity)`, `band(top, bottom, color, opacity)`
- `card(area, stroke_color, fill=PANEL, opacity=1, stroke=2.5, radius=0.16)` a rounded box
- These give points, to be drawn with `line` or `arrow_on`. `first_share(points, share)` the first share (0..1) of a line: a thread, a road or a curve
  that grows; at 1 it is whole. `point_along(points, share)` the place at a share (0..1) of its length. `trim(points, start, end)` cuts off LENGTHS in units,
  not shares: `trim(points, 0, 0.3)` takes 0.3 units from the end, `trim(points, 0, 1)` a whole unit. `bend_path(a, b, bend)` an arc; `bend` is its height as a share of the distance.
- Units of the rest: places, sizes `r`, `size`, `tip`, `buff`, `gap`, `dash` in units of the frame (it is 8 high); every line `width` and `stroke` in hundredths of a unit (4 is thin, 8 thick);
  `opacity`, `share` in `split` and `mix` from 0 to 1; angles in radians (`math.radians(30)`); seconds in `play`, `wait` and `.to`.
- `Plot(area, (x0, x1), (y0, y1), x_label, y_label, ticks=True, x_ticks=True, y_ticks=True, grid=True)`: `.mob`, `.at(x, y)` a place,
  `.curve(xs, ys, color, width)`, `.under(xs, ys, color, opacity, base=0)`, `.px(x)`, `.py(y)`, `.area`.
  An axis of days, hours or years keeps its numbers (`y_ticks=False` hides only the others), and the moment you mark is written with its number: without them nobody finds
  "tomorrow" on it, and the check refuses it. A curve that may lie on another one: give the lower one to `plot.beneath` as (xs, ys), and the upper one is dashed there.
  `steady_range(values, zero=True)` picks a y range that does not jump when a slider moves. Amounts begin at zero; where `far_from_zero(values)` says that the change would be
  a thin band there (body temperature, years, pH) give `zero=False`: the axis is then drawn with a break, and `corner="..."` can say it in words.
- `np`: only the names listed at the end. Also there: `math`, `random` (seeded), and manimgl's `Circle Square Rectangle Polygon Line Arrow Axes
  VGroup ParametricCurve ShowCreation FadeIn FadeOut Transform ReplacementTransform GrowArrow Indicate LaggedStart
  AnimationGroup UpdateFromAlphaFunc ValueTracker` and more, with their usual methods. Rate functions: `linear smooth
  there_and_back rush_into rush_from`.
- `scene` has `play(*animations, run_time=)`, `wait(seconds)`, `add(...)`, `remove(...)`.

## What touches what

A sentence that one thing holds, catches, pushes, carries or is fastened to another is only true when the picture shows them touching. Compute the place of the one
from the place of the other, beginning at the point where they meet, and never place both by eye. Then declare it: go through the request and your own words, and for each thing that
presses, carries, feeds, passes, is fastened to, locked with or as large as another one write a line of `links` in the manifest. Its names are those of `name_part`; the film is held against it in both views, and what it does not do is refused:

```python
"links": [["hammer", "moves", "bell"],                  # nothing happens to the bell before the hammer touches it: no bend, no step, no other color
          ["water", "along", "spring", "pipe", "tap"],  # it runs through each of these, and each one touches the next: the go-between carries it, it is not drawn beside
          ["ball", "through", "wall"],                  # it gets to the other side by the opening; "wall" is only what is solid
          ["handle", "joined to", "cup"],               # in every picture there is no gap
          ["gear", "locked to", "axle"],                # locked("gear", "axle", its number, the other's number) in the pictures in which they go as one: equal numbers
          ["plank", "as wide as", "bridge"]]            # what is called the same (gap, load, size) is the same in either view; also "as tall as"
```

If nothing in the picture does any of this, `links` is a sentence that says why: `"links": "two curves over time, no things"`.

- `reach, act = phases(t, 2, 1)` cuts t (0 to 1) into stages, each with its own share from 0 to 1: the hand comes with `reach` and has arrived when `act` begins. Never let one number drive both the way there and what comes of it.
- `landed, way = one_by_one(t, 20)` for things that are sent one after another: `landed` lie there and are the count that is written, one more is on its way at the share `way`, or none (`None`). A thing is in one place at a time.
- A thing keeps its real color from the first picture to the last. Tell neighbours apart by a gap, an edge or a darker shade of it, not by another color.

For what holds only at some moments there are marks for single pictures:

- `name_part("anchor", mob, ...)` returns the part (several become one) with a name. Name everything that travels too: the check returns where each named
  part is at the start, half way and at the end, in % of the picture, and somebody compares that with the words.
- `touching("anchor", "wheel")` in the list that a picture returns: in this picture the two touch. Give it for exactly the moments at which they do:

```python
parts += [name_part("wheel", polygon(rim, MUTED, 0.4, 3)), name_part("anchor", line([pivot, elbow, tip], RED, 7))]
if held:
    parts.append(touching("anchor", "wheel"))
```

It draws nothing. A gap of more than 0.06 units in any picture of the film, in either view, or with any slider at its end is refused.
What lies on something in the first picture has to stay on something: a ball rolls along its cup, a foot follows the stair. Where it is meant to be in the air (thrown,
falling, afloat), add `in_air("ball")` to the pictures in which it is. The check looks at the film of the example and of every main parameter at its ends, and reports a named part that hangs
over nothing, and anything that is suddenly somewhere else.
Solid things do not go through each other or through a wall: `*keep_apart("can", "bottle")` and `keep_inside("grain", "pot")` (named parts) in the pictures are measured in the whole film, and the check
reports unnamed ones that do. Give things that pass each other ways of their own, one above the other or one after the other; to stay inside, a middle keeps its own half size away from the wall.
What lags, leads or overtakes has its own law of motion: compute its place for itself, let the two part at the moment the words say, and only then show what comes of it.
A line that is fastened at both ends has a `touching` for both. Paths for "from above" and "from below" are one path and its mirror image: compute it for a positive number and
change the sign of the picture's y, not of the number in the formula; all that look alike must come from the side the words say.

## Not allowed

Imports (everything above is already there), names or attributes with a leading underscore, `try`, `with`, `raise`, `global`, `del`, decorators, `match`,
`yield`, `*=` and `**=`, `**kwargs` in a call, `"...".format()` (use f-strings), setting attributes on anything but `self`,
`self` or `p` as anything but a method's own. A method is reached as `self.name`; neither it nor a parameter of another method may have the
name of a helper above or of a method. Helpers may be plain functions next to the class. 20,000 characters, 10 s for a frame, 12 s of film.

`np` has these names and no others, plus `np.random` (`rand randn randint uniform normal choice permutation`, always the same draws) and
`np.linalg` (`norm det inv solve eig eigh eigvals matrix_power`):

abs absolute add all amax amin angle any append arange arccos arccosh arcsin arcsinh arctan arctan2 arctanh
argmax argmin argsort array asarray atleast_1d atleast_2d average cbrt ceil clip column_stack concatenate conj
convolve copy cos cosh count_nonzero cross cumprod cumsum deg2rad degrees diff digitize divide dot e ediff1d exp exp2 expm1 eye fabs
flip fliplr flipud floor fmax fmin full gradient histogram hstack hypot identity imag inf interp isclose isfinite isin isinf isnan
kron linspace log log10 log1p log2 logspace max maximum mean median meshgrid min minimum mod multiply nan
nan_to_num nanmax nanmean nanmin nansum negative newaxis nonzero ones ones_like outer percentile pi polyfit polyval power prod ptp quantile
rad2deg radians ravel real repeat reshape roll rot90 round searchsorted sign sin sinc sinh sort sqrt square squeeze stack std
subtract sum tan tanh tile trace transpose tri tril triu unique unwrap var vstack where zeros zeros_like
float64 int64
