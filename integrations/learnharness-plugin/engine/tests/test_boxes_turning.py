"""The boxes in the manner of the films in which something turns or fits closer and closer: every number computed a second time in another way,
the whole film looked at in both views, and what stands beside its other side."""

import cmath
import math
import re

import box as kit
import numpy as np
import pytest
import studio
from conftest import SHELF

IDS = ("circle_to_wave", "circle_drawing", "complex_turn", "signal_winding", "eigen_directions", "arrows_agree", "series_fit")
WAVE, DRAWING, TURN, WINDING, STAYS, AGREE, SERIES = (SHELF.builtin[i] for i in IDS)
VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])


def row(cls, **params):
    return studio.fact_rows(cls, [params], strict=True)[0]


def facts(cls, **params):
    return row(cls, **params)["facts"]


def ready(cls, view="wide", **params):
    p = kit.normalize(cls.manifest, params)
    with studio.seen_in(cls, view):
        box = studio._box(cls)
        parts = kit.layers(box.build(p))
    return box, p, parts


def part(parts, name):
    return next(m for one in parts for m in one.get_family() if getattr(m, "part", "") == name)


# --- All of them -----------------------------------------------------------------------------------------

LONG = "Konstantynopolitańczykowianeczka i nadzwyczajnie długie słowa " * 3
CASES = {
    "circle_to_wave": [{}, {"shape": "square", "circles": 12, "turns": 3}, {"shape": "saw", "circles": 7}, {"shape": "triangle", "circles": 3, "height": 100}],
    "circle_drawing": [{}, {"shape": "note", "arrows": 60}, {"shape": "own", "xs": [0, 9, 9], "ys": [0, 0, 1], "arrows": 5}, {"shape": "own", "xs": [1, 1, 1], "ys": [2, 2, 2]}],
    "complex_turn": [{}, {"turn": 180}, {"turn": -45, "stretch": 0.8, "steps": 24}, {"turn": 0, "stretch": 1.5, "steps": 24}, {"turn": 0, "stretch": 1, "steps": 1}],
    "signal_winding": [{}, {"first": 1, "second": 8, "second_height": 1, "winding": 9}],
    "eigen_directions": [{}, {"a": 0, "b": -1, "c": 1, "d": 0}, {"a": 0, "b": 0, "c": 0, "d": 0}, {"a": 1, "b": 1, "c": 0, "d": 1, "repeats": 8}, {"a": 2, "b": 0, "c": 0, "d": 2}, {"a": 0, "b": 1, "c": 1, "d": 0}],
    "arrows_agree": [{}, {"angle": 180, "first": 0.5, "second": 5}, {"angle": 0, "first": 5, "second": 0.5}, {"angle": 90}],
    "series_fit": [{}, {"function": "exp", "degree": 15, "look_at": 8}, {"function": "1/(1-x)", "around": 1, "look_at": 1}, {"function": "log(1+x)", "around": -3, "look_at": -8, "degree": 15}, {"function": "sqrt(1+x)", "around": 3}],
}


@VIEWS
@pytest.mark.parametrize("box_id", IDS)
def test_no_word_runs_over_another_at_any_moment(box_id, view):
    cls = SHELF.builtin[box_id]
    words = {name: LONG[:s["max"]] for name, s in cls.manifest["params"].items() if s["type"] == "text"}
    for params in CASES[box_id]:
        for more in ({}, words):
            assert studio.watch(cls, {**params, **more}, view) == [], (params, bool(more))


@VIEWS
@pytest.mark.parametrize("box_id", IDS)
def test_nothing_is_cut_and_all_can_be_read(box_id, view):
    cls = SHELF.builtin[box_id]
    ordinary = {name: "w prawo i jeszcze trochę dalej tam"[:s["max"]].strip() for name, s in cls.manifest["params"].items() if s["type"] == "text"}
    for params in (cls.manifest["example"], ordinary, {**ordinary, **studio.extremes(cls.manifest)[1]}, {**ordinary, **studio.extremes(cls.manifest)[2]}):
        _, _, parts = ready(cls, view, **params)
        with studio.seen_in(cls, view):
            assert kit.picture_problems(parts, strict=True, whole=True) == [], params


@VIEWS
@pytest.mark.parametrize("box_id, one, other", [
    ("circle_to_wave", {"shape": "square", "circles": 1}, {"circles": 9}), ("circle_drawing", {"arrows": 3}, {"arrows": 50}), ("complex_turn", {"steps": 6, "turn": 40}, {"stretch": 1.2}),
    ("signal_winding", {}, {"winding": 4}), ("eigen_directions", {"repeats": 3}, {"b": 2}), ("arrows_agree", {"angle": 20}, {"angle": 150}), ("series_fit", {"degree": 3}, {"degree": 11})])
def test_two_sides_stand_on_one_scale(box_id, one, other, view):
    cls = SHELF.builtin[box_id]
    image, _ = studio.picture(cls, one, 700, view=view, compare={"params": other, "name": "to", "other": "tamto"})
    assert image.size[0] == 700
    p, q = (kit.normalize(cls.manifest, {**one, **more}) for more in ({}, other))
    scales = []
    with studio.seen_in(cls, "compact"):
        for a, b in ((p, q), (q, p)):
            box = studio._box(cls, kit.Versus(a, "to", "tamto", True))
            box.versus.p = b
            box.build(a)
            scales.append((box.plot.x, box.plot.y) if hasattr(box, "plot") else box.u if hasattr(box, "u") else tuple(box.longest[-1:]))
    if box_id != "circle_drawing":      # there each half has the scale of its own circles, and the outline is the measure
        assert np.allclose(scales[0], scales[1])


# --- Circles and waves -----------------------------------------------------------------------------------

@pytest.mark.parametrize("shape", ["square", "saw", "triangle"])
def test_the_circles_are_those_of_the_wave_they_make(shape):
    """The sizes from the closed formula against the integral of the ideal wave with each sine."""
    p = kit.normalize(WAVE.manifest, {"shape": shape, "circles": 6})
    t = (np.arange(200000) + 0.5) / 200000
    n, a = WAVE.parts_of(p)
    assert a == pytest.approx([2 * np.mean(WAVE.ideal(shape, t) * np.sin(2 * np.pi * k * t)) for k in n], abs=1e-4)
    skipped = [k for k in range(1, max(n)) if k not in n]
    assert all(abs(np.mean(WAVE.ideal(shape, t) * np.sin(2 * np.pi * k * t))) < 1e-4 for k in skipped)


def test_the_jump_is_always_overshot():
    many = [facts(WAVE, shape="square", circles=k)["overshoot"] for k in (1, 4, 12)]
    assert many[0] == pytest.approx(13.7, abs=0.1) and many[2] == pytest.approx(8.95, abs=0.1)       # Gibbs: it does not go away
    assert facts(WAVE, shape="triangle", circles=12)["overshoot"] is None
    miss = [facts(WAVE, shape="triangle", circles=k)["miss"] for k in range(1, 13)]
    assert miss == sorted(miss, reverse=True) and miss[-1] < 2
    assert facts(WAVE)["miss"] == 0 and facts(WAVE, height=7)["highest"] == 7
    assert "one circle only" in row(WAVE, circles=3)["warnings"][0]


@VIEWS
def test_pen_and_point_are_level(view):
    for turns in (0.75, 1.25, 2.5):
        box, p, parts = ready(WAVE, view, shape="square", circles=5, turns=turns)
        pen, point = part(parts, "pen").get_center(), part(parts, "point").get_center()
        assert pen[1] == pytest.approx(point[1], abs=1e-3) == pytest.approx(box.o[1] + box.u * sum(4 / math.pi / n * math.sin(2 * math.pi * n * turns) for n in (1, 3, 5, 7, 9)), abs=1e-3)


# --- Arrows that draw ------------------------------------------------------------------------------------

@pytest.mark.parametrize("shape", ["heart", "star", "square", "note"])
def test_the_arrows_are_the_transform_of_the_outline(shape):
    box = DRAWING()
    p = kit.normalize(DRAWING.manifest, {"shape": shape, "arrows": 9})
    box._work(p)
    share = np.arange(len(box.z)) / len(box.z)
    for size, speed in zip(box.sizes, box.speeds):       # summed by hand
        assert size == pytest.approx(sum(z * cmath.exp(-2j * math.pi * speed * s) for z, s in zip(box.z, share)) / len(box.z), abs=1e-9)
    assert (np.diff(np.abs(box.sizes)) < 1e-9).all() and 0 not in box.speeds
    miss = [facts(DRAWING, shape=shape, arrows=n)["miss"] for n in (1, 5, 20, 60)]
    assert miss == sorted(miss, reverse=True) and miss[-1] < 1.5 and abs(box.drawn[0] - box.drawn[-1]) < 1e-9


def test_one_arrow_draws_a_circle_and_what_was_given_wrongly_is_said():
    # A round outline needs one arrow only.
    a = np.arange(40) * 2 * math.pi / 40
    f = facts(DRAWING, shape="own", xs=list(5 * np.cos(a)), ys=list(5 * np.sin(a)), arrows=1)
    assert f["miss"] < 1 and f["first_turns"] == 1 and f["first_size"] == pytest.approx(50, abs=0.5)
    assert facts(DRAWING, shape="own", xs=list(5 * np.cos(a)), ys=list(-5 * np.sin(a)), arrows=1)["first_turns"] == -1
    assert "only the first 3" in row(DRAWING, shape="own", xs=[1, 2, 3, 4], ys=[0, 5, 0])["warnings"][0]
    assert "nothing to draw" in row(DRAWING, shape="own", xs=[1, 1, 1], ys=[2, 2, 2])["warnings"][0]


# --- Multiplying -----------------------------------------------------------------------------------------

def test_i_times_i_is_minus_one():
    f = facts(TURN)
    assert (f["across"], f["up"], f["length"], f["angle"], f["course"]) == (-1, 0, 1, 180, "circles")
    assert facts(TURN, turn=180, steps=2)["across"] == 1


@pytest.mark.parametrize("stretch, turn, steps, start", [(1.1, 30, 10, 1), (0.7, -125, 7, 2.5), (1.5, 180, 24, 3), (0.5, 17, 24, 0.5)])
def test_the_steps_are_real_multiplications(stretch, turn, steps, start):
    z = complex(start)
    for _ in range(steps):
        z *= complex(stretch * math.cos(math.radians(turn)), stretch * math.sin(math.radians(turn)))
    f = facts(TURN, stretch=stretch, turn=turn, steps=steps, start_length=start)
    assert complex(f["across"], f["up"]) == pytest.approx(z, rel=1e-5, abs=1e-4) and f["length"] == pytest.approx(abs(z), rel=1e-5, abs=1e-4)
    assert f["course"] == ("winds out" if stretch > 1 else "winds in") and f["turned"] == pytest.approx(abs(turn) * steps / 360, abs=0.01)


def test_what_is_too_small_to_see_is_said():
    assert "times the shortest" in row(TURN, stretch=1.5, steps=24)["warnings"][0] and row(TURN, stretch=1.1, steps=12)["warnings"] == []
    assert facts(TURN, turn=0)["course"] == "stands still" and facts(TURN, turn=0, stretch=1.2)["course"] == "only grows"


# --- Winding ---------------------------------------------------------------------------------------------

def closed(speed, first, second, height):
    """The middle of the coil from the integral done by hand: the mean of e^(2 pi i u t) over 4 seconds."""
    mean = lambda u: 1 if abs(u) < 1e-12 else (cmath.exp(8j * math.pi * u) - 1) / (8j * math.pi * u)        # noqa: E731
    wave = lambda k: (mean(k - speed) + mean(-k - speed)) / 2        # noqa: E731
    return (mean(-speed) + (wave(first) + height * wave(second)) / (1 + height)) / 2


@pytest.mark.parametrize("params", [(3, 5, 0.7), (1, 8, 1), (4, 4, 0.5), (2, 6, 0)])
def test_the_middle_of_the_coil(params):
    p = kit.normalize(WINDING.manifest, dict(zip(("first", "second", "second_height"), params)))
    for speed in (0.75, 1.3, 2, 3, 4.6, 5, 8.95):
        assert complex(WINDING().middle(p, speed)) == pytest.approx(closed(speed, *params), abs=1e-4)


def test_peaks_stand_where_the_rhythms_are():
    f = facts(WINDING)
    assert f["found"] == "3, 5" and f["on_rhythm"] and f["distance"] == pytest.approx(0.25 / 1.7, abs=1e-3)
    for speed in (2, 4, 6):
        g = facts(WINDING, winding=speed)
        assert g["distance"] == 0 and not g["on_rhythm"]
    assert facts(WINDING, second=3)["found"] == "3" and facts(WINDING, second_height=0)["found"] == "3"
    assert "lost among" in row(WINDING, second_height=0.1)["warnings"][0]
    # Nothing beside the rhythms is as high as the lower of two peaks that are named.
    box, p, _ = ready(WINDING)
    aside = [v for s, v in zip(box.speeds, box.found) if min(abs(s - 3), abs(s - 5)) > 0.25]
    assert max(aside) < 0.55 * abs(box.middle(p, 5))


def test_a_peak_is_not_named_before_it_is_found():
    box, p, _ = ready(WINDING)
    said = lambda s: [m.text for one in box._draw(p, s) for m in one.get_family() if isinstance(m, kit.Label)]        # noqa: E731
    assert said(2.9) == [] and said(4) == ["3"] and said(6) == ["3", "5"]


# --- Lines that stay -------------------------------------------------------------------------------------

def test_the_lines_that_stay_are_eigenvectors():
    rng = np.random.default_rng(3)
    seen = set()
    for _ in range(300):
        a, b, c, d = (round(float(v) * 20) / 20 for v in rng.uniform(-2, 2, 4))
        f = facts(STAYS, a=a, b=b, c=c, d=d)
        m = np.array([[a, b], [c, d]])
        values, _ = np.linalg.eig(m)
        seen.add(f["lines_that_stay"])
        if abs(values[0].imag) > 1e-6:
            assert f["lines_that_stay"] == 0 and f["strongest_factor"] is None
        elif abs(values[0] - values[1]) > 1e-3:
            assert f["lines_that_stay"] == 2 and sorted([f["strongest_factor"], f["other_factor"]]) == pytest.approx(sorted(values.real), abs=1e-3)
            if f["strongest_angle"] is not None:
                v = np.array([math.cos(math.radians(f["strongest_angle"])), math.sin(math.radians(f["strongest_angle"]))])
                assert m @ v == pytest.approx(f["strongest_factor"] * v, abs=6e-3)
    assert seen >= {0, 2}


@pytest.mark.parametrize("abcd, lines, factors", [((1.5, 1, 0.5, 1), 2, (2, 0.5)), ((0, -1, 1, 0), 0, (None, None)), ((1, 1, 0, 1), 1, (1, None)), ((2, 0, 0, 2), "all", (2, None)), ((1, 1, 1, 1), 2, (2, 0)),
                                                  ((0, 1, 1, 0), 2, (1, -1)), ((-1, 0, 0, 0.5), 2, (-1, 0.5)), ((0, 0, 0, 0), "all", (0, None)), ((1, 0, 0.3, 1), 1, (1, None))])
def test_the_special_changes(abcd, lines, factors):
    f = facts(STAYS, **dict(zip("abcd", abcd)))
    assert f["lines_that_stay"] == lines and (f["strongest_factor"], f["other_factor"]) == factors


def test_repeating_gathers_the_arrows_only_where_one_line_is_stronger():
    box, p, _ = ready(STAYS, repeats=8)
    end = box._moved(p, box.around, 8)
    assert end == pytest.approx(np.linalg.matrix_power(np.array([[1.5, 1], [0.5, 1]]), 8) @ box.around)
    away = np.degrees(np.arctan2(end[1], end[0])) % 180
    assert np.abs(away - math.degrees(math.atan2(1, 2))).max() < 0.1
    assert facts(STAYS, a=0, b=1, c=1, d=0, repeats=7)["strongest_angle"] is None       # x1 and x(-1): neither wins
    # On the way the ones that stay never leave their line.
    for s in np.linspace(0, 3, 13):
        moved = box._moved(p, box.own, s)
        assert np.abs(moved[0] * box.own[1] - moved[1] * box.own[0]).max() < 1e-9


# --- Two arrows ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("a, b, angle", [(4, 3, 40), (0.5, 5, 0), (5, 5, 180), (2.5, 1.2, 117), (3, 3, 90)])
def test_the_product_is_the_one_from_coordinates(a, b, angle):
    turn = 0.7
    u, v = (np.array([r * math.cos(t), r * math.sin(t)]) for r, t in ((a, turn), (b, turn + math.radians(angle))))
    f = facts(AGREE, first=a, second=b, angle=angle)
    assert f["product"] == pytest.approx(float(u @ v), abs=1e-3) and f["shadow"] == pytest.approx(float(u @ v) / a, abs=1e-3) and -1 <= f["cosine"] <= 1
    assert f["way"] == ("across" if angle == 90 else "the same way" if angle < 90 else "against each other") and (angle != 90 or f["product"] == 0)


@VIEWS
@pytest.mark.parametrize("angle", [10, 60, 140])
def test_the_shadow_lies_under_the_tip(angle, view):
    box, p, parts = ready(AGREE, view, angle=angle)
    shadow = part(parts, "shadow").get_all_points()[:, 0]
    foot = box.o[0] + box.u * 3 * math.cos(math.radians(angle))
    assert (shadow.max() if angle < 90 else shadow.min()) == pytest.approx(foot, abs=1e-6)
    texts = [m.text for one in parts for m in one.get_family() if isinstance(m, kit.Label)]
    at = next(i for i, t in enumerate(texts) if t == "×")
    one, two, end = (float(t.replace("−", "-")) for t in (texts[at - 1], texts[at + 1], texts[at + 3]))
    assert end == pytest.approx(one * two, rel=0.01) == pytest.approx(facts(AGREE, angle=angle)["product"], rel=0.01)


# --- Powers ----------------------------------------------------------------------------------------------

EXACT = {"sin": cmath.sin, "cos": cmath.cos, "exp": cmath.exp, "log(1+x)": lambda z: cmath.log(1 + z), "1/(1-x)": lambda z: 1 / (1 - z), "sqrt(1+x)": lambda z: cmath.sqrt(1 + z)}


@pytest.mark.parametrize("kind", EXACT)
@pytest.mark.parametrize("around", [-0.6, 0, 0.5, 2.3])
def test_the_powers_are_the_ones_of_the_curve(kind, around):
    """The closed formulas against the mean of the function round a small circle (Cauchy)."""
    box = SERIES()
    box._work(kit.normalize(SERIES.manifest, {"function": kind, "around": around, "degree": 10}))
    r = 0.5 * (1 if box.reach is None else box.reach)
    turns = [cmath.exp(2j * math.pi * k / 256) for k in range(256)]
    values = [EXACT[kind](around + r * z) for z in turns]
    for n, one in enumerate(box.k):
        assert one == pytest.approx(sum(v * z ** -n for v, z in zip(values, turns)).real / 256 / r ** n, rel=1e-6, abs=1e-8)


def test_how_far_it_holds():
    for degree, far in ((1, 0.86), (3, 1.67), (5, 2.46), (7, 3.24), (9, 4.02)):
        f = facts(SERIES, function="sin", degree=degree)
        assert f["holds_to"] == pytest.approx(far, abs=0.011) == pytest.approx(-f["holds_from"], abs=0.011) and f["reach"] == "everywhere"
    # Beyond the reach more powers make it worse.
    worse = [facts(SERIES, function="log(1+x)", degree=n, look_at=2)["miss_there"] for n in (3, 7, 15)]
    assert worse == sorted(worse) and facts(SERIES, function="log(1+x)")["reach"] == 1 and facts(SERIES, function="1/(1-x)", around=-1)["reach"] == 2
    better = [facts(SERIES, function="log(1+x)", degree=n, look_at=0.5)["miss_there"] for n in (3, 7, 15)]
    assert better == sorted(better, reverse=True)


def test_a_place_that_is_not_allowed_is_said():
    assert "1/(1-x) cannot be built at 1" in row(SERIES, function="1/(1-x)", around=1)["warnings"][0]
    said = row(SERIES, function="log(1+x)", around=0, look_at=-2)
    assert said["facts"]["curve_there"] is None and "no value at look_at -2" in said["warnings"][0]


@VIEWS
@pytest.mark.parametrize("params", [{}, {"degree": 15}, {"function": "exp", "degree": 15}, {"function": "sqrt(1+x)", "degree": 9}, {"function": "sin", "around": 1.5, "degree": 3}])
def test_the_written_polynomial_is_the_drawn_one(params, view):
    """Read back what is written (without the dots) and compare it with the numbers."""
    box, p, _ = ready(SERIES, view, **params)
    with studio.seen_in(SERIES, view):
        text = box.written(p, p.degree).removeprefix("y = ")
    x = 1.3
    for piece in re.split(r" (?=[+-] (?!\d+\.?\d*\)))", text):
        if "cdots" in piece:
            continue
        power = re.search(r"\^\{(\d+)\}(?!.*\^\{)", re.sub(r"10\^\{-?\d+\}", "", piece))
        n = int(power[1]) if power else 1 if "x" in piece else 0
        plain = re.sub(r"\\frac\{(.*)\}\{(.*?)\}", r"(\1)/(\2)", piece).replace("\\cdot", "*").replace("^{", "**(").replace("}", ")").replace(" ", "")
        plain = re.sub(r"(\d+)!", lambda m: str(math.factorial(int(m[1]))), plain)
        plain = re.sub(r"(?<=[\d)])(?=[x(])(?<!\*\*)", "*", plain.replace("**(", "§")).replace("§", "**(")
        assert eval(plain, {"x": x}) == pytest.approx(box.k[n] * (x - box.c) ** n, rel=0.06), piece        # noqa: S307
