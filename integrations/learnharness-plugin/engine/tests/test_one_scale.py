"""Two halves of a comparison: the same quantity has one scale in both, or the picture says that it has not."""

import box as kit
import numpy as np
import pytest
import studio
from conftest import SHELF, source

import fence


def cases():
    """(box, the parameter that differs, its other value): numbers and switches of every box, some way off and far off."""
    for box_id, cls in SHELF.builtin.items():
        kit.Plot.asked = []
        with studio.seen_in(cls, "compact"):
            studio._parts(cls, kit.normalize(cls.manifest, cls.manifest["example"]))
        asked, kit.Plot.asked = kit.Plot.asked, None
        if not asked:
            continue
        m = kit.complete_manifest(cls.manifest)
        here = {**{n: s["default"] for n, s in m["params"].items()}, **m["example"]}
        for name, spec in m["params"].items():
            now = here[name]
            if spec["type"] in ("number", "int"):
                values = [v for v in (now * 2, *studio._ends(spec, now)[1:]) if spec["min"] <= v <= spec["max"]]
                values = [int(v) for v in values] if spec["type"] == "int" else values
            else:
                values = [not now] if spec["type"] == "bool" else []
            for value in values[:2]:
                if value != now:
                    yield box_id, name, value


def halves_of(cls, params, compare):
    """[(name over it, every axis that was drawn, its parts)] of both halves, as studio draws them."""
    m = kit.complete_manifest(cls.manifest)
    _, _, halves = studio._sides(m, params, compare)
    out = []
    if halves:
        with studio._one_scale(cls, halves) as halves:
            for side, other, name, _ in halves:
                drawn, start = [], kit.Plot.__init__
                def noted(plot, *a, _start=start, **k):
                    _start(plot, *a, **k)
                    drawn.append((plot.names, plot.x, plot.y))
                kit.Plot.__init__ = noted
                try:
                    with studio.seen_in(cls, "compact"):
                        parts = studio._parts(cls, side, other)
                        assert kit.picture_problems(parts) == []
                finally:
                    kit.Plot.__init__ = start
                out.append((name, drawn, parts))
    return out


def test_every_box_with_axes_draws_both_halves_on_one_scale_or_says_so():
    looked = 0
    for box_id, name, value in cases():
        cls = SHELF.builtin[box_id]
        halves = halves_of(cls, cls.manifest["example"], {"params": {name: value}, "name": "a", "other": "b"})
        if not halves or not halves[0][1] or len(halves[0][1]) != len(halves[1][1]):
            continue
        looked += 1
        for (words, *one), (words2, *two) in zip(halves[0][1], halves[1][1]):
            if words == words2 and one != two:
                assert "other scale" in halves[1][0], (box_id, name, value, one, two)
    assert looked > 60


@pytest.mark.parametrize("box_id, params, other, where", [
    ("scale_ladder", dict(names=["cell", "ant"], values=[1e-5, 5e-3]), dict(names=["ant", "tower"], values=[5e-3, 300]), lambda b: b.at(-3)),
    ("timeline", dict(dates=["1900", "1950"], events=["a", "b"]), dict(dates=["1900", "1990"], events=["a", "b"]), lambda b: b.spots[0]),
    ("two_ways", dict(first_step=10, first_count=4, second_step=9, second_count=4), dict(first_step=20, second_step=18), lambda b: b.points[0][0]),
    ("true_size", dict(names=["a", "b"], sizes=[10, 6]), dict(sizes=[20, 12]), lambda b: b.k),
    ("cut_open", dict(ball=True, layers=["a", "b"], thick=[2, 3]), dict(thick=[1, 1]), lambda b: b.r / b.total),
    ("cut_open", dict(ball=False, layers=["a", "b"], thick=[2, 3]), dict(thick=[1, 1]), lambda b: b.area.h / b.total)])
def test_boxes_with_a_ruler_of_their_own_share_it_too(box_id, params, other, where):
    cls = SHELF.builtin[box_id]
    m = kit.complete_manifest(cls.manifest)
    _, _, halves = studio._sides(m, params, {"params": other, "name": "a", "other": "b"})
    seen = []
    with studio._one_scale(cls, halves) as halves:
        for side, versus, name, _ in halves:
            b = studio._box(cls, versus)
            with studio.seen_in(cls, "compact"):
                assert kit.picture_problems(kit.layers(b.build(side)), strict=True) == []
            assert "scale" not in name
            seen.append(where(b))
    assert np.allclose(*seen)


def test_far_apart_it_is_said_in_the_language_of_the_picture():
    cls = SHELF.builtin["stock_and_flow"]
    said = []
    for lang in ("en", "pl"):
        with studio.speaking(lang):
            said.append([name for name, *_ in halves_of(cls, {"steps": 300}, {"params": {"steps": 10}, "name": "a", "other": "b"})])
    assert said == [["b", "a (other scale)"], ["b", "a (inna skala)"]]
    # What is not the same quantity needs no common scale, and nothing is left behind for the next picture.
    assert [name for name, *_ in halves_of(cls, {"steps": 300, "x_label": "days"}, {"params": {"steps": 290, "x_label": "years"}, "name": "a", "other": "b"})] == ["b", "a"]
    assert kit.Plot.shared == {} and kit.Plot.asked is None


def test_a_new_box_gets_it_too():
    cls = fence.load(source(params='"size": {"type": "number", "min": 1, "max": 100, "step": 1, "default": 10, "label": {"en": "size", "pl": "rozmiar"}}',
                            build='plot = Plot(BODY, (0, 10), (0, p.size), "days", "level")\nreturn [plot.mob, plot.curve([0, 10], [0, p.size])]'))
    a, b = halves_of(cls, {"size": 10}, {"params": {"size": 30}, "name": "a", "other": "b"})
    assert a[1] == b[1] and a[1][0][2] == (0, 30)
