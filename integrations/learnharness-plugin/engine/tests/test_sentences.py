"""The general sentence of a box stands under a picture when nobody wrote a caption. It has to be true whatever is switched on."""

import itertools

import box as kit
import pytest
import studio
from conftest import SHELF


def said(box_id, **params):
    return studio.fact_rows(SHELF.builtin[box_id], [params])[0]["says"]


@pytest.mark.parametrize("marks, en, pl", [("none", (), ()), ("mean", ("mean",), ("średni",)), ("median", ("median",), ("median",)), ("both", ("mean", "median"), ("średni", "median"))])
def test_the_mean_is_named_only_where_it_is_drawn(marks, en, pl):
    got = said("bars", marks=marks, names=["a", "b", "c"], values=[1, 2, 6])
    assert [w for w in ("mean", "median") if w in got["en"]] == list(en) and [w for w in ("średni", "median") if w in got["pl"]] == list(pl)
    assert "mean" not in SHELF.builtin["bars"].manifest["says"]["en"] and "średni" not in SHELF.builtin["bars"].manifest["says"]["pl"]


# What a sentence must not claim (first) unless these parameters are set (the second pair of the row).
@pytest.mark.parametrize("box_id, claim, off, on", [
    ("timeline", "how far apart", {"to_scale": False}, {"to_scale": True}),
    ("analogy_bridge", "ends", {"break_at": 0, "breaks": ""}, {"break_at": 1}),
    ("cut_open", "reaches", {"reaches": 0}, {"reaches": 3, "reach_name": "root"}),
    ("scaled_solid", "cut up", {"cut": False}, {"cut": True}),
    ("feedback_loop", "target", {"kind": "reinforcing"}, {"kind": "balancing"}),
    ("diffusion", "even", {"opening": 0}, {"opening": 0.5}),
    ("disturbance_response", "how it comes back", {"strength": 0}, {"strength": 0.5}),
    ("stack_or_queue", "last", {"kind": "queue"}, {"kind": "stack"}),
])
def test_a_part_that_can_be_off_is_named_only_when_it_is_on(box_id, claim, off, on):
    assert claim not in said(box_id, **off)["en"] and claim in said(box_id, **on)["en"]
    if box_id not in ("feedback_loop", "diffusion", "disturbance_response", "stack_or_queue"):        # there it holds as a rule: "a balancing one ..."
        assert claim not in SHELF.builtin[box_id].manifest["says"]["en"]


@pytest.mark.parametrize("box_id", sorted(SHELF.builtin))
def test_every_setting_has_a_whole_sentence_in_both_languages(box_id):
    m = SHELF.builtin[box_id].manifest
    switches = {n: s["options"] if s["type"] == "choice" else (False, True) for n, s in m["params"].items() if s["type"] in ("choice", "bool")}
    many = [dict(zip(switches, values)) for values in itertools.islice(itertools.product(*switches.values()), 60)]
    for row in studio.fact_rows(SHELF.builtin[box_id], many):
        for lang, text in row["says"].items():
            assert text[0].isupper() and text.endswith(".") and ".." not in text and len(text) <= 300, (row["params"], text)
            assert kit.guess_language([text]) == lang or lang == "pl" and len(text) < 40, text
