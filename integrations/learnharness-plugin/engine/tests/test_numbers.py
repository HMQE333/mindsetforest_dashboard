"""Numbers as the language of a picture writes them, limits wide enough for everyday amounts, and marks that mean something."""

import re

import numpy as np
import pytest
from conftest import SHELF, source
from test_theme import contrast

import box as kit
import fence
import studio
from text import THIN


@pytest.fixture
def polish():
    kit.set_language("pl", ["f/2.8"])
    yield
    kit.set_language("en")


def picture_words(box_id, view="wide", **params):
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, {**cls.manifest["example"], **params})
    with studio.speaking(None, p), studio.seen_in(cls, view):
        parts = studio._parts(cls, p)
    assert kit.picture_problems(parts, strict=True, whole=True, room=True) == []
    return [m.text.replace(THIN, " ") for part in parts for m in part.get_family() if isinstance(m, kit.Label) and m.text]


def warnings(box_id, **params):
    cls = SHELF.builtin[box_id]
    return studio.fact_rows(cls, [{**cls.manifest["example"], **params}])[0]["warnings"]


@pytest.mark.parametrize("value, pl, en", [
    (109200, "109 200", "109,200"), (1200, "1200", "1200"), (3.5, "3,5", "3.5"), (12.75, "12,75", "12.75"), (0.1 + 0.2, "0,3", "0.3"), (1 / 3, "0,333", "0.333"),
    (-12345.4, "−12 345", "−12,345"), (2e6, "2 mln", "2M"), (1234567, "1 234 567", "1,234,567"), (6.86e9, "6,86 mld", "6.86×10⁹"), (3e15, "3×10¹⁵", "3×10¹⁵"), (0, "0", "0"),
])
def test_a_number_in_both_languages(value, pl, en, polish):
    assert kit.fmt(value).replace(THIN, " ") == pl
    kit.set_language("en")
    assert kit.fmt(value) == en


def test_only_where_there_is_no_room_it_is_short(polish):
    assert kit.fmt(109200, within=3) == f"109{THIN}200" and kit.fmt(109240, within=1.2) == "109 tys."
    kit.set_language("en")
    assert kit.fmt(109240, within=1.2) == "109.2k" and kit.fmt(109240, within=2) == "109,240"
    kit.set_language("pl")
    assert kit.amount(109200, "zł", 3) == f"109{THIN}200 zł"


def test_ticks_carry_no_k_and_no_m(polish):
    assert [w.replace(THIN, " ") for w in kit.tick_words([0, 5000, 10000])] == ["0", "5000", "10 000"]
    assert kit.tick_words([0, 500000, 1000000]) == ["0", "0,5 mln", "1,0 mln"] and kit.tick_words([0, 0.5, 1]) == ["0", "0,5", "1,0"]


def test_what_a_box_writes_by_itself_and_what_the_learner_wrote(polish):
    assert kit.label("4.6 min").text == "4,6 min" and kit.label("f/2.8, 2.8").text == "f/2.8, 2.8" and kit.label("12.05.2024").text == "12.05.2024"
    assert kit.reading("krew stanęła", "2.5 min").text == "krew stanęła: 2,5 min"


def test_a_number_never_breaks_between_two_lines(polish):
    for width in np.linspace(1.2, 4, 12):
        lines = kit.label(f"zostaje {kit.fmt(109200)} w kieszeni", 0.4, width=width, lines=4)
        assert "109" not in lines.text or f"109{THIN}200" in lines.text


def test_the_language_comes_with_the_request_or_from_the_words():
    guess = kit.guess_language
    assert guess(["zarobek", "zł"]) == "pl" and guess(["koszty", "x"]) == "pl" and guess(["the city of Łódź and its trams"]) == "en" and guess(["speed"]) == "en"
    cls = SHELF.builtin["bars"]
    said = {lang: studio.fact_rows(cls, [{"names": ["a", "b"], "values": [1.5, 109200]}], words=True, lang=lang) and studio.texts_of(cls, {"names": ["a", "b"], "values": [1.5, 109200]}, lang) for lang in ("pl", "en")}
    assert "1,5" in said["pl"] and "1.5" in said["en"] and "109,200" in said["en"]
    assert kit.fmt(1.5) == "1.5"           # nothing stays behind


def test_a_new_box_speaks_polish_too():
    cls = fence.load(source("return label(f'{4.6:.1f} min', width=5)"))
    assert studio.texts_of(cls, {}, "pl") == ["4,6 min"]


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_bars_write_the_whole_amount(view):
    words = " | ".join(picture_words("bars", view, names=["przed podwyżką", "po podwyżce"], values=[109200, 116000], unit="zł"))
    assert "109 200 zł" in words and "116 000 zł" in words


# --- Limits --------------------------------------------------------------------------------------

EVERYDAY = [("compare_curves", {"x_max": 1600}), ("compare_curves", {"x_min": 1950, "x_max": 2026}), ("function_plot", {"x_max": 5000}), ("tangent_slope", {"x_max": 1440, "at": 720}),
            ("area_under_curve", {"end": 365}), ("bell_curve", {"mean": 4500, "spread": 800, "limit": 6000, "axis_from": 1500, "axis_to": 8000}),
            ("compound_growth", {"start": 50000, "rate": 2.5, "periods": 100}), ("stock_and_flow", {"inflow": 3000, "start": 40000, "steps": 120}),
            ("disturbance_response", {"normal": 400}), ("pendulum", {"length": 67}), ("thrown_body", {"speed": 800, "air": 0.1}), ("thrown_body", {"height": 3000, "speed": 60})]


@pytest.mark.parametrize("box_id, params", EVERYDAY)
def test_everyday_amounts_are_drawn_as_they_are(box_id, params):
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, {**cls.manifest["example"], **params})
    assert {k: p[k] for k in params} == params
    row = studio.fact_rows(cls, [p])[0]
    assert not [w for w in row["warnings"] if "draws only" in w]
    for view in ("wide", "compact"):
        with studio.seen_in(cls, view):
            assert kit.picture_problems(kit.layers(cls().build(p)), strict=True, whole=True) == []


def test_a_cut_number_and_a_mark_outside_are_said():
    assert any(w.startswith("x_max was to be 2e+06") for w in warnings("compare_curves", x_max=2e6))
    assert any("mark_x 800 lies outside the axis from 0 to 100" in w and "set x_max = 1000" in w for w in warnings("compare_curves", x_max=100, mark_x=[800]))
    assert warnings("compare_curves", x_max=1600, mark_x=[800], second="12000", first="15*x") == []
    assert any("at 9 lies outside" in w for w in warnings("tangent_slope", at=9))
    assert any("highlight is 7, but there are only 3 names" in w for w in warnings("bars", highlight=7))
    assert any("swings too often" in w for w in warnings("function_plot", expression="sin(x)", x_max=5000))
    assert not [w for w in warnings("function_plot", expression="a*sin(b*x)") if "swings" in w]


def test_where_two_curves_meet_is_written():
    words = picture_words("compare_curves", first="15*x", second="12000", x_max=1600, first_name="marża ze sprzedaży", second_name="koszty stałe")
    assert any(w.endswith("800") and w != "800" for w in words) and "800" in words, words          # on the axis, and at the place itself


def test_a_text_too_long_ends_with_a_whole_word():
    spec = {"params": {"t": kit.words("", "t", "t", max=20), "v": kit.items(["a"], "v", "v", 1, 3, max=20)}}
    p = kit.normalize(spec, {"t": "Dolne wrota się zamykają", "v": ["Dolne wrota się zamykają", "x" * 30]})
    assert p.t == "Dolne wrota się" == p["v"][0] and p["v"][1] == "x" * 20


# --- Marks that mean something -------------------------------------------------------------------

def test_names_with_a_number_are_names():
    assert warnings("bars", names=["zarobek 120 tys.", "zarobek 130 tys."], values=[109200, 116000], highlight=0) == []
    assert any("only numbers" in w for w in warnings("bars", names=["10 mln km", "100 mln km"], values=[1e7, 1e8], highlight=0))
    assert any("only numbers" in w for w in warnings("bars", names=["5 km", "7 km"], values=[5, 7], highlight=0))


def test_bars_against_one_of_them():
    given = {"names": ["siedzenie", "bieganie", "pączek"], "values": [90, 690, 330], "unit": "kcal", "against": 3, "highlight": 0}
    words = " | ".join(picture_words("bars", **given))
    assert "90 kcal (0,27×)" in words and "690 kcal (2,1×)" in words and "330 kcal (1×)" in words
    cls = SHELF.builtin["bars"]
    facts = lambda **more: cls().facts(kit.normalize(cls.manifest, {**given, **more}))["times"]     # noqa: E731
    assert facts() == "pączek = 1: siedzenie 0.273, bieganie 2.09"
    assert facts(against=0, highlight=1).startswith("siedzenie = 1:") and facts(against=0).startswith("bieganie = 1:") and facts(values=[0, 0, 0], against=0) is None


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("more", [{"against": 3}, {"marks": "both"}, {"against": 1, "marks": "mean"}])
def test_no_line_across_the_bars_runs_through_a_number(view, more):
    """The line of the measuring bar stood in the very number that was asked about."""
    cls = SHELF.builtin["bars"]
    for values in ([13.5, 19.5, 14.87], [15, 14, 16, 40], [3, 3.2, 2.9]):
        p = kit.normalize(cls.manifest, {"names": ["taniej na 45 l", "taniej na 65 l", "paliwo", "reszta"][:len(values)], "values": values, "unit": "zł", "highlight": 0, **more})
        with studio.seen_in(cls, view):
            b = cls()
            parts = b.build(p)
            xs = [b.zero + v * b.scale for on, v in ((b.by, b.by and b.by[1]), (b.means, sum(values) / len(values)), (b.medians, float(kit.np.median(values)))) if on]
            for word in (row[-1] for row in b.rows):
                assert "zł" in word.text and not word.cut
                low, high = word.get_center()[0] - word.get_width() / 2, word.get_center()[0] + word.get_width() / 2
                assert all(not low - 0.05 < x < high + 0.05 for x in xs), (view, values, word.text)
            assert kit.picture_problems(parts) == []


@pytest.mark.parametrize("box_id", ["bars", "compare_curves"])
def test_a_sketch_has_no_amounts_and_says_so(box_id):
    more = {"marks": "both", "against": 1} if box_id == "bars" else {"mark_x": [4]}
    words = picture_words(box_id, sketch=True, sketch_name="szkic", y_label="", **more)
    assert "szkic" in words
    numbers = [w for w in words if re.search(r"\d", w) and w != "g CO2/km →"]       # what the bars measure is said once
    assert numbers == ([] if box_id == "bars" else [str(n) for n in range(11)])      # only the axis of time
    assert "szkic" not in picture_words(box_id, sketch_name="szkic")


def test_stages_without_amounts_have_numbers_and_no_pies():
    cls = SHELF.builtin["process_steps"]
    stages = {"stages": ["a", "b", "c"], "changes": ["x", "y", "z"]}
    assert [w for w in picture_words("process_steps", **stages, left=[]) if w.isdigit()] == ["1", "2", "3"]
    for left in ([], [80, 50, 20]):
        p = kit.normalize(cls.manifest, {**stages, "left": left})
        discs = [m.disc for m in kit.layers(cls().build(p)) if hasattr(m, "disc")]
        # Every filled shape is a disc or a card: no slice of anything.
        filled = [m for m in kit.layers(cls().build(p)) if isinstance(m, kit.VMobject) and len(m.data) and m.get_fill_opacity() > 0.5 and not hasattr(m, "disc") and m.get_stroke_width() == 0]
        assert discs and not filled


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("count", [2, 4, 6])
def test_what_loses_nothing_keeps_its_size(view, count):
    """The size of the disc is what is left, so before and after are as large as in the stages."""
    cls = SHELF.builtin["process_steps"]
    for left in ([], [100] * count):
        for moment in (0, count):
            p = kit.normalize(cls.manifest, {"stages": list("abcdef"[:count]), "changes": list("uvwxyz"[:count]), "left": left, "moment": moment})
            with studio.seen_in(cls, view):
                sizes = {round(float(m.get_width()), 2) for m in kit.layers(cls().build(p)) if hasattr(m, "disc")}
            assert len(sizes) == 1, (left, moment, sizes)


# --- Chance --------------------------------------------------------------------------------------

def test_the_first_draw_is_a_typical_one_in_which_something_happens():
    cls = SHELF.builtin["network_spread"]
    get = lambda **q: cls().facts(kit.normalize(cls.manifest, q))      # noqa: E731
    for links, chance in ((2, 0.6), (3, 0.45), (4.5, 0.35), (5, 0.6)):
        f = get(people=50, links=links, chance=chance)
        others = sorted(get(people=50, links=links, chance=chance, draw=d)["reached"] for d in range(2, 21))
        low, high = map(int, f["from_to"].split(" - "))
        assert f["reached"] >= 2 and low <= f["usually"] <= high and abs(f["reached"] - f["usually"]) <= 1
        assert others[2] <= f["reached"] <= others[-3], (links, chance)
    # Few links are no reason for most tries to end at the first one.
    ends = [get(people=50, links=2, chance=0.6, draw=d)["reached"] for d in range(2, 21)]
    assert sum(n == 1 for n in ends) <= 4


# --- Parts of a whole ----------------------------------------------------------------------------

@pytest.mark.parametrize("view", ["wide", "compact"])
def test_parts_add_up_and_the_narrow_one_keeps_its_number(view):
    given = {"wholes": ["zarobek 120 tys.", "zarobek 130 tys."], "parts": ["12%", "zostaje", "32%"], "values": [10800, 109200, 0, 10800, 116000, 3200], "unit": "zł", "highlight": 3}
    words = picture_words("parts_of_whole", view, **given)
    assert {"3200", "120 000 zł", "130 000 zł", "116 000"} <= set(words)
    cls = SHELF.builtin["parts_of_whole"]
    f = cls().facts(kit.normalize(cls.manifest, given))
    assert f["totals"] == "zarobek 120 tys. 120000, zarobek 130 tys. 130000" and f["stressed"].endswith("130 tys. 3200") and f["missing"] == 0
    assert any("missing is 1" in w for w in warnings("parts_of_whole", **{**given, "values": given["values"][:5]}))


@pytest.mark.parametrize("highlight", [0, 1, 3, 5])
@pytest.mark.parametrize("params", [{}, {"wholes": ["old", "new"], "parts": ["waiting", "working"], "values": [8, 2, 1, 2]}])
def test_the_number_of_every_part_can_be_read(params, highlight):
    """Also where another part is stressed, and where the slider goes further than there are parts."""
    cls = SHELF.builtin["parts_of_whole"]
    p = kit.normalize(cls.manifest, {**cls.manifest["example"], **params, "highlight": highlight})
    for view in ("wide", "compact"):
        with studio.seen_in(cls, view):
            drawn = cls()
            drawn._setup(p)
            for _, y, thick, pieces, _, _ in drawn.bars:
                for _, _, color, word in pieces:
                    if word is None:
                        continue
                    ink = next(m for m in word.get_family() if len(m.get_points())).get_fill_color()
                    ground = color if word.get_center()[1] > y - thick else kit.BG
                    assert contrast(str(ink), ground) >= 4.5, f"{word.text} at {highlight}: {ink} on {ground}"
