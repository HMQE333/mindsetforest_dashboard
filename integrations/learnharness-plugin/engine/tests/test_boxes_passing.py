"""Flow through places, generations, sealed records, stills of a motion; whole words in an analogy; axes that count whole things."""

import numpy as np
import pytest
from conftest import SHELF
from PIL import Image

import box as kit
import studio


def facts(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]


def ready(box_id, **params):
    cls = SHELF.builtin[box_id]
    b, p = cls(), kit.normalize(cls.manifest, params)
    b._setup(p)
    return b, p


def words(box_id, view="wide", **params):
    cls = SHELF.builtin[box_id]
    with studio.seen_in(cls, view):
        return [m.text for part in studio._parts(cls, kit.normalize(cls.manifest, params)) for m in part.get_family() if isinstance(m, kit.Label)]


# --- Flow ----------------------------------------------------------------------------------------

LOOP = dict(places=["a", "b", "c", "d"], closed=True, exchange=[100, 40, -140, 0], unit="W")


def test_what_is_taken_up_is_given_off():
    row = facts("flow_path", **LOOP)
    f = row["facts"]
    assert (f["taken_up"], f["given_off"], f["carries_most_after"], f["from_nowhere"]) == (140, 140, "b", 0) and row["warnings"] == []
    assert facts("flow_path", **{**LOOP, "exchange": [100, 40, -100, 0]})["warnings"]
    half = facts("flow_path", speed=0.5, **LOOP)["facts"]
    assert half["taken_up"] == 70 and half["flows"] and not facts("flow_path", speed=0, **LOOP)["facts"]["flows"]
    assert {"+100 W", "+40 W", "−140 W"} <= set(words("flow_path", **LOOP))


def test_an_open_path_gives_off_only_what_it_has():
    split = dict(places=["one", "two"], closed=False, at_start=60, exchange=[-3, -57], driven_at=0)
    f = facts("flow_path", **split)
    assert f["facts"]["left_at_end"] == 0 and f["facts"]["carries_most_after"] == "one" and not f["warnings"]
    assert facts("flow_path", **{**split, "at_start": 30})["warnings"]


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_the_stream_passes_every_place_in_order(view):
    cls = SHELF.builtin["flow_path"]
    for more in ({"closed": True}, {"closed": False}, {"closed": False, "upwards": True}):
        for n in range(2, 7):
            with studio.seen_in(cls, view):
                b, _ = ready("flow_path", places=list("abcdef"[:n]), exchange=[], **more)
            assert b.at == sorted(b.at) and len(set(b.at)) == n, (more, n)
            if more.get("upwards"):
                assert [s[0][1] for s in b.stops] == sorted(s[0][1] for s in b.stops)
            if more["closed"]:
                assert np.allclose(b.way[0], b.way[-1])


def test_only_the_place_that_drives_says_so():
    assert "pulls" in words("flow_path", driven_at=3, drive_name="pulls") and "pulls" not in words("flow_path", driven_at=0, drive_name="pulls")


# --- Generations ---------------------------------------------------------------------------------

def test_below_at_and_above_one():
    seen = {k: facts("generations", each=2, blocked=b, steps=8)["facts"] for k, b in (("grows", 0), ("stays the same", 50), ("dies out", 70))}
    assert all(f["course"] == k for k, f in seen.items())
    assert seen["grows"]["last"] == 256 and seen["grows"]["together"] == 511 and seen["dies out"]["gone_at"] == 2 and seen["grows"]["blocked_to_stop"] == 50
    assert facts("generations", each=0.5)["facts"]["blocked_to_stop"] is None


def test_the_crowd_shows_the_numbers():
    for params in (dict(each=3, steps=4), dict(each=10, blocked=90, steps=5), dict(each=2, blocked=60, start=20, steps=8), dict(each=1.3, steps=9)):
        b, p = ready("generations", **params)
        for k, (spots, counts, links, _, word) in enumerate(b.crowds):
            assert counts.sum() == int(np.floor(b.counts[k] + 0.5)) and word.text == kit.fmt(b.counts[k])
            assert not k or len(links) == len(spots)
        assert len(b.crowds) > 2
    many = words("generations", each=5, steps=9)
    assert kit.fmt(5 ** 9) in many                               # no crowd shows it, so it stands at the curve


# --- Records -------------------------------------------------------------------------------------

CHAIN = dict(entries=["a", "b", "c", "d"], changed=2, new_text="B")


def test_a_repair_moves_the_misfit_on():
    seen = [facts("linked_records", redone=k, **CHAIN)["facts"] for k in range(4)]
    assert [f["misfit_at"] for f in seen] == ["B", "c", "d", None] and [f["hang_on_it"] for f in seen] == [2, 1, 0, 0]
    assert [f["fits_itself"] for f in seen] == [False, False, False, True]
    assert seen[3]["to_redo"] == 3 and not seen[3]["fits_copy"] and seen[0]["fits_copy"]
    whole = facts("linked_records", entries=["a", "b"], changed=0)["facts"]
    assert whole["fits_itself"] and whole["fits_copy"] and whole["to_redo"] == 0
    assert facts("linked_records", entries=["a", "b"], changed=1, new_text="a")["facts"]["fits_itself"]        # nothing was altered


def test_marks_come_from_the_words():
    import sys
    seal = sys.modules["board_boxes_records"].seal
    assert seal("a", "") == seal("a", "") and len({seal(f"entry {k}", "") for k in range(300)}) > 290
    assert seal("a", "XYZ") != seal("a", "XYW")


# --- Stills --------------------------------------------------------------------------------------

def test_too_few_stills_show_another_motion():
    f = facts("samples", stills=8, swings=7)["facts"]
    assert f["false_motion"] and f["seems_to_swing"] == 1
    b, p = ready("samples", stills=8, swings=7, seconds=2)
    assert b.y == pytest.approx(np.cos(2 * np.pi * 1 * b.t))     # exactly what a motion of one swing would leave
    fine = facts("samples", stills=24, swings=1)["facts"]
    assert not fine["false_motion"] and fine["largest_jump"] < 14 < 50 < facts("samples", stills=5, swings=1)["facts"]["largest_jump"]
    assert fine["count"] == 48 and fine["each_lasts"] == pytest.approx(1 / 24, abs=1e-3)


# --- Words of an analogy (ux0) -------------------------------------------------------------------

ANALOGY = dict(title="", known="ogrzewanie w starym domu", new="Dlaczego woda w jeziorze zamarza od góry?",
               known_parts=["czujnik temperatury w salonie", "piec na węgiel w piwnicy", "ustawione 21 stopni", "rura między kaloryferami"],
               new_parts=["gęstość wody przy 4 stopniach", "zimne powietrze nad taflą", "warstwa lodu, która izoluje", "czas potrzebny do wychłodzenia"],
               links=["mierzy odchylenie", "zabiera ciepło z góry", "utrzymuje poziom", "opóźnia zmianę"],
               breaks="Piec dostaje polecenie i działa celowo, a jezioro niczego nie pilnuje: lód powstaje dlatego, że lżejsza zimna woda zostaje na górze.")


def test_ordinary_polish_parts_are_whole():
    for pairs in (2, 3, 4):
        p = {k: v[:pairs] if isinstance(v, list) else v for k, v in ANALOGY.items()}
        row = studio.fact_rows(SHELF.builtin["analogy_bridge"], [p], words=True)[0]
        assert row["cuts"] == [] and row["params"]["known_parts"] == p["known_parts"] and row["params"]["new"] == p["new"]
        for view in ("wide", "compact"):
            seen = " ".join(words("analogy_bridge", view, **p)).replace("- ", "")
            assert all(part.replace("- ", "") in seen for part in (*p["known_parts"], *p["new_parts"], p["known"], p["new"], p["breaks"])), view
        assert not pairs == 3 or all(link in " ".join(words("analogy_bridge", "compact", **p)) for link in p["links"])


def test_a_list_told_to_be_empty_stays_empty():
    """The words of the box's own example came back into the learner's picture."""
    assert not {"pushes", "limits", "moves"} & set(words("analogy_bridge", known_parts=["a", "b"], new_parts=["c", "d"], links=[]))
    assert kit.normalize(SHELF.builtin["sets_overlap"].manifest, {"both": []})["both"] == []
    assert kit.normalize(SHELF.builtin["cycle"].manifest, {"stages": []})["stages"] == ["plan", "do", "check", "adjust"]


# --- Axes ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("highest", [61, 90, 98, 99, 99.6, 100])
def test_a_share_has_an_axis_to_a_hundred(highest):
    values = np.linspace(0, highest, 50)
    assert kit.steady_range(values, zero=True)[1] == 100 or highest < 75
    assert kit.steady_range(values, zero=True)[1] <= 100 and kit.steady_range(values / 100)[0] == 0
    assert kit.steady_range(values / 100, zero=True)[1] <= 1


def test_an_axis_still_moves_in_steps():
    assert kit.steady_range([0, 101], zero=True)[1] > 101 and kit.steady_range([-3, 7])[0] <= -3 and kit.steady_range([20, 80])[0] < 20


def test_whole_things_are_counted_in_whole_steps():
    for lo, hi in ((1, 12), (0, 10), (0, 7), (0, 24), (1900, 1925), (0, 50)):
        for count in range(1, 9):
            ticks = kit.nice_ticks(lo, hi, count)
            assert all(float(t).is_integer() for t in ticks), (lo, hi, count, ticks)
    assert kit.nice_ticks(1, 12, 4) == [3, 6, 9, 12] and kit.nice_ticks(0, 100, 4) == [0, 25, 50, 75, 100] and kit.nice_ticks(0, 1, 4)[1] == 0.25
    months = dict(first="10 - 11*cos(2*pi*(x-1)/12)", second="9 - 8*cos(2*pi*(x-2)/12)", x_min=1, x_max=12, x_label="miesiąc")
    for view in ("wide", "compact"):
        assert not {"2.5", "7.5"} & set(words("compare_curves", view, **months))


def test_the_decisive_place_is_marked():
    p = dict(first="100*(1 - 0.9^x)", second="50", x_min=0, x_max=20, mark_x=[10])
    f = facts("compare_curves", **p)["facts"]
    assert f["first_marked"] == pytest.approx(65.132, abs=0.001) and f["second_marked"] == 50
    for view in ("wide", "compact"):
        assert {"65.1", "50"} <= set(words("compare_curves", view, **p)) and "65.1" not in words("compare_curves", view, **{**p, "mark_x": []})
    assert facts("compare_curves", **{**p, "mark_x": [40]})["facts"]["first_marked"] is None


def test_both_curves_go_by_their_own_names():
    got = studio.fact_rows(SHELF.builtin["compare_curves"], [dict(first_name="morze", second_name="ląd", y_label="stopnie")], course=True)[0]["course"]
    assert {c["name"] for c in got} == {"morze", "ląd"}


# --- Two halves ----------------------------------------------------------------------------------

@pytest.mark.parametrize("view", ["wide", "compact"])
def test_the_side_named_first_can_stand_first(view):
    cls = SHELF.builtin["bars"]
    this, that = {"names": ["a"], "values": [9]}, {"values": [2]}
    compare = {"params": that, "name": "one", "other": "two"}
    before = np.asarray(studio.picture(cls, this, 640, view=view, compare=compare)[0]).astype(int)
    named = np.asarray(studio.picture(cls, this, 640, view=view, compare={**compare, "first": "name"})[0]).astype(int)
    a, b = np.split(before, 2, axis=1 if view == "wide" else 0)
    c, d = np.split(named, 2, axis=1 if view == "wide" else 0)
    inside = (slice(4, -4), slice(4, -4))
    assert np.abs(a - d)[inside].mean() < 0.5 and np.abs(b - c)[inside].mean() < 0.5 and np.abs(a - c)[inside].mean() > 1
    with pytest.raises(ValueError, match="first"):
        studio.picture(cls, this, 640, compare={**compare, "first": "left"})


def test_a_film_has_the_same_order(tmp_path):
    import subprocess

    import headless
    cls, compare = SHELF.builtin["tipping_point"], {"params": {"push": 0.2}, "name": "one", "other": "two", "first": "name"}
    out = str(tmp_path / "a.mp4")
    seconds, p = studio.film(cls, {"push": 0.9}, out, view="wide", compare=compare)
    last = str(tmp_path / "a.png")
    subprocess.run([headless.ffmpeg_path(), "-y", "-loglevel", "error", "-ss", f"{seconds - 0.1:.2f}", "-i", out, "-frames:v", "1", last], check=True)
    film = Image.open(last).convert("RGB")
    still, _ = studio.picture(cls, p, film.width, view="wide", compare=compare)
    assert np.abs(np.asarray(film).astype(int) - np.asarray(still.resize(film.size)).astype(int)).mean() < 5


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_the_name_of_a_side_keeps_clear_of_the_dots(view):
    """The name over a flat curve touched the first dots of the rising one."""
    cls = SHELF.builtin["generations"]
    params = {"each": 2, "steps": 5, "start": 1}
    compare = {"params": {"blocked": 50}, "name": "bez sprawdzania", "other": "połowa sprawdza"}
    with studio.seen_in(cls, view):
        b, p = cls(), kit.normalize(cls.manifest, params)
        b.versus = kit.Versus(kit.normalize(cls.manifest, {**params, **compare["params"]}), compare["name"], compare["other"])
        b._setup(p)
        names = [m for m in [*b.names.still, *b.names._own] if isinstance(m, kit.Label)]
        assert len(names) == 2
        for name in names:
            (x0, y0), (x1, y1) = name.get_corner((-1, -1, 0))[:2], name.get_corner((1, 1, 0))[:2]
            for x, y in zip(b.x, b.counts):
                at = b.plot.at(x, y)
                away = np.hypot(max(x0 - at[0], at[0] - x1, 0), max(y0 - at[1], at[1] - y1, 0))
                assert away >= 0.1, (name.text, x, away)
