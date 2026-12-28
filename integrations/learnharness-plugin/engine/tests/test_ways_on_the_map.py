"""Straight is straight, a ship stays on the water, and a name stands at its place."""

import sys

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio

CLS = SHELF.builtin["places_on_map"]
VIEWS = pytest.mark.parametrize("view", ["wide", "compact"])
TWO = {"places": ["Poland", "Sudan"], "east": [21, 32], "north": [52, 15]}
SPICE = {"places": ["Goa", "Lisbon"], "east": [73.8, -9.1], "north": [15.5, 38.7], "sea": [2]}
CROWD = {"places": ["Amsterdam", "Londyn", "Hamburg", "Praga", "Kopenhaga", "Bruksela", "Wiedeń", "Warszawa", "Kanton"], "east": [4.9, -0.1, 10, 14.4, 12.6, 4.4, 16.4, 21, 113], "north": [52.4, 51.5, 53.5, 50.1, 55.7, 50.8, 48.2, 52.2, 23]}


def ready(view="wide", **params):
    p = kit.normalize(CLS.manifest, params)
    with studio.seen_in(CLS, view):
        b = CLS()
        b._setup(p)
    return b, p


def bow(way):
    """How far a line leaves the straight one between its ends, as a share of it."""
    a, b = way[0], way[-1]
    d = (b - a) / np.hypot(*(b - a))
    return float(np.abs((way - a) @ np.array([-d[1], d[0]])).max() / np.hypot(*(b - a)))


@VIEWS
def test_a_line_is_straight(view):
    b, _ = ready(view, **TWO)
    assert bow(b._path(1)) < 1e-6
    b, _ = ready(view, places=["a", "b", "c", "d"], east=[0, 10, 20, 12], north=[40, 50, 42, 30])
    assert max(bow(b._path(k)) for k in (1, 2, 3)) < 1e-6


def test_there_and_back_are_two_lines():
    b, _ = ready(places=["a", "b", "a"], east=[0, 10, 0], north=[40, 50, 40])
    one, two = b._path(1), b._path(2)
    assert 0.02 < bow(one) < 0.12 and np.hypot(*(one[len(one) // 2] - two[len(two) // 2])) > 0.2
    # And a leg over ground that another one has gone already.
    b, _ = ready(places=["a", "b", "c", "d"], east=[0, 20, 5, 15], north=[45, 45, 60, 45], came_from=[0, 1, 1, 1])
    assert bow(b._path(1)) < 1e-6 < bow(b._path(3))


def on_land(points):
    module = sys.modules[CLS.__module__]
    out = np.zeros(len(points), bool)
    for path in module._coast()["land"]:
        a, b = path[:-1], path[1:]
        x, y = ((points[:, 0] + 180) % 360 - 180)[:, None], points[:, 1, None]
        cross = (a[:, 1] > y) != (b[:, 1] > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            out ^= (cross & (x < a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1]))).sum(1) % 2 == 1
    return out


@pytest.mark.parametrize("places", [((118.1, 24.5), (4.9, 52.4)), ((12.3, 45.4), (35.1, 32.9)), ((30.7, 46.5), (-74, 40.7)), ((139.7, 35.7), (-122.4, 37.8)), ((18.6, 54.4), (0, 51.5)), ((0, 51.5), (151, -33.9))])
def test_a_ship_goes_over_water(places):
    (x0, y0), (x1, y1) = places
    b, p = ready(places=["a", "b"], east=[x0, x1], north=[y0, y1], sea=[2])
    way = b.ways[1]
    assert b.sea == {1} and len(way) > 3 and np.allclose(way[0][1], y0) and np.allclose(way[-1][1], y1)
    fine = np.concatenate([a + (c - a) * np.linspace(0, 1, 2 + int(4 * np.hypot(*(c - a))))[:, None] for a, c in zip(way[1:-1], way[2:-1])])
    assert on_land(fine).mean() < 0.04, "a corner of a cape at most"
    assert b._path(1) is not None and np.abs(np.diff(way[:, 0])).max() < 180


def test_round_the_cape_until_there_are_canals():
    before, after = (ready(**SPICE, canals=c)[0].ways[1] for c in (False, True))
    assert before[:, 1].min() < -33 and after[:, 1].min() > 8
    km = [studio.fact_rows(CLS, [{**SPICE, "canals": c}])[0]["facts"]["straight_km"] for c in (False, True)]
    assert 16000 < km[0] < 21000 and 9000 < km[1] < 12000
    assert studio.fact_rows(CLS, [{**SPICE, "sea": []}])[0]["facts"]["straight_km"] < 8500


@VIEWS
def test_by_sea_looks_different_and_says_so(view):
    def lines(**params):
        b, p = ready(view, places=["a", "b", "c"], east=[0, 10, 30], north=[40, 50, 60], **params)
        return b, [m for m in b._draw(p, 3) if isinstance(m, kit.VMobject)], [m.text for part in b.base for m in part.get_family() if isinstance(m, kit.Label)]
    b, sea, words = lines(sea=[2], sea_name="morzem")
    assert "morzem" in words and any(len(m.get_subpaths()) > 3 for part in sea for m in part.get_family() if len(m.data))
    b, _, words = lines(sea_name="morzem")
    assert "morzem" not in words and not b.sea


@VIEWS
def test_names_stand_at_their_places_or_have_a_number(view):
    b, p = ready(view, **CROWD)
    assert all(b.names), "nobody is left without a name"
    for k in range(b.n):
        plate = next(m for m in b.names[k] if not isinstance(m, kit.Label) and m.data["fill_rgba"][:, 3].max() > 0.5)
        (x0, y0), (x1, y1) = plate.get_corner((-1, -1, 0))[:2], plate.get_corner((1, 1, 0))[:2]
        x, y = b.at[k]
        assert np.hypot(max(x0 - x, x - x1, 0), max(y0 - y, y - y1, 0)) < (1.0 if k not in b.listed else 2.6)
    words = " | ".join(m.text for names in b.names for m in names if isinstance(m, kit.Label))
    assert all(name in words for name in CROWD["places"])
    if view == "compact":
        assert b.listed and "1 = " in words


def test_a_ship_to_nowhere_is_told():
    told = lambda **more: studio.fact_rows(CLS, [{**SPICE, **more}])[0]["warnings"]        # noqa: E731
    assert told() == []
    assert len(told(sea=[1])) == 1 and len(told(sea=[2, 7])) == 1 and "7" in told(sea=[2, 7])[0] and "real map" in told(earth=False)[0]
