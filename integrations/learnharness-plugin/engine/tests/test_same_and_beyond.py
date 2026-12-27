"""Two curves that are one line, places beyond the axis, made-up numbers that are not written, units after a number."""

import re

import numpy as np
import pytest
from conftest import SHELF, source
from test_numbers import picture_words, polish  # noqa: F401

import box as kit
import fence
import studio

SKETCHES = [b for b, cls in SHELF.builtin.items() if "sketch" in cls.manifest["params"]]


def built(box_id, view="wide", versus=None, **params):
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, {**cls.manifest["example"], **params})
    with studio.seen_in(cls, view):
        box = studio._box(cls, versus)
        return box, p, kit.layers(box.build(p))


@pytest.fixture
def drawn(monkeypatch):
    """Color -> the pieces of the full lines that were drawn in it."""
    pieces, real = {}, kit.segments

    def noted(paths, color=kit.INK, width=4, opacity=1.0):
        if width == 5:
            pieces.setdefault(color, []).extend(np.asarray(path)[:, :2] for path in paths)
        return real(paths, color, width, opacity)

    monkeypatch.setattr(kit, "segments", noted)
    return pieces


def long(pieces):
    return sum(float(np.hypot(*np.diff(piece, axis=0).T).sum()) for piece in pieces)


def written(box_id, view, **params):
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, {**cls.manifest["example"], **params})
    with studio.seen_in(cls, view):
        parts = studio._parts(cls, p)
        assert kit.picture_problems(parts, strict=True, whole=True) == []
    return [m.text for part in parts for m in part.get_family() if isinstance(m, kit.Label) and m.text]


def polish_words(box_id, **params):
    cls = SHELF.builtin[box_id]
    return [t.replace(kit.THIN, " ") for t in studio.texts_of(cls, {**cls.manifest["example"], **params}, "pl")]


def facts(box_id, **params):
    cls = SHELF.builtin[box_id]
    return cls().facts(kit.normalize(cls.manifest, {**cls.manifest["example"], **params}))


# --- One line over the other -----------------------------------------------------------------------

@pytest.mark.parametrize("view", ["wide", "compact"])
def test_two_equal_curves_are_both_seen_and_named(view, drawn):
    same = {"first": "20 - x^2/5", "second": "20 - x^2/5", "first_name": "stone", "second_name": "feather", "show_gap": False}
    box, p, parts = built("compare_curves", view, **same)
    first, second = long(drawn[kit.BLUE]), long(drawn[kit.YELLOW])
    assert 0.35 * first < second < 0.7 * first, "the upper one is dashed, so that the lower one shows through"
    words = picture_words("compare_curves", view, **same)
    assert words.count("stone") == words.count("feather") == 2 and "=" in words       # in the legend, and at the line itself


def test_only_where_they_are_one_line_is_it_dashed(drawn):
    box, p, parts = built("compare_curves", first="5+x", second="5+x+max(0,x-5)", x_max=10, show_gap=False)
    a = box.plot.area
    assert len(drawn[kit.BLUE]) == 1 and len(drawn[kit.YELLOW]) > 4
    last = max(drawn[kit.YELLOW], key=lambda piece: piece[-1][0])
    assert last[0][0] < a.cx + 0.6 and last[-1][0] == pytest.approx(a.x1)
    # The names do not stand where the curves have parted.
    labels = [m for part in parts for m in part.get_family() if isinstance(m, kit.Label) and m.text == "="]
    assert len(labels) == 1 and labels[0].get_center()[0] < a.cx + 0.5
    # Curves that only cross stay whole and carry no names.
    assert "=" not in picture_words("compare_curves") and "≈" not in picture_words("compare_curves")


def test_a_change_that_changes_nothing_shows_both_sides(drawn):
    cls = SHELF.builtin["stock_and_flow"]
    base = {**cls.manifest["example"], "inflow": 0, "start": 80, "drain": 10}
    q = kit.normalize(cls.manifest, base)
    _, _, parts = built("stock_and_flow", versus=kit.Versus(q, "now", "before"), **base)
    own, ghost = long(drawn[kit.BLUE]), long(drawn[kit.GHOST])
    assert 0.35 * ghost < own < 0.7 * ghost


def test_a_stretch_of_equal_values_is_one_meeting():
    got = facts("compare_curves", first="max(x-4,0)", second="0*x", x_max=10)
    assert got["crossings"] == 1 and got["first_crossing"] == 0
    assert facts("compare_curves", first="5", second="5+max(0,3-x)", x_max=10)["first_crossing"] == pytest.approx(3, abs=0.03)


# --- Beyond the axis -------------------------------------------------------------------------------

def test_where_they_meet_is_known_also_outside_the_axis():
    pay = {"first": "120*x", "second": "2100+50*x", "x_min": 0}
    inside, outside = facts("compare_curves", **pay, x_max=40), facts("compare_curves", **pay, x_max=20)
    assert inside["first_crossing"] == 30 and inside["next_crossing"] is None
    assert outside["crossings"] == 0 and outside["first_crossing"] is None and outside["next_crossing"] == 30
    assert facts("compare_curves", first="x", second="x+3")["next_crossing"] is None
    assert facts("compare_curves", first="1/(x-20)", second="0", x_max=10)["next_crossing"] is None      # a pole is no meeting
    assert facts("compare_curves", first="x", second="-6-x", x_min=0, x_max=10)["next_crossing"] is None        # nothing before zero
    assert facts("compare_curves", first="x", second="6-x", x_min=5, x_max=9)["next_crossing"] == 3
    assert facts("compare_curves", first="8-2*x", second="4-x", x_max=2, floor_zero=True)["next_crossing"] is None      # both are gone there


def test_a_ring_says_what_its_number_is():
    given = {"first": "3*x", "second": "30", "x_max": 40, "first_name": "a", "second_name": "b"}
    assert "głębokość: 10 m" in polish_words("compare_curves", x_label="głębokość, m", **given)
    assert "godzina: 10" in polish_words("compare_curves", x_label="godzina, 25 = 1:00", **given)
    assert "wiek: 10 lat" in polish_words("compare_curves", x_label="wiek (lata)", **given)
    # Where there is no room for all of it, the unit stays.
    tight = picture_words("compare_curves", "compact", x_label="głębokość pod powierzchnią jeziora, m", **{**given, "second": "90"})
    assert "30 m" in tight


# --- Made-up numbers -------------------------------------------------------------------------------

def test_the_boxes_that_can_be_a_sketch():
    assert set(SKETCHES) >= {"bars", "compare_curves", "stock_and_flow", "flow_path", "parts_of_whole", "bottleneck", "disturbance_response", "compound_growth",
                             "tangent_slope", "area_under_curve"}


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id", SKETCHES)
def test_a_sketch_writes_no_amount(box_id, view):
    p = kit.normalize(SHELF.builtin[box_id].manifest, {**SHELF.builtin[box_id].manifest["example"], "sketch": True, "sketch_name": "szkic"})
    words = written(box_id, view, sketch=True, sketch_name="szkic")
    assert words.count("szkic") == 1
    box, _, _ = built(box_id, view, sketch=True)
    plot = getattr(box, "low", None) or getattr(box, "plot", None)
    across = {w for w in (m.text for m in plot.mob.get_family() if isinstance(m, kit.Label))} if plot else set()       # the axis of time keeps its numbers
    own = {str(v) for v in p.values() if isinstance(v, str)} | {t for v in p.values() if isinstance(v, list) for t in v if isinstance(t, str)} | {f"{p.get('unit')} →"}
    assert [w for w in words if re.search(r"\d", w) and w not in across | own | {"×2"}] == []
    assert not [w for w in (m.text for m in plot.mob.get_family() if isinstance(m, kit.Label)) if re.search(r"\d", w) and float(w.replace("−", "-")) > 100] if plot else True
    assert "szkic" not in written(box_id, view, sketch_name="szkic")


# --- Units -----------------------------------------------------------------------------------------

@pytest.mark.parametrize("unit", ["łyżeczka", "łyżeczki", "łyżeczek"])
def test_a_unit_follows_its_number(unit, polish):  # noqa: F811
    said = {v: kit.amount(v, unit).replace(kit.THIN, " ") for v in (1, 3, 6, 12, 22, 25, 112, 1.5, 0, 12000, 2e6)}
    assert said == {1: "1 łyżeczka", 3: "3 łyżeczki", 6: "6 łyżeczek", 12: "12 łyżeczek", 22: "22 łyżeczki", 25: "25 łyżeczek", 112: "112 łyżeczek", 1.5: "1,5 łyżeczki", 0: "0 łyżeczek",
                    12000: "12 000 łyżeczek", 2e6: "2 mln łyżeczek"}


def test_units_that_are_no_words_stay(polish):  # noqa: F811
    assert [kit.amount(3, u) for u in ("g CO2/km", "zł", "%", "łyżeczek cukru", "na tydzień", "lata", "minut")] == [
        "3 g CO2/km", "3 zł", "3 %", "3 łyżeczki cukru", "3 na tydzień", "3 lata", "3 minuty"]
    kit.set_language("en")
    assert kit.amount(1, "teaspoons") == "1 teaspoon" and kit.amount(2, "teaspoons") == "2 teaspoons" and kit.amount(1, "minut") == "1 minut"


def test_every_box_that_writes_a_unit_inflects_it():
    assert "1 łyżeczka" in polish_words("bars", names=["a", "b"], values=[1, 7], unit="łyżeczek", highlight=0)
    assert any("3 godziny" in w for w in polish_words("route", places=["a", "b"], links=["a - b: 3"], broken=0, unit="godzin"))
    assert "+2 litry" in polish_words("flow_path", places=["a", "b"], exchange=[2, -2], unit="litrów")
    assert any(w.endswith("2 metry") for w in polish_words("scale_ladder", names=["a", "b"], values=[2, 2000], unit="metrów"))


def test_counted_things_come_whole():
    given = {"inflow": 6.6, "drain": 20, "start": 40, "steps": 5, "in_name": "wjazd", "out_name": "wyjazd"}
    cars, water = (polish_words("stock_and_flow", unit=unit, **given) for unit in ("aut", "l"))
    assert not [w for w in cars if re.search(r"\d,\d", w)] and [w for w in water if re.search(r"\d,\d", w)]


# --- Boxes that a model wrote ----------------------------------------------------------------------

AXIS = "return Plot(BODY, (0, 30), (0, 1), '{name}', '', {how}).mob"


def looked_at(build):
    cls = fence.load(source(build))
    return studio.picture(cls, {}, 320, True, True)


@pytest.mark.parametrize("name", ["days ahead", "dni do przodu", "czas, lata"])
def test_an_axis_of_time_needs_its_numbers(name):
    with pytest.raises(ValueError, match="tells when, but has no numbers"):
        looked_at(AXIS.format(name=name, how="ticks=False"))
    looked_at(AXIS.format(name=name, how="y_ticks=False"))
    looked_at(AXIS.format(name="distance", how="ticks=False"))


def test_the_same_title_does_not_stand_over_both_halves(monkeypatch):
    cls = fence.load(source("return label(p.title or 'none', width=5)", params='"title": {"type": "text", "max": 60, "default": "", "label": {"en": "t", "pl": "t"}}, "size": {"type": "number", "min": 0, "max": 9, "step": 1, "default": 1, "label": {"en": "s", "pl": "s"}}'))
    seen = []
    monkeypatch.setattr(studio, "_still", lambda cls_, p, *rest, **more: seen.append(p.title) or studio._draw([kit.dot((0, 0), 1)], 160, 90, studio.SHAPES["wide"]))
    compare = {"params": {"size": 3}, "name": "a", "other": "b"}
    _, p = studio.picture(cls, {"title": "One title"}, 320, True, compare=compare)
    assert seen == ["", ""] and p.title == "One title"
    studio.picture(cls, {"title": "One title"}, 320, True, compare={**compare, "params": {"title": "Another"}})
    assert set(seen[2:]) == {"One title", "Another"}


@pytest.mark.parametrize("box_id", SKETCHES)
def test_the_film_of_a_sketch(box_id):
    cls = SHELF.builtin[box_id]
    params = {**cls.manifest["example"], "sketch": True, "sketch_name": "szkic, nie pomiar", **({"y_label": "ile tego jest naprawdę, w tysiącach"} if "y_label" in cls.manifest["params"] else {})}
    for view in ("wide", "compact"):
        assert studio.watch(cls, params, view) == []
