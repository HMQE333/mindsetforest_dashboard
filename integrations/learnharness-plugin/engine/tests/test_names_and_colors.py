"""A thing that is called red is red, what is gone is an empty outline, and one name has one color in both halves of a comparison."""

import numpy as np
import pytest
from conftest import SHELF, source

import box as kit
import fence
import hues
import studio

VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])
THEMES = pytest.mark.parametrize("theme", ["dark", "light"])


def word_of(color):
    return hues.color_word(kit.hex_to_rgb(kit.shown(color)))


def fills(parts):
    """The color words of every filled shape that is no word."""
    return {hues.color_word(c) for _, _, c, _, only_lines in kit._drawn(parts) if not only_lines}


def row(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params], words=True)[0]


@pytest.mark.parametrize("name, color", [("czerwone światło", "red"), ("red", "red"), ("brak światła", "black"), ("darkness", "black"), ("zielona herbata", "green"), ("czerwone i żółte", "grey"),
                                         ("bez czerwonego", None), ("białko", None), ("woda", None), ("podczerwień", None)])
def test_the_color_a_name_gives(name, color):
    got = hues.name_color(name)
    assert (got and hues.color_word(kit.hex_to_rgb(got))) == color


@pytest.mark.parametrize("name, gone", [("ubyło", True), ("missing half", True), ("puste miejsca", True), ("brak", True), ("brak światła", False), ("brak czasu", False), ("puste kalorie", False), ("lost heat", False)])
def test_what_is_not_there(name, gone):
    assert hues.is_gone(name) == gone


def test_only_a_name_that_is_nothing_but_a_color_is_one():
    assert all(map(hues.only_color, ("red", "czerwone światło", "farba zielona", "brak światła")))
    assert not any(map(hues.only_color, ("green tea", "biały karzeł", "czerwone i żółte", "woda")))


@THEMES
def test_parts_named_after_colors_have_them(theme):
    names = ["czerwone", "zielone", "niebieskie", "brak światła", "reszta"]
    with studio.painted(theme):
        colors = kit.named_colors(names)
        assert [word_of(c) for c in colors[:4]] == ["red", "green", "blue", "black"]
        assert word_of(colors[4]) not in ("red", "green", "blue", "black"), "the others keep away from the hues that mean something"
        # What stands back is still the same color.
        assert [word_of(kit.faded(c)) for c in colors[:3]] == ["red", "green", "blue"]


def test_without_such_names_the_palette_goes_on_as_before():
    assert kit.named_colors(["a", "b", "c"]) == kit.SERIES[:3]
    many = kit.named_colors([str(k) for k in range(8)])
    assert len(set(many)) == 8


def test_two_red_things_are_two_reds():
    one, two = kit.named_colors(["czerwone wino", "czerwone mięso"])
    assert one != two and word_of(one) == "red" and word_of(two) in ("red", "pink", "brown")


def test_one_name_has_one_color_in_both_halves():
    this, that = ["ubyło", "torf", "piasek"], ["torf", "piasek"]
    a, b = kit.named_colors(this, that), kit.named_colors(that, this)
    assert a[0] is kit.EMPTY and a[1:] == b
    c, d = kit.named_colors(["x", "y"], ["y", "z", "x"]), kit.named_colors(["y", "z", "x"], ["x", "y"])
    assert c == [d[2], d[0]] and len(set(d)) == 3


@VIEWS
def test_the_same_soil_in_a_cut_on_both_sides_and_an_outline_where_it_is_gone(view):
    cls = SHELF.builtin["cut_open"]
    this = {"ball": False, "layers": ["ubyło", "torf", "piasek"], "thick": [50, 100, 60], "unit": "cm"}
    _, _, halves = studio._sides(cls.manifest, this, {"params": {"layers": ["torf", "piasek"], "thick": [150, 60]}, "name": "dziś", "other": "dawniej"})
    tints = []
    with studio.seen_in(cls, view):
        for p, other, *_ in halves:
            b = cls()
            b.versus = other
            b._setup(p)
            tints.append(dict(zip(p.layers, b.tints)))
            if "ubyło" in p.layers:
                top = b._slab(p, 0, 1)
                assert not any(m.data["fill_rgba"][:, 3].max() > 0.05 for part in top for m in part.get_family() if len(m.data)), "nothing solid"
                assert kit._drawn(top)
    assert tints[0]["torf"] == tints[1]["torf"] and tints[0]["piasek"] == tints[1]["piasek"]


LAMPS = {"wholes": ["bez lamp", "dwie lampy"], "parts": ["czerwone", "zielone", "brak światła"], "values": [0, 0, 3, 1, 1, 1], "sketch": True}


@pytest.mark.parametrize("box_id, params, wanted", [
    ("parts_of_whole", LAMPS, {"czerwone": "red", "zielone": "green", "brak światła": "black"}),
    ("parts_of_whole", {**LAMPS, "highlight": 3}, {"czerwone": "red", "zielone": "green"}),
    ("bars", {"names": ["czerwone", "niebieskie", "zwykłe"], "values": [3, 2, 1], "unit": "nm"}, {"czerwone": "red", "niebieskie": "blue"}),
    ("compare_curves", {"first_name": "żółte", "second_name": "czerwone"}, {"żółte": "yellow", "czerwone": "red"}),
    ("sets_overlap", {"left": "żółty", "right": "niebieski"}, {"żółty": "yellow", "niebieski": "blue"}),
    ("true_size", {"names": ["czerwony", "zielony"]}, {"czerwony": "red", "zielony": "green"}),
    ("sieve_by_size", {"names": ["czerwone", "zielone", "niebieskie", "żółte"]}, {"czerwone": "red", "żółte": "yellow"}),
    ("shifted_rows", {"parts": ["czerwone", "zielone"]}, {"czerwone": "red", "zielone": "green"}),
    ("lever_balance", {"left_name": "czerwone", "right_name": "niebieskie"}, {"czerwone": "red", "niebieskie": "blue"}),
    ("population_grid", {"trait_name": "zielone", "other_name": "czerwone"}, {"zielone": "green", "czerwone": "red"})])
def test_what_the_picture_says_of_its_colors(box_id, params, wanted):
    got = row(box_id, **params)
    seen = {one["name"]: one["color"] for one in got["tints"]}
    assert {n: seen.get(n) for n in wanted} == wanted
    assert not any("name of a color" in w for w in got["warnings"])


def test_the_drawing_has_the_colors_and_not_only_the_legend():
    cls = SHELF.builtin["parts_of_whole"]
    drawn = fills(studio._parts(cls, kit.normalize(cls.manifest, LAMPS)))
    assert {"red", "green", "black"} <= drawn and not {"teal", "blue", "yellow", "pink"} & drawn


def test_traffic_lights_go_round_in_their_own_colors():
    cls = SHELF.builtin["cycle"]
    b = cls()
    b._setup(kit.normalize(cls.manifest, {"stages": ["czerwone", "zielone", "żółte"]}))
    assert [hues.color_word(card.submobjects[0].data["stroke_rgba"][0, :3]) for card in b.cards] == ["red", "green", "yellow"]


def test_what_is_gone_is_told_as_an_outline():
    got = row("cut_open", ball=False, layers=["ubyło", "torf"], thick=[1, 2])
    assert {"name": "ubyło", "color": "empty outline"} in got["tints"]


def test_a_box_that_paints_red_in_blue_is_told():
    red_in_blue = source('return [dot((0, 0), 1, BLUE), label("czerwone", 0.4, BLUE, at=(0, 2), width=4)]')
    said = studio.fact_rows(fence.load(red_in_blue), [{}], generated=True, words=True)[0]["warnings"]
    assert len(said) == 1 and "czerwone" in said[0] and "blue" in said[0]
    tea = red_in_blue.replace("czerwone", "zielona herbata")
    assert studio.fact_rows(fence.load(tea), [{}], generated=True, words=True)[0]["warnings"] == []


def test_new_boxes_may_ask_for_these_colors():
    build = 'a, b = named_colors(["czerwone", "gone"])\nsquare = [(0, 0), (2, 0), (2, 2), (0, 2)]\nreturn [part_fill(square, a), part_fill([(x + 3, y) for x, y in square], b), label("r", 0.4, ink_on(a), at=(1, 1), width=1)]'
    parts = studio._parts(fence.load(source(build)), kit.Params())
    solid = [m for part in parts[:2] for m in part.get_family() if len(m.data) and m.data["fill_rgba"][:, 3].max() > 0.05]
    assert len(solid) == 1 and "red" == hues.color_word(solid[0].data["fill_rgba"][0, :3])


@THEMES
def test_a_black_part_can_be_seen_and_read_on_any_page(theme):
    with studio.painted(theme):
        for name in ("czarna", "biała"):
            color = kit.named_colors([name])[0]
            shape = kit.part_fill([(0, 0), (1, 0), (1, 1)], color)
            assert kit._contrast(color, kit.BG) >= 1.6 or shape.data["stroke_width"].max() > 0
            assert kit._contrast(kit.ink_on(color), color) >= 4.5
            assert kit._contrast(kit.readable(color), kit.BG) >= 3 and kit._contrast(kit.seen_tone(color), kit.BG) >= 1.6
        assert np.isfinite(kit._contrast(kit.EMPTY, kit.BG))
