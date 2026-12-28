"""One picture of a whole film for somebody who can only look at pictures: a few moments, each with its time. The frames
are taken out of the finished film, so nothing is drawn a second time and it is what the learner sees."""

from __future__ import annotations

import io
import os
import re
import subprocess
from functools import lru_cache

import headless

WIDTH, GAP, STRIP = 1416, 8, 30
MOST_BYTES = 300_000
GROUND, WORDS, FACES = "#5A6270", "#FFFFFF", os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", "Inter-SemiBold.otf")


def moments(path: str, shares, hold: float) -> tuple[list, float]:
    """([(second, PIL image)], length): the film at each share (0..1) of its motion; 1 is its last frame. `hold`: how long
    the last picture stands."""
    from PIL import Image
    if not os.path.isfile(path):
        raise ValueError(f"there is no film at {path}")
    told = _ffmpeg(["-i", path], fails=True)[1]
    size, rate, length = (re.search(pattern, told) for pattern in (r"Video:.*?(\d{2,5})x(\d{2,5})", r"([\d.]+) fps", r"Duration: (\d+):(\d+):([\d.]+)"))
    if not (size and rate and length):
        raise ValueError("the film cannot be read")
    w, h, fps = int(size[1]), int(size[2]), float(rate[1])
    seconds = int(length[1]) * 3600 + int(length[2]) * 60 + float(length[3])
    last = max(0, round(seconds * fps) - 1)
    moving = max(0.0, seconds - hold)
    wanted = [last if share >= 1 else min(last, round(share * moving * fps)) for share in shares]
    chosen = sorted(set(wanted))
    raw = _ffmpeg(["-i", path, "-vf", "select=" + "+".join(rf"eq(n\,{n})" for n in chosen) + f",setpts=N/{fps:g}/TB", "-r", f"{fps:g}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])[0]
    if len(raw) != 3 * w * h * len(chosen):
        raise ValueError("the film has fewer frames than it says")
    images = {n: Image.frombytes("RGB", (w, h), raw[3 * w * h * k:3 * w * h * (k + 1)]) for k, n in enumerate(chosen)}
    return [(n / fps if n < last else seconds, images[n]) for n in wanted], seconds


def _ffmpeg(arguments, fails=False):
    done = subprocess.run([headless.ffmpeg_path(), "-hide_banner", "-nostdin", *arguments], stdin=subprocess.DEVNULL,
                          capture_output=True, timeout=60, **headless._NO_WINDOW)
    if done.returncode and not fails:
        raise RuntimeError("ffmpeg failed: " + done.stderr.decode("utf-8", "replace").strip()[-400:])
    return done.stdout, done.stderr.decode("utf-8", "replace")


@lru_cache(maxsize=4)
def _font(size):
    from PIL import ImageFont
    return ImageFont.truetype(FACES, size)


def lay(rows) -> "Image":       # noqa: F821
    """Rows of columns of (caption, image, width): every image keeps its shape, with its caption in a strip above it."""
    from PIL import Image, ImageDraw
    placed, y = [], GAP
    for columns in rows:
        x, lowest = GAP, y
        for column in columns:
            down = y
            for caption, image, w in column:
                h = round(image.height * w / image.width)
                placed.append((caption, image.resize((w, h), Image.LANCZOS), x, down))
                down += STRIP + h + GAP
            x += max(w for *_, w in column) + GAP
            lowest = max(lowest, down)
        y = lowest
    page = Image.new("RGB", (max(x + image.width for _, image, x, _ in placed) + GAP, y), GROUND)
    draw = ImageDraw.Draw(page)
    for caption, image, x, top in placed:
        draw.text((x + 4, top + 3), caption, fill=WORDS, font=_font(20))
        page.paste(image, (x, top + STRIP))
    return page


def compose(shots, extra=(), beside=None, close=()):
    """`shots`: [(caption, image)] in the order of the film; the last one, which carries the meaning, is drawn largest. `extra`:
    pictures that belong to other numbers. `beside`: the same picture in the narrow view. `close`: rows of neighbouring pictures, four at most in each."""
    inner = WIDTH - 2 * GAP
    third = (inner - 2 * GAP) // 3
    big = inner - third - GAP
    *early, (caption, end) = shots
    if end.width < 1.2 * end.height:        # narrow: all in one row
        many = len(shots) + bool(beside)
        each = (inner - GAP * (many - 1)) // max(many, 3)
        rows = [[[(c, image, each)] for c, image in [*shots, *([beside] if beside else [])]]]
    else:
        above, left, each = early[:-2] if len(early) > 2 else [], early[-2:], third
        if len(early) > 3:          # the start and the middle large: what is wrong on the way is often right at the end
            above, left, each = [early[0], early[2]], [early[1], *early[3:]], (inner - GAP) // 2
        rows = [[[(c, image, each)] for c, image in above]] if above else []
        column = [(c, image, third) for c, image in left]
        if beside:
            small = min(third, max(230, round(third * end.height / end.width * beside[1].width / beside[1].height)))
            column.append((beside[0], beside[1], small))
        rows.append([column, [(caption, end, big)]])
    for near in close:
        each = min((inner - GAP * 3) // 4, inner // max(len(near), 1))
        rows.append([[(c, image, each)] for c, image in near])
    if extra:
        each = min((inner - GAP * (len(extra) - 1)) // len(extra), (inner - GAP) // 2)
        rows.append([[(c, image, each)] for c, image in extra])
    return lay(rows)


def packed(page) -> bytes:
    """As JPEG under MOST_BYTES, as sharp as that allows."""
    for quality in (88, 80, 70, 60, 48, 36):
        out = io.BytesIO()
        page.save(out, "JPEG", quality=quality, subsampling=0 if quality > 70 else 2, optimize=True)
        if out.tell() < MOST_BYTES:
            return out.getvalue()
    return packed(page.resize((page.width * 3 // 4, page.height * 3 // 4)))
