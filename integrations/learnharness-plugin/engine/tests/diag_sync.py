import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
import headless, studio
import OpenGL.GL as gl
ctx = headless.gl_context()
print(ctx.info["GL_VENDOR"], "|", ctx.info["GL_RENDERER"], "|", ctx.info["GL_VERSION"], flush=True)
no = lambda: None
modes = {"none": (no, no), "flush drawn": (gl.glFlush, no), "flush shown": (no, gl.glFlush), "flush both": (gl.glFlush, gl.glFlush),
         "finish drawn": (gl.glFinish, no), "finish shown": (no, gl.glFinish), "finish both": (gl.glFinish, gl.glFinish), "none again": (no, no)}
shelf = studio.Shelf()
truth = {}
def shoot(cls, n):
    return [np.asarray(studio.picture(cls, cls.manifest["example"])[0]).astype(int) for _ in range(n)]
for name in ("finish both", *modes):
    headless._drawn, headless._shown = modes[name]
    bad, total, start = {}, 0, time.time()
    for box, cls in shelf.builtin.items():
        shots = shoot(cls, 6)
        if box not in truth:
            truth[box] = np.median(shots, axis=0)
        wrong = sum(int((np.abs(s - truth[box]).max(2) > 24).sum() > 40) for s in shots)
        total += 6
        if wrong: bad[box] = wrong
    print(f"{name:13} wrong {sum(bad.values())}/{total}  {(time.time() - start) / total * 1000:.1f} ms each  {bad}", flush=True)
