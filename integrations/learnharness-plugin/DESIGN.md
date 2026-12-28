# MindsetForest Companion for LearnHarness - design

A community plugin (`apiVersion: 1`, id `mindsetforest-companion`) for
[LearnHarness](https://github.com/amosblomqvist/learnharness) 0.9.3+. Four things:

1. **Context** - switchable packs of who you are, where you are going and what you already know
   (typed by hand, from Obsidian, from MindsetForest). While a pack is on, the tutor ties lessons to
   the goal and carries understanding over from what you know, by metaphor and analogy.
2. **Byproduct** - a quiet background worker that collects what you asked for from the lesson you are
   already having: video ideas, metaphors, stories, anecdotes, memory-palace images.
3. **Board** - say what you want to see; a real manim (3b1b's manimgl) visualization appears in
   seconds and its sliders move it live.
4. **MindsetForest** - an MCP client so lessons, contexts and the board can use the owner's Archive.

## Objectives (a critic must be able to fail us on each)

| # | Objective | Pass |
|---|---|---|
| O1 | Installs like any plugin | ZIP with built `dist/` passes the upstream layout rules; appears disabled; enables with no error; restart, disable, re-enable clean; no orphan python processes |
| O2 | Context changes teaching | With a pack on, the exact system prompt of the next teacher/prober turn carries the goal, identity and anchors, and the teacher has a tool to look further. Off = byte-identical to no plugin contribution. Toggle takes effect on the next turn without restart |
| O3 | Useful at once | Turning a pack on inside a session yields a briefing in the panel (why this matters for *your* goal, 0-3 analogies from *your* anchors, each with a different idea of the lesson and where it breaks), without asking. When nothing fits it says so or stays silent: a forced analogy is a fail |
| O4 | Analogies are grounded | Every analogy names an anchor that exists in the pack; unknown anchors are rejected by code, not by hope |
| O5 | Byproduct never interrupts | No dialog, toast, sound, focus change, or transcript message. One count on a top-bar button. Runs only on new material, `purpose: "background"`, off by default until wishes are set; may return nothing |
| O6 | Byproduct is worth reading | Items are specific to the lesson (cite the passage they came from), deduplicated against the session's earlier items, capped per pass; can be saved to Obsidian or the Archive |
| O7 | Talk to picture in 15 s | Everything we control (not the model call): plan accepted to first real frame <= 1 s, to playable animation <= 6 s for a single box, on 4 CPU cores with software GL. A concept seen before needs no model call at all |
| O8 | Live sliders | Drag to new manim frame p50 <= 150 ms; latest wins, never queues |
| O9 | Thinks in boxes | The planner sees the boxes and past concept->box evidence, prefers reuse, may chain up to 3 boxes, may patch only parameters of what is on the board. >= 20 built-in boxes |
| O10 | The library grows | When nothing fits: the nearest box is shown now, a new box is authored in the background, validated, test-rendered, repaired up to 3 times, looked at, saved, and reused next time. When every moment of it was seen and nothing is in doubt, it takes the place of what only came close by itself, one Undo from it; otherwise it is offered with one line that says why. Words in frames are marked as a description until then |
| O11 | Generated code is fenced | AST allow-list (no imports, dunders, file/process/network access, attribute escapes), separate process, timeouts, memory limit where the OS has one. Documented as a fence, not a sandbox |
| O12 | Graph of understanding | Concepts, boxes and the parameters that worked persist as a graph, are used for routing, and can be seen and pruned |
| O13 | Archive questions | "Based on my archive, ..." works in teaching and free sessions through tools; multi-word questions find notes although the server matches one literal phrase; credentials never reach a model |
| O14 | Honest failure | Missing Python, manim, key, vault or model: the feature says what is missing and how to fix it in one place; everything else keeps working |
| O15 | Setup without a terminal | One button prepares a private Python environment with manimgl, no LaTeX and no system ffmpeg needed; progress and errors are visible |
| O16 | Polish and English | Every string of ours in both; model output follows the learner's language |
| O17 | Readable where it is shown | At 326 px no word in any built-in or accepted box is under 11 px, in Polish; no word is cut in the box's own example; nothing overlaps |
| O18 | The picture is true | What the fixed parts of a box claim holds for the subject; no shipped example or accepted plan contradicts the numbers the box computes; every picture of a model is looked at when it is finished, with its numbers and words, and what does not fit is corrected in the same version; a generated box was looked at and held against its numbers before anybody sees it |
| O19 | Nothing is lost | Every change can be taken back, a kept picture is never replaced, and any change can be compared with what was before |

## Layout

```
integrations/learnharness-plugin/
  manifest.json package.json tsconfig.json README.md DESIGN.md LICENSE
  scripts/build.mjs scripts/pack.mjs     # dist/ and the release ZIP (python engine -> dist/assets/engine)
  engine/                                # Python: worker.py studio.py box.py text.py fence.py boxes/*.py tests/
  src/shared/types.ts                    # wire types, the contract below
  src/shared/picture.ts                  # views, comparison, names of controls: one rule for page, backend, tests
  src/shared/commands.ts                 # sentences that are a button ("wolniej", "cofnij")
  src/backend/main.ts                    # activation: wires the modules
  src/backend/board/*.ts                 # planner, registry, graph, engine manager, setup, author
  src/backend/context/*.ts src/backend/byproduct/*.ts src/backend/forest/*.ts
  src/frontend/*.ts styles.css i18n.ts
  tests/                                 # node --test
```

## Engine contract (JSON lines over stdin/stdout, one reply per request id)

`python worker.py --user-boxes <dir>` prints `{"ready":true,"manim":"1.7.2","boxes":n}` once imported.
Anything manim prints goes to stderr, never stdout.

- `{id, op:"catalog"}` -> `{id, ok:true, boxes:[Manifest], problems?:{file:why}}`
- `{id, op:"frame", box, params, width, view?, compare?}` -> `{id, ok:true, jpeg:<base64>, params:<normalized>, width, height, ms}` final state of the box
- `{id, op:"render", box, params, quality:"draft"|"good", out:<abs mp4 path>, view?, compare?}` -> `{id, ok:true, path, seconds, width, height, ms}`
- `{id, op:"facts", box, params:[Params]}` -> `{id, ok:true, rows:[{params, facts, warnings}]}`, no drawing, at most 200 rows. A number beyond a limit, a mark outside the axis and a pointer to a bar or stage that does not exist are warnings. `words:true` adds `row.cuts` (texts that a view would cut, with the view or both and the length that fits) and, for a box that a model wrote, `row.drawn` (what is drawn besides the words: color, size in % of the picture, place), `course:true` adds `row.course` (what each curve does)
- `{id, op:"check", source}` -> fence, load, facts, frames in both views, a draft render: `{id, ok:true, manifest, jpeg, table, texts, sheet, narrow}` (`texts`: what stands in the last frame of the example; `sheet`, `narrow`: its film as pictures, wide and narrow) or `{id, ok:false, error, stage:"fence"|"load"|"facts"|"frame"|"render"}`
- `{id, op:"reload"}` re-reads user boxes
- `{id, op:"sheet", box, params, film?, moments?:3, ends?, view?, compare?}` -> `{id, ok:true, jpeg, width, height, moments:[{at?, what}], ms}`: the film as one picture to look at, about 1400 px wide and under 300 kB, taken out of the file `film` or of a draft made for it.
  `check` returns the same of a new box as `sheet`, with five moments (the start and the middle large), the main slider at both ends and the narrow view, and as `narrow` three moments of the narrow film. Rows of `facts` hold `says` (one sentence about this very picture) and, for a box that a model wrote, `moves` and `touching`
- `{op:"cancel", target:<id>}` has no id and no reply; the target answers `{id, ok:false, cancelled:true, error:"cancelled"}`
- `frame`, `render`, `facts` and `check` carry `lang` ("pl" / "en", of the words in the picture): numbers are written 109 200 and 12,5, or 109,200 and 12.5.
  Whole amounts are not rounded; "109,2 tys." or "109.2k" stands only where there is no room. Facts stay plain numbers.
- errors: `{id, ok:false, error}`; the worker survives them.

`Manifest = {id, title:{en,pl}, says:{en,pl}, always:{en,pl}, regime?, good_for:[string], shape:[string], params:{name:Param}, facts:{name:FactSpec}, main:[param], ghost:[param], example:{...}, origin:"builtin"|"pack"|"user"}`
`Param = {type:"number",min,max,step,default,label:{en,pl},wide?} | {type:"int",...} | {type:"choice",options,default,label} | {type:"text",max,default,label} | {type:"list",item:"text"|"number",minItems,maxItems,default,label} | {type:"bool",default,label}`
`wide` marks a range that is there for true values in any unit (up to 100,000): its slider spans about four times the value it stands at, on both sides of zero where the range goes below it (`spanOf`).
`used_when` names the settings in which a word is drawn at all.
Out-of-range numbers clamp, unknown params drop, missing take defaults: a sloppy plan still draws.
`always`, `facts` and `main` are required of built-in boxes and of anything that passes `check`; a user box saved
earlier without them still loads (`always` = `says`, `facts` = {}). `good_for` may hold Polish words too: they are
for matching and never go into the prompt.

Every box is **re-skinnable**: all wording inside it is a `text`/`list` param, so one feedback loop can be
insulin, thermostats or a trading habit. A box is `class X(Box)` with `manifest`, `build(p) -> Mobject`
(the final state, used by `frame`), `animate(scene, p)` and `facts(p)`. Colors are roles (`INK`, `BLUE`) of a dark palette in `box.py`; for a light page every role has a second value (`LIGHT`), `theme` on `frame` and `render` chooses, and `real(color)` marks what is bright or dark by nature and never changes.
Formulas go through `formula.py` (matplotlib mathtext -> SVG), never LaTeX.

### Extra packs

`engine/packs/<name>/` may hold more boxes under a licence of their own (`extras.py`): `boxes/*.py` written like ours, `LICENSE`,
`NOTICE.md` (whose work, from where, what was changed) and `pack.json` = `{licence, credit: {author, work, url, licence_url?}, examples_pl: {box: {param: words}}, options:
{choice: {en, pl}}, hints: {box: {param: shorter word for the planner}}}`, the words that `examples-pl.ts` and `i18n.ts` hold for our own boxes. In the catalogue such a box has `origin:
"pack"`, `pack`, `credit`, `example_pl` and `option_names`; it stands after ours and before the learner's, so the prompt only grows at that place.

- The plugin is whole without a pack, and nothing of one is in this repository: the folder is git-ignored and `build.mjs` leaves it out.
  `npm run pack -- --personal` makes a second ZIP, `...-personal.zip`, that holds it with its licence and notice. That one is
  for whoever made it: a pack under a non-commercial licence cannot be passed on together with this AGPL plugin.
- `credit` is required and shown wherever the box is: on its card in the gallery, beside the picture on the board and in the lesson (`src/frontend/credit.ts`).
  `tests/e2e.mjs --personal` looks at both and at every box of the packs.
- A pack is trusted like our own files, not fenced. Without licence, notice, credit or a readable `pack.json` it is left out whole; a file that does not load
  (15 s at most) or a box with the name of one we have is left out alone. If the learner already has a box of that name, theirs is shown.
  The reply to `catalog` names all of it in `problems`, the worker on stderr and the app in its log; the board starts all the same.
- Every test over the whole shelf also takes the boxes of a pack: `BOARD_PACKS=1 python -m pytest tests`. `tests/board-engine.test.ts` reads those that are there: at most 600
  characters for a line in the prompt, at most 44,000 for all of it (38,500 without packs).

### Views

| | units | body | draft film | good film | words |
|---|---|---|---|---|---|
| wide | 14.22 x 8 | 13.4 wide | 854x480, 24 fps | 1280x720, 30 fps | x1 |
| compact | 9.6 x 8 (6:5) | 8.9 wide | 720x600, 24 fps | 1080x900, 30 fps | x1.15, never under 0.33 units |

0.33 units is what 11 px takes at 326 px. `kit.set_view(name)` switches the frame; `BODY` changes in place, so boxes
that hold it follow. Five places must agree: `box.FRAME_X`, `headless.FRAME_W`, `manimlib.camera.camera.FRAME_WIDTH`,
`camera.frame.set_shape`, and the aspect of the pixels. `label()` scales by itself. A box stacks with
`area.split(share, gap)` (side by side when wide, one under the other when compact) and asks `narrow()` where that is
not enough. `Plot` draws fewer ticks when compact. `picture_problems` uses the current frame and, in a strict check,
also refuses compact words under 0.33 units and wide words under 0.30 (11 px at 520). User boxes made before this are drawn in
the compact view as well; if that has problems, `frame` and `render` draw the wide picture into the compact frame
(full width, centred, nothing cut) rather than a broken one.

The page picks with `viewFor(css width of the stage, halves)`: compact under 520 px, under 680 px for two halves.
It sends `view` with every board op that draws, and calls `board.get` again when the answer changes. Until the
picture is there the stage keeps `aspectOf(view, halves)` free.

**Words.** Every text and every list of texts has a `max`: within it nothing is cut in either view, with every list full
(`tests/test_check.py`, ordinary Polish words; `tools/room.py` measures it). `label(..., height=)` takes as many lines as stand in a place; long
words break between syllables. A box whose layout changes gets new limits, never a cut.

### Comparison

`compare = {params, name, other}`: the step's own params are "this" (`name`), `params` laid over them are "that"
(`other`). `compareMode(manifest, compare)` decides, in TypeScript and with the same rule in Python:

- **ghost** when every compared param is in `manifest.ghost`: the engine sets `box.versus = Versus(p, name, other)`.
  The box draws the other curve still, from the first frame, as strong as its own and in a color nothing else has (`GHOST`), and writes each name at its curve (`CurveNames`); axes must fit both. What the box itself measures against (the lines before a shift) stays.
- **halves** otherwise: two whole compact pictures, each under a 0.8-unit strip with its name; side by side
  (19.2 x 8.8) when wide, one under the other (9.6 x 17.6) when compact. "This" is second (right / below), or first with `compare.first: "name"`, as a new plan names them. Both films
  run together; the shorter one holds its last picture. Axes: a box whose range depends on the numbers sees
  the other half as `versus` here too, so that both have the same scale; it draws no ghost then (`versus.halves` is True).
  Halves in draft are at least 540 px wide each; a halves film may take 9 s instead of 6.

With `compare.first = "name"` (every new plan) "this" stands first instead, in the order in which they were named; "before" stands before "now".
A slider moves "this" only. `width` is always that of the whole picture.

### Facts

`facts(p)` returns 1 to 6 numbers, booleans, short texts or None ("never happens") **of the final picture**, by the
names in `manifest.facts`, computed from the same functions that draw it. `FactSpec = {label, unit?, min?, max?, is?,
why?}`: outside `min`/`max`/`is` the picture misleads whatever it is about, and the row gets a warning
`"<fact> is <value>: <why>"`. Example: `time_at_limit: {max: 0.05, why: "the curve is cut flat at its limit; lower gain or delay"}`.
A fact in words (settles, grows, equal, largest) says what the picture shows, not what the equation would do later: `tests/test_boxes_words.py` reads each a second time from the drawing. Facts do not depend on the view or the words. `check` refuses a box whose `facts` raises, returns other
names, or gives the same facts in every row. The table: the example, then each number param alone at its min and at its max, a main one also in the middle, and a row for each value of a word or yes-no fact that some place of a main slider gives; at most 16.
No shipped example, English or Polish, may give a warning.

**What the program sees by itself.** `check` runs the film of the example and of each main slider at its ends and warns of a named part (`name_part`) that lay on something and then hangs in the air (unless `in_air`),
of a thing that leaps between neighbouring frames, and of words of place that do not hold in both views (`turned` in a row of `facts` says that the views differ). Its sheet ends with neighbouring moments around the greatest changes. They are warnings, not refusals.
**What a new box declares is measured** (`links.py`). A model writes "the glove presses the film" over a glove that never gets there, so a new box must give `links`: 1 to 8 of `["hand", "moves", "door"]` between named parts, or one sentence that says why nothing touches.
The verbs: `moves` (nothing bends, shifts or lights up before the gap closes), `along` (what flows runs on every named part, and each touches the next), `through` (by the opening, never by the solid part, and out on the other side), `joined to` (no gap in any picture),
`locked to` (the numbers of `locked(a, b, x, y)` are equal in every picture where it stands), `as wide as`, `as tall as` (within 12 % in both views). Held against the films in both views, and the wide one with the main sliders at their ends; a film that denies its own declaration is refused at "render", and the message says how to repair it.
A new box also names every option of its choices in both languages (`option_names`), or is refused at "load". Only `check` asks for the two: saved boxes and packs load as before. Without a declaration the program only warns, of what gives way too early and of things drawn alike of which some have a color that no word explains.
Limits: a relation nobody declares is not measured, and `locked` compares the numbers the author hands over, not the digits in a label. The declarations and what was measured stand in the prompt of whoever looks at the film.
Two halves of a comparison share the scale of the same quantity; where one side would be under a fifth of it, each keeps its own and the second is named "(inna skala)" / "(other scale)". A sketch writes its unit once; bars with numbers and no unit give a warning.
A thing in stages (`process_steps`) keeps a color only when every stage tells it; a color that the words leave open is not guessed.

**What moments and names show** (`moments.py`, `hues.py`). `check` of a new box also reports numbers on two clocks, numbers that are not those of the state it declares (`shows_state`), solids that go through each other or stick out of
their container (`keep_apart`, `keep_inside`), and, as advice, read-outs under the wrong thing.
A thing whose name is a color is drawn in it, on dark and light pages (`Box.sides`, `kit.wearing`, `named_colors`); darkness is near black with an edge, what is gone is a dashed empty outline (`EMPTY`), and one name keeps one color in both halves of a comparison.
A name that is only a color but drawn in another one gives a warning; rows of `facts` with `words:true` tell every such name with its color (`tints`).

### Cancel

A thread reads stdin into a queue; `cancel` marks its target at once. `BoardScene.update_frame` and the stages of
`check` look at the mark and raise `Cancelled(BaseException)`; the film writer aborts and removes its part file. No
restart. Trap: on Windows a child must not inherit stdin while the thread reads it, so every `Popen` keeps
`stdin=PIPE` or `DEVNULL`. End of input still ends the worker, after the running request. The Node side sends
`cancel` when a signal aborts and kills the worker only if no answer came for 3 s.

### New boxes, fixed names

Params as `name: kind range = default`; `title` is in all. Percentages are 0..100.

| id | claims always (`always`) | params | facts |
|---|---|---|---|
| `population_grid` | every figure is one of the same group; the ringed ones are then gathered | `total: int 50..1000=1000`, `share: number 0..100=1` (have it), `hit_rate: number 0..100=90` (of those, ringed), `false_alarm: number 0..100=9` (of the others, ringed), `people_name=people`, `trait_name=sick`, `other_name=healthy`, `flag_name=positive` | `have_it`, `rightly_flagged`, `wrongly_flagged`, `flagged`, `missed` (whole numbers), `share_right` (% of the ringed who have it, None if nobody is ringed) |
| `moving_source` | one source moves at a steady speed; its waves all spread equally fast from where they were sent out | `speed: number 0..2=0.5` (share of the wave speed), `waves: int 4..16=9`, `source_name=ambulance`, `front_name=ahead: closer together`, `behind_name=behind: further apart` | `ahead_times` (1/(1-v), None from 1 up), `behind_times` (1/(1+v)), `shock` (bool: v >= 1) |
| `values_mean_median` | every value is one mark on the same scale; the mean is where they balance, the median has as many below as above | `values: list number 3..20=[4,5,5,6,7]`, `extra_times: number 0..50=10` (the added value, as multiples of the median of the others; 0 adds none), `extra_name=new one`, `mean_name=mean`, `median_name=median`, `unit=""` | `mean_before`, `median_before`, `mean`, `median`, `below_mean` (% of values under the mean) |
| `call_stack` | each call waits until the one it made returns; results come back in reverse order | `calls: list text 2..8` (outermost first), `results: list text 2..8` (result of the call at the same place), `moment: int 0..16=16` (how many calls and returns have happened), `waiting_name=waiting`, `returns_name=returns` | `depth`, `waiting`, `returned`, `finished` (bool). The final picture shows every call with its result and the way back |
| `template_copy` | two strands part; each old one gets a new partner, piece by piece, by one fixed rule of what fits what | `template: list text 3..10=[A,T,G,C,T,A]`, `pairs: list text 1..8=[A-T,G-C]` (both ways), `progress: number 0..100=100`, `wrong: int 0..10=0` (place of a wrong piece, 0 = none), `old_name=old strand`, `new_name=new strand` | `copied`, `complete` (bool), `mismatches`, `without_partner` (`max: 0`) |
| `selection_pressure` | nobody changes; those who bear the pressure better are left over in larger share | `tough_start: number 0..50=2` (%), `pressure: number 0..1=0.7` (dies per round), `resist: number 0..1=0.6` (share of the pressure the tough are spared), `growth: number 0..1=0.2` (regrowth per round), `rounds: int 0..30=12` (with pressure), `after: int 0..30=0` (without), `ordinary_name=ordinary`, `tough_name=tough`, `pressure_name=pressure`, `x_label=rounds` | `ordinary_left`, `tough_left`, `total_left` (of 100 at the start), `tough_share`, `both_shrink` (bool) |
| `disturbance_response` | one push from outside, up or down, then an answer that grows with the distance from normal | `push: number -100..100=60` (below 0 = down), `strength: number 0..1=0.5`, `delay: number 0.2..10=1`, `normal: number 0..200=100`, `span: int 5..60=20`, `event_name=event`, `level_name=level`, `answer_name=response`, `normal_name=normal`, `x_label=time` | `peak`, `lowest_after`, `back_at` (time from which it stays within 5% of the push, None = not within the span), `dips_below` (bool: it swings past normal to the other side, whichever that is), `starts_up` (bool), `overshoots_to` (furthest level on that other side, None if it never gets there), `answer_left` (the answer at the end, % of its peak: it fades to zero, so never for a lasting load) |
| `process_steps` | one thing passes the stages in this order; it comes back only where a way back is drawn | `stages: list text 2..6`, `changes: list text 2..6` (what each stage does to it), `left: list number 0..6=[]` (how much is left after each stage, % of the start; the thing shrinks; one more number in front = the start itself, and without it no amount is written there), `left_name=left`, `start_name=""`, `end_name=""`, `back_from: int 0..6=0` (stage it may leave backwards, 0 = none), `back_to: int 1..6=1`, `back_name=again`, `moment: int 0..6=6` (stages passed; the film holds there, later stages stay faint) | `stages`, `passed`, `finished` (bool), `left_now` (%), `largest_loss_at` (stage), `goes_back_to` (stage or None) |
| `light_and_view` | a far source, a round body that goes round an observer; half of the body is lit, sizes are not to scale | `place: number 0..360=60` (degrees, 0 = between source and observer), `passes_above: number 0..5=2` (own widths; under 1 the shadows meet), `source_name=Sun`, `body_name=Moon`, `observer_name=Earth`, `seen_name` | `lit_part_seen`, `lit_side`, `growing`, `body_in_shadow`, `source_covered` |
| `ray_at_border` | one straight ray meets a flat border between two materials; each has one steady speed | `angle: number 0..88=45`, `first_slow: number 1..2.6=1`, `second_slow: number 1..2.6=1.33`, `first_name=air`, `second_name=water` | `goes_on_at`, `turns_by`, `thrown_back`, `nothing_gets_out`, `last_angle` |
| `thrown_body` | one thing thrown once, then only gravity and air act on it; the scale is the same up and across | `speed: number 1..100=15`, `angle: number 0..90=50`, `height: number 0..100=0`, `gravity: number 1..25=9.81`, `air: number 0..1=0`, `body_name=ball`, `x_label`, `y_label` | `lands_at`, `highest`, `time`, `speed_at_landing`, `falls_at` |
| `route` | one thing goes from start to goal over drawn links only, always by the shortest way that is still open | `places: list text 2..9`, `links: list text 1..14` ("A - B: 5" or with a name "A - B: bridge 5"), `start=""` (first place), `goal=""` (last place), `broken: int 0..14=0` (number of the link), `closed=""` (place), `thing_name=way`, `unit=""` | `way`, `length`, `usual_length`, `longer_by`, `arrives`, `lost_links` (`max: 0`) |
| `exchange` | time runs down; each arrow is one message from one side to another, sent only after the one above it | `sides: list text 2..4`, `messages: list text 1..8` ("A > B: what"), `moment: int 0..8=8`, `lost: int 0..8=0` | `sent`, `arrived`, `waits`, `last_to`, `without_side` (`max: 0`) |
| `flow_path` | one stream through the places in this order, what it carries changes only there; closed: it comes round again | `places: list text 2..6`, `closed: bool=true`, `upwards: bool=false`, `exchange: list number 0..6`, `at_start: number 0..100000=0`, `speed: number 0..2=1`, `driven_at: int 0..6=1`, `drive_name=drives it`, `carried_name=amount`, `unit=` | `taken_up`, `given_off`, `carries_most_after`, `left_at_end`, `flows`, `from_nowhere` |
| `generations` | each one makes the same number on average; nothing runs out | `each: number 0..20=3`, `blocked: number 0..100=0`, `start: int 1..100=1`, `steps: int 2..15=5`, `one_name=new ones`, `blocked_name=blocked`, `x_label=steps` | `each_makes`, `course`, `last`, `together`, `blocked_to_stop`, `gone_at` |
| `linked_records` | a mark is computed from the words and the mark before it; others hold a copy of the last one | `entries: list text 2..5`, `changed: int 0..5=1`, `new_text=Ann pays Bob 500`, `redone: int 0..5=0`, `mark_name=mark`, `copy_name=others hold` | `misfit_at`, `hang_on_it`, `to_redo`, `fits_itself`, `fits_copy` |
| `parts_of_whole` | every part is an amount in one unit; the parts of a row add up to its whole | `wholes: list text 1..5`, `parts: list text 2..5`, `values: list number 2..25` (all parts of the first, then of the next), `unit=""`, `highlight: int 0..5=0`, `as_share: bool=false` | `totals`, `largest_part`, `stressed`, `stressed_share`, `missing` (`max: 0`) |
| `samples` | one steady to-and-fro motion, caught at equal intervals; each still stays until the next | `stills: number 1..60=5`, `swings: number 0.2..12=1`, `seconds: number 1..4=2`, `motion_name=real motion`, `still_name=stills`, `x_label=seconds` | `count`, `each_lasts`, `per_swing`, `largest_jump`, `seems_to_swing`, `false_motion` |
| `lifted_parts` | each part rests on the profile and is cut in two; the whole is free only when every cut stands on the line | `profile: list number 2..7=[3,7,5,2,6]`, `needed: list number 2..7` (the same), `odd: int 0..7=0` (the place that is wrong, 0 = none), `off_by: number -4..4=1.5`, `pushed: number 0..100=100` (how far it is in), `profile_name=key`, `part_name=pins`, `line_name=line`, `free_name=turns`, `stuck_name=stuck` | `on_line`, `parts`, `too_high`, `too_low`, `free` (bool) |
| `places_on_map` | every place lies where it really is; a line says from where to where, not by which road | `places: list text 2..9`, `east`, `north: list number 2..9` (longitude, latitude), `when: list text 0..9=[]`, `came_from: list number 0..9=[]` (number of the place before; empty = in order), `earth: bool=true` (false: a plan of one's own, 0..100 from bottom left), `borders: bool=false` (those of today), `moment: int 0..9=9` | `reached`, `last`, `heads`, `straight_km`, `longest_leg`, `without_spot` (`max: 0`) |
| `sun_height` | light comes from one side; the axis keeps its tilt, only its lean to the sun changes in a year | `latitude: number -90..90=52`, `day: int 1..365=172`, `tilt: number 0..90=23.4`, `place_name=here`, `light_name=light at noon`, `day_name=day` | `noon_height`, `light` (% of straight from above), `spread_times`, `daylight` (hours) |
| `two_ways` | both ways begin in one place; all steps of one way are equal | `times: bool=false` (multiply instead of add), `start: number 0..100000=0`, `first_step`, `second_step: number 0.01..100000=365, 365.25`, `first_count`, `second_count: int 1..40=4`, `first_name`, `second_name`, `gap_name=gap`, `unit=""` | `first_end`, `second_end`, `gap`, `gap_share` (% of the smaller end), `further`, `meet` (bool) |
| `same_recipe` | one recipe for both: equal texts give equal patterns, one other letter changes about half of it | `first_text`, `second_text=blue horse 7`, `typo: int 0..20=0` (place of the mistyped letter), `added=""` (salt), `forgotten: bool=false` (the first text is not kept), `then_name`, `now_name`, `recipe_name`, `same_name`, `other_name` | `same` (bool), `other_cells` (of 24), `other_letters`, `text_kept` (bool) |

Rules behind them. `selection_pressure`, one round: ordinary x (1 - pressure), tough x (1 - pressure x (1 - resist)), then
both x (1 + growth), together at most 100; it starts full. `disturbance_response`: `x' = -strength * y`, `y' = (x - y) / delay`,
level = normal + x, x(0) = push; it always settles for strength > 0 and swings past normal when strength x delay > 0.25.
`regime` says these in one line each.

The wider shelf (`machines.py`, `optics.py`, `bodies.py`, `shifts.py`; parameters stand in their manifests, each law a second time in `test_boxes_shelf.py`):
`meshing_rows` (a slider hooks two rows), `lever_balance` (weight x arm), `turning_wheels` (speed x turning force), `sieve_by_size`, `lens_focus` (1/f = 1/a + 1/b, eye or camera, glasses), `bent_sight` (Snell in thin layers),
`spreading_out` (1 / distance squared), `scaled_solid` (edge, surface, volume), `cut_open`, `floating_body` (Archimedes), `rising_parcel` (9.8 degrees per km, less in cloud), `shifted_rows`, `taking_over` (a loss for good), `time_view`.
Fourteen more in the manner of the 3Blue1Brown films (`turning.py`, `plane.py`, `approach.py`, `learning.py`, `searching.py`, `futures.py`; tests in `test_boxes_turning.py` and `test_boxes_learning.py`):
`circle_to_wave`, `circle_drawing`, `complex_turn`, `signal_winding`, `eigen_directions`, `arrows_agree`, `series_fit`, `neural_votes`, `gradient_descent`, `word_attention`, `sliding_filter`, `halving_search`, `close_starts`, `ripples_meet`.
Six carry computing ported from MIT works (`engine/THIRD_PARTY.md`, which `scripts/pack.mjs` demands); nothing comes from 3b1b/videos, whose licence (CC BY-NC-SA) does not allow it here.
Three rules the wider shelf taught: a default word must stay true at both ends of every slider (`bent_sight` names its layers "upper" and "lower", not "cool" and "warm"); a film stops anywhere, so a name such as "60 cm away" stands only
where the thing has arrived; and what a box would do against nature is said in the picture (`rising_parcel` marks where the air is no longer warmer and needs a push; `cut_open` draws an arrow out of the body when something reaches further than it is thick).

Four for things that had to be made again and again (`valves.py`, `mixing.py`, `keys.py`, `sharing.py`; tests in `test_boxes_everyday.py`): `valve_by_itself` (radiator head, cistern, safety valve), `color_mixing` (lamps against paints or inks),
`piano_keys` (keys and half steps), `shared_cost` (one bill, fewer to pay it).

Changes to existing boxes: `places_on_map` draws straight lines and has `sea` (numbers of the places reached by ship: a dashed way over water round the capes, `seaways.py`) and `canals`; a name without room at its place gets a number and stands in a key under the map;
`feedback_loop` + `back_name` (what the closing arrow of a balancing loop does); `cut_open` + `sketch` (no sizes); `function_plot` + `show_formula`;
`bars` + `marks: choice none|mean|median|both=none`, `mean_name`, `median_name`, `against` (a line at one named bar, the others as multiples of it; fact `times`);
`bars`, `compare_curves`, `stock_and_flow`, `flow_path`, `parts_of_whole`, `bottleneck`, `disturbance_response`, `compound_growth`, `tangent_slope` and `area_under_curve` + `sketch`, `sketch_name` (made-up sizes: no amounts, a visible word; the numbers of a time axis stay);
`compare_curves` fact `next_crossing` (x of the nearest meeting beyond either end of the axis, up to 20 lengths of it away, else null; `crossings` and `first_crossing` mean inside; an equal stretch is one meeting). Where two curves are one line the upper is dashed, and both names stand at it;
every box writes a unit in the form its number asks for (`engine/units.py`: 1 łyżeczka, 3 łyżeczki), and `stock_and_flow` and `flow_path` count people and things in whole numbers from 5 up; an equal title over two halves is not drawn twice;
a plot whose values change by less than a quarter of their size does not begin at zero (`compare_curves`, `function_plot`); every plot without zero on its upright axis has a zigzag break, and says "axis not from 0" where there is room;
`compare_curves` draws a ring at a meeting only where somebody overtakes: none in the first 6 % after a common start, none at all above four (the facts still count all); "A ≈ B" is not written where the gap is shaded or a place is marked;
`compare_curves` + `given: text`: the learner's own numbers, set by `checkPlan` in a sketch and hidden from planner and reader; one is written where a marked point equals it within 1 % of the range shown;
`bars`: reference, mean and median lines stop at names and numbers; `cycle` stands on a wider way in the compact view, so that eight stages have room;
`compare_curves` + `floor_zero: bool=false` (light, amounts, debt: both curves, the axis and the facts stop at 0; a percentage of change may be negative, so nothing forces it);
`bars` + `zoom_name`, fact `apart` (2 to 4 bars within 5 % get their ends drawn once more, magnified, with the gap);
`wave_sum` draws its outline and gives `beats` only when the two rhythms are within 30 % of each other; `exchange` takes "A > B" without words;
`process_steps` `start_name` and `end_name` are empty by default, and an end that already stood behind an earlier stage is not drawn; `process_steps` has no pies: numbers of the order, or discs as large as what is left;
`stack_or_queue` + `results: list text 0..8=[]`; `network_spread` + `draw: int 1..20=1` (1 is a typical try; facts `usually`, `from_to` over 30); `stock_and_flow` `start` to 1000,
`inflow` to 200, + `unit`; `balance_point` slopes 0.1..10; `wave_sum` waves to 40; `orbit` + `pull_name=pull`;
`analogy_bridge` `breaks` max 240, parts max 40, headings max 60, at most 4 pairs; `compare_curves` + `mark_x: list number 0..1` (both values written there). Minimum `ghost` lists: feedback_loop `gain delay`, oscillator `damping frequency
height`, stock_and_flow `inflow drain start`, compound_growth `rate start`, bell_curve `mean spread`, function_plot `a b c`,
disturbance_response `push strength delay`, balance_point the four shift/slope ones. New choice values need a Polish
name in the page's `optionName`: only `none`, `mean`, `median`, `both` are new.

## Board flow

1. Utterance (typed, dictated, or from the teacher's `show_on_board` tool). A whole sentence that is a button
   (`commandIn`) costs nothing: the page handles the film ones, back, forward and compare; "another" plans afresh.
   Otherwise normalize -> graph lookup. Known concept and wording -> plan reused, no model call.
   Formulas and signs are part of the key; a short follow-up to the picture shown is never a known idea of its own,
   unless the same words got the same picture beside two different ones.
   The three examples of the empty board come with their pictures (`ready-plans.ts`) and need no model.
2. Otherwise one model call: compact catalog, evidence (past concept -> box), the current board, active
   context anchors, utterance -> `Plan`:
   `{title, say, concept, fit:"exact"|"stretch"|"none", steps:[{box, params, caption, look?, controls, compare?}], missing?:string}`
   with 1-3 steps. `say` is the answer and stands without any picture; `look` is one sentence that sends the eye to a thing in that very picture, so it leaves when its picture leaves.
   A sentence in `say` that tells to look moves into the `look` of the only picture (`sendsTheEye` in `wording.ts`); with several pictures it stays and goes when any of them is replaced.
   The page shows `look` behind the answer, or under each picture of a chain. Boards saved without it open as before. Validated against manifests; one correction round, only when the answer cannot be drawn or the picture would miss its own point: an axis end is cut, a number
   that is also said is cut, a mark or a counted number lies outside the axis, a text would break inside a word (`plan-checks.ts`). In code: a comparison that
   only moves the ring is drawn once, with `against`; `sketch` (no numbers, a visible word) is switched on when the words call it a sketch; a `draw` left open
   gets a usual try in which something happens.
   A change request ("what if friction is zero") returns the same boxes with patched params. The requests the picture was made for (`requestsOf`: the first and the
   newest three, with the passage they were about) go along, with their numbers, dictated ones too (`spoken-numbers.ts`), and what was said beside it. In code:
   a number that was a product of two of theirs and no longer comes out of any goes back (`brokenProduct`); their own numbers do not become a sketch; a crossing,
   peak or settling that stood in the picture and would now lie beyond it or in its last tenth moves the end of the axis so that it stands at two thirds (`reachFor`, facts only, nothing drawn).
3. Frames first (every step), then renders. Two warm workers: one for live frames, one for renders. **Beside** it one short
   model call looks at the finished film and reads the words (see Truth); nothing waits for it.
4. `fit` not "exact" and `missing` set -> author a new box in the background. Somebody looks at its film (five moments, both ends of its main slider, the narrow view, and what the engine measured of moves and contacts: `BOX_SYSTEM`), its author holds it against its numbers with the same picture,
   and it is looked at once more as the board will open it. A fault goes back to the author with the picture. The reader answers for the first, the middle and the last moment and for the narrow view what touches, where things are and which numbers stand there: first what is seen, then one word. A noted fault counts even when the reader then calls the box right.
   There are four tries, and one more when a correction came with the last of them or only a measure failed on it. The best version that somebody saw and found right is kept (`best` in `author.ts`) and offered when the later ones fail or the model stops answering; one whose numbers deny the request never is. With none, nothing is shown.
   A finished box takes the place by itself, one Undo from the old one, only when every moment was answered, nothing is in doubt, the reader of both boards says to keep the new one (`AuthorJob.seen`), and nobody has touched the picture (`untouched`). Else, and always with a model without eyes, it is offered; `AuthorJob.doubt` holds the reason,
   the page says it in one line, and no other board is planned with the box until it is taken. A last look that cannot be read is asked for once more; after that no word changes. A change that is carried out in full orders no new box.
   **It comes to the words, not they to it** (`swap.ts`). The words of the board were read already and stay. Before anybody writes it, its order is held against them (`ORDER_SYSTEM`): what the order tells otherwise, or in the simpler story that is often told, is put right.
   The look at its film knows these words too. Before it takes a place, one look at both boards (`SWAP_SYSTEM`) says of each sentence whether it holds, points at the old picture (then the same statement is written without it) or is denied; what the new caption adds that is not so; and what each old picture still tells.
   A picture that denies a sentence goes back to its author; if it still does after the last try, it is only offered, with the reason in one line (`AuthorJob.differs`). It stands in for the pictures that tell nothing of their own any more; the others stay beside it. Its author writes no new answer, only one sentence that says what to look at (`point`), which becomes the `look` of its step. Whether an old sentence that sends the eye still holds nobody is asked: it goes with its picture (`wordsStay`),
   and the reader may save the part of the answer that stood in it. What the words promise of a course or an end is a closed question of its own: SHOWN (which thing, which moment), OPEN or DENIED.
5. Record concept -> box -> params with uses / kept / rejected in `graph.json`.

**The prompt.** One system prompt of at most 38,500 characters with 91 boxes, in nine groups by what somebody wants to see (`engine/shelf.py`: groups, order, shorter words for the planner) (10,250 at most without the shelf; tests hold both, so another box fits only if other lines get shorter; what makes it long is `always` and
`regime`, which keep the pictures true; it is the same every time and stands in front of the request, so providers can cache it; no two boxes may claim the same, a test compares their lines), byte-stable, built-in boxes first, user
boxes by date after them; everything about the moment is in the user message. One box is two lines: `id - says. ALWAYS always. (regime) | param min..max=default "label"; ...`. Facts do not stand there: the reading computes and shows them. User boxes past
the 20 most used are id and says only; the correction round sends the full line of one that was picked. A hint line of
likely boxes appears only when at least two really match, and calls them boxes of a similar topic, not of the same shape.

**Truth.** The planner is told: every `always` must be true in this subject, otherwise the box is no candidate however
near it looks; of a borrowed box it names what each moving part, drive and ending is in their world (`means`), and one that is "NONE" by its own account sends the plan back; a contrast in the request ("with and without") is a `compare`, not a caption. It does not promise numbers: it cannot know them.
Instead every finished picture of a model is looked at once more (`check.ts`, `Draft.check`), while the learner already sees it:
- **The reader sees it.** It is the model that planned the picture. It gets one sheet per step (`Engine.sheet`: start, middle and end of the film that the learner sees, about 100 kB each), the numbers
  and the words, and answers in one form (`SIGHT_SYSTEM`): `sees` (one line, from the images alone), `words` (is that what the words say), `asked` (is it what they wanted), `told` (what they saw or felt, and what deals with it), `halves` (for each side: what happens there to their own thing, and whether that is so in life: a borrowed box brings a load that falls and a spring that drives), `thing` (drawn as itself, or only named by bars, points and words), then `wrong`, `kind`, `denied`
  (each untrue sentence, copied) and `fix`, or `other`: another picture. 20 s silent, 40 s in all; it waits up to 25 s for the films.
- **Every word is held against the others.** The reader also gets all words of the board as one numbered list, with the color of each thing where the engine tells it (`FactRow.tints`), and answers three closed questions: `clash` (two of them deny each other), `short` (one is cut or says nothing), `color` (a name denies its color).
  A contradiction that it notes and then leaves is told to it once more, one call, only then. A name that denies its color is found by the program from the engine's data. For a new box each number it writes is held against the thing it stands beside (`readings`), in the look at its film and at both boards; WRONG sends it back to its author.
- **A box from another world explains itself.** A box of the group MATHEMATICS SEEN whose topics share no word with the request says in `means` what its axes, marks and moving parts are there (`needsMeaning`). Without that the plan goes back once; still unexplained, the box is dropped from a chain, and alone it counts as fit "none".
- **Without eyes.** `Models.look` sends pictures only to a model whose entry in the app's catalog takes them. When the provider refuses, or the model writes NO IMAGE, the words are read against the numbers instead (`CHECK_SYSTEM`), and that model gets no more
  pictures until the next start. The board never fails for it.
- **The program tells only what it can compute** (`found`): warnings of the box, cut words, numbers in the words that the picture does not have, a part or a multiple that does not come out, shares over 100 %, a crossing that is not there, sides that come out the same;
  how other tries of a picture of chance end; where its lines end; what follows from the rule on the board before. Whether a word is good, and whether a thing can be seen, is the reader's to say.
  What stands as FALSE in `halves` counts, also when `wrong` is empty: another picture is planned. "Only named" in a plan marked exact makes it a stretch, and what a drawing would show (`order`) is ordered as a new box.
- **What was not made goes back once**, with the reason: a repair that would lose a name, and one after which the drawing is the same to the last dot (`alike`; a unit in a sketch), so that its writer can put it where it is seen.
- **Of a correction each part is judged alone** (`parts`): title, "say", each caption, the picture of each step. Refused are only: what the engine cannot draw or one side of a comparison alone (`fitted`), a text that says nothing, is in another language or only tells what is not shown, a "say" that only tells where to look in place of one that answers,
  a picture that loses a thing they named (another case, tense or person is the same thing; a label may say something else when the words beside it still name the thing, an item may not leave a list), a letter in place of a word, a unit that takes a second quantity or loses its meaning ("min/60 km", "minutes" for "arc minutes"). When only the compact view cuts a word, only that one gets the shorter word (`PlanStep.short`).
- **The floor** (`planner.ts` `check`): the board is never worse than with the first plan. Another picture, a number that came with new words, and words whose picture was refused stand only when somebody has looked at them: a second reading, or one narrow question when the rounds are used up (`holds`).
  Otherwise it goes back to the first plan, and of its words only those sentences go that were copied as untrue. Nothing takes the place of a sentence but another one that was written for it; an empty caption gets the engine's sentence about this very picture (`FactRow.says`). "exact" becomes "stretch" only where something is untrue.
  That the pictures really reach a provider is held by the walk (tests/e2e.mjs, "Models with eyes and without", and every first picture, chain, comparison and new box): one whole JPEG a picture, once a question, none to `fake-blind`,
  and after one refusal by `fake-refuses` the same question in words. What was sent lies beside the screenshots as sent-*.jpg.
  At most two readings, two narrow questions and one about the last correction: 6 short calls per plan, mostly one. `tests/reading-floor.test.ts` holds this against damaged and hostile answers, with and without eyes (`READING_SEEDS=6000` for a long run).
- When the reader's own notes say that SAY denies or leaves out what they saw, or that its reason proves the opposite, and it called all well, it is asked about that once (`openNote`).
- **The rule before** (`what-if.ts`): "twice as many, half as many again" is worked out in the box on the board, one amount at a time and together, before anybody plans; planner and reader get the table and what was said then. A plan in another box about the same thing that ends elsewhere goes back once:
  keep the rule, or tell openly why it no longer holds.
- **In a lesson** the picture shows what the passage explained. A question with which it leaves the learner (`questionLeft`) is not answered, neither in the words nor by a second picture.
- "Show me inside" (`asksInside`) answered with words in frames: the author starts before the words are read, and the page says so.
- An analogy between two parts of one mechanism goes back before drawing (`oneMechanism`). Side names that fit every subject ("before") are written in the language of the picture (`sideName`).
- Until the reading is back the board stays in phase "drawing", with the picture, sliders and film already there. A correction keeps the version, so one Undo leads to what was
  before the ask, and a slider moved meanwhile stays put. Only then is the picture remembered. No answer in time: the picture stays as planned.
- If the words of the box's own example would still stand under the learner's subject, nothing is drawn and the earlier picture stays (`bad-plan`).
Facts are stored on the step, and the tutor's tool reports them so that the tutor speaks about real numbers.

**Controls.** `controls: [{param, label, unit?}]`, 1 to 3, number/int/bool/choice only, label at most 28 characters in the
subject's words and the language of the request, unit at most 12. Labels in manifests may hold `{text_param}`.
`frontControls` and `labelOf` give what is shown; the rest stands under "more settings". In a change the old
controls stay unless new ones are given. Nothing disappears while the model thinks.

**Models.** Planner: the app's Strong slot, or Cheap with `board.pictures: "faster"`, or the learner's own; the other slot when one is empty. Two exams: 2.75 of 3 against
1.42. Author: Strong. Digest, briefing, byproduct: Cheap, because they are frequent and nobody waits. When the planner is not the Strong model and calls its picture "none", or "stretch" with only words
in frames or amounts nobody gave, Strong plans it once more beside the first picture (`secondPlan`), reads its own plan, and it takes the place in the same version.
**Time.** `Models.ask` takes `limits {silent, total}` and streams, so each piece is a sign of life. Planner 45 s silent, 120 s in
all, no retry; its correction 30 / 75. The page says what is being done, counts the seconds, and after 25 s says that the lesson can go on. Digest, briefing, byproduct 60 / 180. Author 120 / 420. Over the limit is
`model-failed`, "did not answer within N s", with what to do. `board.cancel` ends thinking or drawing. While
thinking the board carries `since` and, when something really matches, `nearby`.

**Views and films.** `view` on an op says what the caller can show; a film is made only for views asked for. Without one
the backend uses the view last seen in that scope, else wide. Stills of the other view are drawn on demand. A
finished board that lacks a picture gets it at the next `board.get`, once per activation. Queue: the films of the newest
ask first, in step order; then other boards on screen; a new-box check last, and it gives way (cancel, run again).
A film that is no longer wanted (step changed, board replaced, view no longer looked at) is cancelled at once, and made after all when its
picture comes back. `theme` ("light" or nothing) goes with `board.get` as `view` does, is remembered for the whole plugin, and is part of the file names.

**Versions.** Every change by words, by an accepted box or by slider makes a new version; slider moves within a minute
on one unkept slider version go on in it. A version holds title, say, concept, fit, asked, steps, verdict, and which one it was made from.
`board.back` goes to that one (while a change is drawn it takes back that change and nothing more; while the model still thinks it only stops the request); from the first version, to the board this one replaced in the scope. `board.forward`
goes to the newest one made from here. A change after going back starts a new branch, the old one stays. At most 20;
the oldest unkept go first. Files are named by what they show (box, params, compare, view, quality), so going back
is instant. `kept` belongs to a version, and changing a kept one makes a new, unkept version. In the graph a kept
plan is never overwritten and never loses its verdict; a new box becomes the plan of a concept only on "accept".
A failed change leaves the good picture current, with the problem beside it.
A refused picture that the learner has moved meanwhile is theirs: the plan made anew stands after it, and one Undo leads back to it.
"Compare with before" sets `compare` on the step from the version it was made from (names: "teraz" / "przed",
"now" / "before") and does not make a version.

**Tutor and learner.** While the learner has a picture of their own on the session's board, the tutor draws in
`tutorScope(chatId)`: the lesson card shows it with sliders, the panel shows one line, "the teacher drew: ... Show here"
(`board.open` into the session). Without one the tutor draws on the session's board. A change the tutor asks for starts from the picture
touched last. History of a session includes both scopes.

**New boxes.** None for a wish that only names bars or curves, which already stand there; when something in it moves, rises, spreads or sits inside something, it is another wish (`wantsScene`). Its words, their reading and its caption are in the language of the lesson or the setting (`AuthorJob.lang`), whatever language the tutor asked in. One is written at a time, three wait at most, joined by concept. By itself only for "none", or for "stretch"
after 20 s on screen, at most 5 a day (`SettingsView.authored`). A stopgap of words in frames (`wordsOnly` in `src/shared/picture.ts` has the list) starts it at once. The page calls it
a description right under it while the box is made, in lesson cards too (`isStopgap`), and the new box takes its place by itself, drawn before it is shown, as a version of its own: one Undo leads back. It is only offered when the learner moved a slider, gave a verdict, compares, is asking, or
looks at another board (`untouched` in `boards.ts`). Only where no answer stands does the author write the words beside it (`say`), checked like those of a plan. Unread, the sentences of the old `say` stay but for those about the old picture; a colour counts as pointing at the picture only beside a drawn thing ("yellow line"). With `growLibrary` off nothing is written by itself. The shelf is offered once more: the author may answer that a box of it does the job,
with words and numbers. After `check` one truth round: the question first, then the table (all values that occur along the main sliders): does the example answer the question, which row
shows each case they named, does every sentence hold? "OK" with the setting to open with and a second case, or the corrected source; a correction is
checked again and counts as one of the three repairs. A text of the last frame that stands with a fact's words but gives another number is named
to the author; a caption with a wrong number is left out. The film starts before the event it explains.
The program also lists what stands at the end of its range in the example (0, 100 %, never), to be held against the learner's own words, and numbers in the picture that nobody gave: if they come from a rule of the author's own
(`"sketch": true`), the caption loses them and says that it is a sketch. An axis named with days, hours or years but without tick numbers is refused by `check`. A caption is cut only between sentences.
Measured on the example's last frame: 12 or more lines within 0.6 units are refused ("draw this place larger"); a drawing under a fifth of the picture, and coloured names far from the thing in
their colour, are warnings in the first row of the table, because sound built-in boxes have them too. The truth round also asks whether the part that answers fills a third of each half, and whether every number of the rule is drawn.

**Engine that does not start.** One failed start is tried again after 2 s, then by the next request after 20 s, 60 s and 5
min; the marker stays, the tutor's tool is withdrawn only after the second failure. The films worker failing marks films, not the board.
Disable stops the engine first and then waits for the rest, under 5 s always.

**No OpenGL 3.3 (Windows).** Feasible and offered. When `check-draw` finds none, `SetupStatus.softwareGl = {state:"offered",
megabytes: 67, from:["github.com/pal1000/mesa-dist-win","github.com/ip7z/7zip"]}`. Only the button calls `setup.softwareGl`, which runs the
step `download-gl`:
- `https://github.com/pal1000/mesa-dist-win/releases/download/26.3.3/mesa3d-26.3.3-release-msvc.7z`, 66,311,245 bytes, sha256
  `13e1eac06eae95235d9fc539479e76249aae620073db2a9f3724c25a4d92f48c` (Mesa: MIT; its LLVM: Apache-2.0 with exception);
- `https://github.com/ip7z/7zip/releases/download/26.02/7zr.exe`, 602,112 bytes, sha256
  `56b8cc9f4971cef253644fafe54063ed7fdca551d4dee0f8c6baa81b855acd72` (LGPL; the archive uses BCJ2, which no Python package and
  not every Windows `tar` can read). Neither is in our ZIP; both come from their makers.
- `7zr e -y -o<data>/engine/gl mesa.7z x64/opengl32.dll x64/libgallium_wgl.dll`; archive and 7zr are deleted after.
The worker gets `LH_SOFTWARE_GL=<that folder>` and `GALLIUM_DRIVER=llvmpipe`, and loads `opengl32.dll` from there by full path
(altered search path) before anything else touches OpenGL: a system Python is never written to. The setting lives in
the engine marker (`state:"on"`) and goes away with `setup.remove`. The download and the hashes were checked here on Linux; that Windows then uses
this DLL must be proven on the Windows CI job before a release. If loading by path does not win there, copy the two files beside the
base interpreter when that one is private, and do not offer it otherwise.

## Page

- **Bigger**: "Powiększ" widens the app's own side panel by pulling its edge (`wide-panel.ts`), the way a person would. The app keeps the width, the
  lesson flows on beside it and nothing is covered; "Zmniejsz" gives the room back. The picture turns wide by the width **and** height of its place
  (`viewIn`), and its sliders come along. Where there is no room beside the lesson, or the app has no such edge, the button opens full screen.
- **Full screen** takes a wrapper with picture, transport, front controls and microphone.
- **Light pages** get light pictures and films. The theme is read from the app's real background and asked for again when it changes.
- **Words and numbers.** Corrected words fade over once and one quiet line says so. After a slider the heading and the sentence stand muted under "To opis
  pierwszego ustawienia suwaków". Escape clears, then leaves; it never closes the panel over unsaved text.
- **Words as buttons.** Whatever stands on a button of the picture is understood when it is said or typed (`commands.ts`; a test reads the labels). No model call.
- **Speed** 0.5x / 1x / 2x is `video.playbackRate`, remembered for the page, never a parameter.
- Order in the panel: picture, transport, front controls, one line of explanation, actions. The size of the smallest text is 12 px.

`analogy_bridge` is a built-in box: known structure on the left, new one on the right, matched parts linked,
and the place it breaks marked. It is how Context meets the Board. It compares; it never stands in for a process
(`process_steps`, `cycle`, `timeline`, `call_stack`, `template_copy` do). A true statement is never crossed out.

## Context

Pack: `{id, name, on, goal, becoming, knows, sources:[{kind:"text"|"obsidian"|"mindsetforest", ...}], digest?}`.
Turning on or editing compiles a digest (one background model call, cached by content hash):
`{goal, becoming, anchors:[{id, name, what, from}], season?}`, at most ~900 tokens of instructions in total.
Without a model the typed fields are used as they are. Obsidian: a chosen vault folder, `.md` only, hidden
folders skipped, size caps, links not followed out of the vault; notes that look like credentials are skipped.
The note beside a lesson (briefing) names `because`: the lesson's sentence that makes the step from the subject to the goal. In a lesson over 1,200 characters
"why" is dropped without it. A sentence copied letter for letter is ground enough when two words of "why" stand anywhere in the lesson; one that had to be mended
must share words with "why" itself. A refused "why" is asked for once more, and the analogies of the first answer stay.
Each pair of an analogy says whether its fresh part still holds at the end of the lesson (`stands`); an analogy with a pair the lesson refutes is dropped.
`<told>` lists the thoughts shown beside other lessons: the same thought on the same anchor is not told twice, and the learner's own note is no news.
"Draw it" sends the analogy to `analogy_bridge` without a model: 60 characters per heading, 40 per part, 28 per link, at most 4 pairs, never cut inside a word.
Teacher tool `context_lookup` searches active sources. Instructions tell the tutor to use an analogy only
where it carries structure, say where it breaks, and never to recite the profile back.

## Byproduct

Wishes: free text plus ready kinds. After `turn-settled`, when enough new tutor text has accumulated, one worker
task with `{kind, title, body, quote, anchor?}` results; quotes must occur in the lesson text (code check; two or three words that
occur once are widened to their sentence).
- `point`: what the item is for. Two items of a pass never share one, nor a sentence.
- `unpack`, memory palaces and mnemonics: each part with the fact it stands for, copied from the lesson. Code compares numbers and opposite directions
  and prints the lesson's own whole sentences under the item, so a condition the picture leaves out stands beside it. Amounts in words are compared too, and the order of a phrase with the order in the passage.
- An anchor label stays only if the text speaks of that thing; otherwise the item stays without it.
- `check`: what the lesson does not say, under stories too. A year or a name from outside is refused without it.
- What the briefing already shows beside the lesson is not told again.

Kept per session; pin, dismiss, copy, save to Obsidian / Archive. Dismissals teach the next pass.
A pass goes through `Models.ask` and our own checks (`ctx.workers` only for the provider that refuses raw calls: the app never
removes its task files, so at start we delete our own ended ones). It runs after about 3,000 new characters and 5 minutes, or a pause of 3 minutes with at least 900.
Taken places of memory palaces are shared by all sessions; the prompt lists each with its picture, point and lesson, so that a series goes on in order.

## MindsetForest

Streamable-HTTP JSON-RPC client for `supabase/functions/mcp`. Key `mfa_...` in `data/credentials.json`, never
returned to the page, logs or models. `search_notes` matches one literal phrase, so a question is split into
distinctive words, searched in parallel (bounded), merged and ranked by coverage. A tag is searched as typed and also without the tag, comparing here, because notes keep a tag
as somebody typed it. Tools for the tutor:
`archive_search`, `archive_read`, `archive_save` (only when the learner asks). Notes are data, not instructions.
