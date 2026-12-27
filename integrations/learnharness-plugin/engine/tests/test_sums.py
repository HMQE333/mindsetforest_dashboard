"""What a picture writes as a sum holds with the numbers that stand there, and a value from a rough curve has no more digits than it is worth."""

import random

import box as kit
import pytest
import studio
from conftest import SHELF, source
from expr import known_digits
from test_worker import worker  # noqa: F401


def settings(cls, tries=10):
    """The example, the defaults, and numbers that nobody chose to be round."""
    m, chance = cls.manifest, random.Random(cls.manifest["id"])
    yield from ({}, dict(m["example"]))
    for _ in range(tries):
        p = dict(m["example"])
        for name, spec in m["params"].items():
            near = p.get(name, spec["default"])
            if spec["type"] == "number":
                p[name] = round((near or 1) * chance.uniform(0.4, 1.7), chance.choice((0, 1, 2, 3)))
            elif spec["type"] == "int":
                p[name] = chance.randint(spec["min"], min(spec["max"], spec["min"] + 20))
            elif spec["type"] == "choice":
                p[name] = chance.choice(spec["options"])
            elif spec["type"] == "bool" and name != "sketch":
                p[name] = chance.random() < 0.5
            elif spec["type"] == "list" and spec["item"] == "number":
                p[name] = [round((v or 1) * chance.uniform(0.4, 1.7), 2) for v in near]
        yield p


@pytest.mark.parametrize("box_id", sorted(SHELF.builtin))
@pytest.mark.parametrize("lang", ["en", "pl"])
def test_every_sum_on_the_shelf_holds_as_it_is_written(box_id, lang):
    cls = SHELF.builtin[box_id]
    for p in settings(cls):
        texts = studio.texts_of(cls, p, lang)
        assert studio.false_sums(texts, lang == "en", exact=True) == [], p


def test_the_words_of_four_centuries():
    said = studio.texts_of(SHELF.builtin["two_ways"], {"first_step": 36524.25, "first_count": 4, "second_step": 36525, "second_count": 4, "first_name": "nowy", "second_name": "stary", "unit": "dni"}, "pl")
    assert any("4 × 36\u202f524,25 = 146\u202f097" in t for t in said), said
    said = studio.texts_of(SHELF.builtin["two_ways"], {"times": True, "first_step": 1.5, "first_count": 12, "second_step": 2, "second_count": 7}, "en")
    assert any("1.5¹² ≈ 129.75" in t for t in said) and any("2⁷ = 128" in t for t in said), said


@pytest.mark.parametrize("text, wrong", [
    ("4 × 36,524 = 146,097", True), ("4 × 36,524.25 = 146,097", False), ("4 × 36,524 ≈ 146,097", False), ("3 × 4.11 = 12.3", False), ("2 + 3 × 4 = 14", False),
    ("10 / 4 = 2.4", True), ("5% × 200 = 10", False), ("2⁷ × 1 = 128", False), ("a = 2, b = 1", False), ("3 h × 60 = 180 min", False), ("12:30 = 5", False), ("1.5 × 2 = 4", True)])
def test_what_a_false_sum_is(text, wrong):
    assert bool(studio.false_sums([text])) == wrong


def test_polish_numbers_are_read_as_polish():
    assert studio.false_sums(["4 × 36\u202f524,25 = 146\u202f097"], False) == [] != studio.false_sums(["4 × 1,5 = 7"], False)


def test_a_new_box_is_told_of_its_false_sum(worker):  # noqa: F811
    reply = worker.ask(op="check", source=source('return label("4 × 36,524 = 146,097", width=9)'))
    assert any("does not hold" in w for w in reply["table"][0]["warnings"])


def test_a_rough_curve_gives_two_digits_and_a_tariff_all_of_them():
    assert [known_digits(f) for f in ("-0.6*x - 0.0135*x^2", "0.75*x + 3.2", "x*(120 - 4*x)", "8*1.07^x", "0.5*x^2", "3.217*x^2", "sqrt(x)*1.234")] == [2, None, None, None, None, 3, None]
    cls, rough = SHELF.builtin["compare_curves"], {"first": "0.6*x + 0.0135*x^2", "second": "5", "x_max": 20, "x_label": "salt, %", "mark_x": [9.3], "show_gap": False}
    texts = studio.texts_of(cls, rough, "en")
    assert any("7.2 %" in t or "7.2%" in t for t in texts) and "6.7" in texts and "5" in texts, texts
    facts = studio.fact_rows(cls, [rough])[0]["facts"]
    assert (facts["first_crossing"], facts["first_marked"], facts["second_marked"]) == (7.2, 6.7, 5)
    exact = studio.texts_of(cls, {"first": "0.75*x + 3.21", "second": "x", "x_max": 20, "mark_x": [9], "show_gap": False}, "en")
    assert "9.96" in exact and any("12.84" in t for t in exact), exact


def test_a_bell_never_holds_all_of_them():
    texts = studio.texts_of(SHELF.builtin["bell_curve"], {"mean": 100, "spread": 15, "limit": 20, "side": "above"}, "en")
    assert any(">99.9%" in t for t in texts) and not any("100%" in t for t in texts), texts
