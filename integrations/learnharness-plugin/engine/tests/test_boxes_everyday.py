"""Four boxes that authors had to make again and again, each against its law written here a second time; and three that said something untrue by themselves."""

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio

VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])
NEW = ["valve_by_itself", "color_mixing", "piano_keys", "shared_cost"]


def facts(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]["facts"]


def ready(box_id, view="wide", **params):
    cls = SHELF.builtin[box_id]
    b, p = cls(), kit.normalize(cls.manifest, params)
    with studio.seen_in(cls, view):
        b._setup(p)
    return b, p


def words(box_id, view="wide", **params):
    cls = SHELF.builtin[box_id]
    with studio.seen_in(cls, view):
        return [m.text for part in studio._parts(cls, kit.normalize(cls.manifest, params)) for m in part.get_family() if isinstance(m, kit.Label)]


@VIEWS
@pytest.mark.parametrize("box_id", NEW)
def test_the_new_ones_fill_their_picture_and_can_be_compared(box_id, view):
    cls = SHELF.builtin[box_id]
    m = cls.manifest
    assert "not for" in m["regime"] and any(ord(c) > 127 for word in m["good_for"] for c in word)
    with studio.seen_in(cls, view):
        assert not [r for r in kit.drawing_remarks(studio._parts(cls, kit.normalize(m, m["example"]))) if "takes only" in r]
    for name in m["main"]:
        spec = m["params"][name]
        low, high = studio._ends(spec, m["example"].get(name, spec["default"])) if "min" in spec else (True, False)
        image, _ = studio.picture(cls, {**m["example"], name: low}, 480, view=view, compare={"params": {name: high}, "name": "ta strona", "other": "tamta"})
        assert image.width == 480


# --- A valve ---

def test_when_the_valve_is_open():
    head = dict(set=20, band=4, start=12)
    assert facts("valve_by_itself", level=22, **head) == {"open": 0, "open_at_start": 100, "flows": False, "does": "closes"}
    assert facts("valve_by_itself", level=18, **head)["open"] == 50
    pot = dict(set=117, band=5, start=20, opens=True)
    assert facts("valve_by_itself", level=117, **pot)["does"] == "stays shut"
    assert facts("valve_by_itself", level=119, **pot)["open"] == 40


@VIEWS
@pytest.mark.parametrize("opens", [False, True])
def test_the_pin_shuts_the_hole_and_the_feeler_pushes_it(opens, view):
    """Both ways the feeler grows and the pin goes down; shut, the plug lies on the wall, and nothing runs behind it."""
    b, p = ready("valve_by_itself", view, opens=opens, level=40, start=0, set=20, band=10)
    seen = []
    for s in (0.0, 1.0):
        parts = b._draw(p, s)
        assert kit.contact_problems(parts) == []
        named = {m.part: m for m in parts if hasattr(m, "part")}
        seen.append((named["pin"].get_corner((0, -1, 0))[1], named["feeler"].get_corner((0, -1, 0))[1], "wall" in named))
    assert seen[1][0] < seen[0][0] - 0.3 and seen[1][1] < seen[0][1] - 0.3
    assert (seen[0][2], seen[1][2]) == ((True, False) if opens else (False, True))


def test_the_stream_stands_still_when_it_is_shut():
    b, p = ready("valve_by_itself", level=30, start=12, set=16, band=2)
    assert b.run[60] > 1 and b.run[-1] == pytest.approx(b.run[150])
    assert "shut" in words("valve_by_itself", level=30) and "flows" in words("valve_by_itself", level=10)


# --- Light and paint ---

def test_lights_add_and_paints_take_away():
    mix = lambda a, b, c, **more: facts("color_mixing", first=a, second=b, third=c, **more)        # noqa: E731
    assert (mix(100, 100, 0)["light_gives"], mix(100, 0, 100)["light_gives"], mix(0, 100, 100)["light_gives"], mix(100, 100, 100)["light_gives"]) == ("yellow", "magenta", "cyan", "white")
    assert mix(100, 100, 0)["paint_gives"] == "dark brown" and mix(100, 100, 100)["paint_gives"] == "black"
    inks = dict(paints="cyan_magenta_yellow")
    assert (mix(100, 0, 100, **inks)["paint_gives"], mix(0, 100, 100, **inks)["paint_gives"], mix(100, 100, 0, **inks)["paint_gives"]) == ("green", "red", "blue")
    assert mix(0, 0, 0) == {"light_gives": "nothing", "paint_gives": "paper", "light_arrives": 0, "paint_arrives": 100}
    steps = [mix(*(100 * (k > i) for i in range(3))) for k in range(4)]
    assert [s["light_arrives"] for s in steps] == sorted(s["light_arrives"] for s in steps)
    assert [s["paint_arrives"] for s in steps] == sorted((s["paint_arrives"] for s in steps), reverse=True)


def test_the_discs_show_the_colors_that_are_told():
    cls = SHELF.builtin["color_mixing"]
    drawn = {kit.color_word(c) for *_, c, _, lines in ((lo, hi, c, n, o) for lo, hi, c, n, o in kit._drawn(studio._parts(cls, kit.normalize(cls.manifest, {"kind": "light", "first": 100, "second": 100, "third": 100})))) if not lines}
    assert {"red", "green", "blue", "yellow", "white"} <= drawn
    with studio.speaking("pl"):
        assert "żółty" in words("color_mixing", kind="light", light_name="światła")


def test_the_discs_are_measured_once_not_in_every_frame(monkeypatch):
    """Outlines that never change were worked out anew 800 times, and a slow Mac needed over the 6 s that a film may take."""
    b, p = ready("color_mixing", first=100, second=100, third=100)
    b._draw(p, 3)
    monkeypatch.setattr(type(b), "_overlap", staticmethod(lambda *a: pytest.fail("measured again")))
    b._draw(p, 2.5)


# --- Keys ---

@pytest.mark.parametrize("tones, german, steps, black", [(["C", "E", "G"], False, "4, 3", 0), (["C", "Eb", "G"], False, "3, 4", 1), (["C", "Es", "G"], True, "3, 4", 1), (["A", "H", "cis"], True, "2, 2", 1),
                                                         (["A", "B"], True, "1", 1), (["A", "B"], False, "2", 0), (["E5", "D#5", "E5"], False, "-1, 1", 1), (["C", "C"], False, "12", 0), (["fis", "as"], True, "2", 2)])
def test_how_far_keys_lie_apart(tones, german, steps, black):
    got = facts("piano_keys", tones=tones, german_names=german)
    assert (got["steps"], got["black"], got["no_tone"]) == (steps, black, 0)


def test_tones_that_are_none_and_how_fast_they_swing():
    assert facts("piano_keys", tones=["X", "A"])["no_tone"] == 1 and studio.fact_rows(SHELF.builtin["piano_keys"], [{"tones": ["X", "A"]}])[0]["warnings"]
    assert facts("piano_keys", tones=["A", "A"])["hertz"] == "440, 880"
    assert facts("piano_keys", tones=["C", "E", "G"], shift=2)["steps"] == "4, 3" and {"D", "F#", "A"} <= set(words("piano_keys", tones=["C", "E", "G"], shift=2))


@VIEWS
def test_every_pressed_key_has_its_name_and_the_board_is_a_true_one(view):
    b, p = ready("piano_keys", view, tones=["C", "Es", "G", "B", "H", "C", "Fis"], german_names=True)
    seen = words("piano_keys", view, tones=["C", "Es", "G", "B", "H", "C", "Fis"], german_names=True)
    assert {"C", "Es", "G", "B", "H", "Fis"} <= set(seen) and [w for w in seen if w.isdigit()] == ["3", "4", "3", "1", "1", "6"]
    xs = [b.at[k] for k in range(b.low, b.high + 1)]
    assert xs == sorted(xs) and all(b.at[k + 12] - b.at[k] == pytest.approx(7 * b.w) for k in range(b.low, b.high - 11))


# --- One bill ---

def test_who_pays_when_some_leave():
    rent = facts("shared_cost", stay=4, go=2, fixed=3000)
    assert (rent["share_at_first"], rent["share"], rent["bill"], rent["times"], rent["there"]) == (500, 750, 3000, 1.5, 4)
    pool = dict(stay=400, go=600, fixed=0, go_cost=400, stay_cost=6000)
    got = facts("shared_cost", **pool)
    assert (got["share_at_first"], got["share"]) == (2640, 6000) and got["bill"] < got["bill_at_first"]
    assert facts("shared_cost", **{**pool, "go_cost": 9000})["times"] < 1, "it falls when the dear ones leave"
    assert facts("shared_cost", **pool, left=0)["times"] == 1


@VIEWS
def test_the_surface_is_the_bill(view):
    b, p = ready("shared_cost", view, stay=4, go=2, fixed=3000)
    for s in (0, 0.6, 1):
        area = sum(float(np.prod(np.ptp(m.data["point"][:, :2], 0))) for m in b._draw(p, s) if isinstance(m, kit.VMobject) and len(m.data) and not isinstance(m, kit.Label) and m.data["fill_rgba"][:, 3].max() > 0.5)
        assert area == pytest.approx(3000 * b.w * b.k, rel=0.06)


@VIEWS
def test_the_places_of_those_who_left_have_the_color_of_their_name(view):
    b, p = ready("shared_cost", view, stay=4, go=2, fixed=3000)
    tones = lambda s: {str(q.get_stroke_color()).lower() for m in b._draw(p, s) for q in m.get_family() if isinstance(q, kit.VMobject) and len(q.data) and q.data["stroke_width"].max() > 0}      # noqa: E731
    assert kit.BLUE.lower() in tones(1), "nobody of them is left in the last picture, and the key still names them"


# --- What a box says by itself ---

@VIEWS
def test_the_last_arrow_of_a_balancing_loop_says_what_it_does(view):
    steps = ["the head warms up", "it swells", "the pin presses", "less hot water"]
    b, _ = ready("feedback_loop", view, steps=steps, back_name="so it cools")
    said = [m for m in b.over if isinstance(m, kit.Label) and m.text == "so it cools"]
    arrows = [m for m in b.base if isinstance(m, kit.VGroup) and len(m.submobjects) == 2]
    tones = [str(m.submobjects[0].get_stroke_color()).lower() for m in arrows]
    assert len(said) == 1 and tones.count(kit.ORANGE.lower()) == 1 and tones[-1] == kit.ORANGE.lower()
    assert np.hypot(*(said[0].get_center()[:2] - b.paths[-1][60])) < 1.8, "it stands at its arrow"
    assert "so it cools" not in words("feedback_loop", view, steps=steps, back_name="so it cools", kind="reinforcing")


@pytest.mark.parametrize("params", [{}, {"ball": False, "reaches": 3, "reach_name": "needle"}])
def test_a_sketch_of_layers_has_no_sizes(params):
    seen = words("cut_open", layers=["peel", "flesh"], thick=[1, 5], sketch=True, sketch_name="sketch", **params)
    assert "sketch" in seen and "peel" in seen and not any(ch.isdigit() for w in seen for ch in w)
    line = SHELF.builtin["cut_open"].manifest
    assert "truly" in line["always"]["en"] and "alike inside" in line["regime"]


def test_mathematics_says_what_always_stands_there():
    always = {i: SHELF.builtin[i].manifest["always"]["en"] for i in ("complex_turn", "matrix_transform", "flow_field", "series_fit", "function_plot")}
    assert "axes" in always["complex_turn"] and " i" in always["complex_turn"] and "table" in always["matrix_transform"] and "axes" in always["flow_field"]
    assert "formula" in always["series_fit"] and "formula" in always["function_plot"]
    cls = SHELF.builtin["function_plot"]
    count = [len([m for part in studio._parts(cls, kit.normalize(cls.manifest, {**cls.manifest["example"], "show_formula": on})) for m in part.get_family() if isinstance(m, kit.Label)]) for on in (True, False)]
    assert count[1] < count[0]
