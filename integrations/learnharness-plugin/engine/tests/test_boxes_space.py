"""The boxes about light, ways and talks, checked against their laws written here a second time."""

import itertools
import math

import numpy as np
import pytest
from conftest import SHELF

import box as kit
import studio


def facts(box_id, **params):
    cls = SHELF.builtin[box_id]
    return cls().facts(kit.normalize(cls.manifest, params))


def warnings(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]["warnings"]


def texts(box_id, view="wide", **params):
    cls = SHELF.builtin[box_id]
    with studio.seen_in(cls, view):
        return [m.text for part in studio._parts(cls, kit.normalize(cls.manifest, params)) for m in part.get_family() if isinstance(m, kit.Label)]


# --- Light and view ---

def test_phases_come_in_their_order():
    new, first, full, last = (facts("light_and_view", place=v) for v in (0, 90, 180, 270))
    assert (new["lit_part_seen"], first["lit_part_seen"], full["lit_part_seen"], last["lit_part_seen"]) == (0, 50, 100, 50)
    # In the northern sky the growing Moon is lit on the right, the shrinking one on the left.
    assert first["lit_side"] == "right" and first["growing"] and last["lit_side"] == "left" and not last["growing"]
    assert facts("light_and_view", place=60)["lit_part_seen"] == pytest.approx(100 * (1 - math.cos(math.radians(60))) / 2, abs=0.1)


@pytest.mark.parametrize("place", [30, 90, 140, 200, 300])
def test_the_drawn_face_is_as_lit_as_it_says(place):
    cls = SHELF.builtin["light_and_view"]
    image, _ = studio.picture(cls, {"place": place, "passes_above": 3}, 1000)
    pixels = np.asarray(image).astype(int)[:, 580:]        # the right part: only the sky
    lit = np.abs(pixels - (0xF7, 0xE8, 0xB0)).max(2) < 40
    dark = np.abs(pixels - (0x39, 0x41, 0x4F)).max(2) < 20
    assert 100 * lit.sum() / (lit.sum() + dark.sum()) == pytest.approx(facts("light_and_view", place=place)["lit_part_seen"], abs=2)
    middle = lambda mask: np.nonzero(mask)[1].mean()        # noqa: E731
    assert (middle(lit) > middle(dark)) == (facts("light_and_view", place=place)["lit_side"] == "right")


def test_shadows_meet_only_on_one_line():
    assert facts("light_and_view", place=0, passes_above=0)["source_covered"] == 100 == facts("light_and_view", place=180, passes_above=0)["body_in_shadow"]
    for place, name in ((0, "source_covered"), (180, "body_in_shadow")):
        assert facts("light_and_view", place=place, passes_above=2)[name] == 0          # why there is no eclipse every month
        assert 0 < facts("light_and_view", place=place, passes_above=0.7)[name] < 100
    assert facts("light_and_view", place=180, passes_above=0)["source_covered"] == 0 == facts("light_and_view", place=0, passes_above=0)["body_in_shadow"]


def test_a_moon_in_the_shadow_is_not_called_lit():
    assert facts("light_and_view", place=180, passes_above=0)["lit_part_seen"] == 0
    assert facts("light_and_view", place=180, passes_above=3)["lit_part_seen"] == 100
    written = lambda above: " ".join(texts("light_and_view", place=180, passes_above=above))        # noqa: E731
    assert "%" not in written(0) and "100%" in written(3)


# --- A ray ---

def test_snell_and_the_last_angle():
    f = facts("ray_at_border", angle=45, first_slow=1, second_slow=1.33)
    assert math.sin(math.radians(45)) == pytest.approx(1.33 * math.sin(math.radians(f["goes_on_at"])), abs=1e-3) and f["turns_by"] > 0
    out = facts("ray_at_border", angle=48.5, first_slow=1.33, second_slow=1)
    assert out["last_angle"] == pytest.approx(48.8, abs=0.05) and not out["nothing_gets_out"] and out["turns_by"] < 0
    assert facts("ray_at_border", angle=50, first_slow=1.33, second_slow=1) == {"goes_on_at": None, "turns_by": None, "thrown_back": 100, "nothing_gets_out": True, "last_angle": 48.8}
    # Straight on glass 4% come back, and a border between equal things throws nothing back.
    assert facts("ray_at_border", angle=0, first_slow=1, second_slow=1.5)["thrown_back"] == pytest.approx(4, abs=0.01)
    assert facts("ray_at_border", angle=60, first_slow=1.4, second_slow=1.4)["thrown_back"] == 0


# --- A thrown thing ---

def test_flight_without_air_is_the_parabola():
    f = facts("thrown_body", speed=20, angle=30, gravity=10)
    assert f["lands_at"] == pytest.approx(400 * math.sin(math.radians(60)) / 10, abs=0.02) and f["highest"] == pytest.approx(5, abs=0.01)
    assert f["time"] == pytest.approx(2, abs=0.01) and f["speed_at_landing"] == pytest.approx(20, abs=0.02) and f["falls_at"] == pytest.approx(30, abs=0.1)
    assert facts("thrown_body", speed=20, angle=60, gravity=10)["lands_at"] == pytest.approx(f["lands_at"], abs=0.03)
    drop = facts("thrown_body", speed=1, angle=90, height=20, gravity=10)
    assert drop["highest"] == pytest.approx(20.05, abs=0.01) and drop["lands_at"] == pytest.approx(0, abs=1e-6)


def test_air_shortens_the_flight_and_bends_it_down():
    free, held = (facts("thrown_body", speed=30, angle=45, air=a) for a in (0, 0.3))
    assert held["lands_at"] < 0.8 * free["lands_at"] and held["falls_at"] > 50 and held["speed_at_landing"] < free["speed_at_landing"]
    fast = facts("thrown_body", speed=1, angle=0, height=100, air=0.3)      # it stops getting faster near sqrt(g / k)
    assert fast["speed_at_landing"] == pytest.approx(math.sqrt(9.81 / 0.015), rel=0.12)


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_an_angle_looks_like_that_angle(view):
    cls = SHELF.builtin["thrown_body"]
    with studio.seen_in(cls, view):
        for params in ({"angle": 45}, {"angle": 45, "height": 60}, {"angle": 45, "speed": 90}):
            b, p = cls(), kit.normalize(cls.manifest, params)
            b._setup(p)
            (x0, y0), (x1, y1) = b.plot.at(b.x[0], b.y[0]), b.plot.at(b.x[1], b.y[1])
            assert math.degrees(math.atan2(y1 - y0, x1 - x0)) == pytest.approx(45, abs=1)


# --- Ways ---

PLACES = ["A", "B", "C", "D", "E", "F"]


def shortest(links, start, goal, closed=()):
    """By trying every order of places: slow and hard to get wrong."""
    cost = {frozenset(pair): length for *pair, length in links}
    best = math.inf
    others = [v for v in PLACES if v not in (start, goal, *closed)]
    for count in range(len(others) + 1):
        for middle in itertools.permutations(others, count):
            way = [start, *middle, goal]
            best = min(best, sum(cost.get(frozenset(pair), math.inf) for pair in zip(way, way[1:])))
    return best


def test_the_way_is_the_shortest_one():
    rng = np.random.default_rng(5)
    for _ in range(25):
        pairs = [pair for pair in itertools.combinations(PLACES, 2) if rng.random() < 0.5] or [("A", "F")]
        links = [(*pair, int(rng.integers(1, 9))) for pair in pairs][:14]
        broken = int(rng.integers(0, len(links) + 1))
        f = facts("route", places=PLACES, links=[f"{a} - {b}: {v}" for a, b, v in links], broken=broken)
        left = [v for k, v in enumerate(links, 1) if k != broken]
        usual, now = shortest(links, "A", "F"), shortest(left, "A", "F")
        assert f["usual_length"] == (None if usual == math.inf else usual) and f["length"] == (None if now == math.inf else now)
        assert f["arrives"] == (now < math.inf) and f["lost_links"] == 0
        if f["length"] is not None:
            assert f["longer_by"] == now - usual and f["way"].startswith("A") and f["way"].endswith("F")


def test_links_are_read_as_people_write_them():
    for text in ("Bielsko-Biała - Łódź: 3", "bielsko-biała – łódź = 3", "Bielsko-Biała -> Łódź (3)", "Bielsko-Biała → Łódź: 3 h"):
        assert facts("route", places=["Bielsko-Biała", "Łódź"], links=[text])["length"] == 3, text
    assert facts("route", places=["Bielsko-Biała", "Łódź"], links=["Łódź - Bielsko-Biała"])["length"] == 1
    assert "exactly as in places" in warnings("route", places=["A", "B"], links=["A - B", "A - Warszawa"])[0]
    assert facts("route", places=["A", "B", "C"], links=["A - B", "B - C"], closed="B")["arrives"] is False
    assert facts("route", places=["A", "B", "C"], links=["A - B", "B - C"], start="C", goal="a")["way"] == "C > B > A"


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_a_link_never_runs_through_a_third_place(view):
    cls, rng = SHELF.builtin["route"], np.random.default_rng(2)
    with studio.seen_in(cls, view):
        for _ in range(12):
            places = [f"miejsce {k}" for k in range(int(rng.integers(3, 8)))]
            links = [f"{a} - {b}" for k, a in enumerate(places) for b in places[k + 1:] if rng.random() < 0.4][:10] or [f"{places[0]} - {places[-1]}"]
            b, p = cls(), kit.normalize(cls.manifest, {"places": places, "links": links})
            b._setup(p)
            for x, y, _, number_ in b.links:
                for k, spot in enumerate(b.spots):
                    assert k in (x, y) or not (np.abs(b.paths[number_] - spot) < b.half).all(1).any(), (places[k], links)
            # A slider that breaks a link must not move the map.
            again = cls()
            again._setup(kit.normalize(cls.manifest, {"places": places, "links": links, "broken": 1}))
            assert np.allclose(b.spots, again.spots)


# --- Talks ---

def test_what_comes_after_a_lost_message_is_not_said():
    talk = dict(sides=["A", "B"], messages=["A > B: one", "B > A: two", "A > B: three"])
    f = facts("exchange", **talk)
    assert (f["sent"], f["arrived"], f["waits"], f["last_to"]) == (3, 3, None, "B")
    f = facts("exchange", **talk, lost=2)
    assert (f["sent"], f["arrived"], f["waits"]) == (2, 1, "B") and "three" not in texts("exchange", **talk, lost=2)
    assert facts("exchange", **talk, moment=1)["sent"] == 1 and texts("exchange", **talk, moment=1).count("two") == 0
    assert "exactly as in sides" in warnings("exchange", sides=["A", "B"], messages=["A > C: one", "A > B: two"])[0]
