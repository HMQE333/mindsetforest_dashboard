"""The science of the boxes, checked against formulas written here a second time, and against the pictures."""

import json
import math
import os
import re

import numpy as np
import pytest
from conftest import ENGINE, SHELF

import box as kit
import studio

IDS = sorted(SHELF.builtin)
GHOSTS = {"feedback_loop": {"gain", "delay"}, "oscillator": {"damping", "frequency", "height"}, "stock_and_flow": {"inflow", "drain", "start"},
          "compound_growth": {"rate", "start"}, "bell_curve": {"mean", "spread"}, "function_plot": {"a", "b", "c"},
          "disturbance_response": {"push", "strength", "delay"}, "balance_point": {"falling_shift", "rising_shift", "falling_slope", "rising_slope"},
          "generations": {"each", "blocked"}, "thrown_body": {"speed", "angle", "height", "gravity", "air"}}


def facts(box_id, **params):
    cls = SHELF.builtin[box_id]
    return cls().facts(kit.normalize(cls.manifest, params))


def ready(box_id, versus=None, **params):
    cls = SHELF.builtin[box_id]
    b, p = cls(), kit.normalize(cls.manifest, params)
    b.versus = versus
    b._setup(p)
    return b, p


def texts(box_id, view="wide", versus=None, **params):
    cls = SHELF.builtin[box_id]
    with studio.seen_in(cls, view):
        parts = studio._parts(cls, kit.normalize(cls.manifest, params), versus)
        return [m.text for part in parts for m in part.get_family() if isinstance(m, kit.Label)]


# --- For every box -------------------------------------------------------------------------------

def design_table():
    """Id -> (params, facts) of the new boxes, as the contract in DESIGN.md names them."""
    text = open(os.path.join(ENGINE, "..", "DESIGN.md"), encoding="utf-8").read()
    rows = re.findall(r"^\| `(\w+)` \| .*? \| (.*?) \| (.*?) \|$", text, re.M)
    return {name: (re.findall(r"`(\w+): ", params) + re.findall(r"`(\w+)=", params), re.findall(r"`(\w+)`", found)) for name, params, found in rows}


@pytest.mark.parametrize("box_id", ["population_grid", "moving_source", "values_mean_median", "call_stack", "template_copy",
                                    "selection_pressure", "disturbance_response", "process_steps",
                                    "flow_path", "generations", "linked_records", "samples"])
def test_new_boxes_are_the_ones_agreed_on(box_id):
    m, (params, found) = SHELF.builtin[box_id].manifest, design_table()[box_id]
    assert params and set(params) <= set(m["params"]) and set(m["params"]) - {"sketch", "sketch_name"} == {"title", *params}
    assert set(m["facts"]) == set(found) - {"max", "is", "min"}


def test_ghosts_and_new_parameters():
    for box_id, names in GHOSTS.items():
        assert names <= set(SHELF.builtin[box_id].manifest["ghost"]), box_id
    assert {b for b in IDS if b not in SHELF.packs and SHELF.builtin[b].manifest["ghost"]} == set(GHOSTS)
    ranges = {("stock_and_flow", "start"): 100000, ("stock_and_flow", "inflow"): 100000, ("balance_point", "rising_slope"): 10,
              ("wave_sum", "waves_a"): 40, ("analogy_bridge", "breaks"): 240, ("network_spread", "draw"): 20}
    for (box_id, name), most in ranges.items():
        assert SHELF.builtin[box_id].manifest["params"][name]["max"] == most


@pytest.mark.parametrize("box_id", IDS)
def test_facts_are_plain_and_do_not_follow_the_view(box_id):
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, cls.manifest["example"])
    wide = cls().facts(p)
    json.dumps(wide)
    assert set(wide) == set(cls.manifest["facts"])
    assert all(v is None or type(v) in (int, float, bool, str) for v in wide.values()), wide
    with studio.seen_in(cls, "compact"):
        assert cls().facts(p) == wide
    renamed = {n: "x" for n, s in cls.manifest["params"].items() if s["type"] == "text" and n in ("title", "unit", "x_label", "y_label")}
    assert cls().facts(kit.Params({**p, **renamed})) == wide


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id, name", [(b, n) for b, names in GHOSTS.items() for n in sorted(names)])
def test_a_ghost_fits_and_both_sides_are_named(box_id, name, view):
    cls = SHELF.builtin[box_id]
    spec, example = cls.manifest["params"][name], cls.manifest["example"]
    for a, b in ((spec["min"], spec["max"]), (spec["max"], spec["min"])):
        this, that = (kit.normalize(cls.manifest, {**example, name: v}) for v in (a, b))
        with studio.seen_in(cls, view):
            versus = kit.Versus(that, "z tarciem", "bez tarcia")
            parts = studio._parts(cls, this, versus)
            assert kit.picture_problems(parts, strict=True, whole=True) == []
            words = [m.text for part in parts for m in part.get_family() if isinstance(m, kit.Label)]
            assert "z tarciem" in words and "bez tarcia" in words
            versus.halves = True          # then the other half draws itself: no ghost, no names, the same scale
            words = [m.text for part in studio._parts(cls, this, versus) for m in part.get_family() if isinstance(m, kit.Label)]
            assert "bez tarcia" not in words


@pytest.mark.parametrize("box_id, name", [("stock_and_flow", "inflow"), ("compound_growth", "rate"), ("function_plot", "a"),
                                          ("disturbance_response", "push"), ("bell_curve", "spread")])
def test_halves_have_one_scale(box_id, name):
    cls = SHELF.builtin[box_id]
    spec = cls.manifest["params"][name]
    this, that = (kit.normalize(cls.manifest, {**cls.manifest["example"], name: v}) for v in (spec["min"], spec["max"]))
    ranges = []
    for p, q in ((this, that), (that, this)):
        b = cls()
        b.versus = kit.Versus(q, "a", "b", True)
        b._setup(p)
        ranges.append(getattr(b, "plot", None).y if hasattr(b, "plot") else b.top.y)
    assert ranges[0] == pytest.approx(ranges[1])


def test_the_guide_lists_the_np_names_that_work():
    """An author that has to guess them loses a whole round (finding board13)."""
    import fence
    text = open(os.path.join(ENGINE, "AUTHORING.md"), encoding="utf-8").read()
    assert text.split("`np` has these names", 1)[1].split("):\n\n", 1)[1].split() == list(fence.NUMPY)


# --- Findings of the first round -----------------------------------------------------------------

def test_a_loop_is_never_pressed_against_a_wall():
    for gain in np.linspace(0.1, 2, 9):
        for delay in np.linspace(0, 4, 9):
            f = facts("feedback_loop", gain=gain, delay=delay)
            assert f["time_at_limit"] == 0, (gain, delay)
    assert facts("feedback_loop", gain=0.3, delay=1)["overshoot"] < 1
    clear = facts("feedback_loop", gain=0.6, delay=2)
    assert clear["overshoot"] > 15 and not clear["swings_for_ever"]


def test_a_title_does_not_change_the_network():
    bare, _ = ready("network_spread", people=60, links=4.5, chance=0.5)
    titled, _ = ready("network_spread", people=60, links=4.5, chance=0.5, title="Plotka")
    assert bare.links == titled.links and (bare.wave == titled.wave).all()
    cls = SHELF.builtin["network_spread"]
    with studio.seen_in(cls, "compact"):
        small, _ = ready("network_spread", people=60, links=4.5, chance=0.5)
    assert small.links == bare.links and (small.wave == bare.wave).all()


def test_a_small_change_of_chance_decides():
    at = [facts("network_spread", people=60, links=4.5, chance=c)["reached_share"] for c in np.arange(0, 1.01, 0.05)]
    assert all(a <= b for a, b in zip(at, at[1:]))                          # more chance never reaches fewer
    assert any(a <= 10 and b >= 65 for a, b in zip(at, at[3:]))             # within 15 points of the chance
    luck = {facts("network_spread", people=60, links=4.5, chance=0.35, draw=d)["reached"] for d in range(1, 21)}
    assert min(luck) < 12 < 30 < max(luck)
    # What `regime` tells the planner, over many draws.
    share = lambda x: np.mean([facts("network_spread", links=4, chance=x / 4, draw=d)["reached_share"] for d in range(1, 21)])  # noqa: E731
    assert share(1.0) < 25 and share(2.6) > 80


@pytest.mark.parametrize("opening", [0.2, 0.35, 1])
@pytest.mark.parametrize("heat", [0.2, 0.6, 1, 2])
def test_slower_mixing_still_ends_even(opening, heat):
    b, p = ready("diffusion", opening=opening, heat=heat)
    late = 100 * b.left[-len(b.left) // 4:]
    assert abs(late.mean() - 50) <= 10
    f = facts("diffusion", opening=opening, heat=heat)
    assert f["even"] and f["time_times"] >= facts("diffusion", opening=opening, heat=min(heat * 2, 2))["time_times"]


def test_nobody_passes_a_closed_wall():
    assert facts("diffusion", opening=0)["left_percent"] == 100


def test_bars_show_the_mean_and_only_whole_people():
    names, values = ["a", "b", "c", "d", "e"], [4, 5, 5, 6, 50]
    f = facts("bars", names=names, values=values)
    assert f["mean"] == 14 and f["median"] == 5
    for view in ("wide", "compact"):
        words = texts("bars", view, names=names, values=values, marks="both", mean_name="średnia", median_name="mediana")
        assert "średnia: 14" in words and "mediana: 5" in words
    b, p = ready("bars", names=["x"], values=[9], unit="osób")
    for t in np.linspace(0, 1, 30):     # while a bar grows there is no "4.47 osób"
        assert {m.text for m in b._draw(p, t) if isinstance(m, kit.Label)} <= {"9 osób"}


def test_a_bridge_crosses_nothing_out_and_keeps_the_end_of_the_sentence():
    breaks = "Zakwasy mijają po kilku dniach, a zagubienie w nowym języku potrafi trwać miesiącami i samo w sobie niczego nie dowodzi: liczy się to, czy z tygodnia na tydzień rozumiesz więcej zdań niż przedtem."
    p = dict(break_at=2, breaks=breaks, links=["naciska", "ogranicza", "płynie"])
    for view in ("wide", "compact"):
        words = " ".join(texts("analogy_bridge", view, **p))
        assert breaks in words and "ogranicza" in words
    b, _ = ready("analogy_bridge", **p)
    red = [m for part in b.pairs[1][0] + b.pairs[1][1] + b._link(b.pairs[1], 1) for m in part.get_family()
           if len(m.data) and kit.RED.lower() in (str(m.get_stroke_color()).lower(), str(m.get_fill_color()).lower())]
    assert not red


def test_results_leave_the_stack():
    words = texts("stack_or_queue", kind="stack", items=["f(2)", "f(1)"], taken=1, results=["2", "1"])
    assert "f(1) → 1" in words and "f(2)" in words


def test_true_values_fit_the_ranges():
    f = facts("stock_and_flow", start=200, inflow=0, drain=13, steps=5)
    assert f["end"] == pytest.approx(200 * 0.87 ** 5, abs=0.01) and f["settles_at"] == 0
    steep = facts("balance_point", falling_shift=2, falling_slope=0.8, rising_slope=8)   # supply that hardly moves
    assert steep["x_after"] - steep["x_before"] < 0.3 and steep["y_after"] - steep["y_before"] > 1.7


def test_beats():
    f = facts("wave_sum", waves_a=40, waves_b=37, phase=0)
    assert f["beats"] == 3 and f["strongest"] == pytest.approx(2, abs=0.01) and f["cancels"]
    assert facts("wave_sum", waves_a=5, waves_b=5, phase=180) == {"beats": 0.0, "strongest": 0.0, "weakest": 0.0, "cancels": True}
    assert facts("wave_sum", waves_a=5, waves_b=5, phase=0)["weakest"] == 2
    # The dashed line touches the sum and is never crossed by it.
    b, p = ready("wave_sum", waves_a=20, waves_b=23, height_b=0.5)
    u = np.linspace(0, 1, 20001)
    both = np.sin(2 * np.pi * 20 * u) + 0.5 * np.sin(2 * np.pi * 23 * u + np.radians(90))
    swell = b._swell(p, u)
    assert (np.abs(both) <= swell + 1e-9).all() and (np.abs(both) / swell).max() > 0.9999


def test_an_orbit_is_round_where_it_bends_most():
    for view in ("wide", "compact"):
        cls = SHELF.builtin["orbit"]
        with studio.seen_in(cls, view):
            b, _ = ready("orbit", eccentricity=0.85)
        path = b.base[1].data["point"][0::2, :2]
        steps = np.diff(path, axis=0)
        steps = steps[np.hypot(*steps.T) > 1e-6]
        turn = np.degrees(np.abs(np.diff(np.unwrap(np.arctan2(steps[:, 1], steps[:, 0])))))
        assert turn.max() < 6
    f = facts("orbit", eccentricity=0.5, start=0)
    assert f["speed_times"] == 3 and f["pull_times"] == 9 and f["speed_here"] == pytest.approx(math.sqrt(3), abs=0.01)


# --- New boxes -----------------------------------------------------------------------------------

def test_population_counts():
    assert facts("population_grid") == {"have_it": 10, "rightly_flagged": 9, "wrongly_flagged": 89, "flagged": 98, "missed": 1, "share_right": 9.2}
    assert facts("population_grid", share=0, false_alarm=0)["share_right"] is None
    b, p = ready("population_grid", total=500, share=10, hit_rate=80, false_alarm=5)
    assert (b.kind == 1).sum() == 50 and len(set(b.ringed.tolist())) == len(b.ringed) == 40 + round(450 * 0.05)
    assert b.kind[b.ringed].sum() == 40
    more, _ = ready("population_grid", total=500, share=20, hit_rate=80, false_alarm=5)
    assert set(np.nonzero(b.kind)[0]) < set(np.nonzero(more.kind)[0])       # a slider adds people, it does not shuffle them


def test_waves_of_a_moving_source():
    assert facts("moving_source", speed=0.5) == {"ahead_times": 2.0, "behind_times": 0.667, "shock": False}
    assert facts("moving_source", speed=1)["ahead_times"] is None and facts("moving_source", speed=1)["shock"]
    b, p = ready("moving_source", speed=0.5, waves=6)
    # Neighbouring rings on the road: closer by (1 - v) ahead, further apart by (1 + v) behind.
    t = 6.0
    ahead = [b.start + (0.5 * k + (t - k)) * b.wave for k in range(6)]
    behind = [b.start + (0.5 * k - (t - k)) * b.wave for k in range(6)]
    assert -np.diff(ahead) == pytest.approx(0.5 * b.wave) and np.diff(behind) == pytest.approx(1.5 * b.wave)
    rings = [m for m in b._draw(p, t) if len(m.data) and str(m.get_stroke_color()).lower() == kit.INK.lower()]
    right = sorted(float(m.data["point"][:, 0].max()) for m in rings)
    assert right == pytest.approx(sorted(min(x, b.field.x1) for x in ahead), abs=0.02)


def test_no_sentence_where_it_does_not_hold():
    names = dict(front_name="higher", behind_name="lower")
    for view in ("wide", "compact"):
        fast, still = (" ".join(texts("moving_source", view, speed=v, **names)) for v in (1.5, 0))
        assert "higher" not in fast and "lower" in fast and "higher" not in still and "lower" not in still


def test_mean_moves_and_median_stays():
    f = facts("values_mean_median", values=[4, 5, 5, 6, 7], extra_times=10)
    assert f == {"mean_before": 5.4, "median_before": 5.0, "mean": pytest.approx(77 / 6, abs=1e-3), "median": 5.5, "below_mean": 83.3}
    none = facts("values_mean_median", extra_times=0)
    assert none["mean"] == none["mean_before"] and none["median"] == none["median_before"]
    b, p = ready("values_mean_median")
    assert (b.new - b.new.mean()).sum() == pytest.approx(0)                 # it balances there


def test_calls_wait_and_return_in_reverse():
    p = dict(calls=["f(3)", "f(2)", "f(1)"], results=["6", "2", "1"])
    seen = [facts("call_stack", moment=m, **p) for m in range(7)]
    assert [f["depth"] for f in seen] == [0, 1, 2, 3, 3, 3, 3] and [f["returned"] for f in seen] == [0, 0, 0, 0, 1, 2, 3]
    assert [f["waiting"] for f in seen] == [0, 0, 1, 2, 1, 0, 0] and [f["finished"] for f in seen] == [False] * 6 + [True]
    back = [w for w in texts("call_stack", moment=4, **p) if w in ("6", "2", "1")]
    assert back == ["1"]                                                    # the innermost comes back first
    assert {"6", "2", "1"} <= set(texts("call_stack", **p))


def test_copies_follow_the_rule():
    p = dict(template=["A", "T", "G", "C"], pairs=["A-T", "G-C"])
    assert facts("template_copy", **p) == {"copied": 4, "complete": True, "mismatches": 0, "without_partner": 0}
    letters = [w for w in texts("template_copy", **p) if len(w) == 1]
    assert sorted(letters) == sorted("ATGC" * 2 + "TACG" * 2)               # two strands became four, each pair by the rule
    assert facts("template_copy", wrong=2, **p)["mismatches"] == 1 and facts("template_copy", wrong=4, progress=50, **p)["mismatches"] == 0
    row = studio.fact_rows(SHELF.builtin["template_copy"], [{**p, "template": ["A", "X", "G"]}])[0]
    assert row["facts"]["without_partner"] == 1 and row["warnings"]
    for progress in range(0, 101, 5):                                       # the picture shows as many copied places as the fact says
        copied = facts("template_copy", progress=progress, **p)["copied"]
        assert len([w for w in texts("template_copy", progress=progress, **p) if len(w) == 1]) == 8 + 2 * copied


def test_selection_by_hand():
    a, b = 98.0, 2.0
    for _ in range(3):
        a, b = a * 0.3 * 1.2, b * (1 - 0.7 * 0.4) * 1.2
    f = facts("selection_pressure", rounds=3)
    assert f["ordinary_left"] == pytest.approx(a, abs=0.01) and f["tough_left"] == pytest.approx(b, abs=0.01)
    assert f["tough_share"] == pytest.approx(100 * b / (a + b), abs=0.1) and f["both_shrink"]
    again = facts("selection_pressure", rounds=6, after=30, growth=0.5, resist=1)
    assert again["total_left"] == 100 and again["tough_share"] > 90          # it fills up again, now with the tough
    even = facts("selection_pressure", resist=0, tough_start=20)
    assert even["tough_share"] == 20                                        # no difference, no selection


@pytest.mark.parametrize("strength, delay", [(0, 1), (0.1, 1), (0.25, 1), (0.5, 1), (1, 3), (1, 10), (0.5, 0.2)])
def test_response_obeys_its_equation(strength, delay):
    b, p = ready("disturbance_response", strength=strength, delay=delay, push=60)
    t, x, y = b._course(p)
    h = t[1]
    assert x[0] == pytest.approx(60) and y[0] == pytest.approx(0, abs=1e-9)
    assert np.gradient(x, h)[2:-2] == pytest.approx(-strength * y[2:-2], abs=0.06)
    assert np.gradient(y, h)[2:-2] == pytest.approx(((x - y) / delay)[2:-2], abs=0.8 if delay < 0.5 else 0.06)
    f = facts("disturbance_response", strength=strength, delay=delay, push=60)
    if strength * delay <= 0.25:
        assert not f["dips_below"]
    if strength * delay >= 1:
        assert f["dips_below"] and f["lowest_after"] < p.normal
    if f["back_at"] is not None:
        assert np.abs(x[t > f["back_at"] + h]).max() <= 3.0001


def test_a_process_passes_every_stage_once():
    seen = [facts("process_steps", moment=m) for m in range(5)]
    assert [f["passed"] for f in seen] == [0, 1, 2, 3, 3] and seen[3]["finished"] and not seen[2]["finished"]
    words = texts("process_steps", moment=1)
    assert "smaller" in words and "soft" not in words and "after" not in words


def test_the_thing_in_a_process_visibly_changes():
    """Words beside the same ball were all there was to see (finding board5)."""
    def discs(moment, **more):
        b, p = ready("process_steps", stages=["a", "b", "c"], changes=["x", "y", "z"], moment=moment, **more)
        return [round(float(m.get_width()), 2) for part in b._draw(p, b.now) for m in [part] if hasattr(m, "disc") and abs(m.get_center()[0] - b.gates[1].cx) < 5]

    less = discs(3, left=[100, 50, 10])
    assert less[0] > less[1] > less[2]                      # what stands in each gate
    assert less[1] / less[0] == pytest.approx(0.5 ** 0.5, abs=0.02)                     # the area says how much
    f = facts("process_steps", left=[100, 50, 10], stages=["a", "b", "c"], changes=["x", "y", "z"], back_from=3, back_to=1)
    assert (f["left_now"], f["largest_loss_at"], f["goes_back_to"]) == (10, "b", "a")
    assert "10%" in texts("process_steps", left=[100, 50, 10]) and "again" in texts("process_steps", back_from=2) and "again" not in texts("process_steps")


def test_a_push_may_go_down():
    """The shelf had no picture for a drop: training, blood loss, a shock (finding board1)."""
    up, down = (facts("disturbance_response", push=v, normal=100, strength=1, delay=1) for v in (50, -50))
    assert up["peak"] - 100 == pytest.approx(100 - down["lowest_after"]) and up["starts_up"] and not down["starts_up"]
    assert down["dips_below"] and down["overshoots_to"] > 100 > up["overshoots_to"]
    assert facts("disturbance_response", push=-50, strength=0.1, delay=1)["overshoots_to"] is None
    b, p = ready("disturbance_response", push=-50)
    assert b._course(p)[1][0] == -50 and b._course(p)[2][100] > 0           # the answer still grows upwards


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_every_result_goes_back_to_one_caller(view):
    """All results in one lane read as "1 is handed to everybody" (finding ux5)."""
    cls = SHELF.builtin["call_stack"]
    with studio.seen_in(cls, view):
        b, p = ready("call_stack", calls=["a", "b", "c", "d"], results=["1", "2", "3", "4"])
        hooks = [b._hook(k) for k in range(1, 4)]
    for k, path in enumerate(hooks, 1):
        assert path[0][1] < path[-1][1] and b.cards[k].y0 < path[0][1] < b.cards[k].y1 and b.cards[k - 1].y0 < path[-1][1] < b.cards[k - 1].y1
    for one, other in zip(hooks, hooks[1:]):        # no two of them share a stretch
        assert abs(one[1][0] - other[1][0]) > 0.1 or max(one[0][1], one[1][1]) > max(other[:, 1]) + 0.05


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id", sorted(GHOSTS))
def test_both_curves_carry_their_names(box_id, view):
    """The old curve was a grey line beside a grey norm, named somewhere else (finding ux4)."""
    cls, ghost = SHELF.builtin[box_id], np.array([int(kit.GHOST[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    this = kit.normalize(cls.manifest, cls.manifest["example"])
    name = cls.manifest["ghost"][0]
    spec = cls.manifest["params"][name]
    that = kit.normalize(cls.manifest, {**this, name: spec["max"] if this[name] < (spec["min"] + spec["max"]) / 2 else spec["min"]})
    versus = kit.Versus(that, "z tarciem", "bez tarcia")
    with studio.seen_in(cls, view):
        parts = [m for part in studio._parts(cls, this, versus) for m in part.get_family() if len(m.data)]
        labels = {m.text: m for part in studio._parts(cls, this, versus) for m in part.get_family() if isinstance(m, kit.Label)}
    lines = [m for m in parts if m.data["stroke_width"].max() >= 4 and np.allclose(m.data["stroke_rgba"][0, :3], ghost, atol=0.01) and m.data["stroke_rgba"][0, 3] > 0.9]
    assert lines, "the other side is not drawn in its own color and full strength"
    word = labels["bez tarcia"]
    assert word.tint == kit.GHOST and labels["z tarciem"].tint != kit.GHOST
    lo, hi = word.get_corner((-1, -1, 0))[:2], word.get_corner((1, 1, 0))[:2]
    near = min(float(np.hypot(*np.maximum(np.maximum(lo - m.data["point"][:, :2], m.data["point"][:, :2] - hi), 0).T).min()) for m in lines)
    assert near < 0.5, "the name does not stand at its curve"


def test_a_comparison_of_shifts_keeps_the_start():
    """With `compare` the lines before the shift were gone, and with them the change that was asked about (finding board7)."""
    cls = SHELF.builtin["balance_point"]
    this = kit.normalize(cls.manifest, {"falling_shift": 1.5, "rising_slope": 0.5})
    b = cls()
    b.versus = kit.Versus(kit.normalize(cls.manifest, {"falling_shift": 1.5, "rising_slope": 6}), "budują", "nie budują")
    parts = kit.layers(b.build(this))
    assert b.old == b._lines(this, 0)
    start, here, there = (np.array(b.plot.at(*b._meet(v))) for v in (b.old, b._lines(this), b._lines(b.versus.p)))
    middles = [np.array(m.get_center()[:2]) for m in parts if len(m.data)]
    for spot in (start, here, there):
        assert min(np.hypot(*(m - spot)) for m in middles) < 0.05


def test_two_speeds_of_mixing_look_different():
    """Both halves ended alike, so a still picture showed no difference (finding board16)."""
    cls, drawn = SHELF.builtin["diffusion"], []
    fast, slow = (kit.normalize(cls.manifest, {"heat": h}) for h in (2, 0.5))
    for p, q in ((slow, fast), (fast, slow)):
        b = cls()
        b.versus = kit.Versus(q, "a", "b", True)
        b._setup(p)
        early = np.array([b.left[b._still_even(int(b.steps * s))] for s in (0.05, 0.1, 0.15)])
        drawn.append((b.time, early.mean()))
    assert drawn[0][0] == drawn[1][0] and drawn[0][1] > drawn[1][1] + 0.1       # one clock; the slow one is behind on it
    for opening in (0.1, 0.35, 0.7, 1):
        for heat in (0.2, 1):
            assert abs(facts("diffusion", opening=opening, heat=heat)["left_percent"] - 50) <= 3


def test_a_bottleneck_takes_real_numbers():
    f = facts("bottleneck", speeds=[1000, 600, 40, 300], arriving=100)
    assert f["output"] == 40 and f["piles_up"] == 60
    counts = {a: len(ready("bottleneck", speeds=[1000, 600, 40, 300], arriving=a)[0].reach[0]) for a in (50, 100)}
    assert 6 <= counts[50] < counts[100] <= 60
    # The opening for one speed is as high in both halves of a comparison.
    cls, halves = SHELF.builtin["bottleneck"], []
    a, b = (kit.normalize(cls.manifest, {"speeds": v}) for v in ([5, 2, 4], [5, 9, 2]))
    for p, q in ((a, b), (b, a)):
        box = cls()
        box.versus = kit.Versus(q, "a", "b", True)
        box._setup(p)
        halves.append(box.gates)
    assert halves[0][1][2] == pytest.approx(halves[1][2][2]) and halves[0][0][2] == pytest.approx(halves[1][0][2])


# --- Facts of the boxes that were there ------------------------------------------------------------

def test_known_numbers():
    assert facts("bell_curve", mean=100, spread=15, limit=130)["share"] == pytest.approx(2.275, abs=0.001)
    assert facts("bell_curve", limit=115, side="within")["share"] == pytest.approx(68.27, abs=0.01)
    assert facts("sampling_bell", sample_size=25)["narrower_times"] == 5
    assert facts("pendulum", angle=5, length=1)["period"] == pytest.approx(2.01, abs=0.01)
    assert facts("pendulum", angle=60, length=1)["top_speed"] == pytest.approx(math.sqrt(2 * 9.81 * 0.5), abs=0.01)
    assert facts("pendulum", damping=0)["energy_left"] == pytest.approx(100, abs=0.1)
    assert facts("oscillator", damping=0.2)["overshoot"] == pytest.approx(100 * math.exp(-math.pi * 0.2 / math.sqrt(0.96)), abs=0.1)
    assert facts("oscillator", damping=0)["settles_at"] is None and facts("oscillator", damping=1.2)["overshoot"] == 0
    assert facts("compound_growth", start=100, rate=10, periods=10) == {"compound_end": pytest.approx(259.374, abs=0.01), "linear_end": 200, "times_ahead": 1.3, "doubles_every": 7.3}
    assert facts("tangent_slope", expression="x^2", at=3)["slope_there"] == pytest.approx(6, abs=0.01)
    assert facts("area_under_curve", expression="x^2", start=0, end=3, strips=3) == {"strips_sum": 8.75, "exact": 9, "off_by": pytest.approx(2.778, abs=0.001)}
    f = facts("function_plot", expression="a*x^2 + c", a=1, c=-4, x_min=-3, x_max=3)
    assert (f["lowest"], f["highest"], f["zeros"]) == (-4, 5, 2)
    assert facts("function_plot", expression="a/x", a=1)["zeros"] in (0, None)
    f = facts("compare_curves", first="2*x", second="x^2", x_min=0.5, x_max=5)
    assert f["first_crossing"] == pytest.approx(2, abs=0.01) and f["crossings"] == 1
    f = facts("matrix_transform", a=0, c=1, b=1, d=0)
    assert f["turned_over"] and f["area_times"] == 1 and facts("matrix_transform", a=1, b=2, c=1, d=2)["flattened"]
    assert facts("tipping_point", push=0.54)["tipped"] is False and facts("tipping_point", push=0.56)["tipped"] is True
    assert facts("sets_overlap", overlap=1)["covered"] == 100 and facts("sets_overlap", overlap=0, both=[])["covered"] == 0 < facts("sets_overlap", overlap=0)["covered"]
    assert facts("scale_ladder", values=[0.001, 1000], names=["a", "b"]) == {"times": 1e6, "steps_of_ten": 6}
    assert facts("timeline", dates=["1900", "1950", "2000"], events=["a", "b", "c"])["longest_gap"] == 50
    # Eight arriving instead of six is seen: more things stand and wait.
    drawn = [len(b._draw(p, b.TIME)[0].get_family()[0].get_points()) for b, p in (ready("bottleneck", speeds=[5, 2, 4], arriving=a) for a in (6, 8))]
    assert drawn[1] > drawn[0] * 1.15
    assert facts("bottleneck", speeds=[5, 2, 4], arriving=4) == {"output": 2, "tightest": "review", "piles_up": 2, "longest_queue_at": "review"}
    assert facts("sorting", values=[3, 2, 1], method="bubble") == {"comparisons": 3, "all_comparisons": 3, "swaps": 3, "sorted": True}
    f = facts("flow_field", kind="source")
    assert f["closer"] == 0 and f["left_the_picture"] > 50 and facts("flow_field", kind="sink")["closer"] == 100
