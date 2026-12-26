# Board engine

A Python worker that turns `{box, params}` into a JPEG (tens of milliseconds) or an H.264 film (a few
seconds) with [3b1b/manim](https://github.com/3b1b/manim) (manimgl 1.7.2). The protocol is in `../DESIGN.md`.

- `worker.py` protocol, `studio.py` boxes to pictures and films, `headless.py` manimgl without a window,
  `text.py` / `formula.py` words and formulas without Pango or LaTeX, `box.py` everything a box is made of,
  `boxes/` the built-in ones, `fence.py` the checks and limits around generated ones, `AUTHORING.md` how to write one.
- `fonts/` is a subset of Inter (OFL, see `fonts/OFL.txt`); `wheels/` holds an empty stand-in for ManimPango,
  which manimgl imports and we do not use (it has no Linux wheels). `tools/` rebuilds both.

```
python -m venv venv && venv/bin/pip install --only-binary :all: -r requirements.txt pytest pytest-xdist
venv/bin/python -m pytest tests -n 4          # everything
venv/bin/python -m pytest tests -m "not slow" # without the films
venv/bin/python tools/look.py /tmp/look orbit --film   # pictures to look at
```

pip reads `--find-links ./wheels` relative to `requirements.txt`. uv does not: give it `--find-links <engine>/wheels`
and a copy of the file without that line. Python 3.10 to 3.13, 64-bit, OpenGL 3.3 (software rendering is enough).

The fence is a fence, not a sandbox: an allow-list over the syntax tree, a separate process, time limits everywhere, and a
memory limit that only Linux enforces (elsewhere a thread watches the process size when psutil is there).
