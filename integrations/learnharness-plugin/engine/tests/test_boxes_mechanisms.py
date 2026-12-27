"""The boxes that draw how a thing works in space, held against numbers worked out here a second time."""

import math

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio

VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])


def facts(box_id, **params):
    cls = SHELF.builtin[box_id]
    return cls().facts(kit.normalize(cls.manifest, params))


def drawn(box_id, view="wide", **params):
    """(the box with its last picture made, every mobject of it, the words)."""
    cls = SHELF.builtin[box_id]
    b = cls()
    with studio.seen_in(cls, view):
        parts = kit.layers(b.build(kit.normalize(cls.manifest, params)))
    mobs = [m for part in parts for m in part.get_family()]
    return b, mobs, [m.text for m in mobs if isinstance(m, kit.Label)]


def colored(mobs, color, width):
    return [m for m in mobs if not isinstance(m, kit.Label) and len(m.data) and str(m.get_stroke_color()).lower() == str(color).lower() and m.data["stroke_width"].max() == width]


# --- a key and its pins -------------------------------------------------------------------------

KEY = dict(profile=[3, 7, 5, 2], needed=[3, 7, 5, 2])


@VIEWS
def test_one_wrong_tooth_stops_the_lock(view):
    assert facts("lifted_parts", **KEY) == {"on_line": 4, "parts": 4, "too_high": None, "too_low": None, "free": True}
    assert facts("lifted_parts", **KEY, odd=2, off_by=0.5) == {"on_line": 3, "parts": 4, "too_high": "2", "too_low": None, "free": False}
    assert facts("lifted_parts", **KEY, odd=3, off_by=-2)["too_low"] == "3"
    b, mobs, words = drawn("lifted_parts", view, **KEY, odd=2, off_by=2)
    assert "stuck" in words and "turns" not in words
    joints = sorted(((float(m.get_center()[0]), float(m.get_center()[1])) for color in (kit.GREEN, kit.RED) for m in colored(mobs, color, 6)))
    assert [round((y - b.line) / b.unit, 2) for _, y in joints] == [0, 2, 0, 0]         # as far off the line as the tooth is wrong


def test_a_part_rests_on_the_profile_all_the_way_in():
    b, _, _ = drawn("lifted_parts", **KEY)
    assert (b._under(b.has, 0) == 0).all() and list(b._under(b.has, 100)) == [3, 7, 5, 2]
    heights = np.array([b._under(b.has, v) for v in range(101)])
    assert heights[:, 0].max() == 7                 # the first pin rides over the highest tooth that passes under it
    assert not any(facts("lifted_parts", **KEY, pushed=v)["free"] for v in range(0, 99, 7))


def test_no_pin_leaves_the_lock_however_wrong_the_key():
    wrong = dict(profile=[10, 10], needed=[0, 5])
    b, _, _ = drawn("lifted_parts", **wrong)
    p = kit.normalize(SHELF.builtin["lifted_parts"].manifest, wrong)
    assert max(float(m.get_corner((1, 1, 0))[1]) for m in b._draw(p, 100) if not isinstance(m, kit.Label)) <= b.lock.y1 + 0.05


# --- places on a map ----------------------------------------------------------------------------

def on_land(x, y):
    import sys
    lands = sys.modules[SHELF.builtin["places_on_map"].__module__]._coast()["land"]
    inside = 0
    for path in lands:
        a, b = path[:-1], path[1:]
        cross = (a[:, 1] > y) != (b[:, 1] > y)
        inside += int((x < a[cross, 0] + (y - a[cross, 1]) / (b[cross, 1] - a[cross, 1]) * (b[cross, 0] - a[cross, 0])).sum())
    return inside % 2 == 1


def test_the_coast_is_that_of_the_earth():
    for name, x, y in (("Warsaw", 21, 52.2), ("Madrid", -3.7, 40.4), ("Cairo", 31.2, 29.9), ("Denver", -105, 39.7), ("Alice Springs", 133.9, -23.7), ("Kazan", 49.1, 55.8), ("Milan", 9.2, 45.5)):
        assert on_land(x, y), name
    for name, x, y in (("Atlantic", -40, 30), ("Baltic", 19, 56), ("Tyrrhenian Sea", 12, 40), ("Pacific", -150, 10), ("Black Sea", 34, 43), ("Bay of Bengal", 88, 15)):
        assert not on_land(x, y), name


def test_distances_and_directions():
    trip = dict(places=["Warsaw", "Krakow", "Vienna"], east=[21.01, 19.94, 16.37], north=[52.23, 50.06, 48.21])
    f = facts("places_on_map", **trip)
    assert f["straight_km"] == pytest.approx(252 + 333, abs=8) and f["longest_leg"] == "Krakow - Vienna" and f["heads"] == "southwest"
    assert facts("places_on_map", **trip, came_from=[0, 1, 1])["straight_km"] == pytest.approx(252 + 556, abs=8)
    assert facts("places_on_map", **trip, came_from=[0, 0, 0])["straight_km"] == 0          # three starts of their own
    assert facts("places_on_map", **{**trip, "north": [52, 50]})["without_spot"] == 1
    assert facts("places_on_map", **trip, moment=2)["last"] == "Krakow"
    over = facts("places_on_map", places=["Tokyo", "San Francisco"], east=[139.7, -122.4], north=[35.7, 37.8])
    assert over["heads"] == "east" and over["straight_km"] == pytest.approx(8270, abs=40)


@VIEWS
def test_places_lie_where_they_lie_and_no_word_hides_one(view):
    b, mobs, words = drawn("places_on_map", view, places=["Rome", "Naples", "Bari", "Palermo"], east=[12.5, 14.27, 16.87, 13.36], north=[41.9, 40.85, 41.12, 38.12], when=["1", "2", "3", "4"])
    x, y = b.at.T
    assert (y[0] - y[3]) / (x[2] - x[0]) == pytest.approx((41.9 - 38.12) / ((16.87 - 12.5) * math.cos(math.radians((41.9 + 38.12) / 2))), rel=0.01)
    assert set(words) >= {"Rome", "Naples", "Bari", "Palermo", "4"}
    for word in (m for m in mobs if isinstance(m, kit.Label) and len(m.submobjects)):
        gap = np.abs(b.at - word.get_center()[:2]) - np.array([word.get_width(), word.get_height()]) / 2
        assert (gap.max(1) > 0.05).all(), f"{word.text} hides a place"
    field = b.field
    for m in mobs:              # land and coast end at the edge of the map
        if not isinstance(m, kit.Label) and len(m.data):
            assert m.get_corner((-1, -1, 0))[0] >= field.x0 - 0.06 and m.get_corner((1, 1, 0))[0] <= field.x1 + 0.06


def test_borders_only_when_asked_for():
    inland = dict(places=["Prague", "Vienna"], east=[14.4, 16.4], north=[50.1, 48.2])
    thin = [len(colored(drawn("places_on_map", **inland, borders=on)[1], kit.MUTED, 1.5)) for on in (False, True)]
    assert thin == [0, 1]


# --- the height of the sun ----------------------------------------------------------------------

@pytest.mark.parametrize("latitude, day, height, hours", [(52.2, 172, 61.2, 16.5), (52.2, 355, 14.4, 7.5), (0, 81, 90, 12), (70, 355, -3.4, 0), (70, 172, 43.4, 24), (-34, 355, 79.4, 14.3), (23.4, 172, 90, 13.5)])
def test_the_sun_stands_where_an_almanac_has_it(latitude, day, height, hours):
    f = facts("sun_height", latitude=latitude, day=day)
    assert f["noon_height"] == pytest.approx(height, abs=0.5) and f["daylight"] == pytest.approx(hours, abs=0.3)
    assert f["light"] == pytest.approx(100 * max(math.sin(math.radians(height)), 0), abs=0.8)


@VIEWS
def test_both_panels_show_the_same_angle(view):
    for latitude, day in ((52, 172), (52, 355), (-20, 40)):
        b, _, _ = drawn("sun_height", view, latitude=latitude, day=day)
        p = kit.normalize(SHELF.builtin["sun_height"].manifest, {"latitude": latitude, "day": day})
        spot = next(m for m in b._globe(p, day) if str(getattr(m, "disc", "")) == kit.ORANGE).get_center()[:2]
        up = (spot - b.c) / b.r
        assert 90 - math.degrees(math.acos(-up[0])) == pytest.approx(facts("sun_height", latitude=latitude, day=day)["noon_height"], abs=0.3)
    assert facts("sun_height", tilt=0, day=172)["noon_height"] == facts("sun_height", tilt=0, day=355)["noon_height"]       # no tilt, no seasons


# --- two ways -----------------------------------------------------------------------------------

FIFTHS = dict(times=True, start=1, first_step=2, first_count=7, second_step=1.5, second_count=12)


@VIEWS
def test_a_gap_too_small_to_see_is_seen(view):
    f = facts("two_ways", **FIFTHS)
    assert (f["first_end"], f["second_end"]) == (128, pytest.approx(1.5 ** 12)) and f["gap_share"] == pytest.approx(1.364, abs=0.001) and not f["meet"]
    b, mobs, words = drawn("two_ways", view, **FIFTHS)
    assert colored(mobs, kit.RED, 10)[0].get_width() > 3
    assert abs(b.points[0][-1] - b.points[1][-1]) < 0.1         # on the way itself nobody would tell them apart
    assert any("2⁷ = 128" in w for w in words)


def test_ways_that_meet_and_ways_that_do_not():
    assert facts("two_ways", first_step=4, first_count=6, second_step=6, second_count=4)["meet"]
    year = facts("two_ways", first_step=365, first_count=4, second_step=365.25, second_count=4)
    assert year["gap"] == 1 and year["further"] == "second way"
    _, mobs, words = drawn("two_ways", first_step=10, first_count=2, second_step=10, second_count=5)
    assert len(colored(mobs, kit.RED, 10)) == 1 and "20" not in words       # a large gap needs no magnifier
    b, _, _ = drawn("two_ways", first_step=0.1, first_count=3, second_step=0.3, second_count=1)
    assert b.meet               # 0.1 + 0.1 + 0.1 of a computer is still 0.3


# --- one recipe for two texts ---------------------------------------------------------------------

def test_one_letter_changes_about_half_of_the_pattern():
    other = [facts("same_recipe", first_text=text, second_text=text, typo=k)["other_cells"] for text in ("blue horse 7", "Zażółć gęślą", "a") for k in range(1, len(text) + 1)]
    assert 9 < np.mean(other) < 15 and min(other) >= 3
    assert facts("same_recipe", first_text="a", second_text="a") == {"same": True, "other_cells": 0, "other_letters": 0, "text_kept": True}


@VIEWS
def test_only_the_patterns_are_compared(view):
    login = dict(first_text="kot", second_text="kot", forgotten=True, added="x9", same_name="in", other_name="out")
    b, mobs, words = drawn("same_recipe", view, **login)
    assert "in" in words and "out" not in words and "? + x9" in words and "kot + x9" in words      # what was kept is not the word
    crosses = [m for m in colored(mobs, kit.RED, 5)]
    assert not crosses
    b, mobs, words = drawn("same_recipe", view, **login, typo=1)
    assert "out" in words and b.differ.sum() == facts("same_recipe", **login, typo=1)["other_cells"]
    plain = drawn("same_recipe", view, **{**login, "added": ""})[0]
    assert (plain.bits[0] != b.bits[0]).any()       # the salt goes into the pattern
