"""Faults of finished pictures that a strict reader found: what looks equal and is not, marks that mean nothing, amounts below nothing."""

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio


def facts(box_id, **params):
    cls = SHELF.builtin[box_id]
    return cls().facts(kit.normalize(cls.manifest, params))


def drawn(box_id, view="wide", **params):
    """(the box, every mobject of its last picture, its words)."""
    cls = SHELF.builtin[box_id]
    b = cls()
    with studio.seen_in(cls, view):
        parts = kit.layers(b.build(kit.normalize(cls.manifest, params)))
    mobs = [m for part in parts for m in part.get_family()]
    return b, mobs, [m.text for m in mobs if isinstance(m, kit.Label)]


NEAR = dict(names=["a long name of a clock", "another"], values=[86400, 86900], unit="s")


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_nearly_equal_bars_go_under_a_magnifier(view):
    b, mobs, words = drawn("bars", view, **NEAR)
    assert "ends, magnified" in words and any("+500 s" in w for w in words)
    gap = [m for m in mobs if str(m.get_stroke_color()).lower() == kit.RED.lower() and len(m.data) and m.data["stroke_width"].max() == 5]
    assert len(gap) == 1 and gap[0].get_width() > 0.25 * b.field.w, "the difference is still too small to be seen"
    assert facts("bars", **NEAR)["apart"] == pytest.approx(0.579)
    for other in (dict(NEAR, values=[100, 80]), dict(NEAR, values=[5, 5]), dict(NEAR, sketch=True), dict(NEAR, values=[-100, -101])):
        assert "ends, magnified" not in drawn("bars", view, **other)[2], other


def test_what_cannot_be_negative_stops_at_nothing():
    cut = dict(first="40 - 10*x", second="30*sin(x)", x_max=9, floor_zero=True)
    b, _, _ = drawn("compare_curves", **cut)
    assert b.a.min() == 0 == b.b.min() and b.plot.y[0] == 0
    f = facts("compare_curves", **cut)
    assert f["first_end"] == 0 and f["crossings"] == 2 and all(y > 0 for _, y in b.cross)       # both gone is no meeting
    assert facts("compare_curves", **{**cut, "floor_zero": False})["first_end"] == -50
    assert facts("compare_curves", **cut, mark_x=[5])["first_marked"] == 0


@pytest.mark.parametrize("a, b, beating", [(12, 3, False), (20, 23, True), (4, 8, False), (2, 2.3, False), (10, 10, False)])
def test_the_outline_stands_only_where_two_rhythms_beat(a, b, beating):
    _, mobs, _ = drawn("wave_sum", waves_a=a, waves_b=b)
    dashes = [m for m in mobs if not isinstance(m, kit.Label) and len(m.data) and str(m.get_stroke_color()).lower() == kit.INK.lower() and m.data["stroke_width"].max() == 2.5]
    assert bool(dashes) == beating
    assert (facts("wave_sum", waves_a=a, waves_b=b)["beats"] is None) == (not beating and a != b)


def test_the_end_of_a_process_names_only_what_the_last_stage_gave():
    grain = dict(stages=["wash", "dry", "grind"], changes=["clean grain", "dry grain", "fine powder"])
    assert "after" not in drawn("process_steps", **grain)[2]
    assert drawn("process_steps", **grain, end_name="dry grain")[2].count("dry grain") == 1        # behind stage 2, not at the end again
    assert "flour" in drawn("process_steps", **grain, end_name="flour")[2]
    assert drawn("process_steps", **grain, end_name="powder")[2].count("powder") == 1


def test_a_message_without_words_is_an_arrow():
    said = dict(sides=["a", "b"], messages=["a > b", "b > a: yes", "a → b:"])
    f = facts("exchange", **said)
    assert (f["sent"], f["without_side"]) == (3, 0)
    b, _, words = drawn("exchange", **said)
    assert len(b.rows) == 3 and "yes" in words
    assert facts("exchange", sides=["a", "b"], messages=["hello"])["without_side"] == 1
