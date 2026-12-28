# Board engine

A Python worker that turns `{box, params}` into a JPEG (tens of milliseconds) or an H.264 film (a few
seconds) with [3b1b/manim](https://github.com/3b1b/manim) (manimgl 1.7.2). The protocol is in `../DESIGN.md`.

- `worker.py` protocol, `studio.py` boxes to pictures and films, `headless.py` manimgl without a window,
  `text.py` / `formula.py` words and formulas without Pango or LaTeX, `units.py` units in the form their number asks for, `hues.py` what names say about colors, `box.py` everything a box is made of,
  `boxes/` the built-in ones, `shelf.py` in which groups they stand for the planner and its shorter words for their parameters, `sheet.py` a film as one picture, `moments.py` what the moments of a new film say against each other (clocks, facts, walls), `links.py` what a new box declares about its parts (what moves, carries, passes or equals what) held against its film, `extras.py` extra packs of boxes from `packs/` (none here; see Extra packs in `../DESIGN.md`), `fence.py` the checks and limits around generated ones, `AUTHORING.md` how to write one.
- `coast.json` holds the coastlines behind `places_on_map` (Natural Earth, public domain; `tools/build_coast.py` makes it); `boxes/seaways.py` finds the way of a ship on them.
- `fonts/` is a subset of Inter (OFL, see `fonts/OFL.txt`); `wheels/` holds an empty stand-in for ManimPango,
  which manimgl imports and we do not use (it has no Linux wheels). `tools/` rebuilds both.

```
python -m venv venv && venv/bin/pip install --only-binary :all: -r requirements.txt pytest pytest-xdist
venv/bin/python -m pytest tests -n 4          # everything
venv/bin/python -m pytest tests -m "not slow" # without the films
venv/bin/python tools/look.py /tmp/look orbit --film   # pictures to look at
venv/bin/python tools/look.py /tmp/look orbit --view compact --small   # as they are seen in a narrow panel
```

Every picture exists in two views, wide (16:9) and compact (6:5, for the side panel). `studio.py` sets the view before a box
draws; `label` then makes words 15% larger and never smaller than 11 px where that view is shown. `tests/test_view.py` measures
this on every box: example, extremes and long Polish words, in both views. A generated box from before the compact view is drawn
in it when it fits, otherwise its wide picture is shown whole inside the compact frame.

A new box is measured too (`box.py`): a dozen lines in a spot of half a unit are refused (`pile_problems`), a small drawing and names far
from the thing in their color stand among the warnings of the first row of its table (`drawing_remarks`), for its author to look at.

Drawing happens in the main thread, requests are read in another one, so `{"op": "cancel", "target": id}` stops a film at its
next frame (about 20 ms, 70 at worst) and the worker lives on. Closing its input ends it after what is running.

pip reads `--find-links ./wheels` relative to `requirements.txt`. uv does not: give it `--find-links <engine>/wheels`
and a copy of the file without that line. Python 3.10 to 3.13, 64-bit, OpenGL 3.3 (software rendering is enough).

On Windows without OpenGL 3.3, `LH_SOFTWARE_GL=<folder>` names a folder with Mesa's `opengl32.dll` and `libgallium_wgl.dll`;
`headless.py` loads them by path before anything else touches OpenGL.

The fence is a fence, not a sandbox: an allow-list over the syntax tree, a separate process, time limits everywhere, arrays of at
most 5 million numbers checked before they are allocated, and a memory limit that only Linux enforces (elsewhere a thread watches
the process size when psutil is there).
