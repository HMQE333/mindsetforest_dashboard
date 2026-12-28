"""How machines learn, halving, close starts and rings that meet: each checked against its law, written here a second time, and against what is drawn."""

import math
import os
import sys
import tempfile

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio

VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])
BOXES = ["neural_votes", "gradient_descent", "word_attention", "sliding_filter", "halving_search", "close_starts", "ripples_meet"]
LONG = "Zażółć gęślą jaźń Konstantynopolitańczykowianeczka"


def facts(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]["facts"]


def warnings(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]["warnings"]


def ready(box_id, **params):
    cls = SHELF.builtin[box_id]
    b, p = cls(), kit.normalize(cls.manifest, params)
    b._setup(p)
    return b, p


def said(parts):
    return [m.text for part in kit.layers(parts) for m in part.get_family() if isinstance(m, kit.Label)]


def words(box_id, view="wide", **params):
    cls = SHELF.builtin[box_id]
    with studio.seen_in(cls, view):
        return said(studio._parts(cls, kit.normalize(cls.manifest, params)))


# --- For all of them ---

def test_they_say_what_they_are_not_for_and_are_found_in_polish():
    for box_id in BOXES:
        m = SHELF.builtin[box_id].manifest
        kit.check_manifest(m, full=True)
        assert "not for" in m["regime"], box_id
        assert any(ord(c) > 127 for word in m["good_for"] for c in word), box_id


@VIEWS
@pytest.mark.parametrize("box_id", BOXES)
def test_every_slider_at_its_ends(box_id, view):
    """Each number and each choice alone, on the example and with the longest Polish words: nothing touches, nothing leaves the picture."""
    cls = SHELF.builtin[box_id]
    m = cls.manifest
    long = {n: LONG[:s["max"]] if s["type"] == "text" else [LONG[k:k + s.get("max", 20)].strip() for k in range(s["maxItems"])] for n, s in m["params"].items() if s["type"] == "text" or s.get("item") == "text"}
    for skin in (m["example"], {**long, **({"names": []} if box_id == "halving_search" else {})}, long):
        for name, s in m["params"].items():
            for value in (s["min"], s["max"]) if s["type"] in ("number", "int") else s["options"] if s["type"] == "choice" else (False, True) if s["type"] == "bool" else ():
                with studio.seen_in(cls, view):
                    parts = studio._parts(cls, kit.normalize(m, {**skin, name: value}))
                    assert kit.picture_problems(parts, strict=True, room=True) == [], (name, value)


@VIEWS
@pytest.mark.parametrize("box_id", BOXES)
def test_the_whole_film_is_clean_in_both_languages(box_id, view):
    cls = SHELF.builtin[box_id]
    for lang in ("en", "pl"):
        with studio.speaking(lang):
            assert studio.watch(cls, cls.manifest["example"], view) == []


@VIEWS
@pytest.mark.parametrize("box_id", BOXES)
def test_a_comparison_of_every_front_slider_draws(box_id, view):
    cls = SHELF.builtin[box_id]
    for name in cls.manifest["main"]:
        s = cls.manifest["params"][name]
        ends = (s["min"], s["max"]) if "min" in s else (s["options"][0], s["options"][-1]) if "options" in s else (True, False)
        image, _ = studio.picture(cls, {**cls.manifest["example"], name: ends[0]}, 480, view=view, compare={"params": {name: ends[1]}, "name": "ta strona", "other": "tamta strona"})
        assert image.width == 480


@VIEWS
@pytest.mark.parametrize("box_id", BOXES)
def test_the_drawing_fills_the_picture(box_id, view):
    cls = SHELF.builtin[box_id]
    with studio.seen_in(cls, view):
        remarks = kit.drawing_remarks(studio._parts(cls, kit.normalize(cls.manifest, cls.manifest["example"])))
    assert not [r for r in remarks if "takes only" in r], remarks


def test_a_choice_shows_from_the_first_picture():
    for box_id in BOXES:
        assert studio.same_beginnings(SHELF.builtin[box_id]) == [], box_id


def test_every_written_sum_holds_as_it_stands():
    seen = 0
    for box_id in ("neural_votes", "sliding_filter"):
        for params in ({}, SHELF.builtin[box_id].manifest["example"], *([{"kernel": "blur", "moment": 7}, {"kernel": "sharpen", "picture": "line"}] if box_id == "sliding_filter" else [{"first": 0.37, "second": 0.11}, {"weights": [-3, -1, -2, 1, 1, 1]}])):
            for text in words(box_id, **params):
                if " = " in text:
                    left, right = text.split(": ")[-1].replace("−", "-").replace("×", "*").split(" = ")
                    assert set(left + right) <= set("0123456789.+-*/() "), text
                    assert eval(left) == pytest.approx(float(right), abs=1e-9), text
                    seen += 1
    assert seen > 15


# --- A small network ---

def by_hand(x, w, b, v, c):
    s = lambda z: 1 / (1 + math.exp(-z))        # noqa: E731
    h = [s(sum(a * q for a, q in zip(row, x)) + d) for row, d in zip(w, b)]
    return h, s(sum(a * q for a, q in zip(v, h)) + c)


def test_the_network_against_a_slow_sum():
    assert facts("neural_votes")["middle"] == "rain 0.89, storm 0.35" and facts("neural_votes")["answer"] == pytest.approx(0.93, abs=0.005)
    assert facts("neural_votes", first=0, second=0, third=0)["answer"] == pytest.approx(0.15, abs=0.005)
    assert facts("neural_votes", first=0.1, second=0.2, third=0.9)["answer"] == pytest.approx(0.48, abs=0.005)
    rng = np.random.default_rng(1)
    for _ in range(40):
        n, m = int(rng.integers(2, 4)), int(rng.integers(1, 4))
        x, w, b, v = rng.random(3).round(2), rng.uniform(-5, 5, (m, n)).round(1), rng.uniform(-4, 4, m).round(1), rng.uniform(-5, 5, m).round(1)
        c = float(rng.integers(-6, 7)) / 2
        p = dict(inputs=list("abc")[:n], hidden=list("uvw")[:m], first=float(x[0]), second=float(x[1]), third=float(x[2]), weights=w.ravel().tolist(), biases=b.tolist(), out_weights=v.tolist(), out_bias=c)
        f = facts("neural_votes", **p)
        middle, out = by_hand(x[:n], w, b, v, c)
        assert f["answer"] == pytest.approx(out, abs=6e-4) and f["convinced"] == (out > 0.5)
        assert [float(t.split()[1]) for t in f["middle"].split(", ")] == pytest.approx(middle, abs=0.0051)
        # The input that moves it most, tried out instead of derived.
        nudge = [abs(by_hand([q + 1e-5 * (k == i) for k, q in enumerate(x[:n])], w, b, v, c)[1] - out) / 1e-5 for i in range(n)]
        if max(nudge) > 2e-4 and sorted(nudge)[-2] < 0.98 * max(nudge):
            assert f["moves_most"] == "abc"[int(np.argmax(nudge))]


def test_what_is_missing_in_a_list_is_said():
    assert not warnings("neural_votes") and not warnings("neural_votes", **SHELF.builtin["neural_votes"].manifest["example"])
    assert "needs 4" in " ".join(warnings("neural_votes", inputs=["a", "b"]))
    assert len(warnings("neural_votes", hidden=["a"])) == 3


@VIEWS
def test_thicker_is_heavier_and_no_answer_before_it_has_come(view):
    with studio.seen_in(SHELF.builtin["neural_votes"], view):
        b, p = ready("neural_votes")
        lines = [m for m in b.base if isinstance(m, kit.VMobject) and len(m.data) == 3 and m.data["stroke_width"].max() > 0]
        width = [float(m.data["stroke_width"].max()) for m in lines]
        assert width[0] == width[1] > width[2] > width[3]            # 3, 3, 2, 1
        assert not [t for t in said(b._draw(p, 0.9)) if t.startswith("0.")] and "0.89" in said(b._draw(p, 1.6)) and "0.93" not in said(b._draw(p, 2.6))
        assert "0.93" in said(b._draw(p, b.END))


# --- Downhill ---

def test_the_way_down_is_the_way_of_the_formula():
    b, p = ready("gradient_descent", landscape="valley", step=1.95, steps=40, start_x=2, start_y=2)
    assert abs(b.places[-1][1]) == pytest.approx(2 * 0.95 ** 40, rel=1e-9) and b.places[-1][0] == pytest.approx(2 * (1 - 0.04 * 1.95) ** 40, rel=1e-9)
    assert facts("gradient_descent", landscape="valley", step=1.95, steps=40, start_x=2, start_y=2)["crossings"] == 40
    b, p = ready("gradient_descent", landscape="bowl", step=0.5, steps=8)
    assert np.allclose(b.places[-1], np.array([-1.8, 1.6]) * 0.5 ** 8)


def test_slopes_are_those_of_the_heights():
    ground = sys.modules["board_boxes_learning"]._ground
    for kind in ("bowl", "valley", "two_pits"):
        for x, y in np.random.default_rng(2).uniform(-2, 2, (20, 2)):
            _, right, up = ground(kind, x, y)
            assert right == pytest.approx((ground(kind, x + 1e-5, y)[0] - ground(kind, x - 1e-5, y)[0]) / 2e-5, abs=1e-6)
            assert up == pytest.approx((ground(kind, x, y + 1e-5)[0] - ground(kind, x, y - 1e-5)[0]) / 2e-5, abs=1e-6)


@pytest.mark.parametrize("momentum", [0, 0.3, 0.8])
@pytest.mark.parametrize("landscape", ["bowl", "valley"])
def test_the_step_from_which_it_flies_out(landscape, momentum):
    limit = facts("gradient_descent", landscape=landscape, momentum=momentum)["flies_out_from"]
    assert limit == pytest.approx(2 * (1 + momentum))
    cls = SHELF.builtin["gradient_descent"]
    for off, grows in ((-0.05, False), (0.05, True)):
        q = kit.Params({**kit.normalize(cls.manifest, {"landscape": landscape, "momentum": momentum}), "step": limit + off})
        far = np.abs(cls()._walk(q, 1500)).max(1)
        assert (far[-200:].max() > 1.5 * far[:20].max()) == grows


def test_how_it_ends():
    ends = lambda **p: facts("gradient_descent", **p)["ends"]       # noqa: E731
    assert ends(landscape="bowl", step=0.5) == "arrives" and facts("gradient_descent", landscape="bowl", step=0.5)["arrives_after"] == 5
    assert ends() == "still on the way" and ends(step=2.2) == "flies out"
    assert ends(landscape="two_pits", step=0.5) == "caught in the shallow pit" and ends(landscape="two_pits", step=0.5, start_x=1.8) == "arrives"
    assert ends(step=2.05, steps=3) == "climbs, further out with every step"
    assert facts("gradient_descent", start_x=0, start_y=0)["arrives_after"] == 0


def test_the_named_place_is_the_lowest():
    learning = sys.modules["board_boxes_learning"]
    x, y = np.meshgrid(np.linspace(-2.3, 2.3, 461), np.linspace(-2.3, 2.3, 461))
    for kind in ("bowl", "valley", "two_pits"):
        z = learning._ground(kind, x, y)[0]
        at = np.unravel_index(z.argmin(), z.shape)
        assert np.hypot(x[at] - learning._pits(kind)[0][0], y[at] - learning._pits(kind)[0][1]) < 0.02
    deep, shallow = learning._pits("two_pits")
    assert learning._ground("two_pits", *deep)[0] < learning._ground("two_pits", *shallow)[0] - 0.1


@VIEWS
def test_what_flies_out_ends_at_the_edge(view):
    with studio.seen_in(SHELF.builtin["gradient_descent"], view):
        b, p = ready("gradient_descent", step=2.3, steps=30)
        a = b.map
        for part in b._draw(p, 30)[:2]:
            for m in part.get_family():
                if len(m.data):
                    assert m.data["point"][:, 1].max() <= a.y1 + 0.1 and m.data["point"][:, 1].min() >= a.y0 - 0.1


def test_smooth_shading_covers_exactly_what_is_high():
    shading = sys.modules["boxes.shading"]
    xs = np.linspace(-1, 1, 81)
    disc = shading.above(xs, xs, 1 - np.hypot(*np.meshgrid(xs, xs)), 0.4, kit.BLUE)
    rows = disc.rows
    a, b, c = rows["base_normal"][:, 0, :2], rows["point"][:, 0, :2], rows["point"][:, 2, :2]
    area = ((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]) / 2
    assert (area > 0).all() and area.sum() == pytest.approx(math.pi * 0.36, rel=2e-3)
    edge = shading.border(xs, xs, 1 - np.hypot(*np.meshgrid(xs, xs)), 0.4)
    assert np.hypot(*edge.reshape(-1, 2).T) == pytest.approx(0.6, abs=1e-3)


# --- A word that listens ---

def test_shares_of_attention():
    f = facts("word_attention")
    assert (f["heard_most"], f["its_share"], f["own_share"], f["allowed"]) == ("cat", 83.9, 6.9, 5)
    points = [0.5, 4, 1, 0.5, 1.5, 0.5, 2.5]
    size = [math.exp(0.7 * v) for v in points]
    f = facts("word_attention", sharpness=0.7, earlier_only=False)
    assert f["its_share"] == pytest.approx(100 * size[1] / sum(size), abs=0.051) and f["allowed"] == 7
    even = facts("word_attention", sharpness=0)
    assert even["heard_most"] is None and even["its_share"] == 20 and even["make_90"] == 5


@VIEWS
def test_written_shares_add_up_and_later_words_have_none(view):
    for params in ({}, {"sharpness": 0, "asks": 3}, {"sharpness": 2.7}, {"earlier_only": False, "sharpness": 0.4}, {"scores": [0, 0, 0, 0, 0, 0, 0], "earlier_only": False}):
        said = [t[:-1] for t in words("word_attention", view, **params) if t.endswith("%")]
        got = [0 if t == "<0.1" else float(t) for t in said]          # a share that is there is never called zero
        assert "0" not in said
        assert sum(got) == pytest.approx(100, abs=1e-6) and len(got) == (7 if not params.get("earlier_only", True) else params.get("asks", 5))


def test_who_asks_beyond_the_row_is_said():
    assert "last one asks" in warnings("word_attention", tokens=["a", "b"], scores=[1, 2], asks=5)[0]
    assert "for 2 words" in warnings("word_attention", tokens=["a", "b"], asks=2)[0] and not warnings("word_attention")


# --- A filter ---

def test_the_filter_against_a_slow_count():
    rng = np.random.default_rng(5)
    for _ in range(12):
        n = int(rng.integers(3, 7))
        grid, kernel = rng.integers(-5, 10, (n, n)), rng.integers(-3, 4, (3, 3))
        slow = [sum(int(kernel[a][b]) * int(grid[i + a][j + b]) for a in range(3) for b in range(3)) for i in range(n - 2) for j in range(n - 2)]
        stop = int(rng.integers(1, 17))
        f = facts("sliding_filter", picture="own", kernel="own", own=grid.ravel().tolist(), numbers=kernel.ravel().tolist(), moment=stop)
        assert f == {"here": slow[min(stop, len(slow)) - 1], "largest": max(slow), "smallest": min(slow), "zeros": slow.count(0), "stops": len(slow)}


def test_edges_are_found_only_where_they_are():
    b, _ = ready("sliding_filter", picture="edge", kernel="upright_edges")
    assert b.out.tolist() == [[0, 0, 27, 27]] * 4
    assert not ready("sliding_filter", picture="edge", kernel="level_edges")[0].out.any()
    assert ready("sliding_filter", picture="edge", kernel="blur")[0].out[0].tolist() == [9, 9, 6, 3]
    # One bright spot brings out the filter itself, turned round because the window comes from the other side.
    b, _ = ready("sliding_filter", picture="spot", kernel="own", numbers=list(range(1, 10)))
    assert (b.out[1:4, 1:4] == 9 * np.arange(9, 0, -1).reshape(3, 3)).all()


@VIEWS
def test_the_sum_is_the_number_in_the_result(view):
    for params in ({}, {"kernel": "blur", "moment": 7}, {"kernel": "sharpen", "picture": "line", "moment": 6}, {"picture": "corner", "kernel": "level_edges", "moment": 11}):
        seen = words("sliding_filter", view, **params)
        assert float(seen[-1].split("=")[1].replace("−", "-")) == facts("sliding_filter", **params)["here"]


def test_a_picture_that_is_no_square_is_said():
    assert "square" in warnings("sliding_filter", picture="own", own=list(range(12)))[0] and not warnings("sliding_filter", picture="own", own=list(range(16)))


# --- Halving ---

def test_halving_finds_everything():
    steps = sys.modules["board_boxes_searching"].steps
    for n in (3, 7, 8, 15, 31, 100):
        many = [len(steps(n, target)) for target in range(1, n + 1)]
        assert all(steps(n, target)[-1][2] == target for target in range(1, n + 1)) and max(many) == facts("halving_search", count=n)["most_needed"] == math.floor(math.log2(n)) + 1
    assert facts("halving_search", count=1000)["most_needed"] == 10 and facts("halving_search", count=1000000)["most_needed"] == 20
    for n, target in ((1000000, 1), (1000000, 742113), (1000000, 1000000), (4097, 4096)):
        course = steps(n, target)
        assert course[-1][2] == target and all(low <= target <= high for low, high, _ in course) and len(course) <= n.bit_length()
        assert all(2 * (b[1] - b[0] + 1) <= a[1] - a[0] + 1 for a, b in zip(course, course[1:]))


def test_what_is_left_after_some_questions():
    assert facts("halving_search", asked=2) == {"needed": 4, "most_needed": 4, "one_by_one": 13, "left_now": 3, "found": False}
    assert facts("halving_search", asked=0)["left_now"] == 15 and facts("halving_search")["found"] and facts("halving_search")["left_now"] == 1
    assert "last one is sought" in warnings("halving_search", count=10, target=50)[0]


@VIEWS
@pytest.mark.parametrize("params", [{}, {"count": 1000000, "target": 742113}, {"count": 31, "asked": 2}, {"count": 200, "target": 3}])
def test_every_row_shows_the_part_that_was_kept(view, params):
    cls = SHELF.builtin["halving_search"]
    with studio.seen_in(cls, view):
        b, p = ready("halving_search", **params)
        for r in range(len(b.rows) - 1):
            low, high, _ = b.rows[r]
            a, z = b._kept(r)
            assert (z - a) / b.field.w == pytest.approx((b.rows[r + 1][1] - b.rows[r + 1][0] + 1) / (high - low + 1))
        for s in np.linspace(0, b._end(), 60):
            assert kit.picture_problems(kit.layers([*b.base, *b._draw(p, s)])) == [], s
        assert f"still possible: {facts('halving_search', **params)['left_now']}" in said(b._draw(p, b._end()))


def test_a_million_is_written_like_its_neighbours():
    assert "1,000,000" in words("halving_search", count=1000000, target=1000000)
    with studio.speaking("pl"):
        assert "1\u202f000\u202f000" in words("halving_search", count=1000000, target=1000000)


# --- Close starts ---

def test_the_double_pendulum_keeps_its_energy():
    futures = sys.modules["board_boxes_futures"]
    s = futures._run("double_pendulum", 120, 1.0, 3, 16.0)
    a, u, b, v = np.moveaxis(s, 1, 0)
    energy = u ** 2 + v ** 2 / 2 + u * v * np.cos(a - b) - futures.G * (2 * np.cos(a) + np.cos(b))
    assert np.abs(energy - energy[0]).max() < 2e-3


def test_the_double_pendulum_obeys_lagrange():
    """The two equations solved as a pair of linear ones, not with the formula of the box."""
    futures = sys.modules["board_boxes_futures"]
    for a, u, b, v in np.random.default_rng(8).uniform(-3, 3, (30, 4)):
        c, s, g = math.cos(a - b), math.sin(a - b), futures.G
        want = np.linalg.solve([[2, c], [c, 1]], [-v * v * s - 2 * g * math.sin(a), u * u * s - g * math.sin(b)])
        got = futures._bend(np.array([[a], [u], [b], [v]]))[:, 0]
        assert got == pytest.approx([u, want[0], v, want[1]], abs=1e-9)


def test_the_plain_pendulum_swings_as_long_as_it_should():
    futures = sys.modules["board_boxes_futures"]
    s = futures._run("pendulum", 10, 0.01, 2, 16.0)[:, 0, 0]
    down = np.nonzero((s[:-1] > 0) & (s[1:] <= 0))[0]
    # The first terms of the exact period.
    a = math.radians(10)
    assert (down[1] - down[0]) * 2 * futures.TICK == pytest.approx(2 * math.pi * math.sqrt(2 / futures.G) * (1 + a * a / 16), abs=0.011)


def test_warm_air_against_smaller_steps():
    futures = sys.modules["board_boxes_futures"]
    s, fine = futures._run("weather", 0, 0.1, 2, 3.0)[-1, :, 0], np.array([futures.AIR[0] - 0.05, *futures.AIR[1:]])
    for _ in range(12000):
        x, y, z = fine
        k = lambda x, y, z: np.array([10 * (y - x), x * (28 - z) - y, x * y - 8 * z / 3])       # noqa: E731
        half = fine + 0.000125 * k(x, y, z)
        fine = fine + 0.00025 * k(*half)
    assert s == pytest.approx(fine, abs=1e-3)


def test_who_stays_together_and_who_parts():
    assert facts("close_starts")["ends"] == "apart" and facts("close_starts", kind="weather")["ends"] == "apart"
    assert facts("close_starts", start=100)["ends"] == "apart" and facts("close_starts", start=90)["ends"] == "together"  # the planner's line says from 100
    assert facts("close_starts", kind="pendulum")["ends"] == "together" and facts("close_starts", start=20)["ends"] == "together"
    assert facts("close_starts", seconds=2)["ends"] == "together" and facts("close_starts", seconds=2)["parts_after"] is None
    assert all(3 < facts("close_starts", copies=2, gap=g, seconds=16)["parts_after"] < 12 for g in (0.01, 0.1, 1))


@VIEWS
def test_the_curve_is_the_distance_that_is_drawn(view):
    with studio.seen_in(SHELF.builtin["close_starts"], view):
        b, p = ready("close_starts", copies=2)
        unit = np.hypot(*(b.spots[0, 0, 0] - b.hang))
        assert np.hypot(*(b.spots[-1, 0, -1] - b.spots[-1, 1, -1])) / unit == pytest.approx(facts("close_starts", copies=2)["apart"], rel=1e-4)
        assert np.hypot(*(b.spots[:, 0, 1] - b.spots[:, 0, 0]).T) / unit == pytest.approx(1)


# --- Rings ---

def test_still_and_strong_directions():
    assert facts("ripples_meet", apart=3) == {"strong_ways": 7, "first_still": 9.6, "still_ways": 3, "stripes": True}
    assert facts("ripples_meet", apart=1)["first_still"] == 30 and facts("ripples_meet", apart=1)["strong_ways"] == 3
    assert not facts("ripples_meet", apart=0.4)["stripes"] and not facts("ripples_meet", sources=1)["stripes"]
    # Counted from far away, along half a circle.
    cls = SHELF.builtin["ripples_meet"]
    for sources in (2, 3, 4, 5):
        for apart in (0.45, 0.7, 1.3, 2.65, 3.7):       # none with a still direction exactly along the row of sources
            p = kit.normalize(cls.manifest, {"sources": sources, "apart": apart})
            angle = np.linspace(0, math.pi / 2, 40001)[:-1]
            strong = cls._strength(p, 1e5 * np.cos(angle), 1e5 * np.sin(angle))
            low = np.nonzero((strong[1:-1] < strong[:-2]) & (strong[1:-1] <= strong[2:]) & (strong[1:-1] < 1e-3))[0] + 1
            f = facts("ripples_meet", sources=sources, apart=apart)
            assert len(low) == f["still_ways"], (sources, apart)
            if len(low):
                assert math.degrees(angle[low[0]]) == pytest.approx(f["first_still"], abs=0.06)
            peaks = (np.diff(np.sign(np.diff(strong))) < 0) & (strong[1:-1] > 0.999)
            assert 1 + 2 * int(peaks.sum()) == f["strong_ways"], (sources, apart)


def test_strength_is_the_mean_of_the_beating_water():
    futures = sys.modules["board_boxes_futures"]
    cls = SHELF.builtin["ripples_meet"]
    p = kit.normalize(cls.manifest, {"sources": 3, "apart": 1.4})
    x, y = np.array([2.0, 5.5, 9.0]), np.array([0.3, -2.0, 3.1])
    beat = np.array([futures.height(x, y, cls._sources(p), 40 + t) for t in np.arange(64) / 64])
    assert 2 * (beat ** 2).mean(0) == pytest.approx(cls._strength(p, x, y), abs=1e-9)
    assert not futures.height(np.array([5.0]), np.array([0.0]), cls._sources(p), 3).any()        # nothing has come so far yet


@VIEWS
def test_on_the_marked_lines_the_water_is_still(view):
    cls = SHELF.builtin["ripples_meet"]
    with studio.seen_in(cls, view):
        b, p = ready("ripples_meet", apart=3)
        points = b._lines(p, 1)[0].data["point"][:, :2]
        x, y = (points[:, 0] - b.left) / b.wave, (points[:, 1] - b.field.cy) / b.wave
        assert len(points) > 100 and cls._strength(p, x, y).max() < 0.01
        assert not b._lines(kit.normalize(cls.manifest, {"apart": 0.4}), 1)


def test_the_rings_are_no_heavier_than_a_slow_mac_can_draw():
    """It counts, instead of taking the time: 9,072 triangles in 97 pictures were 6.9 s on a build Mac, where 6 is the limit."""
    futures = sys.modules["board_boxes_futures"]
    calls = []

    class Counted(futures.Sheet):
        def paint(self, z):
            calls.append(len(self.mob.triangles))
            return super().paint(z)

    old, futures.Sheet = futures.Sheet, Counted
    try:
        with tempfile.TemporaryDirectory() as folder:
            cls = SHELF.builtin["ripples_meet"]
            studio.film(cls, cls.manifest["example"], os.path.join(folder, "film.mp4"))
    finally:
        futures.Sheet = old
    assert sum(calls) < 650_000, (len(calls), max(calls), sum(calls))
