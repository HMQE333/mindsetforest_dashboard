"""Renders boxes to look at them: a sheet of frames at the example and the extremes, and the film.

    python tools/look.py <out folder> [box id ...] [--film] [--params '{"a": 1}']
"""

import json
import os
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


def cases(manifest):
    full = stretched(manifest)
    return [("default", {})] + list(zip(("example", "min", "max"), studio.extremes(manifest))) + [("long", full)] + (
        [("long+max", {**full, **studio.extremes(manifest)[-1]})] if len(studio.extremes(manifest)) > 1 else [])


def sheet(images, columns=2, width=854):
    h = round(width * 9 / 16)
    rows = (len(images) + columns - 1) // columns
    page = Image.new("RGB", (columns * (width + 6), rows * (h + 6)), "#777777")
    for i, im in enumerate(images):
        page.paste(im.resize((width, h)), ((i % columns) * (width + 6), (i // columns) * (h + 6)))
    return page


if __name__ == "__main__":
    args = sys.argv[1:]
    given = None
    if "--params" in args:
        at = args.index("--params")
        given = json.loads(args[at + 1])
        del args[at:at + 2]
    film = "--film" in args
    out, *ids = [a for a in args if a != "--film"]
    os.makedirs(out, exist_ok=True)
    shelf = studio.Shelf()
    for box_id in ids or shelf.builtin:
        cls = shelf.builtin[box_id]
        images, notes = [], []
        for name, params in ([("given", given)] if given is not None else cases(cls.manifest)):
            (image, p), ms = studio.clock(studio.picture, cls, params)
            _, ms = studio.clock(studio.picture, cls, params)
            problems = kit.picture_problems(kit.layers(cls().build(p)))
            notes.append(f"{name} {ms} ms" + (f" {problems}" if problems else ""))
            images.append(image)
        sheet(images, 1 if len(images) == 1 else 2).save(os.path.join(out, f"{box_id}.png"))
        if film:
            path = os.path.join(out, f"{box_id}.mp4")
            (seconds, _), ms = studio.clock(studio.film, cls, given if given is not None else cls.manifest["example"], path)
            notes.append(f"film {seconds:.1f} s in {ms} ms")
            # Nine moments of the film on one page.
            os.system(f'"{headless.ffmpeg_path()}" -y -loglevel error -i "{path}" -vf "fps=8/{seconds - 0.2:.3f},scale=570:-2,tile=3x3:padding=4" '
                      f'-frames:v 1 "{os.path.join(out, box_id + ".film.png")}"')
        print(box_id, "|", " | ".join(notes), flush=True)
