"""The boxes of the wider shelf: each checked against its law, written here a second time, and against what is drawn."""

import math

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio

VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])
SHELF_BOXES = ["meshing_rows", "lens_focus", "shifted_rows", "bent_sight", "scaled_solid", "rising_parcel", "taking_over", "lever_balance", "turning_wheels", "sieve_by_size", "cut_open",
               "floating_body", "spreading_out", "time_view"]


def facts(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]["facts"]


def warnings(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]["warnings"]


def ready(box_id, **params):
    cls = SHELF.builtin[box_id]
    b, p = cls(), kit.normalize(cls.manifest, params)
    b._setup(p)
    return b, p


def drawn(box_id, **params):
    cls = SHELF.builtin[box_id]
    return [m for part in studio._parts(cls, kit.normalize(cls.manifest, params)) for m in part.get_family()]


def words(box_id, view="wide", **params):
    with studio.seen_in(SHELF.builtin[box_id], view):
        return [m.text for m in drawn(box_id, **params) if isinstance(m, kit.Label)]


# --- For all of them ---

def test_they_are_all_there_and_say_what_they_are_not_for():
    for box_id in SHELF_BOXES:
        m = SHELF.builtin[box_id].manifest
        assert "not for" in m["regime"], box_id
        assert any(ord(c) > 127 for word in m["good_for"] for c in word), "Polish words to be found by"


@VIEWS
@pytest.mark.parametrize("box_id", SHELF_BOXES)
def test_a_comparison_of_every_slider_draws(box_id, view):
    """Two halves next to each other, from one end of each front slider to the other, with their names over them."""
    cls = SHELF.builtin[box_id]
    for name in cls.manifest["main"]:
        spec = cls.manifest["params"][name]
        ends = (spec["min"], spec["max"]) if "min" in spec else (True, False)
        compare = {"params": {name: ends[1]}, "name": "ta strona", "other": "tamta strona"}
        image, _ = studio.picture(cls, {**cls.manifest["example"], name: ends[0]}, 480, view=view, compare=compare)
        assert image.width == 480


@VIEWS
@pytest.mark.parametrize("box_id", SHELF_BOXES)
def test_the_drawing_fills_the_picture(box_id, view):
    cls = SHELF.builtin[box_id]
    with studio.seen_in(cls, view):
        remarks = kit.drawing_remarks(studio._parts(cls, kit.normalize(cls.manifest, cls.manifest["example"])))
    assert not [r for r in remarks if "takes only" in r], remarks


@pytest.mark.parametrize("box_id, name, scale", [("taking_over", "spare", lambda b: b.plot.y), ("scaled_solid", "times", lambda b: b.unit), ("turning_wheels", "second_teeth", lambda b: b.size),
                                                 ("lever_balance", "right_arm", lambda b: b.per), ("sieve_by_size", "hole", lambda b: b.drawn(2))])
def test_both_halves_have_one_scale(box_id, name, scale):
    cls = SHELF.builtin[box_id]
    spec = cls.manifest["params"][name]
    this, that = (kit.normalize(cls.manifest, {name: v}) for v in (spec["min"], spec["max"]))
    seen = []
    for p, q in ((this, that), (that, this)):
        b = cls()
        b.versus = kit.Versus(q, "a", "b", True)
        b._setup(p)
        seen.append(scale(b))
    assert seen[0] == pytest.approx(seen[1])


# --- Two rows and a slider ---

def test_behind_the_slider_all_is_hooked():
    assert facts("meshing_rows", position=100)["apart"] < 8 < 22 < facts("meshing_rows", position=100)["joined"]
    counts = [facts("meshing_rows", position=v)["joined"] for v in range(0, 101, 10)]
    assert counts == sorted(counts) and counts[0] <= 3
    assert facts("meshing_rows", start=100, position=30)["does"] == "opens" and facts("meshing_rows", start=0, position=30)["does"] == "joins"
    assert all(facts("meshing_rows", position=60, pull=v)["pulled_out"] == 0 for v in (0, 100))


@VIEWS
def test_hooked_parts_stand_between_two_of_the_other_row(view):
    """The heads of both rows reach over the middle where they are joined, and stay clear of each other where they are not."""
    with studio.seen_in(SHELF.builtin["meshing_rows"], view):
        b, p = ready("meshing_rows", position=60)
        parts = b._draw(p, 60, 0)
        rows = {c: next(m for m in parts if isinstance(m, kit.VMobject) and len(m.data) and str(m.get_fill_color()).lower() == c.lower()) for c in (kit.YELLOW, kit.ORANGE)}
        middle, edge = b.area.cy, b.area.x0 + 0.4 * b.area.w * 0.71
        up, low = (rows[c].data["point"][:, :2] for c in (kit.YELLOW, kit.ORANGE))
        assert up[up[:, 0] < edge][:, 1].min() < middle < low[low[:, 0] < edge][:, 1].max()
        far = b.area.x0 + 0.95 * b.area.w
        assert up[up[:, 0] > far][:, 1].min() - low[low[:, 0] > far][:, 1].max() > 0.8


# --- A lens ---

def test_where_the_light_meets():
    eye = dict(focal=17, adjusts=0)
    assert facts("lens_focus", screen=17, distance=100, **eye)["focus"] == "on the screen"
    assert facts("lens_focus", screen=18, distance=100, **eye)["focus"] == "before the screen"             # short-sighted
    assert facts("lens_focus", screen=16.3, distance=100, **eye)["focus"] == "behind the screen"            # long-sighted
    short = facts("lens_focus", screen=18, distance=100, helper=round(1000 / 18 - 1000 / 17, 2), **eye)
    assert short["sharp"] and not facts("lens_focus", screen=18, distance=100, **eye)["sharp_far"]
    # 1/f = 1/a + 1/b: a camera of 50 mm for something 2 m away.
    b = 1000 / (1000 / 50 - 1 / 2)
    assert facts("lens_focus", focal=50, screen=round(b, 1), distance=2, adjusts=0, eye=False)["sharp"]
    assert facts("lens_focus", focal=50, screen=50, distance=0.05, adjusts=0)["focus"] == "nowhere"        # in the focus: the rays go on side by side
    row = facts("lens_focus", screen=17, distance=0.4, focal=17, adjusts=12)
    assert row["sharp"] and row["adds"] == pytest.approx(2.5) and row["sharp_from"] == pytest.approx(1 / (12 + 0.005 * 1000 / 17), abs=0.001)


@pytest.mark.parametrize("params, green", [({"adjusts": 5}, True), ({"adjusts": 0}, False)])
def test_the_picture_on_the_screen_is_as_sharp_as_it_says(params, green):
    seen = words("lens_focus", sharp_name="OSTRO", blurred_name="MGLA", **params)
    assert ("OSTRO" in seen) == green == facts("lens_focus", **params)["sharp"] != ("MGLA" in seen)


def test_the_spot_grows_with_the_miss():
    b, p = ready("lens_focus")
    spots = [abs(b.open * (1 - b.long / b._spot(m))) for m in (1.01, 1.03, 1.1, 1.4)]
    behind = [abs(b.open * (1 - b.long / b._spot(m))) for m in (0.99, 0.97, 0.9, 0.6)]
    assert spots == sorted(spots) and behind == sorted(behind) and spots[0] > 0.02


# --- A row, shifted ---

def test_what_meets_at_one_moment():
    canon = dict(parts=["a", "b", "c", "d"], rows=["1", "2", "3", "4"], shift=1, rounds=2)
    f = facts("shifted_rows", moment=3.5, **canon)
    assert f["meets"] == "1: d, 2: c, 3: b, 4: a" and (f["together"], f["most_together"], f["all_from"], f["ends"]) == (4, 4, 3, 11)
    assert not f["same_part"] and facts("shifted_rows", moment=3.5, **{**canon, "shift": 4})["same_part"]
    assert facts("shifted_rows", moment=1.5, **canon)["together"] == 2
    assert facts("shifted_rows", **{**canon, "shift": 0})["same_part"]


def test_shifted_rows_are_drawn_once_not_in_every_frame():
    """32 parts made anew for each of 86 frames took a slow Mac over the 6 s that a film may take."""
    b, p = ready("shifted_rows", **SHELF.builtin["shifted_rows"].manifest["example"])
    one, two = ({id(m) for m in b._draw(p, t)} for t in (2.2, 2.3))
    assert len(one & two) >= 60, "every part and its name"


def test_what_meets_against_a_slow_count():
    rng = np.random.default_rng(3)
    for _ in range(30):
        lengths = [float(v) for v in rng.integers(1, 5, 3)]
        shift, moment, rounds, rows = float(rng.integers(0, 6)), float(rng.integers(0, 12)) + 0.3, int(rng.integers(1, 3)), int(rng.integers(1, 5))
        order = [k for _ in range(rounds) for k, long in enumerate(lengths) for _ in range(int(long))]
        end = shift * (rows - 1) + len(order)
        now = min(moment, end * 0.999)
        want = [f"r{r}: {'abc'[order[int(now - r * shift)]]}" for r in range(rows) if 0 <= now - r * shift < len(order)]
        f = facts("shifted_rows", parts=list("abc"), lengths=lengths, rows=[f"r{k}" for k in range(rows)], shift=shift, rounds=rounds, moment=moment)
        assert f["meets"] == (", ".join(want) or None) and f["ends"] == end


@VIEWS
def test_the_words_over_it_are_what_the_line_crosses(view):
    said = words("shifted_rows", view, parts=["pranie", "suszenie", "prasowanie"], rows=["A", "B", "C"], shift=1, moment=1.5, now_name="teraz")
    assert "teraz:" in said and "suszenie" in said and "+ pranie" in said and "prasowanie:" not in said


# --- A bent ray ---

def test_a_ray_ends_in_the_eye_and_bends_as_the_law_says():
    b = SHELF.builtin["bent_sight"]()
    import boxes.optics as optics
    for faster in (-100, -40, 5, 60, 100):
        for thing in (0, 5, 10):
            for eye in (0.5, 6, 10):
                p = kit.normalize(b.manifest, dict(faster_low=faster, thing_high=thing, eye_high=eye))
                x, y, slope = b._path(p).T
                assert y[0] == pytest.approx(thing * b.HIGH / 10) and y[-1] == pytest.approx(eye * b.HIGH / 10, abs=1e-9)
                assert np.allclose(np.gradient(y, x)[2:-2], slope[2:-2], atol=2e-3)
                # Snell in thin layers: slowness x cos(angle against the ground) is the same everywhere on the way.
                kept = np.exp(optics.BEND * faster * y) / np.sqrt(1 + slope ** 2)
                assert np.ptp(kept) < 1e-9 * kept.max()


def test_a_hot_road_shows_the_sky_below_and_cold_ground_lifts_things():
    hot, cold, even = (facts("bent_sight", faster_low=v, thing_high=6, eye_high=6) for v in (80, -80, 0))
    assert hot["bends"] == "up" and hot["seems_higher"] < -5 and hot["seen_below_ground"] and hot["lowest"] < 6
    assert cold["bends"] == "down" and cold["seems_higher"] > 5 and not cold["seen_below_ground"]
    assert even["seems_higher"] == 0 and even["bends"] == "not"
    low = facts("bent_sight", faster_low=100, thing_high=1, eye_high=1)
    assert not low["arrives"] and low["seems_higher"] is None       # the ground is in the way
    assert "tu" not in words("bent_sight", faster_low=100, thing_high=1, eye_high=1, seen_name="tu")


# --- Bodies ---

def test_square_and_cube():
    f = facts("scaled_solid", small=2, times=4)
    assert (f["surface_small"], f["surface_big"], f["surface_times"], f["inside_times"], f["each_times"]) == (24, 6 * 8 * 8, 16, 64, 0.25)
    cut = facts("scaled_solid", small=2, times=4, cut=True)
    assert cut["surface_big"] == 64 * 24 and cut["each_times"] == 1
    assert {"×16", "×64", "1/4"} <= set(words("scaled_solid", times=4))


@VIEWS
def test_the_two_cubes_are_to_scale(view):
    with studio.seen_in(SHELF.builtin["scaled_solid"], view):
        for times in (1, 3, 8):
            b, p = ready("scaled_solid", times=times)
            fronts = [m for m in b._draw(p, times, 1) if isinstance(m, kit.VMobject) and len(m.data) and m.data["fill_rgba"][:, 3].max() > 0.9 and not isinstance(m, kit.Label)]
            high = [np.ptp(m.data["point"][:, 1]) for m in (fronts[0], fronts[3])]
            assert high[1] / high[0] == pytest.approx(times, rel=1e-3)


def test_how_deep_it_goes():
    earth = dict(layers=["crust", "mantle", "outer", "inner"], thick=[35, 2855, 2260, 1220])
    assert facts("cut_open", reaches=12.3, **earth) == {"total": 6370, "thickest": "mantle", "ends_in": "crust", "goes_through": 0, "depth_share": 0.2}
    f = facts("cut_open", reaches=3000, **earth)
    assert f["ends_in"] == "outer" and f["goes_through"] == 2
    assert facts("cut_open", reaches=0, **earth)["ends_in"] is None
    # A ball is left on the other side: from the middle the layers come in the other order.
    far = facts("cut_open", reaches=9000, **earth)
    assert far["ends_in"] == "outer" and far["goes_through"] == 4
    assert facts("cut_open", reaches=9000, ball=False, **earth)["ends_in"] is None and facts("cut_open", reaches=99999, **earth)["ends_in"] is None
    assert "all layers together" in warnings("cut_open", reaches=9000, **earth)[0] and not warnings("cut_open", reaches=6370, **earth)


@pytest.mark.parametrize("ball", [True, False])
def test_layers_are_as_thick_as_they_are(ball):
    b, p = ready("cut_open", ball=ball, layers=["a", "b", "c"], thick=[1, 3, 6])
    high = lambda k: float(np.ptp(b._slab(p, k, 1)[0].data["point"][:, 1]))         # noqa: E731
    if ball:                # half discs inside each other: what is left inside
        assert [high(k) / (2 * b.r) for k in range(3)] == pytest.approx([1, 0.9, 0.6], abs=1e-3)
    else:
        assert [high(k) / b.area.h for k in range(3)] == pytest.approx([0.1, 0.3, 0.6], abs=1e-3)


@VIEWS
def test_no_line_of_a_name_crosses_another(view):
    def crosses(a, b):
        side = lambda p, q, r: np.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))      # noqa: E731
        return side(*a, b[0]) != side(*a, b[1]) and side(*b, a[0]) != side(*b, a[1])

    with studio.seen_in(SHELF.builtin["cut_open"], view):
        for ball in (True, False):
            for sizes in ([1, 1, 1, 1, 1, 1, 1], [1, 9, 1, 9, 1, 9, 1], [35, 2855, 2260, 1220]):
                b, p = ready("cut_open", ball=ball, layers=[f"warstwa {k}" for k in range(len(sizes))], thick=sizes)
                parts = b._draw(p, 1, 0)
                lines = [m.data["point"][[0, -1], :2] for m in parts if isinstance(m, kit.VMobject) and len(m.data) == 3 and m.data["stroke_width"].max() == 2]
                assert len(lines) == len(sizes)
                assert not any(crosses(x, y) for k, x in enumerate(lines) for y in lines[:k])


def test_archimedes():
    ice = facts("floating_body", density=0.92, liquid=1.03)
    assert ice["floats"] and ice["under"] == pytest.approx(89.3, abs=0.1)
    assert not facts("floating_body", density=7.8, liquid=1)["floats"] and facts("floating_body", density=7.8, hollow=90, liquid=1)["under"] == 78
    egg = [facts("floating_body", density=1.08, liquid=v)["floats"] for v in (1, 1.2)]
    assert egg == [False, True]
    assert facts("floating_body", density=7.8, liquid=1)["push_share"] == pytest.approx(100 / 7.8, abs=0.1)


@pytest.mark.parametrize("density, liquid", [(0.2, 1), (0.6, 1), (0.95, 1), (0.92, 1.03)])
def test_the_line_of_the_water_is_where_it_says(density, liquid):
    b, p = ready("floating_body", density=density, liquid=liquid)
    block = b._draw(p, b._end())[2]
    y = block.data["point"][:, 1]
    assert (b.surface - y.min()) / np.ptp(y) == pytest.approx(density / liquid, abs=1e-3)


def test_what_sinks_lies_on_the_bottom():
    b, p = ready("floating_body", density=3)
    assert b._draw(p, b._end())[2].data["point"][:, 1].min() == pytest.approx(b.area.y0 + 0.05, abs=0.01)


def test_air_cools_by_expanding():
    dry = facts("rising_parcel", ground=20, warmer=0, dew=-40, height=2)
    assert dry["colder_by"] == pytest.approx(9.81 / 1004 * 2000, abs=0.1) and dry["cloud_from"] is None
    # Cloud begins about 125 m higher for each degree between the temperature and the dew point.
    cloudy = facts("rising_parcel", ground=20, warmer=0, dew=10, height=3)
    assert cloudy["cloud_from"] == pytest.approx(1.25, abs=0.06)
    assert cloudy["colder_by"] < facts("rising_parcel", ground=20, warmer=0, dew=-40, height=3)["colder_by"] - 5      # the cloud gives heat back
    # Where nothing condenses, p V^1.4 stays: the room grows as the pressure falls to the power 1/1.4.
    pressure = math.exp(-9.81 * 2000 / (287 * (293.15 - 6.5)))
    assert dry["times_larger"] == pytest.approx(pressure ** (-1 / 1.4), rel=0.01)


def test_warm_air_above_stops_it():
    assert facts("rising_parcel", around_drop=-5, warmer=2)["stops_at"] < 0.2 and not facts("rising_parcel", around_drop=-5, warmer=2)["goes_on_by_itself"]
    assert facts("rising_parcel", around_drop=11, warmer=2)["stops_at"] is None and facts("rising_parcel", around_drop=11, warmer=2)["goes_on_by_itself"]


@VIEWS
@pytest.mark.parametrize("params, end", [(dict(around_drop=5), None), (dict(around_drop=5, pushed=True), 3), (dict(around_drop=11), 3), (dict(warmer=0), 3), (dict(around_drop=-6, height=10), None)])
def test_the_parcel_ends_where_nothing_drives_it_on(view, params, end):
    """It must not climb past the line that says where it stops, unless something lifts it."""
    with studio.seen_in(SHELF.builtin["rising_parcel"], view):
        b, p = ready("rising_parcel", dew=-40, **params)
        tops = [m.get_top()[1] for part in b.build(p) for m in part.get_family() if hasattr(m, "disc")]
        assert b.goal == (end or b.stops) == pytest.approx(facts("rising_parcel", dew=-40, **params)["reached"], abs=0.01)
        assert max(tops) == pytest.approx(b.y(b.goal) + b.r(b._at(p, b.goal)[2]), abs=0.05)
        assert studio.watch(SHELF.builtin["rising_parcel"], dict(dew=-40, **params), view) == []


def test_two_parcels_stand_on_one_ruler():
    cls = SHELF.builtin["rising_parcel"]
    _, _, halves = studio._sides(cls.manifest, {"height": 10}, {"params": {"height": 3, "around_drop": 4}, "name": "a", "other": "b"})
    seen = []
    with studio.seen_in(cls, "compact"):
        for side, other, *_ in halves:
            b = studio._box(cls, other)
            b.build(side)
            seen.append((b.levels, b.y(2.0), b.r0))
    assert seen[0] == seen[1] and seen[0][0][-1] == 10


@VIEWS
def test_the_picture_says_where_a_parcel_no_longer_rises_by_itself(view):
    """Air that is colder than all around it must not seem to float up."""
    assert "sam nie" in words("rising_parcel", view, around_drop=-5, push_name="sam nie")
    assert "sam nie" not in words("rising_parcel", view, push_name="sam nie") and facts("rising_parcel")["goes_on_by_itself"] and facts("rising_parcel")["stops_at"] is None
    with studio.seen_in(SHELF.builtin["rising_parcel"], view):
        b, p = ready("rising_parcel", around_drop=5, push_name="sam nie")
        assert "sam nie" not in [m.text for m in b._draw(p, b.stops - 0.1) if isinstance(m, kit.Label)]


@VIEWS
def test_a_depth_beyond_the_body_is_not_a_point_in_it(view):
    with studio.seen_in(SHELF.builtin["cut_open"], view):
        for ball, end in ((True, lambda b: b.o[1] - b.r), (False, lambda b: b.area.y0)):
            b, p = ready("cut_open", ball=ball, reaches=99999)
            ways = [m.data["point"][:, 1] for m in b._draw(p, 1, b._goal(p)) if isinstance(m, kit.VMobject) and not isinstance(m, kit.Label)]
            assert any(y.min() < end(b) - 0.1 for y in ways)


def test_no_word_of_a_box_by_itself_is_false_at_the_other_end_of_a_slider():
    """Which of the layers is warm turns round with the slider, so the box does not say it."""
    for faster in (-60, 60):
        assert not [w for w in words("bent_sight", faster_low=faster) if "warm" in w or "cool" in w]


@VIEWS
def test_on_the_way_no_name_stands_at_a_wrong_number(view):
    """The film stops anywhere: "60 cm away: 660 lux" or "rabbit: 2.06 cm" would be false."""
    said = lambda parts: [m.text for part in parts for m in part.get_family() if isinstance(m, kit.Label)]     # noqa: E731
    with studio.seen_in(SHELF.builtin["spreading_out"], view):
        b, p = ready("spreading_out", far_name="60 cm")
        assert "60 cm" not in said(b._draw(p, 1.5, False)) and "60 cm" in said(b._draw(p, p.times, True))
    with studio.seen_in(SHELF.builtin["scaled_solid"], view):
        b, p = ready("scaled_solid", small=2, times=4)
        assert not [w for w in said(b._draw(p, 2.5, 0)) if w.startswith("5")] and "8 cm" in said(b._draw(p, 4, 1))


@VIEWS
def test_the_percent_afloat_has_its_mark(view):
    with studio.seen_in(SHELF.builtin["floating_body"], view):
        b, p = ready("floating_body", density=0.5, liquid=1)
        marks = [m.data["point"] for m in b._draw(p, b._end()) if isinstance(m, kit.VMobject) and not isinstance(m, kit.Label) and len(m.data)]
        right = b.area.cx + b.size / 2
        assert any(q[:, 0].min() > right + 0.1 and np.ptp(q[:, 0]) < 1e-6 and np.ptp(q[:, 1]) == pytest.approx(b.size / 2, abs=1e-3) for q in marks)


@VIEWS
def test_a_parcel_is_drawn_as_large_as_it_has_become(view):
    with studio.seen_in(SHELF.builtin["rising_parcel"], view):
        b, p = ready("rising_parcel", height=10, dew=-40, pushed=True)
        sizes = [b.r(b._at(p, km)[2]) ** 3 for km in (0, 10)]
        assert sizes[1] / sizes[0] == pytest.approx(facts("rising_parcel", height=10, dew=-40, pushed=True)["times_larger"], rel=0.01)


# --- One drops out ---

def test_the_others_keep_carrying():
    base = dict(names=["a", "b", "c"], amounts=[20, 40, 40], drops=1, sag=4, normal=100)
    f = facts("taking_over", spare=60, **base)
    assert f["held"] and f["missing"] == 0 and f["lost_share"] == 20 and f["each_carries"] == 1.25
    assert f["ends_at"] == pytest.approx(96, abs=0.05) and f["lowest"] < 96
    b, p = ready("taking_over", spare=60, **base)
    assert b.extra[-1] == pytest.approx(0.2, abs=1e-3)              # it does not go back to nothing: the plant is still gone
    assert (np.abs(b.extra[len(b.extra) // 2:] - 0.2) < 0.05).all()


def test_the_written_shares_add_up_to_the_load():
    said = words("taking_over", names=["a", "b", "c"], amounts=[30, 40, 30], drops=1, heavy=1.5, answer=3)
    assert "b: 40 → 57.1" in said and "c: 30 → 42.9" in said


def test_the_level_never_jumps():
    for heavy in (0.3, 1, 3, 10):
        for spare in (0, 20, 200):
            b, p = ready("taking_over", heavy=heavy, spare=spare, answer=5)
            drop = p.normal - b.level.min()
            assert np.abs(np.diff(b.level)).max() < 0.05 * drop and b.level[1] > p.normal - 0.05 * drop
    quick, slow = (ready("taking_over", heavy=v, answer=5)[0] for v in (0.5, 5))
    first = lambda b: float(np.interp(2.0, b.t, 100 - b.level))         # noqa: E731
    assert first(slow) < 0.2 * first(quick)


def test_too_little_to_spare():
    f = facts("taking_over", names=["a", "b"], amounts=[50, 50], drops=1, spare=40)
    assert not f["held"] and f["missing"] == 30 and f["each_carries"] == 1.4
    b, _ = ready("taking_over", names=["a", "b"], amounts=[50, 50], drops=1, spare=40)
    assert b.level[-1] == b.level.min()             # it is still falling, or has nothing left to fall


# --- Balance, wheels, sieve, spreading ---

def test_weight_times_distance():
    level = facts("lever_balance", left_weight=80, left_arm=1, right_weight=25, right_arm=3.2)
    assert level["level"] and level["goes_down"] is None and level["left_turns"] == level["right_turns"] == 80
    assert facts("lever_balance", left_weight=80, left_arm=1, right_weight=25, right_arm=2)["goes_down"] == "left"
    f = facts("lever_balance", left_weight=10, left_arm=1, right_weight=25, right_arm=2)
    assert f["goes_down"] == "right" and f["level_at"] == 0.4


@VIEWS
def test_the_side_that_is_said_lies_lower(view):
    with studio.seen_in(SHELF.builtin["lever_balance"], view):
        for arm, side in ((1, -1), (3, 0), (5, 1)):
            b, p = ready("lever_balance", right_arm=arm)
            beam = b._draw(p, b._side(p))[0].data["point"][:, :2]
            left, right = beam[beam[:, 0].argmin(), 1], beam[beam[:, 0].argmax(), 1]
            assert np.sign(round(left - right, 6)) == side
            assert min(left, right) > b.floor


def test_teeth_decide_speed_and_force():
    f = facts("turning_wheels", first_teeth=44, second_teeth=16, first_turns=60, chain=True)
    assert f["second_turns"] == 165 and f["same_way"] and f["faster"] * f["force_times"] == pytest.approx(1, abs=2e-3)
    assert not facts("turning_wheels", chain=False)["same_way"]


@pytest.mark.parametrize("first, second", [(40, 20), (17, 23), (8, 60), (13, 13)])
def test_teeth_stand_in_gaps(first, second):
    """Where the wheels touch, the teeth of one never cover those of the other, at any moment."""
    b, p = ready("turning_wheels", first_teeth=first, second_teeth=second)
    pitch = math.pi * b.size                # from tooth to tooth along the edge, the same on both
    assert 2 * math.pi * b.r1 / first == pytest.approx(pitch) == 2 * math.pi * b.r2 / second
    for turn in np.linspace(0, 1.3, 27):
        one, two = b._turned(p, turn)
        # How far above the place of contact the teeth stand: angles run one way on the left wheel and the other way on the right.
        up, other = (one % (2 * math.pi / first)) * b.r1, ((math.pi - two) % (2 * math.pi / second)) * b.r2
        assert abs((up - other) % pitch - pitch / 2) < 1e-6


def test_only_size_decides():
    f = facts("sieve_by_size", hole=6, names=["woda", "bialko", "krwinka"], sizes=[0.3, 7, 7000])
    assert f == {"passes": "woda", "stays": "bialko, krwinka", "kinds_through": 1, "largest_through": 0.3}
    assert facts("sieve_by_size", hole=7, names=["a"], sizes=[7])["passes"] is None


@VIEWS
def test_what_passes_is_drawn_smaller_than_the_hole_and_behind_it(view):
    with studio.seen_in(SHELF.builtin["sieve_by_size"], view):
        for sizes in ([1, 2, 3, 4, 5], [0.001, 0.5, 40, 900, 10000], [2.9, 3, 3.1, 1, 1]):
            b, p = ready("sieve_by_size", hole=3, names=list("abcde"), sizes=sizes)
            for size, mob in zip(sizes, b._draw(p, 1)):
                x = mob.data["point"][:, 0]
                assert (b.drawn(size) < b.drawn(3)) == (size < 3) and (x.min() > b.wall if size < 3 else x.max() < b.wall)


def test_twice_as_far_a_quarter():
    f = facts("spreading_out", times=2, near_amount=800)
    assert (f["area_times"], f["far_amount"], f["part_left"]) == (4, 200, 25)
    b, p = ready("spreading_out", times=3)
    b._draw(p, 3, True)
    near, far = (np.array(b._sheet(1, k)) for k in (1, 3))
    area = lambda c: abs(np.dot(c[:, 0], np.roll(c[:, 1], 1)) - np.dot(c[:, 1], np.roll(c[:, 0], 1))) / 2        # noqa: E731
    assert area(far) / area(near) == pytest.approx(9)
    counts = [round(b.DOTS / k ** 2) for k in (1, 3)]
    assert counts[0] == 9 * counts[1]


# --- An event in time ---

def test_how_an_event_is_seen():
    past = dict(start=-8, end=-4)
    assert facts("time_view", seen_from=-6, **past)["seen"].startswith("from the middle") and not facts("time_view", seen_from=-6, **past)["end_seen"]
    after = facts("time_view", seen_from=-2, **past)
    assert after["seen"].startswith("as a whole") and after["over_now"] and not after["from_now"]
    assert facts("time_view", seen_from=-9, **past)["seen"] == "still to come"
    assert facts("time_view", start=-5, end=0, seen_from=0)["reaches_now"]
    assert facts("time_view", start=-4, end=-8, seen_from=-6) == facts("time_view", seen_from=-6, **past)      # either order


def test_ends_are_marked_only_when_they_are_seen():
    marks = lambda at: [m for m in drawn("time_view", start=-8, end=-2, seen_from=at) if len(m.data) and m.data["stroke_width"].max() == 8]       # noqa: E731
    assert marks(0) and not marks(-5)
