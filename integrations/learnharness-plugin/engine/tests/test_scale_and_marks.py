"""An axis that begins where the values are, numbers that somebody gave, rings that hide nothing, lines beside the words, and what a
new box is measured for."""

import re

import numpy as np
import pytest
from conftest import SHELF, source
from test_same_and_beyond import built, facts
from test_numbers import picture_words

import box as kit
import fence
import studio

VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])
WATER = {"first": "20", "second": "18+0.3*x", "x_max": 5, "y_label": "water, °C"}


def labels(parts):
    return [m for part in parts for m in part.get_family() if isinstance(m, kit.Label) and m.text]


def rings(parts):
    return [m for part in parts for m in part.get_family() if len(m.data) and m.data["stroke_width"].max() == 3.5]


# --- Where the axis begins --------------------------------------------------------------------------

@pytest.mark.parametrize("box_id, params", [("compare_curves", WATER), ("function_plot", {"expression": "1990+x", "x_min": 0, "x_max": 20}),
                                            ("function_plot", {"expression": "-190-x", "x_min": 0, "x_max": 20})])
def test_a_thin_band_far_from_zero_gets_an_axis_of_its_own(box_id, params):
    box, _, _ = built(box_id, **params)
    lo, hi = box.plot.y
    assert not lo <= 0 <= hi and not box.plot.from_zero
    ys = box.plot.py(np.concatenate([box.a, box.b]) if box_id == "compare_curves" else box.values(0, kit.normalize(SHELF.builtin[box_id].manifest, params)))
    assert np.ptp(ys) > 0.45 * box.plot.area.h, "the change is what one sees"


@VIEWS
def test_such_an_axis_is_plain_to_see(view):
    words = " ".join(picture_words("compare_curves", view, **WATER))
    assert "axis not from 0" in words
    box, _, parts = built("compare_curves", view, **WATER)
    a = box.plot.area
    breaks = [m for m in box.plot.mob.get_family() if len(m.data) and m.data["stroke_width"].max() == 3]
    assert len(breaks) == 1 and a.y0 < breaks[0].get_center()[1] < a.y0 + 0.7       # the zigzag, at the end where zero would be
    assert "axis not from 0" not in " ".join(picture_words("compare_curves", view))


def test_amounts_still_begin_at_zero():
    assert built("compare_curves", first="100", second="40+10*x", x_max=5)[0].plot.y[0] == 0
    assert built("compare_curves", first="100", second="100-x", x_max=5, floor_zero=True)[0].plot.y[0] == 0       # light, debt
    assert built("compare_curves", first="7", second="7", x_max=5)[0].plot.y[0] == 0       # no change that could be hidden
    box, _, _ = built("bars", names=["a", "b"], values=[97, 99])
    assert box.zero == pytest.approx(box.field.x0) and box.scale * 97 > 0.9 * box.scale * 99


def test_the_name_of_the_axis_goes_before_the_word_about_it():
    area = kit.Area(0, 0, 6.5, 4)
    long = kit.Plot(area, (0, 1), (5, 6), "", "a name of an axis that is long", corner=("sketch, axis not from 0", "sketch"))
    said = [m.text for m in labels([long.mob])]
    assert "sketch" in said and "a name of an axis that is long" in said
    assert "sketch, axis not from 0" in [m.text for m in labels([kit.Plot(area, (0, 1), (5, 6), "", "pH", corner=("sketch, axis not from 0", "sketch")).mob])]


def test_no_about_equal_where_the_gap_is_the_point():
    near = {"first": "100", "second": "100.5-0.5*min(x,1)+0.1*x", "x_max": 10, "floor_zero": True, "first_name": "one", "second_name": "two"}
    assert "≈" in picture_words("compare_curves", show_gap=False, **near)
    assert "≈" not in picture_words("compare_curves", show_gap=True, **near)
    assert "≈" not in picture_words("compare_curves", show_gap=False, mark_x=[4], **near)


# --- Their own numbers in a sketch --------------------------------------------------------------------

@VIEWS
def test_a_sketch_writes_the_number_they_gave(view):
    course = {**WATER, "sketch": True, "mark_x": [2], "second": "18+0.302*x"}
    assert "18.6 °C" in picture_words("compare_curves", view, **course, given="3 18.6")
    for given in ("", "3 18.7", "118.6"):       # nothing that is made up, nor a number that only looks like it
        assert not re.search(r"18|20", " ".join(picture_words("compare_curves", view, **course, given=given)))


def test_nobody_is_asked_for_the_numbers():
    spec = SHELF.builtin["compare_curves"].manifest["params"]["given"]
    assert spec["type"] == "text" and spec["default"] == "" and spec["used_when"] == {"sketch": [True]}       # what the planner leaves out: writesItself


# --- Rings ---------------------------------------------------------------------------------------------

def test_rings_only_where_somebody_overtakes():
    flat = {"x_min": 0, "show_gap": False}
    many = {**flat, "first": "5+4*sin(9*x)", "second": "5", "x_max": 6}
    assert facts("compare_curves", **many)["crossings"] > 10 and rings(built("compare_curves", **many)[2]) == []
    few = {**flat, "first": "5+4*cos(x)", "second": "5", "x_max": 9}
    assert facts("compare_curves", **few)["crossings"] == 3 == len(rings(built("compare_curves", **few)[2]))
    start = {**flat, "first": "2*x", "second": "x^2", "x_max": 4}
    assert facts("compare_curves", **start)["crossings"] == 2 and len(rings(built("compare_curves", **start)[2])) == 1
    beside = {**flat, "first": "x", "second": "50*(1-0.979^x)", "x_max": 100}        # equal at 0 and again at about 5
    assert facts("compare_curves", **beside)["crossings"] == 2 and rings(built("compare_curves", **beside)[2]) == []


def test_an_explained_number_of_an_axis_is_not_said_twice():
    from boxes.common import on_axis
    assert on_axis("depth: 1 = the ground", 1)[0] == "depth: 1" and on_axis("depth (1 = the ground)", 2)[0] == "depth: 2"
    assert on_axis("depth, m", 2)[0] == "depth: 2 m"


# --- Lines and words -----------------------------------------------------------------------------------

@VIEWS
@pytest.mark.parametrize("params", [{"against": 2}, {"marks": "both"}])
def test_no_line_runs_through_a_name(view, params):
    _, _, parts = built("bars", view, names=["a long name here", "another long one", "the third name"], values=[90, 14, 12], unit="kg", highlight=0, **params)
    words = [m for m in labels(parts) if m.text.split(":")[0] not in ("mean", "median")]
    lines = []
    for part in parts:
        for m in part.get_family():
            if len(m.data) and m.data["stroke_width"].max() == 4 and not isinstance(m, kit.Label):
                lines += [sub for sub in m.get_subpaths()]
    assert lines
    for word in words:
        x0, y0, x1, y1 = (*word.get_corner((-1, -1, 0))[:2], *word.get_corner((1, 1, 0))[:2])
        for path in lines:
            x, low, high = path[0, 0], path[:, 1].min(), path[:, 1].max()
            assert not (x0 < x < x1 and low < y1 and high > y0), word.text


@pytest.mark.parametrize("n", [7, 8])
def test_a_full_round_has_room_in_the_narrow_view(n):
    box, _, parts = built("cycle", "compact", stages=[f"a stage number {k}" for k in range(1, n + 1)], center="round and round", highlight=0)
    frames = [(*c.get_corner((-1, -1, 0))[:2], *c.get_corner((1, 1, 0))[:2]) for c in box.cards]
    for i, a in enumerate(frames):
        for b in frames[:i]:
            assert max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]) > 0.5
    assert all(path is not None for path in box.arrows), "every stage leads to the next"
    assert kit.picture_problems(parts, strict=True, whole=True) == []


# --- What a new box is measured for --------------------------------------------------------------------

def test_lines_in_one_spot_are_refused():
    tangle = lambda size: kit.segments([[(0, 0), (size * np.cos(a), size * np.sin(a))] for a in np.linspace(0, 6, 20)], kit.RED, 2.5)       # noqa: E731
    assert "draw this place larger" in kit.pile_problems([tangle(0.2)])[0] and kit.pile_problems([tangle(1.5)]) == []
    assert "draw this place larger" in kit.picture_problems([tangle(0.2)], room=True)[0] and kit.picture_problems([tangle(0.2)], strict=True) == []
    cls = fence.load(source("return [line([(-3, -2), (3, 2)]), segments([[(0, k / 60), (0.2, k / 50)] for k in range(20)], RED, 2.5)]"))
    with pytest.raises(ValueError, match="draw this place larger"):
        studio.picture(cls, {}, 320, True, True, whole=True)


def test_small_drawings_and_names_beside_them_are_pointed_out():
    wheel = [kit.dot((-3, 0), 0.5, kit.BLUE), kit.line([(-6, -3), (-6, 3), (-2, 3)], kit.INK), kit.label("wheel", 0.34, kit.BLUE, at=(3, 0), width=3)]
    assert '"wheel" (5' in kit.drawing_remarks(wheel)[0] and "write each name at its place" in kit.drawing_remarks(wheel)[0]
    assert kit.drawing_remarks([*wheel, kit.dot((2, 0), 0.1, kit.BLUE)]) == []        # a legend has its spot of color
    assert "at least a third" in kit.drawing_remarks([kit.ring((0, 0), 1, kit.INK)])[0]


def test_the_author_reads_it_in_the_table():
    small = fence.load(source("return ring((0, 0), 1)"))
    got = studio.example_remarks(small)
    assert len(got) == 1 and got[0].startswith("in the compact view: without its words")
    assert studio.example_remarks(fence.load(source("return ring((0, 0), 3.5)"))) == []
