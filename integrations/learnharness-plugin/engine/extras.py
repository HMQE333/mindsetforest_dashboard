"""Extra packs of boxes: folders in packs/, each with a licence of its own. The engine is whole without them.

    packs/<name>/boxes/*.py     boxes, written like the ones in ../boxes
    packs/<name>/LICENSE        the text of the licence the pack is under
    packs/<name>/NOTICE.md      whose work it holds, where that is from and what was changed
    packs/<name>/pack.json      {"licence": "...", "credit": {"author": "...", "work": "...", "url": "https://...", "licence_url": "https://..."},
                                 "examples_pl": {box: {param: words}}, "options": {choice: {"en": ..., "pl": ...}},
                                 "hints": {box: {param: a shorter word for the planner than the label, or ""}}}

`credit` stands beside every picture and card of the pack's boxes: whose work was adapted, what it is called and where it is.
A pack is trusted code that whoever installed the engine put there. It is refused whole without its licence and notice;
a file of it that does not load, or a box with the name of one we have, is left out and the rest stays. Nothing here
raises: what was left out, and why, is in `problems`.
"""

from __future__ import annotations

import json
import os
import re

import box as kit
import fence

SECONDS = 15.0            # one file may take this long to load, also under a virus scanner
_SAFE = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")


class Pack:
    def __init__(self, name: str):
        self.name, self.boxes, self.examples_pl, self.options, self.hints, self.credit = name, {}, {}, {}, {}, {}

    def manifest(self, box_id: str) -> dict:
        """The manifest for the catalogue, with the words that the plugin holds itself for the built-in boxes."""
        m = kit.complete_manifest(self.boxes[box_id].manifest)
        chosen = {o for s in m["params"].values() if s["type"] == "choice" for o in s["options"]}
        hints = self.hints.get(box_id, {})
        return {**m, "params": {name: {**spec, "hint": hints[name]} if name in hints else spec for name, spec in m["params"].items()}, "origin": "pack", "pack": self.name, "credit": self.credit, "example_pl": self.examples_pl.get(box_id, {}),
                "option_names": {o: names for o, names in self.options.items() if o in chosen}}


def read(folder: "str | None", taken, load, explain) -> tuple[list[Pack], dict]:
    """(packs, problems) of a folder. `taken`: ids of the built-in boxes; `load(path, prefix)` gives the box classes of a file."""
    packs, problems, taken = [], {}, set(taken)
    try:
        names = sorted(os.listdir(folder)) if folder else []
    except OSError:
        return [], {}
    for name in names:
        home = os.path.join(folder, name)
        if name.startswith((".", "_")) or not os.path.isdir(home):
            continue
        try:
            pack = _open(home, name)
            files = sorted(n for n in os.listdir(os.path.join(home, "boxes")) if n.endswith(".py") and not n.startswith("_"))
            if not files:
                raise ValueError("it holds no boxes")
        except Exception as err:
            problems[f"packs/{name}"] = explain(err)
            continue
        for file in files:
            try:
                with fence.limits(SECONDS):
                    found = load(os.path.join(home, "boxes", file), f"board_pack_{re.sub('-', '_', name)}_")
            except (Exception, SystemExit, fence.FenceTimeout) as err:
                problems[f"packs/{name}/boxes/{file}"] = explain(err)
                continue
            for cls in found:
                place = f"packs/{name}/boxes/{file}: {cls.__name__}"
                try:
                    kit.check_manifest(cls.manifest, full=True)
                    box_id = cls.manifest["id"]
                    if box_id in taken:
                        raise ValueError(f"there is already a box called {box_id}")
                    _check_words(cls.manifest, pack.examples_pl.get(box_id, {}))
                    pack.boxes[box_id] = cls
                    json.dumps(pack.manifest(box_id), allow_nan=False)      # one that cannot be sent would take the catalogue down
                except Exception as err:
                    problems[place] = explain(err)
                    if pack.boxes.get(cls.manifest.get("id") if isinstance(cls.manifest, dict) else None) is cls:
                        del pack.boxes[cls.manifest["id"]]
                    continue
                taken.add(box_id)
        if pack.boxes:
            packs.append(pack)
    return packs, problems


def _open(home: str, name: str) -> Pack:
    if not _SAFE.fullmatch(name):
        raise ValueError("the name of a pack is lowercase letters, digits and hyphens")
    for needed in ("LICENSE", "NOTICE.md"):
        try:
            with open(os.path.join(home, needed), encoding="utf-8") as f:
                there = f.read().strip()
        except OSError:
            there = ""
        if not there:
            raise ValueError(f"{needed} is missing: a pack says whose work it is and under which licence")
    pack = Pack(name)
    with open(os.path.join(home, "pack.json"), encoding="utf-8") as f:
        said = json.load(f)
    if not isinstance(said, dict) or not isinstance(said.get("licence"), str) or not said["licence"].strip():
        raise ValueError("pack.json must be an object that names the licence")
    credit = said.get("credit")
    if not isinstance(credit, dict) or not all(isinstance(credit.get(k), str) and credit[k].strip() for k in ("author", "work", "url")) or not all(
            str(credit.get(k, "https://")).startswith("https://") for k in ("url", "licence_url")):
        raise ValueError("pack.json must say in credit whose work the boxes are adapted from: author, work, url (https)")
    pack.credit = {k: credit[k] for k in ("author", "work", "url", "licence_url") if k in credit} | {"licence": said["licence"]}
    pack.examples_pl, pack.options = said.get("examples_pl", {}), said.get("options", {})
    if not isinstance(pack.examples_pl, dict) or not all(isinstance(v, dict) for v in pack.examples_pl.values()):
        raise ValueError("examples_pl must be {box: {parameter: words}}")
    if not isinstance(pack.options, dict) or not all(
            isinstance(v, dict) and set(v) == {"en", "pl"} and all(isinstance(t, str) and t.strip() for t in v.values()) for v in pack.options.values()):
        raise ValueError("options must be {choice: {'en': '...', 'pl': '...'}}")
    pack.hints = said.get("hints", {})
    if not isinstance(pack.hints, dict) or not all(isinstance(v, dict) and all(isinstance(t, str) and len(t) <= 60 for t in v.values()) for v in pack.hints.values()):
        raise ValueError("hints must be {box: {parameter: a short word}}")
    return pack


def _check_words(manifest: dict, words: dict) -> None:
    for name, value in words.items():
        spec = manifest["params"].get(name, {})
        fits = isinstance(value, str) if spec.get("type") == "text" else (
            spec.get("type") == "list" and spec["item"] == "text" and isinstance(value, list) and all(isinstance(v, str) for v in value))
        if not fits:
            raise ValueError(f"examples_pl.{manifest['id']}.{name} is not words for one of its texts or lists")
