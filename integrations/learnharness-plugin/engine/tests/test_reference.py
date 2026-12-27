"""What an amount is to be measured against, "formerly 100" or a norm, is a line that the scale reaches, also where no numbers are."""

import box as kit
import pytest
import studio
from boxes.common import named_amount
from conftest import SHELF

FEW = {"stock_name": "ryby w jeziorze", "start": 20, "inflow": 3, "drain": 12, "steps": 20, "sketch": True}


def drawn(box_id, view, **params):
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, params)
    with studio.speaking("pl"), studio.seen_in(cls, view):
        box = studio._box(cls)
        parts = kit.layers(box.build(p))
        assert kit.picture_problems(parts, strict=True, room=True) == []
        return box, parts, [m.text for part in parts for m in part.get_family() if isinstance(m, kit.Label) and m.text]


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("said", [{"reference": "dawniej 100"}, {"stock_name": "ryby, dawniej 100"}])
def test_a_fifth_of_what_there_was_fills_a_fifth_of_the_tank(view, said):
    box, _, words = drawn("stock_and_flow", view, **{**FEW, **said})
    room = box._height(box.top) - box._height(0)
    assert box.top >= 100 and (box._height(23) - box._height(0)) / room < 0.25
    assert "dawniej 100" in words
    assert box.plot.area.y0 < box.plot.py(100) < box.plot.area.y1
    assert studio.fact_rows(type(box), [{**FEW, **said}])[0]["facts"]["of_reference"] < 26


def test_without_one_the_picture_is_as_it_was():
    box, _, words = drawn("stock_and_flow", "wide", **FEW)
    assert box.top < 40 and box.mark == [] and "tu się ustala" in words


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_a_norm_over_two_curves(view):
    box, _, words = drawn("compare_curves", view, first="4+0.1*x", second="4+0.2*x", x_max=10, y_label="mmol/l", reference="norma do 9,5")
    assert "norma do 9,5" in words and box.plot.y[1] > 9.5
    assert studio.fact_rows(type(box), [{"reference": "norma"}])[0]["warnings"]


@pytest.mark.parametrize("name, value", [("dorsz, dawniej 100", 100), ("speed, limit 50 km/h", 50), ("fish (formerly 120 thousand)", 120000), ("wody, pełny zbiornik 1 200 l", 1200),
                                         ("cena, dawniej (1990)", None), ("level, 0 to 100", None), ("cukier, mg", None), ("before", None), ("beforehand 7", None)])
def test_which_names_carry_an_amount(name, value):
    got = named_amount(kit.Params(reference=""), name)
    assert (got and got[0]) == value


def test_an_empty_tank_has_an_axis_with_different_numbers():
    _, _, words = drawn("stock_and_flow", "wide", start=0, inflow=0)
    ticks = [w for w in words if w.replace(",", "").isdigit()]
    assert len(set(ticks)) > 3 and not any("−0" in w or "+0" in w for w in words)
