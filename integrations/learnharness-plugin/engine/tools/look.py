"""Renders boxes to look at them: a sheet of frames at the example and the extremes, and the film.

    python tools/look.py <out folder> [box id ...] [--view compact] [--small] [--film] [--params '{"a": 1}']
                         [--compare '{"params": {"a": 2}, "name": "this", "other": "that"}']

`--small` draws them as large as they are seen in the narrowest panel: 326 px compact, 520 px wide.
"""

import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import box as kit  # noqa: E402
import headless  # noqa: E402
import studio  # noqa: E402
from PIL import Image  # noqa: E402


def stretched(manifest):
    """Every text as long as it may be and every list full."""
    out = {}
    for name, s in manifest["params"].items():
        if s["type"] == "text" and name not in ("expression", "first", "second", "u", "v"):
            out[name] = ("Zażółć gęślą jaźń nadzwyczajnie długie " * 12)[:s["max"]]
        if s["type"] == "list":
            out[name] = ([f"{i + 1} Konstantynopol i okolice bardzo daleko" for i in range(s["maxItems"])] if s["item"] == "text"
                         else [round(1 + 7.3 * i % 11, 1) for i in range(s["maxItems"])])
    return out


PHONE = {"wide": 520, "compact": 326}      # the narrowest place each view is shown in, in CSS pixels


def cases(manifest):
    full = stretched(manifest)
    return [("default", {})] + list(zip(("example", "min", "max"), studio.extremes(manifest))) + [("long", full)] + (
        [("long+max", {**full, **studio.extremes(manifest)[-1]})] if len(studio.extremes(manifest)) > 1 else [])


def sheet(images, columns=2):
    w, h = max(im.width for im in images), max(im.height for im in images)
    rows = (len(images) + columns - 1) // columns
    page = Image.new("RGB", (columns * (w + 6), rows * (h + 6)), "#777777")
    for i, im in enumerate(images):
        page.paste(im, ((i % columns) * (w + 6), (i // columns) * (h + 6)))
    return page


def option(args, name, default=None):
    if name not in args:
        return default
    at = args.index(name)
    value = args[at + 1]
    del args[at:at + 2]
    return value


def main(args):
    given, compare = (json.loads(v) if v else None for v in (option(args, "--params"), option(args, "--compare")))
    view = option(args, "--view", "wide")
    small, film = "--small" in args, "--film" in args
    out, *ids = [a for a in args if a not in ("--film", "--small")]
    os.makedirs(out, exist_ok=True)
    shelf = studio.Shelf()
    width = PHONE[view] if small else 854 if view == "wide" else 720
    for box_id in ids or shelf.builtin:
        cls = shelf.builtin[box_id]
        images, notes = [], []
        for name, params in ([("given", given)] if given is not None else cases(cls.manifest)):
            (image, p), ms = studio.clock(studio.picture, cls, params, width, view=view, compare=compare)
            _, ms = studio.clock(studio.picture, cls, params, width, view=view, compare=compare)
            with studio.seen_in(cls, view):
                problems = kit.picture_problems(kit.layers(cls().build(p)), strict=True, whole=name in ("default", "example", "given"))
            notes.append(f"{name} {ms} ms" + (f" {problems}" if problems else ""))
            images.append(image)
        sheet(images, 1 if len(images) == 1 else 3 if view == "compact" else 2).save(os.path.join(out, f"{box_id}.png"))
        if film:
            path = os.path.join(out, f"{box_id}.mp4")
            (seconds, _), ms = studio.clock(studio.film, cls, given if given is not None else cls.manifest["example"], path,
                                            view=view, compare=compare)
            notes.append(f"film {seconds:.1f} s in {ms} ms")
            # Nine moments of the film on one page.
            subprocess.run([headless.ffmpeg_path(), "-y", "-loglevel", "error", "-i", path, "-vf",
                            f"fps=8/{seconds - 0.2:.3f},scale=570:-2,tile=3x3:padding=4", "-frames:v", "1",
                            os.path.join(out, box_id + ".film.png")])
        print(box_id, "|", " | ".join(notes), flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
