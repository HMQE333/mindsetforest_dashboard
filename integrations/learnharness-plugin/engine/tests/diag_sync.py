"""python diag_sync.py <mode> <out>  one cold process; the caller runs several at once."""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
from PIL import Image
import headless, studio
import OpenGL.GL as gl
mode, out = sys.argv[1:3]
ctx = headless.gl_context()
fin = gl.glFinish
if mode in ("canvas", "all"):
    headless._drawn = headless._shown = fin
if mode in ("draw", "all"):
    old = headless.BoardCamera._draw
    def draw(self, batch, counts):
        fin(); old(self, batch, counts); fin()
    headless.BoardCamera._draw = draw
if mode == "warm":
    # every program and size once, twice, before anything counts
    pass
shelf = studio.Shelf()
if mode == "warm":
    for _ in range(2):
        for box in ("function_plot", "feedback_loop", "bars"):
            studio.picture(shelf.builtin[box], {}, 854)
shots = {box: [np.asarray(studio.picture(cls, cls.manifest["example"])[0]).astype(int) for _ in range(5)] for box, cls in shelf.builtin.items()}
bad = []
start = time.time()
for box, all in shots.items():
    truth = np.median(all, axis=0)
    for k, s in enumerate(all):
        far = np.abs(s - truth).max(2) > 24
        if far.sum() > 40:
            ys, xs = np.where(far)
            bad.append(f"{box}#{k} {far.sum()} px at x{xs.min()}-{xs.max()} y{ys.min()}-{ys.max()}")
            Image.fromarray(s.astype("uint8")).save(os.path.join(out, f"{mode}-{os.getpid()}-{box}-{k}.png"))
print(f"{mode:8} {ctx.info['GL_RENDERER']} wrong {len(bad)}/{len(shots) * 5} {bad}", flush=True)
