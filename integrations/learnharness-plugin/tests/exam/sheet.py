"""The boards of one case on one page: python sheet.py <layout.json> <out.png>. See result.ts for the layout."""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "engine", "fonts")
WIDE, NARROW, GAP = 1240, 860, 24
PAGE = GAP + WIDE + GAP + NARROW + GAP


def font(size):
    return ImageFont.truetype(os.path.join(FONTS, "Inter-SemiBold.otf"), size)


def wrapped(text, face, room):
    lines = []
    for part in str(text).split("\n"):
        line = ""
        for word in part.split():
            longer = f"{line} {word}".strip()
            if line and face.getlength(longer) > room:
                lines.append(line)
                line = word
            else:
                line = longer
        lines.append(line)
    return lines


def main(layout, out):
    with open(layout, encoding="utf-8") as f:
        case = json.load(f)
    items, y = [], GAP      # what to draw once the height is known

    def write(text, size, color, x=GAP):
        nonlocal y
        face = font(size)
        for line in wrapped(text, face, PAGE - x - GAP):
            items.append(("text", x, y, line, face, color))
            y += round(size * 1.35)

    write(case["title"], 40, "#FFFFFF")
    write(f"ASKED: {case['asked']}", 28, "#FFE08A")
    if case["about"]:
        write(f"ABOUT: {case['about'][:700]}{' ...' if len(case['about']) > 700 else ''}", 22, "#C9D1DC")
    for board in case["boards"]:
        y += GAP
        top, ground = y, "#6B3A2E" if board["apart"] else "#2F5D8A"
        y += 10
        write(board["name"], 32, "#FFFFFF")
        items.append(("bar", 0, top, PAGE, y - top + 8, ground))
        y += 16
        for k, line in enumerate(board["head"]):
            write(line, 28 if k == 0 else 24, "#FFFFFF" if k == 0 else "#DDE3EA")
        for step in board["steps"]:
            y += 12
            for k, line in enumerate(step["head"]):
                write(line, 24 if k == 0 else 22, "#A9D6FF" if k == 0 else "#DDE3EA")
            y += 6
            low = y
            for x, width, name in ((GAP, WIDE, "wide"), (GAP + WIDE + GAP, NARROW, "compact")):
                if not step.get(name):
                    items.append(("text", x, y, f"no {'narrow' if name == 'compact' else name} picture", font(22), "#FF9D9D"))
                    low = max(low, y + 30)
                    continue
                with Image.open(step[name]) as image:
                    height = round(image.height * width / image.width)
                items.append(("text", x, y, f"{'narrow' if name == 'compact' else name} view", font(20), "#C9D1DC"))
                items.append(("image", x, y + 28, step[name], width, height))
                low = max(low, y + 28 + height)
            y = low + 8
    page = Image.new("RGB", (PAGE, y + GAP), "#23282F")
    draw = ImageDraw.Draw(page)
    for kind, *what in sorted(items, key=lambda item: item[0] != "bar"):
        if kind == "bar":
            x, top, width, height, color = what
            draw.rectangle((x, top, x + width, top + height), fill=color)
        elif kind == "text":
            x, top, line, face, color = what
            draw.text((x, top), line, font=face, fill=color)
        else:
            x, top, file, width, height = what
            with Image.open(file) as image:
                page.paste(image.convert("RGB").resize((width, height), Image.LANCZOS), (x, top))
    page.save(out)


main(*sys.argv[1:3])
