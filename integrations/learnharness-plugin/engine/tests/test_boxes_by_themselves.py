"""What a box does by itself (returns to zero, starts at 100 %, begins as its other side) must not say something untrue,
and where it could, the line on the shelf says so."""

import numpy as np
import pytest
from conftest import SHELF, source

import box as kit
import fence
import shelf
import studio
from boxes import process
from boxes.process import color_named
from boxes.routes import Route

VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])


def ready(box_id, view="wide", versus=None, **params):
    """(the box, its parameters, every mobject of the last picture). Its layout has been looked at on the way."""
    cls = SHELF.builtin[box_id]
    p = kit.normalize(cls.manifest, params)
    with studio.seen_in(cls, view):
        b = cls()
        b.versus = versus
        parts = kit.layers(b.build(p))
        assert kit.picture_problems(parts, strict=True) == []
    return b, p, [m for part in parts for m in part.get_family()]


def words(mobs):
    return [m for m in mobs if isinstance(m, kit.Label) and m.text]


def facts(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]


# --- The line on the shelf ---------------------------------------------------------------------------

@pytest.mark.parametrize("box_id, said", [
    ("disturbance_response", ("jumps at once", "fades to zero", "Not for a lasting loss", "gradual fall")),
    ("stock_and_flow", ("not for a fixed amount leaving",)), ("tipping_point", ("Not for what goes back",)), ("route", ("lengths are fixed", "not for roads that slow down")),
    ("wave_sum", ("not for voices",)), ("compound_growth", ("ceiling",)), ("diffusion", ("not for what is pumped",)), ("bell_curve", ("not for lopsided",)), ("layers", ("means nothing",)),
    ("process_steps", ("moment k holds it",)), ("oscillator", ("not for swings that something keeps driving",)), ("ray_at_border", ("Not for lenses",)), ("bottleneck", ("starts empty",)),
])
def test_the_line_says_what_the_box_does_by_itself(box_id, said):
    m = SHELF.builtin[box_id].manifest
    line = f"{m['always']['en']} ({m.get('regime', '')})"
    assert all(part in line for part in said), line
    kit.check_manifest(m, full=True)


def test_no_box_is_offered_for_what_it_shows_wrongly():
    assert not {"phase change", "neuron firing", "neuron"} & set(SHELF.builtin["tipping_point"].manifest["good_for"])
    assert not {"software stack", "chain of command"} & set(SHELF.builtin["layers"].manifest["good_for"])


def test_the_answer_that_fades_is_a_fact():
    """A reader wrote "rises and then falls" and saw nothing wrong: now the end of it is a number."""
    assert facts("disturbance_response", span=60)["facts"]["answer_left"] == pytest.approx(0, abs=1)
    assert facts("disturbance_response", strength=0, span=60)["facts"]["answer_left"] == pytest.approx(100, abs=1)


# --- Loops and swings that begin on the other side ------------------------------------------------------

@pytest.mark.parametrize("gain, delay", [(0.6, 1), (1, 1.5), (0.3, 0)])
def test_a_loop_may_begin_below_its_target(gain, delay):
    hot, cold = (ready("feedback_loop", gain=gain, delay=delay, from_below=v)[0] for v in (False, True))
    assert np.allclose(hot.x + cold.x, 10) and cold.x[0] == 1
    assert facts("feedback_loop", gain=gain, delay=delay)["facts"] == facts("feedback_loop", gain=gain, delay=delay, from_below=True)["facts"]


@VIEWS
def test_a_swing_may_begin_downwards(view):
    b, _, mobs = ready("oscillator", view, height=-1)
    assert b.y[0] == -1
    assert SHELF.builtin["oscillator"].manifest["example"]["height"] < 0        # bad news do not lift the mood


# --- Stages --------------------------------------------------------------------------------------------

STAGES = dict(stages=["lamp", "shutter", "glass"], changes=["shines", "lets a little by", "a faint glow"], left_name="light")


def first_words(params, view="wide"):
    """What is written before anything has happened."""
    cls = SHELF.builtin["process_steps"]
    p = kit.normalize(cls.manifest, params)
    with studio.seen_in(cls, view):
        b = cls()
        b._setup(p)
        return [m.text for part in b._draw(p, 0) for m in part.get_family() if isinstance(m, kit.Label) and m.text]


def test_no_amount_before_the_first_stage_unless_it_is_given():
    assert not any("%" in w for w in first_words(dict(STAGES, left=[100, 0.1, 0.1])))
    assert "light: 100%" in first_words(dict(STAGES, left=[100, 100, 0.1, 0.1]))
    assert "light: 0%" in first_words(dict(STAGES, left=[0, 0, 0, 0]))
    never = facts("process_steps", **dict(STAGES, left=[0, 0, 0, 0]))
    assert never["facts"]["largest_loss_at"] is None and never["warnings"] == []
    assert "one more number in front" in facts("process_steps", **dict(STAGES, left=[0, 0, 0]))["warnings"][0]
    assert facts("process_steps", **dict(STAGES, left=[100, 0, 0, 0]))["facts"]["largest_loss_at"] == "lamp"


@VIEWS
def test_a_small_rest_is_not_nothing(view):
    def end(rest):
        b, _, mobs = ready("process_steps", view, **dict(STAGES, left=[100, rest, rest]))
        x, y = b.stops[-1]
        here = [m for m in mobs if len(m.data) and abs(m.get_center()[0] - x) < 0.1 and abs(m.get_center()[1] - y) < 0.1]
        return [m.get_width() for m in here if hasattr(m, "disc")], [m.text for m in here if isinstance(m, kit.Label)] + [m.text for m in words(mobs) if m.text == "0"]

    little, nothing = end(0.1), end(0)
    assert little[0] and little[0][0] > 0.2 and little[1] == []
    assert not nothing[0] and nothing[1].count("0") >= 2


@pytest.mark.parametrize("text, named", [("turns green", True), ("zielona skóra", True), ("szarość", True), ("białko", False), ("nie zielona", False), ("red and green", False), ("szarpie", False),
                                         ("soft", False), ("loses its red", False)])
def test_only_a_named_color_is_a_color(text, named):
    assert (color_named(text) is not None) == named


def test_the_thing_has_the_color_of_its_name():
    def end(**params):
        b, _, mobs = ready("process_steps", stages=["a", "b", "c"], changes=["x", "y", "z"], **params)
        return str([m for m in mobs if hasattr(m, "disc")][-1].get_fill_color()).lower()

    assert end(end_name="zielona skóra") == color_named("zielona").lower() != kit.YELLOW.lower()
    assert end(end_name="done") == end() and end() not in {c.lower() for c in kit.SERIES}
    # Light does not inherit the color of the scene it is in.
    b, _, _ = ready("process_steps", **dict(STAGES, start_name="black scene", left=[100, 0.1, 0.1]))
    assert b.tints[0] and b.tints[1] is None


@VIEWS
def test_the_film_holds_on_an_earlier_stage(view):
    b, _, mobs = ready("process_steps", view, **dict(STAGES, moment=2, end_name="grey", left=[100, 100, 0]))
    text = [m.text for m in words(mobs)]
    assert "light: 100%" in text and "a faint glow" not in text and "grey" not in text
    shade = lambda name: str(next(m for m in words(mobs) if m.text == name).submobjects[0].get_fill_color()).lower()       # noqa: E731
    assert shade("glass") == kit.MUTED.lower() and shade("shutter") != kit.MUTED.lower()


# --- Words in a tree --------------------------------------------------------------------------------------

def test_what_is_not_related_has_a_root_of_its_own():
    """Two unrelated words hung on one made-up ancestor, for the line in the catalogue did not say what a branch means."""
    b, _, _ = ready("tree", "wide", paths=["twardy > krzepki > dziarski", "patrzeć > wygląd > widok"])
    assert sum(len(level) for level in b.links) == 4 and len(b.levels[0]) == 4        # a card and its word for each of two roots, and nothing between them
    line = shelf.for_planner("tree", SHELF.builtin["tree"].manifest)
    assert "comes from" in line["line"] and "a root each" in line["always"]["en"] and "własny korzeń" in line["always"]["pl"]


@VIEWS
def test_long_words_in_a_tree_get_room_or_two_lines(view):
    paths = [f"owoc > 1: {a} > 2: {b} > daje {c}" for a, b, c in (("skoncentrowana", "skoncentrowana", "mocną barwę"), ("skoncentrowana", "matowa", "mocną barwę"), ("matowa", "skoncentrowana", "mocną barwę"),
                                                                       ("matowa", "matowa", "słabą barwę"))]
    b, _, mobs = ready("tree", view, paths=paths)
    assert not any(m.cut for m in words(mobs))
    said = [m.text.replace("- ", "") for m in words(mobs)]
    assert "1: skoncentrowana" in said and "owoc" in [m.text for m in words(mobs)], "a short word is not broken to make room"


# --- Ways ------------------------------------------------------------------------------------------------

def test_a_link_may_have_a_name():
    index = {"a": 0, "most 1": 1}
    for text, want in {"A - Most 1: bridge 40": (0, 1, 40, "bridge"), "A - Most 1: 40": (0, 1, 40, ""), "A - Most 1: 40 min": (0, 1, 40, ""), "A - Most 1: old road, 2.5": (0, 1, 2.5, "old road"),
                       "A - Most 1: bridge": (0, 1, 1, "bridge"), "A - Most 1": (0, 1, 1, ""), "A - Most 1 (3 h)": (0, 1, 3, ""), "A - Most 1: bridge 40 min": (0, 1, 40, "bridge"),
                       "A - Most 1: most nr 2, 40": (0, 1, 40, "most nr 2")}.items():
        assert Route._parse(text, index) == want, text


NAMED = dict(places=["home", "river east", "river west", "work"], links=["home - river east: bridge 40", "river east - work: ring road 45", "home - river west: ring road 45", "river west - work: bridge 40",
                                                                        "river east - river west: shortcut 1"])


@VIEWS
@pytest.mark.parametrize("broken", [0, 1, 5])
def test_the_name_of_a_link_stands_at_it(view, broken):
    b, _, mobs = ready("route", view, broken=broken, **NAMED)
    text = " | ".join(m.text for m in words(mobs))
    assert text.count("bridge") == 2 and text.count("ring road") == 2 and "shortcut" in text, text
    assert not any(m.cut for m in words(mobs))
    for number, name in b.said.items():         # nearest to its own link
        word = b.lengths[number][-1]
        gap = {k: np.hypot(*(np.maximum(np.abs(path - np.array(word.get_center()[:2])) - (word.get_width() / 2, word.get_height() / 2), 0)).T).min() for k, path in b.paths.items()}
        assert name in word.text and gap[number] <= min(gap.values()) + 0.15, (name, gap)


def test_a_name_without_room_is_told():
    names = [f"place {k}" for k in range(9)]
    links = [f"{names[k]} - {names[j]}: a very long name of this road {k + j}" for k in range(9) for j in range(k + 1, 9)][:14]
    cuts = studio.fact_rows(SHELF.builtin["route"], [dict(places=names, links=links)], words=True)[0]["cuts"]
    assert cuts and all("links[" in c for c in cuts)


# --- Numbers at the right height ------------------------------------------------------------------------------

@VIEWS
@pytest.mark.parametrize("params", [dict(first="x/100", second="45", x_max=4000, mark_x=[4000]), dict(first="10", second="12", x_max=10, mark_x=[10]), dict(first="x", second="x+3", x_max=30, mark_x=[30])])
def test_a_marked_number_is_nearest_to_its_own_dot(view, params):
    b, p, mobs = ready("compare_curves", view, **params)
    x, first, second = b._marked(p)
    ys = {v: float(b.plot.py(v)) for v in (first, second)}
    spots = {v: next(m for m in b.mark if isinstance(m, kit.Label) and m.text == kit.fmt(v)).get_center()[1] for v in ys}
    for v, other in ((first, second), (second, first)):
        assert abs(spots[v] - ys[v]) < abs(spots[v] - ys[other]), (v, spots, ys)


# --- A comparison -------------------------------------------------------------------------------------------------

def beginnings(box_id, **changed):
    cls = SHELF.builtin[box_id]
    here = kit.normalize(cls.manifest, cls.manifest["example"])
    there = kit.normalize(cls.manifest, {**cls.manifest["example"], **changed})
    return [studio.beginning(cls, a, kit.Versus(b, "a", "b", True)) for a, b in ((here, there), (there, here))]


@pytest.mark.parametrize("box_id, changed", [("route", {"broken": 0}), ("route", {"closed": "Paris"}), ("linked_records", {"changed": 0}), ("linked_records", {"changed": 1}), ("process_steps", {"moment": 2})])
def test_the_sides_of_a_comparison_differ_from_the_first_picture(box_id, changed):
    a, b = beginnings(box_id, **changed)
    assert a and a != b


def test_a_new_box_is_told_when_its_choice_shows_too_late():
    kind = '"kind": {"type": "choice", "options": ["inside", "whole"], "default": "whole", "label": {"en": "k", "pl": "k"}}'
    spec, more = '"seen": {"label": {"en": "s", "pl": "s"}}', dict(facts="return {'seen': p.kind}")
    code = "return [dot((0, 0), 1 if p.kind == 'whole' else 0.5)]"
    late = "scene.add(dot((0, 0), 0.5))\nscene.wait(1)\nscene.add(dot((0, 0), 1 if p.kind == 'whole' else 0.5))\nscene.wait(1)"
    soon = "scene.add(dot((0, 0), 1 if p.kind == 'whole' else 0.5))\nscene.wait(2)"
    for film, told in ((late, True), (soon, False)):
        cls = fence.load(source(code, animate=film, params=kind, spec=spec, **more).replace('"main": []', '"main": ["kind"]'))
        assert any("whatever kind is" in r for r in studio.example_remarks(cls)) == told


# --- The color of the thing: right, or none at all -----------------------------------------------------

@pytest.mark.parametrize("stage, change, seen", [
    ("sun", "skórka", None), ("suszenie", "liście żółkną", "żółty"), ("oven", "turns brown", "brown"), ("smażenie", "chrupiący i brązowy", "brązowy"), ("farbowanie", "na czerwono", "czerwony"),
    ("czerwone farbowanie", "schnie", "czerwony"), ("piec", "czernieje", "czarny"), ("mycie", "bieleje", "biały"), ("ripening", "goes red", "red"),
    ("wosk", "wosk na żółte", "?"), ("bath", "the rest turns red", "?"), ("farbowanie", "reszta czerwienieje", "?"), ("dyeing", "takes the dye", "?"), ("heart", "red cells arrive", "?"),
    ("czerwone farbowanie", "żółknie", "?"), ("green light", "drives on", "?"), ("sun", "the color fades", "?"), ("wosk", "wax on yellow", "?"), ("fire", "only the edges go black", "?")])
def test_what_a_stage_does_to_the_color(stage, change, seen):
    assert process.color_after(stage, change) == (process.UNSURE if seen == "?" else seen and color_named(seen))


@pytest.mark.parametrize("params", [
    # A verb of color for one part; a wax that names a color; several colors at the end: each alone leaves it open.
    dict(stages=["first dye", "wax", "second dye"], changes=["turns blue", "stays under it", "the rest turns green"]),
    dict(stages=["kąpiel", "wosk", "kąpiel"], changes=["różowieje", "wosk na różowe", "fioletowieje"]),
    dict(stages=["bath", "dry", "bath"], changes=["turns blue", "dry", "deeper"], end_name="a pattern in three colours")])
@VIEWS
def test_a_color_that_the_words_leave_open_is_drawn_nowhere(params, view):
    b, _, mobs = ready("process_steps", view, start_name="white cloth", **params)
    assert b.tints == [None] * 4 and b.end_tint is None
    named = {hex_.lower() for *_, hex_ in process.COLORS}
    assert not named & {str(m.get_fill_color()).lower() for m in mobs if hasattr(m, "disc")}


def test_a_color_that_the_words_do_tell_is_followed_to_the_end():
    b, _, _ = ready("process_steps", stages=["pick", "dry", "roast"], changes=["fresh", "żółknie", "turns brown"], start_name="green leaf")
    assert b.tints == [color_named(c) for c in ("green", "green", "yellow", "brown")] and b.end_tint == color_named("brown")


def test_a_stage_named_after_a_color_is_written_in_it():
    b, _, _ = ready("process_steps", stages=["wosk", "czerwone farbowanie", "suszenie", "green wash"], changes=["a", "b", "c", "d"])
    assert b.colors[1] == kit.RED and b.colors[3] == kit.GREEN and b.colors[0] == kit.SERIES[0]
