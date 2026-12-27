"""How long may each text of a box be before a drawing cuts it? For setting `max` in the manifests, and for the tests.

    python tools/room.py [box id ...]

For every text and list: the longest Polish text (in steps of two characters) that no view cuts, with all the
other texts at their own `max`, lists full. A `!` marks a manifest that promises more than fits.
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import box as kit  # noqa: E402
import studio  # noqa: E402

FORMULAS = ("expression", "first", "second", "u", "v")
WORDS = """i w z na do po od nie się lub bez dla nad pod woda cena czas siła krew ruch dzień rynek pokój światło powietrze temperatura
ciśnienie prędkość odległość mieszkanie pracownik wynagrodzenie społeczeństwo przyciąganie odpowiedzialność przeciwciała
oszczędności rozporządzenie wschodni zachodni zmęczenie najbliższy wolniejszy powolny niska duża mała żółty gęsty""".split()


PART = 16           # characters of one part of a path "whole > part"; the label of tree.paths promises them


def polish(length, seed=0):
    """Ordinary Polish words, exactly `length` characters: long ones and short ones in turn."""
    out, k = "", seed * 7 + 3
    while len(out) < length:
        left = length - len(out) - bool(out)
        fits = [w for w in WORDS if len(w) <= left and left - len(w) != 1]
        if left > 0 and not fits:
            fits = [w[:left] for w in WORDS if len(w) >= left]
        if left <= 0:
            out += "a"
            continue
        out += (" " if out else "") + fits[k * 11 % len(fits)]
        k += 1
    return out[:length]


def longest(spec):
    return spec["max"] if spec["type"] == "text" else spec.get("max", 80)


def full(manifest, but=None, length=0, seed=0):
    """Every text as long as its `max` allows and every list full; the one named `but` with texts of `length`."""
    out = {}
    for name, s in manifest["params"].items():
        n = length if name == but else longest(s) if s["type"] in ("text", "list") else 0
        if s["type"] == "text" and name not in FORMULAS:
            out[name] = polish(n, seed)
        elif s["type"] == "list" and s["item"] == "text":
            if name == "paths":         # whole > part > smaller part: a full tree
                third = min(max((n - 6) // 3, 2), PART)
                out[name] = [" > ".join((polish(third, seed), polish(third - 1, i // 3 + 1) + str(i // 3), polish(third - 2, i) + str(i)))[:n] for i in range(s["maxItems"])]
            elif name == "messages":    # A > B: words, over the longest names there may be
                sides = [polish(longest(manifest["params"]["sides"]), seed + i) for i in range(manifest["params"]["sides"]["maxItems"])]
                heads = [f"{sides[i % len(sides)]} > {sides[(i + 1 + i // 4) % len(sides)]}: " for i in range(s["maxItems"])]
                out[name] = [h + polish(max(n - len(h), 2), seed + i) for i, h in enumerate(heads)]
            elif name == "links" and "places" in manifest["params"]:
                q, places = manifest["params"]["places"], []
                for i in range(q["maxItems"]):
                    places.append(polish(q["max"] - 1, seed + i) + str(i))
                out["places"] = places
                out[name] = [f"{places[i % 9]} - {places[(i + 1 + i // 5) % 9]}: {7 * i + 3}"[:n] for i in range(s["maxItems"])]
            elif name == "places" and "places" in out:
                pass
            elif name == "pairs":
                out[name] = [f"{polish(n // 2, i)}-{polish(n // 2, i + 1)}" for i in range(s["maxItems"])]
            else:
                out[name] = [polish(n, seed + i) for i in range(s["maxItems"])]
        elif s["type"] == "list":
            out[name] = [round(1 + 7.3 * i % 11, 1) for i in range(s["maxItems"])]
    return out


def cuts(cls, params, view):
    """The words that are seen cut."""
    p = kit.normalize(cls.manifest, params)
    with studio.seen_in(cls, view):
        return [m.text for part in studio._parts(cls, p) for m in part.get_family() if isinstance(m, kit.Label) and m.cut and len(m.submobjects)]


def room(cls, name, view, top=80, seeds=2):
    """The longest text that is not cut, looking only at labels that change with it."""
    m, best = cls.manifest, 0
    for n in range(4, top + 1, 2):
        if any(cuts(cls, full(m, name, n, seed), view) for seed in range(seeds)):
            break
        best = n
    return best


def main(ids):
    shelf = studio.Shelf()
    for box_id in ids or shelf.builtin:
        cls, _ = shelf.find(box_id)
        m = cls.manifest
        # Alone first: with everything else short, what could this one have?
        short = {n: polish(4) if s["type"] == "text" and n not in FORMULAS else [polish(4)] * s["maxItems"] if s["type"] == "list" and s["item"] == "text"
                 else [3 + i for i in range(s["maxItems"])] for n, s in m["params"].items()
                 if s["type"] in ("text", "list") and n not in ("paths", "pairs") and n not in FORMULAS}
        for name, s in m["params"].items():
            if s["type"] not in ("text", "list") or s.get("item") == "number" or name in FORMULAS:
                continue
            got = []
            for view in ("wide", "compact"):
                best = 0
                for n in range(4, 82, 2):
                    if any(cuts(cls, {**short, name: full(m, name, n, seed)[name]}, view) for seed in range(3)):
                        break
                    best = n
                got.append(best)
            print(f"{box_id:22} {name:16} max {longest(s):4} alone: wide {got[0]:3} compact {got[1]:3} {'!' if min(got) < min(longest(s), 80) else ''}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
