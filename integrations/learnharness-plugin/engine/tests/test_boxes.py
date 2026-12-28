"""Every built-in box: the words do not collide, the picture draws, the film ends where it should, the science holds."""

import os
import random
import re
import subprocess

import numpy as np
import pytest
from conftest import SHELF, clipping_faults, lost_pixels
from PIL import Image

import box as kit
import headless
import studio

IDS = sorted(SHELF.builtin)
EXPRESSIONS = ("expression", "first", "second", "u", "v")


def stretched(manifest):
    out = {}
    for name, s in manifest["params"].items():
        if s["type"] == "text" and name not in EXPRESSIONS:
            out[name] = ("Zażółć gęślą jaźń nadzwyczajnie długie " * 12)[:s["max"]]
        if s["type"] == "list":
            out[name] = ([f"{i + 1} Konstantynopol i okolice bardzo daleko" for i in range(s["maxItems"])] if s["item"] == "text"
                         else [round(1 + 7.3 * i % 11, 1) for i in range(s["maxItems"])])
    return out


def anything(manifest, seed):
    """A legal set of parameters picked at random."""
    rng, out = random.Random(seed), {}
    words = ["a", "sleep", "very long name of a thing", "Zażółć", "Konstantynopolitańczykowianeczka", "one two three four five six seven", "ok"]
    for name, s in manifest["params"].items():
        kind = s["type"]
        if kind in ("number", "int"):
            out[name] = rng.choice([s["min"], s["max"], rng.uniform(s["min"], s["max"])])
        elif kind == "choice":
            out[name] = rng.choice(s["options"])
        elif kind == "bool":
            out[name] = rng.random() < 0.5
        elif kind == "text" and name not in EXPRESSIONS:
            out[name] = rng.choice([*words, "", "x" * s["max"]])
        elif kind == "list":
            n = rng.randint(s["minItems"], s["maxItems"])
            out[name] = [rng.choice(words) for _ in range(n)] if s["item"] == "text" else [rng.choice([0, -3, 0.5, 7, 1200, 1e7]) for _ in range(n)]
    return out


def test_enough_boxes():
    assert len(IDS) >= 22
    assert {"memory_palace", "analogy_bridge", "feedback_loop", "function_plot"} <= set(IDS)


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id", IDS)
def test_layout_holds_everywhere(box_id, view):
    cls = SHELF.builtin[box_id]
    m = cls.manifest
    cases = [{}, *studio.extremes(m), stretched(m), {**stretched(m), **studio.extremes(m)[-1]}, *(anything(m, s) for s in range(12))]
    for params in cases:
        p = kit.normalize(m, params)
        with studio.seen_in(cls, view):
            try:
                parts = kit.layers(cls().build(p))
            except ValueError:
                assert box_id == "scale_ladder" and all(v <= 0 for v in p["values"])  # nothing above zero to place
                continue
            assert kit.picture_problems(parts) == [], params


@pytest.mark.parametrize("box_id", IDS)
def test_picture_draws(box_id):
    image, params = studio.picture(SHELF.builtin[box_id], {"nonsense": 1}, width=426)
    assert image.size == (426, 240)
    assert max(high for _, high in image.getextrema()) > 150
    assert "nonsense" not in params


@pytest.mark.parametrize("box_id", IDS)
def test_every_word_is_a_parameter(box_id):
    """Only digits, signs and the learner's own words: nothing in the picture is written in our language."""
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, {
        n: "§" if s["type"] == "text" else ["§"] * s["maxItems"] for n, s in cls.manifest["params"].items()
        if (s["type"] == "text" and n not in EXPRESSIONS) or (s["type"] == "list" and s["item"] == "text")})
    words = [m.text for part in kit.layers(cls().build(p)) for m in part.get_family() if isinstance(m, kit.Label)]
    allowed = set("§0123456789.,−-+%:=/×⁰¹²³⁴⁵⁶⁷⁸⁹⁻· ()?#…↑→abcks∞Mmh°i≈")       # m, s, h, ° and the i of a complex number are the same everywhere
    for word in words:
        if box_id in ("function_plot", "series_fit") and word.startswith("y = "):
            continue
        if box_id == "color_mixing":        # what the mixture looks like is worked out, and said in the language of the picture
            word = "" if word in {"white", "yellow", "almost black", "dark brown", "dark", "brown"} else word
        if box_id == "linked_records":       # a mark computed from the entry
            word = re.sub(r"\b[A-Z0-9]{3}\b", "", word)
        assert set(word) <= allowed, word


@pytest.mark.slow
@pytest.mark.parametrize("box_id", IDS)
def test_film(box_id, tmp_path):
    """Plays in a browser, lasts 3 to 7.5 seconds, and its end is the still picture."""
    cls = SHELF.builtin[box_id]
    out = str(tmp_path / "a.mp4")
    (seconds, p), ms = studio.clock(studio.film, cls, cls.manifest["example"], out)
    assert 3 <= seconds <= 7.5
    head = open(out, "rb").read(4096)
    assert head.index(b"moov") < 200  # faststart: the index comes first
    info = subprocess.run([headless.ffmpeg_path(), "-i", out], capture_output=True, text=True).stderr
    assert "h264" in info and "yuv420p" in info and "854x480" in info
    last = str(tmp_path / "last.png")
    # A frame of the hold and the last one before it: the animation itself must arrive, not jump, there.
    held = round(studio.HOLD * 24)
    for back in (0.1, (held + 1) / 24 + 0.005):
        subprocess.run([headless.ffmpeg_path(), "-y", "-loglevel", "error", "-ss", f"{seconds - back:.3f}", "-i", out, "-frames:v", "1", last], check=True)
        still, _ = studio.picture(cls, p)
        gap = np.abs(np.asarray(Image.open(last).convert("RGB"), dtype=float) - np.asarray(still, dtype=float))
        assert gap.mean() < 4, f"{back} s before the end the film differs from the picture"
    assert not [f for f in os.listdir(tmp_path) if "part" in f]


# --- Is it true? ---------------------------------------------------------------------------------

def ready(box_id, **params):
    cls = SHELF.builtin[box_id]
    instance, p = cls(), kit.normalize(cls.manifest, params)
    instance._setup(p)
    return instance, p


@pytest.mark.parametrize("zeta", [0, 0.1, 0.7, 1, 1.5, 2])
def test_oscillator_obeys_its_equation(zeta):
    import sys
    oscillation = sys.modules["board_boxes_motion"].oscillation
    t = np.linspace(0, 5, 50001)
    x, h, w = oscillation(t, zeta, 0.5, 1.0), t[1], 2 * np.pi * 0.5
    v, a = np.gradient(x, h), np.gradient(np.gradient(x, h), h)
    assert np.abs(a + 2 * zeta * w * v + w * w * x)[3:-3].max() < 1e-2
    assert x[0] == pytest.approx(1) and v[0] == pytest.approx(0, abs=1e-2)


def test_pendulum_period_and_energy():
    b, p = ready("pendulum", angle=120, length=1.0, damping=0)
    swing = b.states[:, 0]
    down = [i for i in range(1, len(swing)) if swing[i - 1] > 0 >= swing[i]]
    assert (down[1] - down[0]) * b.seconds / 1400 == pytest.approx(b.period, abs=0.011)
    energy = b.states[:, 1] ** 2 / 2 - b.w2 * np.cos(swing)
    assert np.ptp(energy) < 1e-6
    small, _ = ready("pendulum", angle=5, length=1.0)
    assert small.period == pytest.approx(2 * np.pi * np.sqrt(1 / 9.81), rel=1e-3)


def test_orbit_sweeps_equal_areas():
    b, _ = ready("orbit", eccentricity=0.7)

    def swept(a, z):
        pts = np.array([b.place(s) for s in np.linspace(a, z, 400)]) - np.array(b.focus)
        return abs(np.sum(pts[:-1, 0] * pts[1:, 1] - pts[1:, 0] * pts[:-1, 1])) / 2

    assert swept(-0.05, 0.05) == pytest.approx(swept(0.45, 0.55), rel=1e-3) == pytest.approx(np.pi * b.a * b.b / 10, rel=1e-3)


def test_matrix_lands_where_it_says():
    import sys
    on_the_way = sys.modules["board_boxes_motion"]._on_the_way
    m = np.array([[1.0, -0.5], [0.5, 1.5]])
    assert np.allclose(on_the_way(m, 0), np.eye(2)) and np.allclose(on_the_way(m, 1), m) and np.allclose(on_the_way(m, 0.99999), m, atol=1e-3)
    turn = np.array([[0.0, -1.0], [1.0, 0.0]])
    assert np.linalg.det(on_the_way(turn, 0.5)) == pytest.approx(1)


def test_area_and_strips():
    b, p = ready("area_under_curve", expression="x^2", start=0, end=3)
    assert b.exact == pytest.approx(9, rel=1e-5)


def test_bell_share():
    import sys
    below = sys.modules["board_boxes_chance"].share_below
    assert below(130, 100, 15) == pytest.approx(0.97725, abs=1e-4)


def test_averages_follow_the_theory():
    for source in ("even", "skewed", "two_peaks", "dice"):
        b, _ = ready("sampling_bell", source=source, sample_size=10, samples=2000)
        assert b.values.mean() == pytest.approx(b.mean, abs=4 * b.sd / 2000 ** 0.5)
        assert b.values.std() == pytest.approx(b.sd, rel=0.08)


def test_feedback_behaviour():
    calm, _ = ready("feedback_loop", gain=0.3, delay=0)
    assert calm.x[-1] == pytest.approx(5, abs=0.05) and (np.diff(calm.x) <= 1e-9).all()
    ringing, _ = ready("feedback_loop", gain=1, delay=1.2)  # above 1/e, below pi/2: overshoots and settles
    assert ringing.x.min() < 4.5 and abs(ringing.x[-1] - 5) < 0.3
    wild, _ = ready("feedback_loop", gain=1, delay=2)       # above pi/2: never settles
    assert np.ptp(wild.x[-900:]) > 2
    grows, _ = ready("feedback_loop", kind="reinforcing", gain=1, delay=0)
    assert grows.x[-1] == pytest.approx(0.6 * np.exp(5), rel=0.02)


def test_bottleneck_sets_the_pace():
    b, p = ready("bottleneck", speeds=[5, 2, 4], arriving=4)
    assert b.tight == 1 and b.flow[-1] == 2
    arriving, leaving = np.diff(b.reach[0]).mean(), np.diff(b.leave[-1])[2:].mean()
    assert leaving / arriving == pytest.approx(4 / 2, rel=0.02)
    assert ready("bottleneck", speeds=[5, 6, 7], arriving=4)[0].tight == -1


def test_tank_keeps_the_promise_of_its_labels():
    """"Share per step" is a share per step: after each one exactly that much of the level is gone, and the inflow is in."""
    b, p = ready("stock_and_flow", inflow=8, drain=10, start=0, steps=60)
    assert b.settle == pytest.approx(80) and b._level(p, 1e3) == pytest.approx(80)
    level = 0.0
    for step in range(1, 20):
        level = level * 0.9 + 8
        assert b._level(p, step) == pytest.approx(level)
    # A half-life of five steps, as a planner computes it: 200, 100, 50.
    b, p = ready("stock_and_flow", inflow=0, drain=100 * (1 - 0.5 ** (1 / 5)), start=200)
    assert [round(float(b._level(p, t)), 2) for t in (5, 10)] == [100, 50]
    assert b.facts(p)["half_way_after"] == 5


def test_balance_point_is_on_both_lines():
    b, p = ready("balance_point", falling_shift=2, rising_shift=-1)
    x, y = b._meet(b._lines(p))
    assert y == pytest.approx(5 - p.falling_slope * (x - 5) + 2) == pytest.approx(5 + p.rising_slope * (x - 5) - 1)


@pytest.mark.parametrize("push, fell", [(0.3, False), (0.54, False), (0.56, True), (1, True)])
def test_tipping_point_tips_at_the_threshold(push, fell):
    b, p = ready("tipping_point", push=push)
    x, f = b.track[-1], push * b.FULL
    assert (x > 0) == fell and x ** 3 - x - f == pytest.approx(0, abs=1e-6)


def test_doubling_time():
    b, p = ready("compound_growth", rate=7.2, periods=40, start=100)
    assert np.interp(b.double, b.x, b.grow) == pytest.approx(200, rel=1e-3)


def test_network_extremes():
    assert (ready("network_spread", chance=0)[0].wave >= 0).sum() == 1
    assert (ready("network_spread", chance=1, links=8)[0].wave >= 0).all()


@pytest.mark.parametrize("method", ["bubble", "insertion", "selection"])
def test_sorting_sorts(method):
    values = [5, 2, 8, 1, 9, 3, 7, 2]
    b, p = ready("sorting", values=values, method=method)
    assert [b.numbers[i] for i in b.steps[-1][1]] == sorted(values)
    for before, after in zip(b.steps, b.steps[1:]):
        assert before[1] == after[0]
    if method == "selection":
        assert len(b.steps) == 8 * 7 // 2


def test_diffusion_keeps_its_particles():
    b, p = ready("diffusion", opening=0)
    assert (b.left == 1).all()
    even, _ = ready("diffusion", opening=1, heat=2, particles=300)
    assert even.left[0] == 1 and 0.35 < even.left[-1] < 0.65


def test_flow_field_turns():
    b, p = ready("flow_field", kind="rotation", strength=1)
    q = np.stack([(b.path[..., 0] - b.plot.px(0)) * 2 * b.X / b.plot.area.w, (b.path[..., 1] - b.plot.py(0)) * 2 * b.Y / b.plot.area.h], -1)
    radius = np.hypot(q[..., 0], q[..., 1])
    assert np.abs(radius[-1] - radius[0]).max() < 1e-4  # a pure rotation keeps every distance


def test_queue_and_stack_order():
    assert ready("stack_or_queue", kind="stack")[0].leaves == [3, 2, 1, 0]
    assert ready("stack_or_queue", kind="queue")[0].leaves == [0, 1, 2, 3]


def test_timeline_distances():
    b, _ = ready("timeline", dates=["1900", "1950", "2000"], events=["a", "b", "c"])
    assert b.spots[1] - b.spots[0] == pytest.approx(b.spots[2] - b.spots[1])
    b, _ = ready("timeline", dates=["500 BC", "0", "1000"], events=["a", "b", "c"])
    assert (b.spots[2] - b.spots[1]) == pytest.approx(2 * (b.spots[1] - b.spots[0]))


@pytest.mark.parametrize("dates, gaps", [
    (["6 kwietnia", "12 kwietnia", "22 kwietnia", "29 maja"], [6, 10, 37]),
    (["22 April 1453", "29 May"], [37]),
    (["1 września 1939", "17 września", "6 października"], [16, 19]),
    (["22.04.1453", "29.05.1453"], [37]),
    (["Jan 3", "March 1st"], [57]),
    (["maj", "czerwiec", "sierpień"], [31, 61]),
    (["ok. 1900 r.", "1950", "2000 roku"], [50, 50]),
    (["1 dzień", "3 dni", "10 dni"], [2, 7]),
    (["May 1915", "1918"], [2.67]),
    (["44 BC", "14 AD"], [58]),
])
def test_dates_are_read_whole(dates, gaps):
    import sys
    values = sys.modules["board_boxes_structure"].date_numbers(dates)
    assert [round(b - a, 2) for a, b in zip(values, values[1:])] == gaps


@pytest.mark.parametrize("dates", [["22.04", "29.05"], ["zima 1944", "1945"], ["3 dni", "2 tygodnie"], ["20 grudnia", "3 stycznia"], ["kwiecień", "29 maja"], ["29 maja", "50"], ["rano", "8"]])
def test_a_date_that_is_not_understood_has_no_scale(dates):
    b, p = ready("timeline", dates=dates, events=["a", "b"])
    assert b.facts(p)["to_scale"] is False


def test_a_lost_label_is_seen_and_an_edge_between_two_pixels_is_no_loss(shelf):
    cls = shelf.builtin["color_mixing"]
    whole = np.asarray(studio.picture(cls, cls.manifest["example"], 720, view="compact")[0]).astype(int)
    rows, columns = np.nonzero((np.abs(whole - whole[2, 2]).max(2) > 90))
    x0 = columns[rows > 470].min()          # the left edge of the white field at the bottom
    edge, field, words = whole.copy(), whole.copy(), whole.copy()
    edge[465:570, x0] = 119
    field[465:570, x0:x0 + 40] = whole[2, 2]
    words[:70] = whole[2, 2]
    assert [(lost_pixels(v, whole) > 90).sum() > 60 for v in (edge, field, words)] == [False, True, True]


def test_clipping_a_pass_to_its_shapes_changes_nothing(monkeypatch):
    """Every pass draws only the region it touches. On a graphics driver that gets this wrong (macOS did)
    labels vanish without any error, so the pictures are compared with ones drawn whole."""
    assert not clipping_faults(monkeypatch, 854, "wide")
