"""python diag_sync.py <out>: every box in several ways of drawing, for comparison with another system."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
import headless, studio
C = headless.BoardCamera
print(headless.gl_context().info["GL_RENDERER"])
shelf = studio.Shelf()
plain = {k: getattr(C, k) for k in ("_draw", "_draw_fill", "_scissor")}

def whole(self, box, width, height):
    return (0, 0, width, height)

def chunks(n):
    def draw(self, batch, counts):
        if batch is None or not batch.data: return
        rows, part = 0, []
        def flush():
            nonlocal rows, part
            if part:
                b = headless._Batch(batch.key, batch.first)
                b.data, b.box, b.strokes, b.fills, b.borders = part, batch.box, batch.strokes, batch.fills, batch.borders
                plain["_draw"](self, b, counts)
            rows, part = 0, []
        for d in batch.data:
            if rows + len(d) > n: flush()
            part.append(d); rows += len(d)
        flush()
    return draw

def no_border(self, wrapper, region, borders):
    return plain["_draw_fill"](self, wrapper, region, False)

def full_clear(self, wrapper, region, borders):
    canvas = wrapper.fill_canvas[0]
    canvas.scissor = None
    canvas.clear()
    return plain["_draw_fill"](self, wrapper, region, borders)

modes = {"now": {}, "whole": {"_scissor": whole}, "chunk300": {"_draw": chunks(300)}, "chunk1500": {"_draw": chunks(1500)}, "single": {"_draw": chunks(1)},
         "single_whole": {"_draw": chunks(1), "_scissor": whole}, "no_border": {"_draw_fill": no_border}, "full_clear": {"_draw_fill": full_clear}}
for mode, change in modes.items():
    for k, v in {**plain, **change}.items(): setattr(C, k, v)
    os.makedirs(os.path.join(sys.argv[1], mode), exist_ok=True)
    for box, cls in shelf.builtin.items():
        studio.picture(cls, cls.manifest["example"])[0].save(os.path.join(sys.argv[1], mode, box + ".png"))
    print(mode, flush=True)
