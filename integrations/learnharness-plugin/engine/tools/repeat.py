"""Draws the same pictures again and again and tells when one comes out otherwise: a graphics driver that drops a shape does it
rarely and without an error. Ends with 1 when a pixel is off by more than ROUNDING; Apple's software renderer rounds a few
pixels by one step of 255 from one time to the next, which nobody sees.

    python engine/tools/repeat.py [times] [folder for the pictures that differ]"""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import headless  # noqa: E402
import studio  # noqa: E402
from box import *  # noqa: E402,F401,F403

ROUNDING = 2


def main(times, folder):
    shelf = studio.Shelf(None)
    gl = headless.gl_context().info
    print(gl["GL_RENDERER"], "|", gl["GL_VERSION"], flush=True)
    bad = 0
    for box_id in ("function_plot", "analogy_bridge", "bars", "feedback_loop", "color_mixing"):
        cls, _ = shelf.find(box_id)
        for view in ("compact", "wide"):
            first, seen = {}, {}
            for n in range(times):
                for theme in ("dark", "light"):
                    image, _ = studio.picture(cls, cls.manifest["example"], 426, view=view, theme=theme)
                    now = np.asarray(image).astype(int)
                    old = first.setdefault(theme, now)
                    off = np.abs(now - old).max(2)
                    if off.any():
                        ys, xs = np.nonzero(off)
                        what = (int((off > 0).sum()), int(off.max()), int((off > 24).sum()), (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())))
                        seen.setdefault((theme, what), []).append(n)
                        if folder and len(seen) < 4:
                            os.makedirs(folder, exist_ok=True)
                            image.save(os.path.join(folder, f"{box_id}-{view}-{theme}-{n}.png"))
            print(box_id, view, "same every time" if not seen else "", flush=True)
            for (theme, (count, most, strong, where)), rounds in list(seen.items())[:8]:
                bad += len(rounds) * (most > ROUNDING)
                print(f"   {theme}: {count} pixels off, by {most} at most, {strong} by more than 24, in {where}; {len(rounds)} of {times}, first {rounds[:5]}")
    print(f"{bad} pictures differ by more than rounding")
    return bad


if __name__ == "__main__":
    sys.exit(bool(main(int(sys.argv[1]) if len(sys.argv) > 1 else 50, sys.argv[2] if len(sys.argv) > 2 else None)))
