"""Extra packs of boxes (extras.py), with tiny ones written here."""

import json

import pytest
from conftest import source
from test_worker import Worker

import extras
import studio

KIND = '"kind": {"type": "choice", "options": ["near", "far"], "default": "near", "label": {"en": "Kind", "pl": "Rodzaj"}}, "word": {"type": "text", "max": 20, "default": "stone", "label": {"en": "Word", "pl": "Słowo"}}'

CREDIT = {"credit": {"author": "Somebody", "work": "tiny things", "url": "https://example.org/tiny"}}


def box(name, **more):
    more = {"params": KIND, "facts": 'return {"size": 1 if p.kind == "near" else 2}', **more}
    return "from box import *\n" + source("return [title('ok'), dot((0, 0), 0.5 if p.kind == 'near' else 1, BLUE)]", name=name, **more).replace('"main": []', '"main": ["kind"]')


def make(folder, name="tiny", files=None, words=None, drop=()):
    home = folder / name
    (home / "boxes").mkdir(parents=True)
    said = {"licence": "CC0-1.0", **CREDIT, "examples_pl": {"tiny_box": {"word": "kamień"}}, "options": {"near": {"en": "near", "pl": "blisko"}, "far": {"en": "far off", "pl": "daleko"}, "other": {"en": "o", "pl": "i"}}}
    for file, text in {"LICENSE": "Public domain", "NOTICE.md": "Ours", "pack.json": json.dumps(said if words is None else words)}.items():
        if file not in drop:
            (home / file).write_text(text, encoding="utf-8")
    for file, text in (files or {"tiny.py": box("tiny_box")}).items():
        (home / "boxes" / file).write_text(text, encoding="utf-8")
    return folder


def test_without_a_pack_the_shelf_is_what_it_was(tmp_path):
    for folder in (None, str(tmp_path), str(tmp_path / "nowhere")):
        shelf = studio.Shelf(None, folder)
        assert (shelf.packs, shelf.problems) == ({}, {}) and shelf.ids() == list(shelf.builtin)
        assert {m["origin"] for m in shelf.catalog()} == {"builtin"} and "pack" not in shelf.catalog()[0]


def test_a_pack_stands_behind_the_built_in_boxes_with_its_words(tmp_path):
    shelf = studio.Shelf(None, str(make(tmp_path)))
    *ours, m = shelf.catalog()
    assert ours == studio.Shelf(None, None).catalog() and not shelf.problems
    assert (m["id"], m["origin"], m["pack"], m["example_pl"]) == ("tiny_box", "pack", "tiny", {"word": "kamień"})
    assert m["option_names"] == {"near": {"en": "near", "pl": "blisko"}, "far": {"en": "far off", "pl": "daleko"}}
    cls, generated = shelf.find("tiny_box")
    assert not generated and studio.picture(cls, {"kind": "far"}, 320)[1]["kind"] == "far"


@pytest.mark.parametrize("broken, why", [
    (dict(drop=("LICENSE",)), "LICENSE is missing"), (dict(drop=("NOTICE.md",)), "NOTICE.md is missing"), (dict(drop=("pack.json",)), "pack.json"),
    (dict(words=[]), "names the licence"), (dict(words={"licence": "x"}), "whose work"), (dict(words={"licence": "x", "credit": {**CREDIT["credit"], "url": "javascript:0"}}), "whose work"),
    (dict(words={"licence": "x", **CREDIT, "options": {"near": "blisko"}}), "options must be"),
    (dict(files={"notes.txt": "x"}), "no boxes"), (dict(name="Bad Name"), "lowercase"),
])
def test_a_broken_pack_is_told_and_left_out_whole_and_the_next_one_stays(tmp_path, broken, why):
    make(tmp_path, **broken)
    shelf = studio.Shelf(None, str(make(tmp_path, "whole", {"w.py": box("whole_box")})))
    assert list(shelf.packs) == ["whole_box"] and "orbit" in shelf.builtin
    assert len(shelf.problems) == 1 and why in next(iter(shelf.problems.values()))


def test_a_file_that_does_not_load_and_a_name_that_is_taken(tmp_path, monkeypatch):
    monkeypatch.setattr(extras, "SECONDS", 0.5)
    shelf = studio.Shelf(None, str(make(tmp_path, files={
        "a.py": box("tiny_box"), "b.py": "import nothing_of_that_name", "c.py": "def (", "d.py": "while True:\n    pass", "e.py": "raise SystemExit(3)",
        "f.py": box("orbit"), "g.py": box("tiny_box"), "h.py": box("no_facts").replace('"facts"', '"factz"', 1), "i.py": box("not_a_number").replace('"example": {}', '"example": {"word": float("nan")}')})))
    assert list(shelf.packs) == ["tiny_box"] and shelf.find("orbit")[0] is shelf.builtin["orbit"]
    told = {place.split("/")[-1].split(":")[0]: why for place, why in shelf.problems.items()}
    assert sorted(told) == ["b.py", "c.py", "d.py", "e.py", "f.py", "g.py", "h.py", "i.py"]
    assert "already a box called orbit" in told["f.py"] and "already a box called tiny_box" in told["g.py"] and "too long" in told["d.py"]


def test_words_must_be_for_its_own_texts(tmp_path):
    shelf = studio.Shelf(None, str(make(tmp_path, words={"licence": "x", **CREDIT, "examples_pl": {"tiny_box": {"kind": "blisko"}}})))
    assert not shelf.packs and "tiny_box.kind" in str(shelf.problems)


def test_the_worker_draws_it_and_a_box_of_the_learner_keeps_its_name(tmp_path):
    mine = tmp_path / "mine"
    mine.mkdir()
    make(tmp_path / "packs", files={"a.py": box("tiny_box"), "b.py": box("second_box"), "c.py": "raise ValueError('no')"})
    (mine / "mine.py").write_text(source(name="second_box"))
    w = Worker(mine, "--packs", str(tmp_path / "packs"))
    try:
        reply = w.ask(op="catalog")
        assert [(b["id"], b["origin"]) for b in reply["boxes"][-2:]] == [("tiny_box", "pack"), ("second_box", "user")] and len(reply["boxes"]) == w.ready["boxes"]
        assert set(reply["problems"]) == {"packs/tiny/boxes/c.py", "packs/tiny: second_box"}
        assert w.ask(op="facts", box="tiny_box", params=[{"kind": "far"}])["rows"][0]["facts"] == {"size": 2}
        assert "choose another id" in w.ask(op="check", source=source(name="tiny_box"))["error"]
        (mine / "mine.py").unlink()
        w.ask(op="reload")
        assert [b["origin"] for b in w.ask(op="catalog")["boxes"][-2:]] == ["pack", "pack"]
    finally:
        w.process.stdin.close()
        assert w.process.wait(10) == 0
