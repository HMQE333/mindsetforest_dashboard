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
| O3 | Useful at once | Turning a pack on inside a session yields a briefing in the panel (why this matters for *your* goal, 2-4 analogies from *your* anchors, each saying where it breaks), without asking |
| O4 | Analogies are grounded | Every analogy names an anchor that exists in the pack; unknown anchors are rejected by code, not by hope |
| O5 | Byproduct never interrupts | No dialog, toast, sound, focus change, or transcript message. One count on a top-bar button. Runs only on new material, `purpose: "background"`, off by default until wishes are set; may return nothing |
| O6 | Byproduct is worth reading | Items are specific to the lesson (cite the passage they came from), deduplicated against the session's earlier items, capped per pass; can be saved to Obsidian or the Archive |
| O7 | Talk to picture in 15 s | Everything we control (not the model call): plan accepted to first real frame <= 1 s, to playable animation <= 6 s for a single box, on 4 CPU cores with software GL. A concept seen before needs no model call at all |
| O8 | Live sliders | Drag to new manim frame p50 <= 150 ms; latest wins, never queues |
| O9 | Thinks in boxes | The planner sees the boxes and past concept->box evidence, prefers reuse, may chain up to 3 boxes, may patch only parameters of what is on the board. >= 20 built-in boxes |
| O10 | The library grows | When nothing fits: the nearest box is shown now, a new box is authored in the background, validated, test-rendered, repaired up to 3 times, saved, and reused next time |
| O11 | Generated code is fenced | AST allow-list (no imports, dunders, file/process/network access, attribute escapes), separate process, timeouts, memory limit where the OS has one. Documented as a fence, not a sandbox |
| O12 | Graph of understanding | Concepts, boxes and the parameters that worked persist as a graph, are used for routing, and can be seen and pruned |
| O13 | Archive questions | "Based on my archive, ..." works in teaching and free sessions through tools; multi-word questions find notes although the server matches one literal phrase; credentials never reach a model |
| O14 | Honest failure | Missing Python, manim, key, vault or model: the feature says what is missing and how to fix it in one place; everything else keeps working |
| O15 | Setup without a terminal | One button prepares a private Python environment with manimgl, no LaTeX and no system ffmpeg needed; progress and errors are visible |
| O16 | Polish and English | Every string of ours in both; model output follows the learner's language |

## Layout

```
integrations/learnharness-plugin/
  manifest.json package.json tsconfig.json README.md DESIGN.md LICENSE
  scripts/build.mjs scripts/pack.mjs     # dist/ and the release ZIP (python engine -> dist/assets/engine)
  engine/                                # Python: owned by ENGINE
    worker.py box.py fence.py formula.py boxes/*.py tests/ requirements.txt
  src/shared/types.ts                    # wire types, the contract below
  src/backend/main.ts                    # activation: wires the modules
  src/backend/board/*.ts                 # planner, registry, graph, engine manager, setup, author: owned by BOARD
  src/backend/context/*.ts src/backend/byproduct/*.ts src/backend/forest/*.ts   # owned by MIND
  src/frontend/*.ts styles.css i18n.ts   # owned by FRONT
  tests/                                 # node --test
```

## Engine contract (JSON lines over stdin/stdout, one reply per request id)

`python worker.py --user-boxes <dir>` prints `{"ready":true,"manim":"1.7.2","boxes":n}` once imported.
Anything manim prints goes to stderr, never stdout.

- `{id, op:"catalog"}` -> `{id, ok:true, boxes:[Manifest]}`
- `{id, op:"frame", box, params, width}` -> `{id, ok:true, jpeg:<base64>, params:<normalized>, ms}` final state of the box
- `{id, op:"render", box, params, quality:"draft"|"good", out:<abs mp4 path>}` -> `{id, ok:true, path, seconds, ms}`
- `{id, op:"check", source}` -> fence + load + one frame + a draft render: `{id, ok:true, manifest, jpeg}` or `{id, ok:false, error, stage:"fence"|"load"|"frame"|"render"}`
- `{id, op:"reload"}` re-reads user boxes
- errors: `{id, ok:false, error}`; the worker survives them.

`Manifest = {id, title:{en,pl}, says:{en,pl}, good_for:[string], shape:[string], params:{name:Param}, example:{...}, origin:"builtin"|"user"}`
`Param = {type:"number",min,max,step,default,label:{en,pl}} | {type:"int",...} | {type:"choice",options,default,label} | {type:"text",max,default,label} | {type:"list",item:"text"|"number",minItems,maxItems,default,label} | {type:"bool",default,label}`
Out-of-range numbers clamp, unknown params drop, missing take defaults: a sloppy plan still draws.

Every box is **re-skinnable**: all wording inside it is a `text`/`list` param, so one feedback loop can be
insulin, thermostats or a trading habit. A box is `class X(Box)` with `manifest`, `build(p) -> Mobject`
(the final state, used by `frame`) and `animate(scene, p)`. Colors come from one dark palette in `box.py`.
Formulas go through `formula.py` (matplotlib mathtext -> SVG), never LaTeX.

## Board flow

1. Utterance (typed, dictated, or from the teacher's `show_on_board` tool) -> normalize -> graph lookup.
   Known concept and wording -> plan reused, no model call.
2. Otherwise one model call: compact catalog, evidence (past concept -> box), the current board, active
   context anchors, utterance -> `Plan`:
   `{title, say, concept, fit:"exact"|"stretch"|"none", steps:[{box, params, caption}], missing?:string}`
   with 1-3 steps. Validated against manifests; one correction round, then a plain error.
   A change request ("slower", "what if friction is zero") returns the same boxes with patched params.
3. Frames first (every step), then renders in order. Two warm workers: one for live frames, one for renders.
4. `fit` not "exact" and `missing` set -> author a new box in the background; when it passes, offer it in place.
5. Record concept -> box -> params with uses / kept / rejected in `graph.json`.

`analogy_bridge` is a built-in box: known structure on the left, new one on the right, matched parts linked,
and the place it breaks marked. It is how Context meets the Board.

## Context

Pack: `{id, name, on, goal, becoming, knows, sources:[{kind:"text"|"obsidian"|"mindsetforest", ...}], digest?}`.
Turning on or editing compiles a digest (one background model call, cached by content hash):
`{goal, becoming, anchors:[{id, name, what, from}], season?}`, at most ~900 tokens of instructions in total.
Without a model the typed fields are used as they are. Obsidian: a chosen vault folder, `.md` only, hidden
folders skipped, size caps, links not followed out of the vault; notes that look like credentials are skipped.
Teacher tool `context_lookup` searches active sources. Instructions tell the tutor to use an analogy only
where it carries structure, say where it breaks, and never to recite the profile back.

## Byproduct

Wishes: free text plus ready kinds. After `turn-settled`, when enough new tutor text has accumulated, one worker
task with `{kind, title, body, quote, anchor?}` results; quotes must occur in the lesson text (code check).
Kept per session; pin, dismiss, copy, save to Obsidian / Archive. Dismissals teach the next pass.

## MindsetForest

Streamable-HTTP JSON-RPC client for `supabase/functions/mcp`. Key `mfa_...` in `data/credentials.json`, never
returned to the page, logs or models. `search_notes` matches one literal phrase, so a question is split into
distinctive words, searched in parallel (bounded), merged and ranked by coverage. Tools for the tutor:
`archive_search`, `archive_read`, `archive_save` (only when the learner asks). Notes are data, not instructions.
