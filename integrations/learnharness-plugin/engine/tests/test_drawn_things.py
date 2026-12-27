"""For a box that a model wrote, the facts tell what is drawn besides the words, and how large: the words may send the eye to something that can hardly be seen."""

import numpy as np
from conftest import SHELF, source

import box as kit
import fence
import studio


def test_what_is_drawn_and_how_large():
    cls = fence.load(source("return [line([(-6, 0), (6, 0)], YELLOW), segments([[(3, -2), (3, -1.9)]], FAINT, 3), dot((-4, 2), 0.5, RED), dot((4, 2), 0.5, RED), label('szary', 0.4, at=(0, 3))]"))
    seen = studio.drawn_things(cls, cls.manifest["example"])
    assert [(one["color"], one["w"], one["n"], one["at"]) for one in seen] == [("yellow", 84, 1, "middle"), ("red", 7, 2, "left, top"), ("grey", 0, 1, "right, bottom")]
    assert seen[-1]["h"] <= 2, "no word stands among them, and the small one is told although it is small"


def test_only_for_boxes_that_nobody_has_looked_at():
    cls = fence.load(source("return ring((0, 0), 3)"))
    example = [cls.manifest["example"]]
    assert studio.fact_rows(cls, example, True, words=True)[0]["drawn"][0]["color"] == "white"
    assert "drawn" not in studio.fact_rows(cls, example, True)[0]
    known = SHELF.builtin["feedback_loop"]
    assert "drawn" not in studio.fact_rows(known, [known.manifest["example"]], words=True)[0]


def test_colors_have_the_names_that_people_use():
    names = {c: studio.color_word(kit.hex_to_rgb(getattr(kit, c))) for c in ("BLUE", "YELLOW", "GREEN", "RED", "PURPLE", "TEAL", "ORANGE", "PINK", "MUTED", "FAINT", "INK")}
    assert names == {"BLUE": "blue", "YELLOW": "yellow", "GREEN": "green", "RED": "red", "PURPLE": "purple", "TEAL": "teal", "ORANGE": "orange", "PINK": "pink", "MUTED": "grey", "FAINT": "grey", "INK": "white"}
    assert studio.color_word(np.array([0.45, 0.28, 0.1])) == "brown"
