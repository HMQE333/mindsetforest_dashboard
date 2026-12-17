"""Build publish_canvas arguments on the agent machine. No network or credentials."""
import base64
import io
import json
import sys
from pathlib import Path


def png(image, caption):
    # Re-encode pixels without EXIF, filenames, profiles or text chunks.
    from PIL import Image
    if isinstance(image, (str, Path)):
        with Image.open(image) as source:
            if source.width * source.height > 20000000:
                raise ValueError("Resize the source before opening")
            return png(source.convert("RGBA"), caption)
    image = image.convert("RGBA")
    image.thumbnail((1440, 1440))
    clean = Image.new("RGBA", image.size)
    clean.paste(image)
    for width in (1440, 1080, 800, 600, 450):
        clean.thumbnail((width, width))
        buf = io.BytesIO()
        clean.save(buf, format="PNG", optimize=True)
        data = base64.b64encode(buf.getvalue()).decode("ascii")
        if len(data) <= 340000:
            return dict(type="png", label=caption, data=data)
    raise ValueError("Crop the image or reduce its palette")


def widget(key, title, *blocks):
    payload = dict(key=key, title=title, blocks=blocks)
    if len(json.dumps(payload, ensure_ascii=False).encode()) > 360000:
        raise ValueError("Make the widget smaller")
    return payload


def study_report():
    from PIL import Image, ImageDraw
    hours = [1, 2, 0, 3, 1, 2, 1]
    image = Image.new("RGB", (850, 196), "#12131e")
    draw = ImageDraw.Draw(image)
    palette = ["#2b2c39", "#6444a8", "#9666ed", "#cea2ff"]
    for day, duration in enumerate(hours):
        for slot in range(3):
            x, y = 18 + day * 118, 14 + (2-slot)*58
            draw.rounded_rectangle((x, y, x+105, y+49), radius=9,
                                   fill=palette[duration if slot < duration else 0])
    return widget("study-week", "Weekly study review",
        dict(type="grid", children=[
            dict(type="metric", label="Study time", value=f"{sum(hours)} h"),
            dict(type="metric", label="Active days", value=f"{sum(bool(x) for x in hours)} / 7", color="mint")]),
        png(image, "Monday to Sunday · Each tile represents one hour"),
        dict(type="progress", label="Weekly goal", value=round(sum(hours)/12*100), color="mint"),
        dict(type="details", label="Course breakdown", children=[
            dict(type="table", columns=["Course", "Hours"], rows=[["Biology","6"], ["Design","4"]])]))


if __name__ == "__main__":
    payload = study_report()
    if len(sys.argv) == 2:
        Path(sys.argv[1]).write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    else:
        print(json.dumps(payload))
