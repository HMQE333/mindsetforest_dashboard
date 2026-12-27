"""The boxes that draw things as they are: sizes on one scale, paths that come from the side they should, parts that touch."""

import math
import re

import box as kit
import numpy as np
import pytest
import studio
from conftest import SHELF

SIZE, STREAM, DIVIDER, CATCH = (SHELF.builtin[i] for i in ("true_size", "stream_past", "pushed_divider", "wheel_and_catch"))


def facts(cls, **params):
    return studio.fact_rows(cls, [params])[0]["facts"]


def drawn(cls, view, **params):
    p = kit.normalize(cls.manifest, params)
    with studio.speaking("pl"), studio.seen_in(cls, view):
        box = studio._box(cls)
        parts = kit.layers(box.build(p))
    return box, p, parts


# --- true_size ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("form", ["disc", "square", "post"])
@pytest.mark.parametrize("sizes", [[31.4, 31], [3474, 12742], [0.1, 2], [9, 82, 24], [5, 5]])
def test_all_stand_on_one_scale_and_the_enlarged_detail_too(view, form, sizes):
    box, p, _ = drawn(SIZE, view, names=["a", "b", "c"][:len(sizes)], sizes=sizes, form=form)
    for high, size in zip(box.high, sizes):
        assert high / max(box.high) == pytest.approx(size / max(sizes), abs=0.02)
    got = facts(SIZE, names=["a", "b", "c"][:len(sizes)], sizes=sizes, form=form)
    assert got["times"] == pytest.approx(max(sizes) / min(sizes), rel=1e-3)
    assert (got["enlarged"] is not None) == (1 < max(sizes) / min(sizes) < 1.12 or max(sizes) / min(sizes) >= 10)


def test_sizes_that_cannot_stand_together_are_said():
    assert "scale_ladder" in studio.fact_rows(SIZE, [{"names": ["atom", "man"], "sizes": [1e-10, 1.8]}])[0]["warnings"][0]
    assert any("2 things and sizes 3" in w for w in studio.fact_rows(SIZE, [{"names": ["a", "b"], "sizes": [1, 2, 3]}])[0]["warnings"])


# --- stream_past -------------------------------------------------------------------------------------

@pytest.mark.parametrize("kind", ["repels", "flows_round", "stops", "bounces"])
def test_everything_comes_from_the_left_above_and_below_alike(kind):
    p = kit.normalize(STREAM.manifest, {"kind": kind, "size": 12, "count": 31})
    box = STREAM()
    for side, seconds, points, _ in box._paths(p):
        assert points[0][0] == pytest.approx(-2.2, abs=0.02) and points[5 if len(points) > 5 else 1][0] > points[0][0] and seconds[0] == 0 and (np.diff(seconds) > 0).all()
    travel, _ = studio.moves(STREAM, {"kind": kind, "size": 12, "count": 12})
    assert not any("mirrored" in w for w in studio.against_the_stream(travel))
    heights = np.array(box._heights(kit.normalize(STREAM.manifest, {"count": 30})))
    assert (heights < 0).sum() == 15 and heights == pytest.approx(-heights[::-1])


@pytest.mark.parametrize("aim", [0.1, 0.5, 1, 4])
def test_the_turn_is_the_one_of_two_charges(aim):
    """cot(turn / 2) = 2 x aim / nearest approach, and head-on it comes as near as `size`."""
    _, points, turn = STREAM.path("repels", aim * 0.1, 0.1, 50)
    assert math.radians(turn) == pytest.approx(2 * math.atan(1 / (2 * aim)), rel=1e-6)
    way = points[-1] - points[-40]
    assert math.degrees(math.atan2(way[1], way[0])) == pytest.approx(turn, abs=1.5)
    assert np.hypot(*points.T).min() == pytest.approx(0.05 + math.hypot(0.05, aim * 0.1), rel=1e-3)


def test_what_flows_round_never_touches_and_what_is_stopped_ends_on_it():
    for height in (0.01, 0.1, 0.3, 0.9):
        assert np.hypot(*STREAM.path("flows_round", height, 0.4, 3)[1].T).min() >= 0.2 - 1e-6
    assert np.hypot(*STREAM.path("stops", 0.1, 0.4, 3)[1][-1]) == pytest.approx(0.2)
    _, points, turn = STREAM.path("bounces", 0.2 * math.sin(math.radians(45)), 0.4, 3)
    out = points[2] - points[1]
    assert turn == pytest.approx(90) and out[0] == pytest.approx(0, abs=1e-6) and out[1] > 0


@pytest.mark.parametrize("kind", ["repels", "flows_round", "stops", "bounces"])
def test_a_way_is_drawn_through_few_points_and_looks_the_same(kind):
    """With all its points the film of 31 ways took more than five seconds."""
    box, p, _ = drawn(STREAM, "wide", kind=kind, size=20, count=31)
    assert max(len(bends) for bends in box.bends) < 45
    for (_, _, points, _), bends in zip(box.paths, box.bends):
        kept = points[bends]
        for a, b, first, last in zip(kept, kept[1:], bends, bends[1:]):
            way, off = b - a, points[first:last + 1] - a
            share = np.clip(off @ way / max(way @ way, 1e-12), 0, 1)
            assert np.hypot(*(off - share[:, None] * way).T).max() < 0.0035


def test_a_small_target_turns_back_one_and_lets_nearly_all_go_straight():
    got = facts(STREAM, kind="repels", size=1, count=31)
    assert got["back"] == 1 and got["straight"] >= 26 and got["straight"] + got["bent"] + got["back"] == 31
    assert facts(STREAM, kind="stops", size=25, count=20)["stopped"] in (4, 5, 6)


# --- pushed_divider ----------------------------------------------------------------------------------

@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("kind", ["membrane", "piston", "valve"])
@pytest.mark.parametrize("left, right", [(100, 40), (40, 100), (70, 70), (0, 80), (80, 0), (0, 0)])
def test_it_goes_to_the_lower_pressure_and_holds_on_to_its_wall(view, kind, left, right):
    box, p, parts = drawn(DIVIDER, view, kind=kind, left=left, right=right)
    assert kit.contacts(parts) and kit.contact_problems(parts) == [] or kind == "valve"
    _, _, middle = box._edge(p, 1)
    got = facts(DIVIDER, kind=kind, left=left, right=right)
    way = 0 if left == right else 1 if left > right else -1
    moved = middle[0] - box.inner.cx
    assert got["goes"] == {0: "nowhere", 1: "right", -1: "left"}[way]
    assert (moved > 0.05) == (way > 0) and (moved < -0.05) == (way < 0 and kind != "valve")
    assert got["open"] == (kind == "valve" and left > right)
    with studio.seen_in(DIVIDER, view):
        for color, cloud in zip((0, 1), box.spots):
            assert len(cloud) == round(90 * (left, right)[color] / max(left, right, 1e-9))


def test_behind_a_piston_both_pressures_become_one():
    assert facts(DIVIDER, kind="piston", left=100, right=40)["after"] == 70 and facts(DIVIDER, kind="membrane", left=100, right=40)["after"] is None


# --- wheel_and_catch ---------------------------------------------------------------------------------

@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("kind", ["ratchet", "escapement", "rail", "reel"])
@pytest.mark.parametrize("steps", [1, 2, 4, 5, 8])
def test_what_is_held_touches_and_what_is_not_falls(view, kind, steps):
    box, p, parts = drawn(CATCH, view, kind=kind, steps=steps)
    assert [c[:2] for c in kit.contacts(parts)] == [("catch", "wheel")] and kit.contact_problems(parts) == []
    assert any(isinstance(m, kit.Label) and m.text == "held" for part in parts for m in part.get_family())
    assert studio.watch(CATCH, {"kind": kind, "steps": steps}, view) == []
    _, _, parts = drawn(CATCH, view, kind=kind, steps=steps, catch=False)
    assert kit.contacts(parts) == []
    assert any(isinstance(m, kit.Label) and m.text == ("comes out" if kind == "reel" else "falls") for part in parts for m in part.get_family())


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("steps", [1, 4, 8])
def test_a_pawl_taken_off_is_seen_whole_and_clear_of_the_teeth(view, steps):
    box, p, _ = drawn(CATCH, view, kind="ratchet", steps=steps, catch=False)
    with studio.seen_in(CATCH, view):
        for t in np.linspace(0, box.end, 25):
            named = {m.part: m for m in box._ratchet(p, t)[0] if hasattr(m, "part")}
            assert named["catch"].get_top()[1] <= box.place.y1 and kit.gap_between(named["catch"], named["wheel"]) > 0.1
            assert named["load"].get_top()[1] < box.hook[1] - 0.2          # below its pulley, however far it is lifted


def test_the_cabin_never_stands_below_the_ground():
    for view in ("wide", "compact"):
        box, p, _ = drawn(CATCH, view, kind="rail", steps=8)
        with studio.seen_in(CATCH, view):
            for t in np.linspace(0, box.end, 40):
                cabin = next(m for m in box._rail(p, t)[0] if getattr(m, "part", "") == "cabin")
                assert cabin.get_bottom()[1] >= box.place.y0 + 0.05 and cabin.get_top()[1] < box.place.y1 - 0.5


def test_a_clock_lets_half_a_tooth_by_at_each_tick_and_never_runs_backwards_between():
    box, p, _ = drawn(CATCH, "wide", kind="escapement", steps=6)
    loads = []
    with studio.seen_in(CATCH, "wide"):
        for t in np.linspace(0, box.end, 200):
            parts, _, still, _ = box._escapement(p, t)
            load = next(m for m in parts if getattr(m, "part", "") == "load")
            loads.append((load.get_top()[1], still))
    falls = -np.diff([y for y, _ in loads])
    whole = box.pitch / 2 * box.drum
    assert loads[0][0] - loads[-1][0] == pytest.approx(6 * whole, rel=0.02)
    assert falls.min() > -0.2 * whole           # the pallet pushes it back a little, as in a real one
    assert sum(still for _, still in loads) > 150


def test_the_pawl_slides_over_the_teeth_and_falls_behind_each():
    box, p, _ = drawn(CATCH, "wide", kind="ratchet", steps=3)
    with studio.seen_in(CATCH, "wide"):
        depth = []
        for t in np.linspace(0, 3 * 0.62, 150):
            parts, *_ = box._ratchet(p, t)
            named = {m.part: m for m in parts if hasattr(m, "part")}
            assert kit.gap_between(named["catch"], named["wheel"]) < 0.06
            depth.append(named["catch"].data["point"][-1][1])
    falling = np.diff(depth) < -0.05
    assert len(kit.stretches(falling)) == 3 and max(depth) - min(depth) > 0.15 * box.r


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_what_a_hand_pulls_out_is_no_weight_and_never_falls(view):
    """A reel without its catch lets more out; it does not drop anything, and no load hangs on it."""
    seen = {}
    for catch in (True, False):
        box, p, parts = drawn(CATCH, view, kind="reel", steps=4, catch=catch)
        assert "falls" not in [m.text for part in parts for m in part.get_family() if isinstance(m, kit.Label)]
        ends, tops = [], []
        for t in np.linspace(0, box.end, 80):
            named = {m.part: m for m in box._reel(p, t)[0] if hasattr(m, "part")}
            ends.append(named["load"].get_right()[0])
            tops.append(named["load"].get_top()[1])
            assert catch and t > 4 * 0.45 - 0.07 or kit.gap_between(named["catch"], named["wheel"]) > 0
        assert min(np.diff(ends)) >= 0 and max(tops) - min(tops) < 1e-6
        seen[catch] = ends
        facts = studio.fact_rows(CATCH, [{"kind": "reel", "catch": catch, "steps": 4}])[0]["facts"]
        assert facts["held"] is catch and facts["comes_out"] is not catch and facts["falls"] is False
        # as far as the drum has turned
        assert ends[-1] - ends[0] == pytest.approx(facts["load"] * box.pitch * box.drum, rel=0.01)
    assert seen[False][-1] > seen[True][-1] + 0.3


def test_an_ending_that_a_box_writes_by_itself_is_told_to_whoever_chooses_it():
    """The planner never sees such a word among the parameters, and has to know that "your body" will be called falling."""
    endings = {"falls": "falls", "held": "held|holds", "comes out": "comes out", "sent back": "back", "turned aside": "turned", "stopped": "stop", "go past": "round|past|stop", "settles here": "settles|ends at"}
    found = set()
    for box_id, cls in SHELF.builtin.items():
        m = cls.manifest
        told = " ".join([m["says"]["en"], m["always"]["en"], m.get("regime", ""), *(o for s in m["params"].values() for o in s.get("options", [])), *(f["label"]["en"] for f in m["facts"].values())])
        for name, spec in m["params"].items():
            if spec["type"] == "text" and spec.get("used_when") and spec["default"] in endings:
                found.add(spec["default"])
                assert re.search(endings[spec["default"]], told, re.I), f"{box_id}: nothing says that it writes '{spec['default']}'"
    assert len(found) == len(endings)
    line = CATCH.manifest["always"]["en"] + CATCH.manifest["regime"]
    assert "FALLS" in line and "STOPS" in line and "WEIGHT" in line
