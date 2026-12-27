"""Two palettes: a picture on a light page is light, and still readable."""

import subprocess

import numpy as np
import pytest
from conftest import SHELF
from PIL import Image

import box as kit
import headless
import studio


def brightness(color):
    rgb = np.array([int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return float(np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4) @ (0.2126, 0.7152, 0.0722))


def contrast(a, b):
    a, b = sorted((brightness(a), brightness(b)))
    return (b + 0.05) / (a + 0.05)


WORDS = [kit.INK, kit.MUTED, kit.GHOST, *kit.SERIES]


def test_words_stand_out_on_a_light_page():
    light = kit.LIGHT
    for color in WORDS:
        assert contrast(light[color], light[kit.BG]) >= 4.5, color
        assert contrast(light[color], light[kit.PANEL]) >= 4.2, color
        assert contrast(color, kit.BG) >= 4.5, color


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id", ["bars", "layers", "formula"])
def test_a_light_picture(box_id, view):
    cls = SHELF.builtin["function_plot" if box_id == "formula" else box_id]
    dark, _ = studio.picture(cls, cls.manifest["example"], 426, view=view)
    light, _ = studio.picture(cls, cls.manifest["example"], 426, view=view, theme="light")
    assert light.getpixel((2, 2)) == tuple(int(kit.LIGHT[kit.BG][i:i + 2], 16) for i in (1, 3, 5))
    grey = np.asarray(light.convert("L"))
    assert np.median(grey) > 200 and grey.min() < 90          # a light page with dark words on it
    again, _ = studio.picture(cls, cls.manifest["example"], 426, view=view)
    # Apple's software renderer rounds a few pixels otherwise from one time to the next, by one step of 255. A color of the
    # other palette is dozens of steps away.
    assert np.abs(np.asarray(again).astype(int) - np.asarray(dark).astype(int)).max() <= 2, "the theme stayed behind"


def test_halves_are_light_too():
    cls = SHELF.builtin["cycle"]
    compare = {"params": {"highlight": 2}, "name": "to", "other": "tamto"}
    dark, _ = studio.picture(cls, {}, 640, compare=compare)
    light, _ = studio.picture(cls, {}, 640, compare=compare, theme="light")
    assert np.asarray(dark.convert("L"))[:30].mean() < 60 and np.asarray(light.convert("L"))[:30].mean() > 200


def test_colors_that_belong_to_the_thing_stay():
    try:
        kit.set_theme("light")
        sun = kit.dot((0, 0), 1, kit.real("#FFF3C4"))
        assert np.allclose(sun.data["fill_rgba"][0, :3], [1, 243 / 255, 196 / 255], atol=0.01)
        assert np.allclose(kit.dot((0, 0), 1, kit.INK).data["fill_rgba"][0, :3], [0x1B / 255, 0x20 / 255, 0x28 / 255], atol=0.01)
        # A color of its own keeps its hue: a dark blue becomes a light blue.
        r, g, b = (int(kit.shown("#2B4A5C")[i:i + 2], 16) for i in (1, 3, 5))
        assert b > g > r > 120
        with pytest.raises(ValueError):
            kit.set_theme("sepia")
    finally:
        kit.set_theme("dark")


def test_a_light_film(tmp_path):
    cls, out, png = SHELF.builtin["cycle"], str(tmp_path / "a.mp4"), str(tmp_path / "a.png")
    studio.film(cls, cls.manifest["example"], out, theme="light")
    subprocess.run([headless.ffmpeg_path(), "-y", "-loglevel", "error", "-i", out, "-frames:v", "1", png], check=True)
    assert np.asarray(Image.open(png).convert("L"))[:20, :20].mean() > 235
    assert kit._theme == "dark"


def test_an_author_reaches_the_colors_of_the_guide():
    import fence
    from conftest import source
    cls = fence.load(source("return [dot((0, 0), 1, real('#FFF3C4')), dot((3, 0), 1, mix(BLUE, PANEL, 0.5)), line([(0, 2), (1, 2)], GHOST)]"))
    image, _ = studio.picture(cls, {}, 426, True, theme="light")
    assert image.getpixel((213, 120)) == pytest.approx((0xFF, 0xF3, 0xC4), abs=4)
