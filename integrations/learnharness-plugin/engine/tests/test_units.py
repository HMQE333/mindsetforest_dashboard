"""What is measured is written: in a sketch once, as the head of the scale, and bars with numbers and no unit are reported."""

import box as kit
import pytest
import studio
from conftest import SHELF

WITH_BOTH = [i for i, c in SHELF.builtin.items() if {"unit", "sketch"} <= set(c.manifest["params"]) and i != "cut_open"]        # a sketch of layers has no scale at all


def words(box_id, view, **params):
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, {**cls.manifest["example"], **({"level_name": "poziom"} if "level_name" in cls.manifest["params"] else {}), **params})
    with studio.speaking("pl"), studio.seen_in(cls, view):
        parts = studio._parts(cls, p)
        assert kit.picture_problems(parts, strict=True) == []
        return [m.text.replace("\n", " ") for part in parts for m in part.get_family() if isinstance(m, kit.Label) and m.text]


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id", WITH_BOTH)
def test_a_sketch_says_once_what_it_measures(box_id, view):
    assert len(WITH_BOTH) >= 6
    seen = [w for w in words(box_id, view, sketch=True, sketch_name="szkic", unit="mmHg") if "mmHg" in w]
    assert len(seen) == 1 and not any(c.isdigit() for c in seen[0]), seen


def test_a_unit_that_is_in_the_name_is_not_written_twice():
    seen = words("stock_and_flow", "wide", sketch=True, stock_name="woda, l", unit="l")
    assert "woda, l" in seen and "woda, l, l" not in seen


@pytest.mark.parametrize("box_id, params", [("bars", dict(names=["Tom's boat", "Ann's boat"], values=[2, 1])),
                                            ("parts_of_whole", dict(wholes=["apart", "together"], parts=["Tom", "Ann"], values=[6, 2, 7, 3]))])
def test_bars_with_numbers_and_no_unit_are_reported(box_id, params):
    cls = SHELF.builtin[box_id]
    told = [row["warnings"] for row in studio.fact_rows(cls, [params, {**params, "unit": "h"}, {**params, "sketch": True}, {**params, "title": "Hours of work"}])]
    assert len(told[0]) == 1 and "unit is empty" in told[0][0] and told[1:] == [[], [], []]
