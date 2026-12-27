"""What the engine tells a planner and an author about a picture: cut words, empty names, courses of curves, a readable table,
and layouts that only break while the film runs."""

import numpy as np
import pytest
from conftest import SHELF, source

import box as kit
import fence
import studio
from tools.room import cuts as cut_words, full


def row(box_id, **params):
    options = {k: params.pop(k) for k in ("words", "course") if k in params}
    return studio.fact_rows(SHELF.builtin[box_id], [params], **options)[0]


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id", sorted(SHELF.builtin))
def test_what_the_manifest_promises_fits(box_id, view):
    """Every text as long as its `max` says, in ordinary Polish words, every list full, all at once: nothing is cut and nothing collides."""
    cls = SHELF.builtin[box_id]
    for name, spec in cls.manifest["params"].items():
        assert spec.get("item") != "text" or "max" in spec, f"{name} does not say how long its texts may be"
    for seed in range(3):
        texts = full(cls.manifest, seed=seed)
        for numbers in ({}, *studio.extremes(cls.manifest)):
            params = {**texts, **{n: v for n, v in numbers.items() if cls.manifest["params"][n]["type"] in ("number", "int")}}
            assert cut_words(cls, params, view) == [], params
            with studio.seen_in(cls, view):
                assert kit.picture_problems(studio._parts(cls, kit.normalize(cls.manifest, params)), strict=True) == [], params


def test_long_words_break_between_syllables():
    import text
    parts = {w: [w[:k] + "-" + w[k:] for k in text.syllable_ends(w)] for w in ("wschodniosłowiański", "przyciąganie", "sprzężenie", "cat")}
    assert "wschodnio-słowiański" in parts["wschodniosłowiański"] or "wschodnios-łowiański" in parts["wschodniosłowiański"]
    assert "przy-ciąganie" in parts["przyciąganie"] and "przycią-ganie" in parts["przyciąganie"]
    assert not {"wschodn-iosłowiański"} & set(parts["wschodniosłowiański"]) and not {"pr-zyciąganie", "przyc-iąganie"} & set(parts["przyciąganie"])
    assert parts["cat"] == []
    mob = kit.label("wschodniosłowiańskie", 0.34, width=2.0, lines=3)
    assert not mob.cut and "-" in mob.text


def test_a_broken_word_leaves_no_two_letters_alone():
    pieces = kit.label("bezgrzebieniowce", 0.36, width=2.5, lines=2)
    assert not pieces.cut and min(map(len, pieces.text.split("- "))) > 5, pieces.text


def test_a_word_is_broken_before_words_are_lost():
    tight = kit.label("po wschodnich krajach", 0.34, width=1.85, lines=2)
    assert not tight.cut and "wschod-" in tight.text
    assert kit.label("nad morzem", 0.34, width=1.85, lines=2).text == "nad morzem"


def test_a_plan_learns_which_words_are_cut():
    long = "poziom cukru na czczo rano u zdrowego człowieka przed śniadaniem"
    cls = type("Tight", (SHELF.builtin["tipping_point"],), {})
    cls.manifest = {**cls.manifest, "params": {**cls.manifest["params"], "after_name": kit.words("x", "a", "a", max=80)}}
    found = studio.fact_rows(cls, [{"after_name": long}], words=True)[0]["cuts"]
    assert len(found) == 1 and found[0].startswith("cut in the picture (compact view): after_name") and "characters there" in found[0]
    fits = int(found[0].split("at most ")[1].split()[0])
    assert 10 < fits < len(long)
    assert row("tipping_point", after_name="wypalenie", words=True)["cuts"] == [] and "cuts" not in row("tipping_point")


def test_a_path_is_never_shortened_by_a_branch():
    """Four full parts pass the limit of the whole path, or its last branch would vanish; a part that is too long is told by itself."""
    from tools.room import PART, polish
    spec = SHELF.builtin["tree"].manifest["params"]["paths"]
    assert f"at most {PART} characters" in spec["label"]["en"] and f"do {PART} znak" in spec["label"]["pl"]
    paths = [" > ".join(polish(PART - 1, seed=i * (d > 1) + d) + str(i if d > 1 else 0) for d in range(4)) for i in range(8)]
    assert all(len(p) <= spec["max"] for p in paths)
    whole = row("tree", paths=paths, words=True)
    assert whole["cuts"] == [] and whole["facts"]["levels"] == 4 and whole["facts"]["ends"] == 8
    long = "bardzo długa nazwa gałęzi, która nie ma na siebie dość miejsca"
    found = row("tree", paths=[f"języki > polski > {long}", *(f"języki > gałąź {i} > liść {i}" for i in range(7))], words=True)["cuts"]
    assert len(found) == 1 and f'paths[1] "{long}"' in found[0]


def test_a_cut_names_the_views_that_cut():
    cls = type("Tight", (SHELF.builtin["tipping_point"],), {})
    cls.manifest = {**cls.manifest, "params": {**cls.manifest["params"], "after_name": kit.words("x", "a", "a", max=200)}}
    views = {n: studio.fact_rows(cls, [{"after_name": "poziom cukru we krwi rano " * n}], words=True)[0]["cuts"][0].split("(")[1].split(")")[0] for n in (2, 6)}
    assert views == {2: "compact view", 6: "both views"}


def test_every_cut_is_told_at_once():
    """Two levels of one path were cut, one was told, and the other cost another round (606)."""
    long = "nadzwyczajnie długa nazwa numer"
    found = row("tree", paths=[f"całość > {long} jeden > {long} dwa > x", *(f"całość > część {i} > kawałek {i} > koniec {i}" for i in range(7))], words=True)["cuts"]
    assert {"jeden", "dwa"} <= {w for note in found for w in note.replace('"', " ").split()} and len(found) == 2, found
    # The whole name of a card, not what stands behind its colon.
    found = row("tree", paths=[f"całość > 1: {long} > 2: {long} > x", *(f"całość > część {i} > kawałek {i} > koniec {i}" for i in range(7))], words=True)["cuts"]
    assert [f'"{k}: {long}"' in note for k, note in enumerate(found, 1)] == [True, True], found


def test_a_link_holds_the_longest_names():
    p = SHELF.builtin["route"].manifest["params"]
    assert 2 * p["places"]["max"] + len(" - ") + len(": 100000.5 godzin") <= p["links"]["max"]
    q = SHELF.builtin["exchange"].manifest["params"]
    assert 2 * q["sides"]["max"] + len(" > : ") + 40 <= q["messages"]["max"]


def test_names_that_only_repeat_the_values_are_noticed():
    """A ruler that says "10 mln km" beside 10 000 000 names nothing (finding board4)."""
    empty = row("scale_ladder", names=["1 mln km", "10 mln km", "10 bilionów km"], values=[1e6, 1e7, 1e13], unit="km")
    assert any("only numbers" in w for w in empty["warnings"])
    assert any("only numbers" in w for w in row("scale_ladder", names=["pH 6", "pH 4", "mleko"], values=[6, 4, 6.7])["warnings"])
    for good in (dict(names=["Księżyc", "Słońce"], values=[3.8e5, 1.5e8]), dict(names=["sala 12", "sala 14"], values=[30, 25])):
        assert row("scale_ladder", **good)["warnings"] == []
    assert row("bars", names=["2019", "2020", "2021"], values=[4, 7, 9])["warnings"] == []


def test_the_course_of_a_curve():
    got = row("disturbance_response", push=-50, normal=90, span=20, strength=0.6, delay=2, level_name="glukoza", answer_name="wątroba", x_label="godziny", course=True)["course"]
    level = next(c for c in got if c["name"] == "glukoza")
    assert level["first"] == 90 and level["lowest"] == 40 and level["highest"] > 90 and level["lowest_at"] < level["highest_at"]
    assert any(c["name"] == "wątroba" for c in got) and len(got) <= 4
    assert "course" not in row("cycle", course=True) and "course" not in row("disturbance_response")
    assert kit.Plot.noted is None


BUILD = "return [title('ok'), dot((p.x, 0), 0.5, BLUE)]"
X = '"x": {"type": "number", "min": -4, "max": 4, "step": 0.1, "default": 0, "label": {"en": "x", "pl": "x"}}'


def test_the_table_shows_every_value_once():
    """An author reads the table to see whether the box is true: the middle of a main slider and every word must be in it."""
    cls = fence.load(source(BUILD, params=X, facts="return {'side': 'left' if p.x < -1 else 'right' if p.x > 2.5 else 'middle', 'place': p.x}",
                            spec='"side": {"label": {"en": "s", "pl": "s"}}, "place": {"label": {"en": "p", "pl": "p"}}').replace('"main": []', '"main": ["x"]'))
    table = studio.fact_table(cls)
    assert [r["params"]["x"] for r in table[:4]] == [0, -4, 0, 4]
    assert {r["facts"]["side"] for r in table} == {"left", "middle", "right"} and len(table) <= studio.MAX_TABLE


def test_a_film_is_watched_not_only_its_end():
    clear = "return [label('a', 0.4, at=(-3, 0)), label('b', 0.4, at=(3, 0))]"
    crash = "scene.add(label('first words', 0.4, at=(0, 0)), label('other words', 0.4, at=(0.3, 0)))\nscene.wait(1)\nscene.play(FadeIn(dot((0, 2), 0.3)), run_time=2)"
    assert "overlap" in studio.watch(fence.load(source(clear, animate=crash)), {}, "compact", True)[0]
    # Passing each other for a moment is what films are for.
    passing = "a, b = label('ab', 0.4, at=(-3, 0)), label('cd', 0.4, at=(3, 0))\nscene.add(b)\nscene.play(Live(lambda x: label('ab', 0.4, at=(x, 0)), -3).to(5, 3))"
    assert studio.watch(fence.load(source(clear, animate=passing)), {}, "wide", True) == []


@pytest.mark.parametrize("box_id", sorted(SHELF.builtin))
def test_no_film_of_ours_breaks_on_the_way(box_id):
    cls = SHELF.builtin[box_id]
    for view in ("wide", "compact"):
        assert studio.watch(cls, cls.manifest["example"], view) == []


def test_things_that_hide_each_other_and_flat_plots():
    sun, moon = kit.dot((0, 0), 0.8, kit.YELLOW), kit.dot((0.5, 0), 0.4, kit.BLUE)
    assert "hide each other" in kit.picture_problems([sun, moon], room=True)[0] and kit.picture_problems([sun, moon], strict=True) == []
    assert kit.picture_problems([sun, kit.dot((0, 0), 0.3, kit.BLUE)], room=True) == []       # an eye
    assert kit.picture_problems([sun, kit.dot((1.1, 0), 0.4, kit.BLUE)], room=True) == []
    flat = kit.Plot(kit.Area(-3, 0, 3, 1.3), (0, 1), (0, 1), "x", "y")
    assert "too flat" in kit.picture_problems([flat.mob], room=True)[0]


@pytest.mark.parametrize("names, values, empty", [
    (["kremówka 30%", "kremówka 36%"], [30, 36], False), (["30% kremówka", "36% kremówka"], [30, 36], False), (["mleko 2%", "śmietana 18%"], [2, 18], False),
    (["30%", "36%"], [30, 36], True), (["10 mln km", "20 mln km"], [1e7, 2e7], True), (["10 million kilometres", "20 million kilometres"], [1e7, 2e7], True), (["pH 6", "pH 7"], [6, 7], True), (["6 hours", "8 hours"], [6, 8], True)])
def test_a_name_with_a_real_noun_is_a_name(names, values, empty):
    assert bool(studio._only_numbers({"names": names, "values": values})) == empty
