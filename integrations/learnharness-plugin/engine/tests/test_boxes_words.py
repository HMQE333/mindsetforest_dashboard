"""Do the words of the facts say what the picture shows? "settles", "grows", "falls", "equal", "crosses", "largest", "it flows": for every
box, over its whole range of numbers, each such fact is read a second time from what is drawn. A loop once "never settled" while its
swings halved in front of the reader (finding board2 of round 3); this test looks for its like everywhere."""

import math
import random

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio

IDS = sorted(SHELF.builtin)
EXPRESSIONS = ("sin(x)", "x^2 - 4", "a*x + c", "a/x", "exp(x/2) - c", "a*sin(b*x) + c", "abs(x) - 1", "tan(x)", "log(x)", "4", "x^3 - x", "max(x, 2)", "2")


def grid(cls, seed=4, some=46):
    """The example, every number at its ends alone and all together, and many places picked at random in between."""
    m, rng = cls.manifest, random.Random(seed)
    yield {}
    yield from studio.extremes(m)
    numbers = {n: s for n, s in m["params"].items() if s["type"] in ("number", "int")}
    for name, s in numbers.items():
        for v in (s["min"], s["max"]):
            yield {**m["example"], name: v}
    for _ in range(some):
        out = {}
        for name, s in m["params"].items():
            if s["type"] in ("number", "int"):
                lo, hi = s["min"], s["max"]
                if s.get("wide") and rng.random() < 0.8:        # a range for any unit: mostly where its slider goes
                    lo, hi = max(lo, -4 * abs(s["default"]) - 10), min(hi, 4 * abs(s["default"]) + 10)
                v = rng.choice([s["min"], s["max"], s["default"]]) if rng.random() < 0.2 else rng.uniform(lo, hi)
                out[name] = round(v) if s["type"] == "int" else round(round(v / s["step"]) * s["step"], 6)
            elif s["type"] == "choice":
                out[name] = rng.choice(s["options"])
            elif s["type"] == "bool":
                out[name] = rng.random() < 0.5
            elif s["type"] == "text" and name in ("expression", "first", "second"):
                out[name] = rng.choice([e for e in EXPRESSIONS if name == "expression" and m["id"] == "function_plot" or not set("abc") & set(e.replace("abs", "").replace("max", "").replace("tan", ""))])
            elif s["type"] == "list" and s["item"] == "number" and rng.random() < 0.8:
                out[name] = [rng.choice([0, 1, 2, 5, 5, 7.5, 10, 40]) for _ in range(rng.randint(max(s["minItems"], 1), s["maxItems"]))]
        yield out


class Seen:
    """What is drawn: the picture's words, and the curves with the numbers they were drawn from."""

    def __init__(self, cls, p):
        kit.Plot.noted = []
        try:
            self.box = cls()
            self.parts = kit.layers(self.box.build(p))
            self.curves = [(plot, xs, np.broadcast_to(ys, xs.shape), color) for plot, xs, ys, color in kit.Plot.noted]
        finally:
            kit.Plot.noted = None
        self.mobs = [m for part in self.parts for m in part.get_family()]
        self.words = [m.text for m in self.mobs if isinstance(m, kit.Label)]

    def curve(self, color):
        """The longest curve of a color."""
        return max(((xs, ys, plot) for plot, xs, ys, c in self.curves if c == color), key=lambda got: len(got[0]))


def swings(y):
    """Sizes of the full swings past the middle: from one crossing to the next."""
    cross = np.nonzero(np.sign(y[1:]) * np.sign(y[:-1]) < 0)[0] + 1
    return [np.abs(y[a:b]).max() for a, b in zip(cross, cross[1:])]


def calm(f, t, y, near):
    """The "calm from" of a fact against the curve: inside from then on, and no curve that is plainly calm goes without it."""
    if f is not None:
        assert np.abs(y[t > f + 0.06 + t[-1] / 100]).max(initial=0) <= near * 1.02
    else:
        assert np.abs(y[t > t[-1] * 0.7]).max() > near * 0.5


def feedback(p, f, seen):
    if p.kind == "reinforcing":
        assert f["grows_times"] > 1 and not f["swings_for_ever"] and f["settles_at"] is None
        return
    t, x, _ = seen.curve(kit.GREEN)
    x = 10 - x if p.from_below else x
    y, sizes = x - 5, [v for v in swings(x - 5) if v > 0.08]
    calm(f["settles_at"], t, y, 0.32)
    assert not (f["settles_at"] is not None and f["swings_for_ever"])
    if f["swings_for_ever"]:
        assert sizes[-1] > 0.7 * sizes[0] and sizes[-1] > 0.85 * sizes[-2]
    elif len(sizes) > 1:
        assert sizes[-1] <= 0.95 * sizes[0], "drawn swings that do not shrink"
    if f["last_swing"] is not None:
        assert f["last_swing"] == pytest.approx(100 * sizes[-1] / sizes[0], abs=1)
    assert (f["overshoot"] > 0.5) == (y.min() < -0.02)


def oscillator(p, f, seen):
    t, y, _ = seen.curve(kit.BLUE)
    if abs(p.height) < 1e-6:
        return
    y = y / p.height
    calm(f["settles_at"], t, y, 0.05)
    sizes = swings(y)
    if f["keeps_swinging"]:
        assert f["settles_at"] is None and (len(sizes) < 2 or sizes[-1] > 0.9 * sizes[0])
    elif len(sizes) > 6:
        assert sizes[-1] < 0.97 * sizes[0]
    if f["overshoot"] > 2:
        assert y.min() < 0


def disturbance(p, f, seen):
    t, x, _ = max(((xs, ys, plot) for plot, xs, ys, c in seen.curves if c == kit.BLUE), key=lambda got: len(got[0]))
    y = (x - p.normal) * (1 if p.push >= 0 else -1)
    late = t > 0
    if p.push:
        calm(f["back_at"], t[late], y[late], 0.05 * abs(p.push))
        assert f["dips_below"] == (y.min() < -0.01 * abs(p.push))
        assert f["starts_up"] == (x[late][1] > p.normal)
    else:
        assert f["starts_up"] is None and not f["dips_below"]
    assert f["peak"] == pytest.approx(x.max(), abs=0.02, rel=1e-5) and f["lowest_after"] == pytest.approx(x[late].min(), abs=max(0.1, 0.01 * abs(p.push)), rel=1e-5)


def stock(p, f, seen):
    t, y, _ = seen.curve(kit.BLUE)
    assert f["rises"] == (y[-1] > y[0] + 1e-9) and f["falls"] == (y[-1] < y[0] - 1e-9)
    assert f["end"] == pytest.approx(y[-1], abs=0.01, rel=1e-5)
    if f["settles_at"] is not None:
        assert abs(y[-1] - f["settles_at"]) <= abs(y[0] - f["settles_at"]) + 0.01
        if f["way_done"] is not None and f["way_done"] > 99:
            assert abs(y[-1] - f["settles_at"]) <= 0.0101 * abs(y[0] - f["settles_at"]) + 0.01


def compound(p, f, seen):
    _, g, _ = seen.curve(kit.YELLOW)
    _, s, _ = seen.curve(kit.BLUE)
    assert (f["times_ahead"] >= 1) == (g[-1] >= s[-1] * 0.995) and f["compound_end"] == pytest.approx(g[-1], rel=1e-3, abs=0.01)


def crossings(t, d):
    """Places where a course really passes zero, seen on the drawing: neighbours of different sign that are close to each other."""
    good = np.isfinite(d) & (np.abs(d) > 1e-9)
    at = np.nonzero(good)[0]
    size = np.nanpercentile(np.abs(np.where(np.isfinite(d), d, np.nan)), 90)
    return sum(d[i] * d[j] < 0 and np.isfinite(d[i:j + 1]).all() and abs(d[i] - d[j]) < 2 * size for i, j in zip(at, at[1:]))


def function(p, f, seen):
    t, y, plot = seen.curve(kit.BLUE)
    if seen.box.remarks(p):         # it swings between the points: the plan is sent back
        return
    if "tan" not in p.expression or np.ptp(t) < 30:
        assert f["zeros"] == crossings(t, y), "crossings of zero"
    for name, best in (("highest", np.nanmax), ("lowest", np.nanmin)):
        shown = best(np.where(np.isfinite(y), y, np.nan))
        inside = plot.y[0] <= shown <= plot.y[1]
        assert (f[name] is None) == (not inside) and (f[name] is None or f[name] == pytest.approx(shown, rel=1e-5, abs=1e-3))


def compare(p, f, seen):
    t, a, _ = seen.curve(kit.BLUE)
    _, b, _ = seen.curve(kit.YELLOW)
    d = a - b
    if f["crossings"] == "equal everywhere":
        assert np.nanmax(np.abs(d)) < 1e-6 * (1 + np.nanmax(np.abs(a)))
        return
    rings = [m for m in seen.mobs if len(m.data) and m.data["stroke_width"].max() == 3.5]
    # Fewer rings than meetings: none where both begin alike, and none at all where they would be a pattern.
    assert len(rings) <= min(f["crossings"], 4) and (len(rings) >= f["crossings"] - 2 or f["crossings"] > 4)
    assert (f["first_crossing"] is None) == (f["crossings"] == 0)
    if f["crossings"]:
        near = np.argmin(np.abs(t - f["first_crossing"]))
        assert np.nanmin(np.abs(d[max(near - 2, 0):near + 3])) <= np.nanmax(np.abs(np.diff(d[max(near - 3, 0):near + 4]))) + 1e-9
    if "tan" not in p.first + p.second or np.ptp(t) < 30:       # a wave too fine for the drawing is not judged by it
        assert f["crossings"] >= crossings(t, d)


def orbit(p, f, seen):
    named = p.fast_name in seen.words or p.slow_name in seen.words
    assert named == (f["speed_times"] > 1.05), "fast and slow are written where one end is faster"


def diffusion(p, f, seen):
    left = 100 * seen.box.left[-1]
    assert f["left_percent"] == pytest.approx(left, abs=0.1) and f["even"] == (45 <= left <= 55)
    if p.opening >= 0.1 and p.particles >= 40:
        assert f["even"]


def matrix(p, f, seen):
    det = p.a * p.d - p.b * p.c
    assert f["flattened"] == (abs(det) < 1e-9) and f["turned_over"] == (det < -1e-9)
    assert (f["first_arrow_turns"] is None) == (p.a == p.c == 0)


def waves(p, f, seen):
    if not f["strongest"]:
        return
    both = next(m.data["point"][0::2, 1] for m in seen.mobs if len(m.data) > 40 and not isinstance(m, kit.Label) and str(m.get_stroke_color()).lower() == kit.GREEN.lower() and m.data["stroke_width"].max() == 5)
    unit = seen.box.unit
    middle = seen.box.rows[2][0]
    top = np.abs(both - middle).max() / unit
    assert top <= f["strongest"] + 0.01
    if min(p.waves_a, p.waves_b) >= 1:
        assert top >= f["strongest"] * 0.97 - 0.02
    if f["cancels"] and p.waves_a == p.waves_b:
        assert top < 0.06 * max(p.height_a, p.height_b, 1)


def selection(p, f, seen):
    course = [c[1] for c in seen.box.course]
    before, last = course[0], course[p.rounds]
    assert f["both_shrink"] == all(v < u - 1e-9 for u, v in zip(before, last))
    assert (f["tough_share"] is None) == (sum(course[-1]) <= 1e-9)


def bottleneck(p, f, seen):
    lines = [np.sum((r <= seen.box.TIME) & (g > seen.box.TIME)) for r, g in zip(seen.box.reach, seen.box.leave)]     # who stands at each step
    names = list(p.steps)
    assert (f["tightest"] is None) == (seen.box.tight < 0) and (f["tightest"] is None) == (f["piles_up"] == 0) == (f["longest_queue_at"] is None)
    if f["longest_queue_at"] and names.count(f["longest_queue_at"]) == 1:
        assert lines[names.index(f["longest_queue_at"])] >= max(lines) - 2


def bars(p, f, seen):
    rows = seen.box._rows(p)
    top = max(v for _, v, _ in rows)
    if len({v for _, v, _ in rows}) == 1 and len(rows) > 1:
        assert f["largest"] is None and f["smallest"] is None
    else:
        assert f["largest"] == ", ".join(n for n, v, _ in rows if v == top)


def sets(p, f, seen):
    lens = any(len(m.data) and str(m.get_fill_color()).lower() == kit.GREEN.lower() and m.get_fill_opacity() > 0.4 and not isinstance(m, kit.Label) for m in seen.mobs if hasattr(m, "get_fill_opacity"))
    assert not f["shared"] or f["covered"] > 0, "words for what both have, and no place that both have"
    assert (f["covered"] > 0.05) == lens


def quadrants(p, f, seen):
    for name, x, y in zip(p.things, p.x, p.y):
        corners = [k for k, v in f.items() if v and name in v.split(", ")]
        if list(p.things).count(name) == 1:
            assert corners == ([] if x == 5 or y == 5 else [("top" if y > 5 else "bottom") + ("_right" if x > 5 else "_left")])


def process(p, f, seen):
    assert (f["left_now"] is None) == (not p.left) and f["finished"] == (p.moment >= f["stages"])
    assert (p.left_name in " ".join(seen.words)) or not p.left_name or not p.left or not p.moment
    if f["largest_loss_at"]:
        left = seen.box.left
        assert max(a - b for a, b in zip(left, left[1:])) > 0
    assert (f["goes_back_to"] is not None) == (p.back_name in seen.words)


def light(p, f, seen):
    turn = p.place % 360
    assert f["growing"] == (0 < turn < 180) and (f["lit_side"] is None) == (min(turn % 180, 180 - turn % 180) < 1.2)
    if turn == 180:
        assert f["lit_part_seen"] == 100


def ray(p, f, seen):
    out = p.first_slow * math.sin(math.radians(p.angle)) / p.second_slow
    assert f["nothing_gets_out"] == (out >= 1) == (f["goes_on_at"] is None) == (f["turns_by"] is None) and (f["last_angle"] is not None) == (p.second_slow < p.first_slow)
    if f["turns_by"] is not None and p.angle > 1 and abs(p.first_slow - p.second_slow) > 0.02:
        assert (f["turns_by"] > -0.05) if p.second_slow > p.first_slow else (f["turns_by"] < 0.05)


def tipping(p, f, seen):
    assert f["tipped"] == (seen.box.track[-1] > 0) == (f["of_threshold"] > 100)


def network(p, f, seen):
    share = (seen.box.wave >= 0).mean()
    assert f"{f['reached']} / {p.people}" in " ".join(seen.words)
    assert not (f["died_out"] and share > 0.6) and not (not f["died_out"] and share < 0.15)


def source(p, f, seen):
    front = [m for m in seen.mobs if len(m.data) and str(m.get_stroke_color()).lower() == kit.RED.lower()]
    assert f["shock"] == bool(front) and (f["ahead_times"] is None) == f["shock"] and (p.front_name in seen.words[:] or f["shock"] or not p.speed or any(p.front_name in w for w in seen.words))


def population(p, f, seen):
    assert (f["share_right"] is None) == (f["flagged"] == 0) and f["have_it"] == f["rightly_flagged"] + f["missed"]


def sorting(p, f, seen):
    if f["sorted"]:
        steps = seen.box.steps
        assert [seen.box.numbers[i] for i in steps[-1][1]] == sorted(seen.box.numbers)
    assert f["sorted"] == (f["comparisons"] == f["all_comparisons"])


def template(p, f, seen):
    assert f["complete"] == (f["copied"] == len(p.template)) and (p.progress == 100) <= f["complete"]


def calls(p, f, seen):
    assert f["finished"] == (f["returned"] == min(len(p.calls), len(p.results)))
    assert not f["finished"] or f["waiting"] == 0


def bell(p, f, seen):
    axis = seen.box.plot.x
    assert f["limit_shown"] == (axis[0] <= p.limit <= axis[1])


def bridge(p, f, seen):
    assert (f["stops_at"] is not None) == (0 < p.break_at <= f["pairs"])


def flow(p, f, seen):
    moves = [m for m in seen.mobs if len(m.data) and str(m.get_fill_color()).lower() in (kit.GREEN.lower(), kit.ORANGE.lower()) and not isinstance(m, kit.Label)]
    assert f["flows"] == (p.speed > 0) and (f["taken_up"] + f["given_off"] > 0) == bool(moves)
    assert (f["left_at_end"] is None) == p.closed
    ends = [a for a in seen.box.carried[1:]]
    if f["carries_most_after"]:
        assert ends[list(p.places).index(f["carries_most_after"])] == max(ends) or list(p.places).count(f["carries_most_after"]) > 1
    if p.closed and f["from_nowhere"] <= 2:
        assert seen.box.carried[-1] == pytest.approx(seen.box.carried[0], abs=0.021 * max(f["taken_up"], f["given_off"], 1e-9))


def generations(p, f, seen):
    _, y, _ = seen.curve(kit.ORANGE)
    assert {"grows": y[-1] > y[0] * 1.04, "dies out": y[-1] < y[0] * 0.96, "stays the same": 0.94 < y[-1] / y[0] < 1.06}[f["course"]]
    assert (f["gone_at"] is not None) == bool((y < 0.5).any())
    if f["blocked_to_stop"] is not None:
        assert p.each * (1 - f["blocked_to_stop"] / 100) == pytest.approx(1, abs=0.02)


def linked(p, f, seen):
    red = any(len(m.data) and str(m.get_stroke_color()).lower() == kit.RED.lower() and m.data["stroke_width"].max() == 5 for m in seen.mobs)
    assert f["fits_itself"] == (not red) == (f["misfit_at"] is None)
    assert f["fits_copy"] == ("=" in seen.words) and f["fits_copy"] != ("≠" in seen.words)


def samples(p, f, seen):
    assert f["false_motion"] == (f["seems_to_swing"] < p.swings - 0.006), "false where the stills seem slower than the motion"


def parts(p, f, seen):
    drawn = [sum(wide for _, wide, *_ in pieces) for _, _, _, pieces, _, _ in seen.box.bars]
    totals = [float(t.rsplit(" ", 1)[1]) for t in f["totals"].split(", ")]
    if not p.as_share and max(totals) > 0:
        assert np.allclose(np.array(drawn) / max(drawn), np.array(totals) / max(totals), atol=1e-4)
    assert (f["stressed"] is None) == (not 0 < p.highlight <= len(p.parts))


def lifted(p, f, seen):
    joints = [m for m in seen.mobs if len(m.data) and m.data["stroke_width"].max() == 6 and str(m.get_stroke_color()).lower() == kit.GREEN.lower()]
    assert f["on_line"] == len(joints) and f["free"] == (f["on_line"] == f["parts"] and p.pushed >= 99.5)
    assert (p.free_name in seen.words) == f["free"] and (p.stuck_name in seen.words) == (not f["free"])
    assert not f["free"] or f["too_high"] is None and f["too_low"] is None


def ways(p, f, seen):
    a, b = (points[-1] for points in seen.box.points)
    assert f["meet"] == (f["gap"] == 0) == (f["further"] is None)
    if not f["meet"] and abs(a - b) > 0.01:
        assert f["further"] == (p.first_name if a > b else p.second_name)


def recipe(p, f, seen):
    assert f["same"] == (f["other_letters"] == 0) == (f["other_cells"] == 0) == (p.same_name in seen.words) != (p.other_name in seen.words)
    assert f["text_kept"] == ("?" not in "".join(seen.words))


CHECKS = {"lifted_parts": lifted, "two_ways": ways, "same_recipe": recipe, "parts_of_whole": parts,"feedback_loop": feedback, "oscillator": oscillator, "disturbance_response": disturbance, "stock_and_flow": stock, "compound_growth": compound, "function_plot": function,
          "compare_curves": compare, "orbit": orbit, "diffusion": diffusion, "matrix_transform": matrix, "wave_sum": waves, "selection_pressure": selection, "bottleneck": bottleneck,
          "bars": bars, "sets_overlap": sets, "quadrants": quadrants, "process_steps": process, "light_and_view": light, "ray_at_border": ray, "tipping_point": tipping,
          "network_spread": network, "moving_source": source, "population_grid": population, "sorting": sorting, "template_copy": template, "call_stack": calls, "bell_curve": bell,
          "analogy_bridge": bridge, "flow_path": flow, "generations": generations, "linked_records": linked, "samples": samples}
# Facts of these are counts and measures that test_boxes*.py compute a second time, or repeat a word or a switch of the learner's own.
NO_CLAIM = {"area_under_curve", "balance_point", "cycle", "exchange", "flow_field", "layers", "memory_palace", "pendulum", "route", "sampling_bell", "scale_ladder", "stack_or_queue",
            "places_on_map", "sun_height", "tangent_slope", "thrown_body", "timeline", "tree", "values_mean_median",
            # test_boxes_shelf.py reads these a second time from their own laws and from the drawing
            "bent_sight", "cut_open", "floating_body", "lens_focus", "lever_balance", "meshing_rows", "rising_parcel", "scaled_solid", "shifted_rows", "sieve_by_size", "spreading_out",
            "taking_over", "time_view", "turning_wheels",
            "circle_to_wave", "circle_drawing", "complex_turn", "signal_winding", "eigen_directions", "arrows_agree", "series_fit",      # computed a second time in test_boxes_turning.py
            "neural_votes", "gradient_descent", "word_attention", "sliding_filter", "halving_search", "close_starts", "ripples_meet",      # computed a second time in test_boxes_learning.py
            "valve_by_itself", "color_mixing", "piano_keys", "shared_cost",      # computed a second time in test_boxes_everyday.py
            "true_size", "stream_past", "pushed_divider", "wheel_and_catch"}      # read off the drawing in test_boxes_drawn.py


def test_no_box_is_forgotten():
    assert set(CHECKS) | NO_CLAIM == set(IDS) - set(SHELF.packs) and not set(CHECKS) & NO_CLAIM


@pytest.mark.parametrize("box_id", sorted(CHECKS))
def test_words_agree_with_the_drawing(box_id):
    cls, seen_values = SHELF.builtin[box_id], {}
    for params in grid(cls):
        p = kit.normalize(cls.manifest, params)
        try:
            seen = Seen(cls, p)
        except ValueError as err:
            assert "no value" in str(err)
            continue
        f = studio.fact_rows(cls, [p])[0]["facts"]
        CHECKS[box_id](p, f, seen)
        for name, value in f.items():
            seen_values.setdefault(name, set()).add(value)
    assert all(len(v) > 1 for name, v in seen_values.items() if any(type(x) is bool for x in v)), f"a yes or no that the grid never turned: {seen_values}"


def test_the_shelf_line_of_the_loop_is_true():
    """What the planner is told about gain x delay, over the whole grid."""
    cls = SHELF.builtin["feedback_loop"]
    for gain in np.arange(0.1, 2.01, 0.1):
        for delay in np.arange(0.1, 4.01, 0.15):
            f, both = cls().facts(kit.normalize(cls.manifest, {"gain": gain, "delay": delay})), gain * delay
            if both < 0.4:
                assert f["overshoot"] < 1
            if 0.6 <= both <= 1:
                assert f["overshoot"] > 1 and f["settles_at"] is not None or delay > 3
            if 1.2 <= both <= 1.7:
                assert not f["swings_for_ever"]
            if both >= 2.05:
                assert f["swings_for_ever"] and f["settles_at"] is None, (gain, delay)
    assert "from 2 swings on" in cls.manifest["regime"]


def test_the_case_that_was_judged():
    f = SHELF.builtin["feedback_loop"]().facts(kit.normalize(SHELF.builtin["feedback_loop"].manifest, {"gain": 1.6, "delay": 1}))
    assert not f["swings_for_ever"] and 40 < f["last_swing"] < 60


@pytest.mark.parametrize("formula, zeros", [("exp(x) - 3", 1), ("1/x", 0), ("tan(x)", 3), ("x^2", 0), ("x^5", 1), ("abs(x) - 1", 2)])
def test_zeros_are_crossings_and_poles_are_not(formula, zeros):
    f = SHELF.builtin["function_plot"]().facts(kit.normalize(SHELF.builtin["function_plot"].manifest, {"expression": formula}))
    assert f["zeros"] == zeros


def test_every_box_stands_in_one_group_and_a_hint_belongs_to_a_parameter():
    import shelf
    listed = [box_id for _, ids in shelf.GROUPS for box_id in ids.split()]
    ours = [box_id for box_id in SHELF.builtin if box_id not in SHELF.packs]
    assert sorted(listed) == sorted(ours)
    for box_id, hints in shelf.HINTS.items():
        assert set(hints) <= set(SHELF.builtin[box_id].manifest["params"]), box_id
    assert set(shelf.LINES) <= set(ours)
    told = {m["id"]: m for m in SHELF.catalog()}
    assert [i for i in told if i in listed] == listed and told["bars"]["group"] == shelf.GROUPS[0][0]
    # The page keeps its own words.
    assert told["compound_growth"]["params"]["rate"]["label"]["en"] == "Growth, %" and told["compound_growth"]["params"]["rate"]["hint"] == "%"
