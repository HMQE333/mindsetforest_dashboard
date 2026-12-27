"""Numbers of the final picture, the warnings that go with them, and what a manifest must say to be believed."""

import math

import pytest
from conftest import SHELF, source
from test_worker import Worker

import box as kit
import fence
import studio

NUMBER = '"{0}": {{"type": "number", "min": 0, "max": 10, "step": 1, "default": 5, "label": {{"en": "{0}", "pl": "{0}"}}}}'


def box(facts="return {'double': 2 * p.x}", spec=None, params=None, more="", build="return dot((0, 0), 1)"):
    label = '"label": {"en": "f", "pl": "f"}'
    spec = spec if spec is not None else f'"double": {{{label}, "min": 0, "max": 15, "why": "x is too large"}}'
    return source(build, params=params or NUMBER.format("x"), facts=facts, spec=spec, more=more).replace('"main": []', '"main": ["x"]')


def test_rows_and_warnings():
    cls = fence.load(box())
    rows = studio.fact_rows(cls, [{}, {"x": 9}, {"x": 99, "nonsense": 1}], True)
    assert [r["facts"] for r in rows] == [{"double": 10}, {"double": 18}, {"double": 20}]
    assert [r["warnings"] for r in rows] == [[], ["double is 18: x is too large"], ["double is 20: x is too large", rows[2]["warnings"][1]]]
    assert rows[2]["warnings"][1].startswith("x was to be 99, but this box draws only 0 to 10")
    assert rows[2]["params"] == {"x": 10}


@pytest.mark.parametrize("value, seen", [
    ("np.float64(1.23456789)", 1.23457), ("np.sum(np.ones(3)) > 2", True), ("np.argmax(np.ones(2))", 0), ("None", None),
    ("math.inf", None), ("np.nan", None), ("'  settles  '", "settles"), ("5", 5),
])
def test_values_become_plain(value, seen):
    got = studio.fact_rows(fence.load(box(f"return {{'double': {value}}}")), [{}], True)[0]["facts"]["double"]
    assert got == seen and type(got) is type(seen)


def test_a_switch_that_must_be_on():
    cls = fence.load(box("return {'double': None if p.x > 5 else p.x < 3}", '"double": {"label": {"en": "f", "pl": "f"}, "is": True, "why": "it never settles"}'))
    assert [r["warnings"] for r in studio.fact_rows(cls, [{"x": 1}, {"x": 4}, {"x": 9}], True)] == [
        [], ["double is false: it never settles"], ["double is never: it never settles"]]


def test_the_table_takes_each_number_to_its_ends():
    cls = fence.load(box("return {'double': p.x + 100 * p.y}", '"double": {"label": {"en": "f", "pl": "f"}}', NUMBER.format("x") + ", " + NUMBER.format("y")))
    assert [r["params"] for r in studio.fact_table(cls, True)] == [
        {"x": 5, "y": 5}, {"x": 0, "y": 5}, {"x": 5, "y": 5}, {"x": 10, "y": 5}, {"x": 5, "y": 0}, {"x": 5, "y": 10}]       # x is the main one: its middle too


@pytest.fixture(scope="module")
def worker(tmp_path_factory):
    w = Worker(tmp_path_factory.mktemp("boxes"))
    yield w
    w.process.stdin.close()
    w.process.wait(10)


@pytest.mark.parametrize("change, words", [
    (dict(facts="return {'double': 7}"), "the same whatever"),
    (dict(facts="return {'other': p.x}"), "exactly ['double']"),
    (dict(facts="return 1"), "it returned int"),
    (dict(facts="return {'double': 1 / 0}"), "ZeroDivisionError"),
    (dict(facts="return {'double': p.x * math.inf}"), "return None"),
    (dict(facts="return {'double': [p.x]}"), "must be a number"),
    (dict(facts="return {'double': 20 + p.x}"), "the example itself misleads"),
])
def test_check_refuses_facts_that_cannot_be_trusted(worker, change, words):
    reply = worker.ask(op="check", source=box(**change))
    assert not reply["ok"] and reply["stage"] == "facts" and words in reply["error"], reply


def test_check_returns_the_table(worker):
    reply = worker.ask(op="check", source=box())
    assert reply["ok"], reply
    assert [row["facts"]["double"] for row in reply["table"]] == [10, 0, 10, 20] and reply["table"][3]["warnings"]
    assert reply["manifest"]["main"] == ["x"] and reply["manifest"]["ghost"] == []


@pytest.mark.parametrize("build, words", [
    ("return line([(-6, 0), (6, 0)])", "in the compact view"),
    ("return label('word', 0.34).scale(0.7)", "too small to read"),
    ("return label('a sentence with too little room', width=1.2)", "were cut"),
])
def test_check_draws_both_views_and_reads_the_words(worker, build, words):
    reply = worker.ask(op="check", source=box(build=build))
    assert not reply["ok"] and reply["stage"] == "frame" and words in reply["error"], reply


@pytest.mark.parametrize("key", ["always", "facts", "main"])
def test_check_wants_the_whole_manifest_but_old_boxes_load(worker, key, tmp_path):
    text = {"always": '"always": {"en": "a", "pl": "a"}, ', "main": '"main": ["x"],', "facts": box().split('"main": ["x"],')[1].split("}}}")[0].strip()}[key]
    old = box().replace(text + ("}}" if key == "facts" else ""), "") if key != "facts" else box().replace('"facts": {', '"example": {}, "was": {')
    assert old != box()
    reply = worker.ask(op="check", source=old)
    assert not reply["ok"] and reply["stage"] == "load" and key in reply["error"], reply
    cls = fence.load(old)
    m = kit.complete_manifest(cls.manifest)
    assert m["always"] and m["main"] == ["x"] and (key != "facts" or (m["facts"] == {} and studio.fact_rows(cls, [{}], True)[0]["facts"] == {}))


def test_the_op(worker):
    assert not worker.ask(op="facts", box="orbit", params={})["ok"]
    assert not worker.ask(op="facts", box="orbit", params=[{}] * 201)["ok"]
    reply = worker.ask(op="facts", box="orbit", params=[{"eccentricity": 7}, {}])
    assert reply["ok"] and len(reply["rows"]) == 2 and reply["rows"][0]["params"]["eccentricity"] == 0.85
    assert set(reply["rows"][0]) == {"params", "facts", "warnings", "says"}


@pytest.mark.parametrize("change", [
    {"facts": {"Bad": {"label": {"en": "a", "pl": "a"}}}}, {"facts": {"a": {}}}, {"facts": {"a": {"label": {"en": "a", "pl": "a"}, "min": 1}}},
    {"facts": {"a": {"label": {"en": "a", "pl": "a"}, "min": math.nan, "why": "x"}}}, {"facts": {"a": {"label": {"en": "a", "pl": "a"}, "extra": 1}}},
    {"main": ["title"]}, {"main": ["nope"]}, {"main": "x"}, {"ghost": ["nope"]}, {"ghost": "x"}, {"always": "x"}, {"regime": 1},
    {"params": {"n": {**kit.number(0, 1, 0, "{gone} n", "n")}}, "example": {}, "main": ["n"]},
])
def test_bad_new_keys(change):
    good = {**SHELF.builtin["orbit"].manifest}
    with pytest.raises(ValueError, match="manifest: "):
        kit.check_manifest({**good, **change})


@pytest.mark.parametrize("box_id", sorted(SHELF.builtin))
def test_every_built_in_box_tells_the_truth_about_itself(box_id):
    """The rule for shipped boxes: a full manifest, facts that depend on the numbers, no warning in its example."""
    cls = SHELF.builtin[box_id]
    kit.check_manifest(cls.manifest, full=True)
    numbers = [s for s in cls.manifest["params"].values() if s["type"] in ("number", "int")]
    if numbers:
        studio.fact_table(cls)
    assert not studio.fact_rows(cls, [{}], strict=True)[0]["warnings"]
