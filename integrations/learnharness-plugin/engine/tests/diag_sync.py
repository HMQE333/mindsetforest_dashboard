import os, sys, time, inspect, textwrap
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import headless, studio
C = headless.BoardCamera
print(headless.gl_context().info["GL_RENDERER"], os.cpu_count())
shelf = studio.Shelf()
fill, scissor = inspect.getsource(C._draw_fill), inspect.getsource(C._scissor).replace('sys.platform == "darwin" or ', "")
def made(source, *changes):
    for a, b in changes:
        assert a in source, a
        source = source.replace(a, b)
    space = {}
    exec(textwrap.dedent(source), headless.__dict__, space)
    return next(iter(space.values()))
page = ("self.fbo.scissor = region", "self.fbo.scissor = None")
canvas = ("canvas.scissor = tuple(int(v * scale) for v in region)", "canvas.scissor = None")
def aligned(n):
    return made(scissor, ("return (x0, y0, x1 - x0, y1 - y0) if x1 > x0 and y1 > y0 else None",
        f"""if x1 <= x0 or y1 <= y0:
            return None
        x0, y0, x1, y1 = x0 // {n} * {n}, y0 // {n} * {n}, min(-(-x1 // {n}) * {n}, width), min(-(-y1 // {n}) * {n}, height)
        return (x0, y0, x1 - x0, y1 - y0)"""))
F, S = made(fill), made(scissor)
modes = {"clip_both": (F, S), "whole": (C._draw_fill, lambda self, box, w, h: (0, 0, w, h)), "clip_canvas": (made(fill, page), S), "clip_page": (made(fill, canvas), S),
         "even": (F, aligned(2)), "tile32": (F, aligned(32)), "tile64": (F, aligned(64))}
for mode, (f, s) in modes.items():
    C._draw_fill, C._scissor = f, s
    os.makedirs(os.path.join(sys.argv[1], mode), exist_ok=True)
    for box, cls in shelf.builtin.items():
        studio.picture(cls, cls.manifest["example"])[0].save(os.path.join(sys.argv[1], mode, box + ".png"))
    times = {}
    for box in ("cycle", "orbit", "feedback_loop", "tree"):
        t = time.time(); studio.film(shelf.builtin[box], shelf.builtin[box].manifest["example"], os.path.join(sys.argv[1], "x.mp4")); times[box] = round(time.time() - t, 2)
    print(mode, times, flush=True)
os.remove(os.path.join(sys.argv[1], "x.mp4"))
