"""What every box is made of: the Box base class, parameters, the palette, shapes and layout.

The frame is 14.2 wide (9.6 in the compact view) and 8 high with (0, 0) in the middle. Text goes through
`label`, which never leaves the width it is given and never gets too small to read, and places come from `Area`, which cuts the frame into parts that do
not touch. A box that uses both cannot overlap its own words, whatever the learner types.
"""

from __future__ import annotations

import contextlib
import math
import re
from functools import lru_cache
from typing import Any, Callable, Iterable

import numpy as np

import headless  # noqa: F401  (must import manimlib first)
from expr import compile_expression, curve as curve_function, known_digits, to_tex  # noqa: F401
from formula import formula
from manimlib.animation.animation import Animation
from manimlib.animation.composition import AnimationGroup, LaggedStart
from manimlib.animation.creation import ShowCreation
from manimlib.animation.fading import FadeIn, FadeOut
from manimlib.mobject import mobject as _mobjects
from manimlib.mobject import numbers as _numbers
from manimlib.mobject.mobject import Group, Mobject
from manimlib.mobject.types.vectorized_mobject import VGroup, VMobject
from manimlib.utils.color import hex_to_rgb, rgb_to_hex
from manimlib.utils.rate_functions import linear, smooth
import text as _type
from text import THIN, Label, clean, label, language, reading, sized, text_width  # noqa: F401
from hues import color_word, colors_in, is_gone, name_color, only_color
from units import after_number, is_counted

# --- Palette -----------------------------------------------------------------------------------

BG = "#101318"
PANEL = "#1B212B"
FAINT = "#333C49"   # grid, tracks, things that are only there to measure against
MUTED = "#8E99A8"   # axes, secondary words
INK = "#E8ECF2"     # words
BLUE, YELLOW, GREEN, RED = "#58C4DD", "#FFD35C", "#83C167", "#FC6255"
PURPLE, TEAL, ORANGE, PINK = "#B58BD9", "#5CD0B3", "#FF9A56", "#F08CB4"
SERIES = [BLUE, YELLOW, GREEN, PINK, ORANGE, PURPLE, TEAL, RED]

GHOST = "#C3A6E8"   # the other side of a comparison: a color of its own, which no box uses for a curve or a reference line

# The same roles on a light page. Words need 4.5 : 1 against LIGHT[BG], so these are dark versions, not the same colors.
LIGHT = {
    BG: "#FBFAF6", PANEL: "#F0EDE4", FAINT: "#CBC7BB", MUTED: "#5C6470", INK: "#1B2028", GHOST: "#7B52B0",
    BLUE: "#0E6F8E", YELLOW: "#8C6A00", GREEN: "#3B7423", RED: "#C2342B",
    PURPLE: "#7547A6", TEAL: "#15725F", ORANGE: "#BF4A0A", PINK: "#AE3A6E",
}
THEMES = ("dark", "light")
_theme = "dark"


class _Real(str):
    """A color that belongs to the thing itself and stays the same in every theme."""


def real(color) -> str:
    """For what is bright or dark by nature: sunlight, a shadow, blood. `real("#FFF3C4")` is not changed for a light page."""
    own_colors.add(str(color))
    return _Real(color)


own_colors: set = set()         # every one that `real` was asked for, for the check of a new box


def set_theme(name: str) -> None:
    """Chooses the palette for the pictures that follow. Boxes name roles (INK, BLUE) and never notice."""
    global _theme
    if name not in THEMES:
        raise ValueError(f"unknown theme {name!r}")
    _theme = name


# {a role: the color it has in the picture that is being drawn}, where a name says another one than the box gives it.
_dress: dict = {}


def dressed(color):
    return _dress.get(str(color), color) if _dress and not isinstance(color, (_Real, _Empty)) else color


@contextlib.contextmanager
def wearing(sides, p):
    """`sides`: {a text parameter: the role that its thing is drawn in}, `None`: the roles of things without a name of their own. While this holds a thing
    that is called "red" is drawn in red wherever the box says BLUE, and what had red before gives way."""
    global _dress
    names = {role: name_color(clean(p[key])) for key, role in (sides or {}).items() if key is not None}
    if not any(names.values()):
        yield
        return
    taken = {color_word(_plain_rgb(tone)) for tone in names.values() if tone}
    roles, out = [*names, *(sides.get(None) or ())], {}
    spare = [c for c in SERIES if c not in roles and color_word(_plain_rgb(c)) not in taken]
    tones = []
    for role in roles:
        tone = names.get(role)
        if tone and tone not in tones:
            tones.append(tone)
            out[role] = seen_tone(real(tone))
        elif tone:              # two things of one color: the second is a darker or a lighter one
            out[role] = mix(real(tone), real("#000000" if _contrast(real(tone), real("#000000")) > 6 else "#FFFFFF"), 0.35)
        elif color_word(_plain_rgb(role)) in taken and spare:
            out[role] = spare.pop(0)
    before, _dress = _dress, {str(k): v for k, v in out.items()}
    try:
        yield
    finally:
        _dress = before


def shown(color) -> str:
    """The color that is really drawn in the current theme for one that a box names."""
    color = dressed(color)
    return str(color) if _theme == "dark" or isinstance(color, _Real) else _on_light(str(color).upper())


@lru_cache(maxsize=4096)
def _on_light(color: str) -> str:
    """A color outside the palette (a mix, a shade) keeps its hue and trades light for dark, between the two pairs of ends."""
    if color in LIGHT:
        return LIGHT[color]
    lab, dark, light = _lab(color), [_lab(c)[0] for c in (BG, INK)], [_lab(LIGHT[c])[0] for c in (BG, INK)]
    lab[0] = light[0] + (lab[0] - dark[0]) / (dark[1] - dark[0]) * (light[1] - light[0])
    lms = np.array([[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728], [1, -0.0894841775, -1.2914855480]]) @ lab
    rgb = np.array([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965],
                    [-0.0041960863, -0.7034186147, 1.7076147010]]) @ lms ** 3
    rgb = np.clip(rgb, 0, 1)
    rgb = np.where(rgb <= 0.0031308, 12.92 * rgb, 1.055 * rgb ** (1 / 2.4) - 0.055)
    return "#" + "".join(f"{int(round(255 * v)):02X}" for v in rgb)


def _lab(color: str) -> np.ndarray:
    """Oklab: lightness, and two axes of hue."""
    rgb = _plain_rgb(color)
    rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    lms = np.cbrt(np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566],
                            [0.0883024619, 0.2817188376, 0.6299787005]]) @ rgb)
    return np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099],
                     [0.0259040371, 0.7827717662, -0.8086757660]]) @ lms


def mix(a, b, share) -> str:
    """The color a `share` (0..1) of the way from a to b."""
    a, b = dressed(a), dressed(b)
    pa, pb = _plain_rgb(a), _plain_rgb(b)
    out = "#" + "".join(f"{int(round(255 * v)):02X}" for v in pa + (pb - pa) * min(max(float(share), 0), 1))
    return _Real(out) if isinstance(a, _Real) and isinstance(b, _Real) else out


class _Empty(str):
    """What is not there has no color: `part_fill` draws an empty outline. Whatever does not know that sees a quiet grey."""


EMPTY = _Empty(MUTED)


def _contrast(one, two) -> float:
    """1 (the same) to 21 (black on white), as the two are drawn in this theme."""
    light = []
    for color in (one, two):
        rgb = _plain_rgb(shown(color))
        light.append(float(np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4) @ (0.2126, 0.7152, 0.0722)))
    return (max(light) + 0.05) / (min(light) + 0.05)


def ink_on(color) -> str:
    """BG or INK: the one that can be read on a surface of this color."""
    return INK if isinstance(color, _Empty) or _contrast(color, BG) < min(4.5, _contrast(color, INK)) else BG


def readable(color) -> str:
    """The color, or INK where words in it could not be read on the page: the name of something black on a dark page."""
    return color if _contrast(color, BG) >= 3 else INK


def seen_tone(color) -> str:
    """For a shape without an edge: black on a dark page, or white on a light one, as far from the page as it takes to see it."""
    return next((c for c in (mix(color, real(shown(INK)), k / 20) for k in range(0, 12)) if _contrast(c, BG) >= 1.6), color) if isinstance(color, _Real) else color


def faded(color, share=0.62) -> str:
    """The color of a part that stands back, still told by its hue."""
    if isinstance(color, _Empty):
        return color
    return mix(color, real(shown(PANEL)), 0.35 * share / 0.62) if isinstance(color, _Real) else mix(color, PANEL, share)


def named_colors(names, others=(), palette=None) -> list:
    """A color for each of these names, true to what they say. "red light" is red and "darkness" nearly black (`real` ones, the same on every page), what is
    gone or missing is EMPTY, the others take the palette in order, without the hues that already mean something. `others`: the names in
    the other half of a comparison; whatever has the same name there gets the same color here."""
    key = lambda name: clean(name).casefold()       # noqa: E731
    mine, theirs, palette = [key(n) for n in names], [key(n) for n in others], list(palette or SERIES)
    lists = sorted([mine, theirs], key=lambda one: (-len(one), one)) if theirs else [mine]
    every, out, given = list(dict.fromkeys(n for one in lists for n in one)), {}, {}
    for name in every:
        if is_gone(name):
            out[name] = EMPTY
        elif tone := name_color(name):          # a second red thing is a lighter or a darker red
            many = given[tone] = given.get(tone, -1) + 1
            light = _contrast(real(tone), real("#000000")) > 6
            out[name] = mix(real(tone), real("#000000" if light == bool(many % 2) else "#FFFFFF"), min(0.32 * ((many + 1) // 2), 0.7)) if many else real(tone)
    free = [c for c in palette if not _spoken_of(c, every)] or palette
    for name in every:
        if name not in out:
            beside = {out.get(n) for one in lists if name in one for n in one}
            out[name] = next((c for c in free if c not in out.values()), None) or next((c for c in [*free, *palette] if c not in beside), free[len(out) % len(free)])
    return [out[n] for n in mine]


def _spoken_of(color, names) -> bool:
    """Whether one of these names speaks of the hue of a color, so that nothing else may have it."""
    return color_word(_plain_rgb(color)) in {color_word(_plain_rgb(c)) for n in names for c in ([name_color(n)] if name_color(n) else colors_in(n))}


def free_color(names, *wanted) -> str:
    """The first of these colors, or else of SERIES, that none of the names speaks of."""
    return next((c for c in (*wanted, *SERIES) if not _spoken_of(c, names)), wanted[0])


def said_colors(names) -> list:
    """Only what the names say: a color, EMPTY, or None where the box chooses."""
    return [c if isinstance(c, (_Real, _Empty)) else None for c in named_colors(names)]


# Every color of every shape passes through this one name when it is set.
_plain_rgb = _mobjects.color_to_rgb


def _themed_rgb(color):
    color = dressed(color)
    if _theme == "dark" or isinstance(color, _Real):
        return _plain_rgb(color)
    return _plain_rgb(shown(color if isinstance(color, str) and color.startswith("#") else rgb_to_hex(_plain_rgb(color))))


_mobjects.color_to_rgb = _themed_rgb

FRAME_X, FRAME_Y = 64 / 9, 4.0
ORIGIN2 = (0.0, 0.0)


# --- Parameters --------------------------------------------------------------------------------

class Params(dict):
    """Normalized parameters: p["speed"] and p.speed are the same."""

    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError:
            raise AttributeError(f"no parameter {name!r}") from None


def _words(en: str, pl: str) -> dict:
    return {"en": en, "pl": pl}


def number(lo, hi, default, en, pl, step=None, wide=False) -> dict:
    """`wide`: the range is there for true values in any unit, so a slider should span a few times the value it starts from."""
    return {"type": "number", "min": lo, "max": hi, "step": step or round((hi - lo) / 100, 6),
            "default": default, "label": _words(en, pl), **({"wide": True} if wide else {})}


def integer(lo, hi, default, en, pl) -> dict:
    return {"type": "int", "min": lo, "max": hi, "step": 1, "default": default, "label": _words(en, pl)}


def choice(options, default, en, pl) -> dict:
    return {"type": "choice", "options": list(options), "default": default, "label": _words(en, pl)}


def words(default, en, pl, max=40, used_when=None) -> dict:
    """`used_when`: {"marks": ["mean", "both"]} for a word that is drawn only then."""
    return {"type": "text", "max": max, "default": default, "label": _words(en, pl), **({"used_when": used_when} if used_when else {})}


def items(default, en, pl, lo=1, hi=6, item="text", max=None) -> dict:
    return {"type": "list", "item": item, "minItems": lo, "maxItems": hi, "default": list(default),
            "label": _words(en, pl), **({"max": max} if max else {})}


def switch(default, en, pl) -> dict:
    return {"type": "bool", "default": default, "label": _words(en, pl)}


def fact(en, pl, unit="", why="", **bounds) -> dict:
    """One entry of manifest["facts"]. Bounds are min=, max= or is_=; with one of them `why` says what is wrong."""
    spec = {"label": _words(en, pl)}
    if unit:
        spec["unit"] = unit
    spec.update({key.rstrip("_"): value for key, value in bounds.items()})
    if why:
        spec["why"] = why
    return spec


TITLE = words("", "Title", "Tytuł", max=70)
ITEM_CHARS = 80          # of one text of a list whose manifest does not say


def _to_number(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, str):
        value = value.strip().replace(",", ".").replace("−", "-").rstrip("%")
    try:
        value = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return value if math.isfinite(value) else None


def _held(text: str, most: int) -> str:
    """The longest beginning of a text that a box takes, whole words where that leaves most of it."""
    if len(text) <= most:
        return text
    end = most if text[most] == " " else text[:most].rfind(" ")
    return text[:end if end > 0.6 * most else most].strip()


def _normal(spec: dict, value: Any):
    kind, default = spec["type"], spec["default"]
    if kind in ("number", "int"):
        got = _to_number(value)
        if got is None:
            return default
        got = min(max(got, spec["min"]), spec["max"])
        return int(round(got)) if kind == "int" else round(got, 6)
    if kind == "bool":
        if isinstance(value, str):
            return value.strip().lower() in ("true", "yes", "1", "on", "tak")
        return bool(value) if isinstance(value, (bool, int, float)) else default
    if kind == "choice":
        wanted = str(value).strip().lower()
        return next((o for o in spec["options"] if str(o).lower() == wanted), default)
    if kind == "text":
        if value is None or isinstance(value, (dict, list)):
            return default
        return _held(clean(value), spec["max"])
    if isinstance(value, str):  # list, written as one line
        value = re.split(r"[;\n|]" if re.search(r"[;\n|]", value) else ",", value)
    if not isinstance(value, (list, tuple)):
        return list(default)
    if spec["item"] == "number":
        got = [n for n in map(_to_number, value) if n is not None]
        filler = got[-1] if got else 0
    else:
        got = [_held(clean(v), spec.get("max", ITEM_CHARS)) for v in value if not isinstance(v, (dict, list)) and v is not None]
        got = [v for v in got if v]
        filler = "…"
    if not got:         # told to be empty, where that is allowed, it is: the words of the example do not come back
        return [] if spec["minItems"] == 0 and not any(clean(v) if isinstance(v, str) else v for v in value) else list(default)
    return (got + [filler] * spec["minItems"])[:max(len(got), spec["minItems"])][:spec["maxItems"]]


def normalize(manifest: dict, params: Any) -> Params:
    """Clamp, convert, drop the unknown, fill the missing: a sloppy plan still draws."""
    given = params if isinstance(params, dict) else {}
    return Params({name: _normal(spec, given[name]) if name in given else
                   (list(spec["default"]) if spec["type"] == "list" else spec["default"])
                   for name, spec in manifest["params"].items()})


MOVABLE = ("number", "int", "bool", "choice")
LINKS = ("moves", "along", "through", "joined to", "locked to", "as wide as", "as tall as")      # what a new box may declare: links.py


def complete_manifest(m: dict) -> dict:
    """The manifest with what a box saved before these keys existed does not have."""
    movable = [n for n, s in m["params"].items() if s["type"] in ("number", "int")]
    return {**m, "always": m.get("always") or m["says"], "facts": m.get("facts") or {},
            "main": m["main"] if "main" in m else movable[:3], "ghost": m.get("ghost") or []}


def check_manifest(m: Any, full: bool = False) -> None:
    """Raises ValueError that says which part of the manifest is wrong. `full` also wants what new boxes must have."""
    def need(ok, what):
        if not ok:
            raise ValueError("manifest: " + what)

    def finite(v):
        return type(v) in (int, float) and math.isfinite(v)

    def bilingual(v, what, most=300):
        need(isinstance(v, dict) and set(v) == {"en", "pl"}
             and all(isinstance(t, str) and t.strip() and len(t) <= most for t in v.values()),
             f"{what} must be {{'en': '...', 'pl': '...'}}, each at most {most} characters")

    need(isinstance(m, dict), "must be a dict")
    need(isinstance(m.get("id"), str) and re.fullmatch(r"[a-z][a-z0-9_]{2,39}", m["id"]),
         "id must be snake_case, 3 to 40 characters")
    bilingual(m.get("title"), "title")
    bilingual(m.get("says"), "says")
    for key in ("good_for", "shape"):
        need(isinstance(m.get(key), list) and 1 <= len(m[key]) <= 40
             and all(isinstance(t, str) and 0 < len(t) <= 80 for t in m[key]), f"{key} must be a list of short strings")
    need(isinstance(m.get("params"), dict) and len(m["params"]) <= 20, "params must be a dict of at most 20")
    for name, s in m["params"].items():
        need(isinstance(name, str) and re.fullmatch(r"[a-z][a-z0-9_]{0,29}", name), f"bad parameter name {name!r}")
        need(isinstance(s, dict) and s.get("type") in ("number", "int", "choice", "text", "list", "bool"),
             f"params.{name}.type is unknown")
        when = s.get("used_when", {})
        need(isinstance(when, dict) and all(k in m["params"] and isinstance(v, list) and v for k, v in when.items()),
             f"params.{name}.used_when must be {{another parameter: [its values]}}")
        bilingual(s.get("label"), f"params.{name}.label")
        for word in s["label"].values():
            for other in re.findall(r"\{(.*?)\}", word):
                need(isinstance(m["params"].get(other), dict) and m["params"][other].get("type") == "text",
                     f"params.{name}.label names {{{other}}}, which is not a text parameter")
        need("default" in s, f"params.{name} needs a default")
        d, kind = s["default"], s["type"]
        if kind in ("number", "int"):
            need(all(finite(s.get(k)) for k in ("min", "max", "step"))
                 and finite(d) and s["min"] <= d <= s["max"] and s["min"] < s["max"] and s["step"] > 0,
                 f"params.{name} needs min < max, step > 0 and a default between them")
        elif kind == "choice":
            need(isinstance(s.get("options"), list) and 2 <= len(s["options"]) <= 12
                 and all(isinstance(o, str) for o in s["options"]) and d in s["options"],
                 f"params.{name} needs 2 to 12 options and a default among them")
        elif kind == "text":
            need(type(s.get("max")) is int and 1 <= s["max"] <= 400 and isinstance(d, str) and len(d) <= s["max"],
                 f"params.{name} needs max (at most 400) and a default that fits")
        elif kind == "list":
            need(s.get("item") in ("text", "number") and type(s.get("minItems")) is int
                 and type(s.get("maxItems")) is int and 0 <= s["minItems"] <= s["maxItems"] <= 40
                 and isinstance(d, list) and s["minItems"] <= len(d) <= s["maxItems"]
                 and all(isinstance(v, str) if s["item"] == "text" else type(v) in (int, float) for v in d),
                 f"params.{name} needs item, minItems, maxItems and a default list that fits")
            need("max" not in s or type(s["max"]) is int and 1 <= s["max"] <= 160 and s["item"] == "text" and all(len(v) <= s["max"] for v in d),
                 f"params.{name}.max is the longest one text may be: at most 160, and the default must fit")
        else:
            need(isinstance(d, bool), f"params.{name}.default must be true or false")
    need(isinstance(m.get("example"), dict) and set(m["example"]) <= set(m["params"]),
         "example must use only the box's own parameters")

    # What the planner uses to stay truthful. Boxes saved earlier do not have it: see complete_manifest().
    movable = [n for n, s in m["params"].items() if s["type"] in MOVABLE]
    for key in ("always", "facts", "main") if full else ():
        need(key in m, f"{key} is missing")
    if "always" in m:
        bilingual(m["always"], "always")
        need(not full or len(m["always"]["en"]) <= 110, "always.en must be at most 110 characters")
    if "regime" in m:
        need(isinstance(m["regime"], str) and 0 < len(m["regime"].strip()) <= 300, "regime must be a short English string")
    if "facts" in m:
        need(isinstance(m["facts"], dict) and len(m["facts"]) <= 8 and (m["facts"] or not full),
             "facts must be a dict of 1 to 8")
        for name, s in m["facts"].items():
            need(isinstance(name, str) and re.fullmatch(r"[a-z][a-z0-9_]{0,29}", name), f"bad fact name {name!r}")
            need(isinstance(s, dict) and set(s) <= {"label", "unit", "min", "max", "is", "why"},
                 f"facts.{name} may have label, unit, min, max, is, why")
            bilingual(s.get("label"), f"facts.{name}.label")
            need(isinstance(s.get("unit", ""), str) and len(s.get("unit", "")) <= 20, f"facts.{name}.unit must be a short string")
            need(all(finite(s[k]) for k in ("min", "max") if k in s) and isinstance(s.get("is", True), bool),
                 f"facts.{name}: min and max are numbers, is is True or False")
            need(isinstance(s.get("why", ""), str) and len(s.get("why", "")) <= 300 and (s.get("why") or not {"min", "max", "is"} & set(s)),
                 f"facts.{name}.why must say what is wrong outside the bounds")
    for key, allowed, most in (("main", movable, 3), ("ghost", list(m["params"]), 20)):
        if key in m:
            need(isinstance(m[key], list) and len(m[key]) <= most and len(set(map(str, m[key]))) == len(m[key])
                 and all(n in allowed for n in m[key]),
                 f"{key} must be a list of at most {most} of the box's own " + ("sliders, choices or switches" if key == "main" else "parameters"))
    need(not full or m["main"] or not movable, "main must name 1 to 3 parameters worth moving first")


def check_declared(m: dict) -> None:
    """What a box that a model writes now has to say besides: words for its choices, and what of it touches, passes or equals what."""
    def need(ok, what):
        if not ok:
            raise ValueError("manifest: " + what)

    options, names = [o for s in m["params"].values() if s["type"] == "choice" for o in s["options"]], m.get("option_names", {})
    good = lambda v: isinstance(v, dict) and set(v) == {"en", "pl"} and all(isinstance(t, str) and t.strip() and len(t) <= 60 for t in v.values())      # noqa: E731
    unnamed = [o for o in options if not (isinstance(names, dict) and good(names.get(o)))]
    need(not unnamed, f"a person chooses between {', '.join(options[:6])} on the page, in their own language, and {', '.join(unnamed[:6])} has no words for that: "
         f'add "option_names": {{"{(unnamed or [""])[0]}": {{"en": "...", "pl": "..."}}, ...}} with every option of every choice')
    links = m.get("links")
    need(isinstance(links, str) and len(links.strip()) >= 12 or isinstance(links, list) and 1 <= len(links) <= 8,
         'links is missing: a list of 1 to 8 such as ["hand", "moves", "door"], or a sentence that says why nothing in this picture touches, passes or equals another thing')
    for link in links if isinstance(links, list) else ():
        need(isinstance(link, list) and len(link) >= 3 and all(isinstance(w, str) and w.strip() for w in link) and link[1] in LINKS and (len(link) == 3 or link[1] == "along")
             and len({link[0], *link[2:]}) == len(link) - 1,
             f'links: each is ["one part", verb, "another part"], and the verb is one of {", ".join(LINKS)}; only "along" names several')


# --- Places ------------------------------------------------------------------------------------

class Area:
    """A rectangle of the frame, and ways to cut it up."""

    __slots__ = ("x0", "y0", "x1", "y1")

    def __init__(self, x0, y0, x1, y1):
        self.x0, self.y0, self.x1, self.y1 = float(x0), float(y0), float(x1), float(y1)

    @property
    def w(self):
        return self.x1 - self.x0

    @property
    def h(self):
        return self.y1 - self.y0

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2

    @property
    def center(self):
        return (self.cx, self.cy)

    def inset(self, dx, dy=None):
        dy = dx if dy is None else dy
        return Area(self.x0 + dx, self.y0 + dy, self.x1 - dx, self.y1 - dy)

    def cut(self, side: str, size: float, gap: float = 0.0):
        """(the strip on that side, the rest)."""
        a = self
        if side == "top":
            return Area(a.x0, a.y1 - size, a.x1, a.y1), Area(a.x0, a.y0, a.x1, a.y1 - size - gap)
        if side == "bottom":
            return Area(a.x0, a.y0, a.x1, a.y0 + size), Area(a.x0, a.y0 + size + gap, a.x1, a.y1)
        if side == "left":
            return Area(a.x0, a.y0, a.x0 + size, a.y1), Area(a.x0 + size + gap, a.y0, a.x1, a.y1)
        return Area(a.x1 - size, a.y0, a.x1, a.y1), Area(a.x0, a.y0, a.x1 - size - gap, a.y1)

    def split(self, share: float = 0.5, gap: float = 0.35):
        """Two parts: left and right in the wide view, top and bottom in the compact one. `share` is the first one's."""
        if narrow():
            return self.cut("top", (self.h - gap) * share, gap)
        return self.cut("left", (self.w - gap) * share, gap)

    def columns(self, n: int, gap: float = 0.0) -> list:
        w = (self.w - gap * (n - 1)) / n
        return [Area(self.x0 + i * (w + gap), self.y0, self.x0 + i * (w + gap) + w, self.y1) for i in range(n)]

    def rows(self, n: int, gap: float = 0.0) -> list:
        """From top to bottom."""
        h = (self.h - gap * (n - 1)) / n
        return [Area(self.x0, self.y1 - i * (h + gap) - h, self.x1, self.y1 - i * (h + gap)) for i in range(n)]


BODY = Area(-6.7, -3.7, 6.7, 2.95)

# The same numbers as FRAMES in src/shared/picture.ts. A picture is made for one view at a time.
FRAMES = {"wide": (128 / 9, 8.0), "compact": (9.6, 8.0)}
_view = "wide"


# --- The language of a picture ------------------------------------------------------------------

_POLISH = re.compile(r"[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]")
_POLISH_WORDS = frozenset("tys mln mld oraz nie jest przed bez dla przy lub czas lata lat dni dzień godziny minuty sekundy miesiące koszty koszt cena ile sztuki".split())
_ENGLISH_WORDS = frozenset("the of and with from is are for after before".split())


def guess_language(texts) -> str:
    """The language of the learner's words, for a request that does not say it."""
    found = [w.lower() for text in texts for w in re.findall(r"[^\W\d_]+", str(text))]
    polish = sum(bool(_POLISH.search(w)) or w in _POLISH_WORDS for w in found)
    return "pl" if polish and polish >= sum(w in _ENGLISH_WORDS for w in found) else "en"


def set_language(name: "str | None", texts=()) -> None:
    """Chooses how numbers are written in the pictures that follow: "pl", "en", or by the learner's words."""
    texts = [str(t) for t in texts]
    _type.set_language(name if name in ("en", "pl") else guess_language(texts), texts)


def set_view(name: str) -> None:
    """Chooses the frame for the pictures that follow. BODY changes in place: boxes hold on to it."""
    global _view, FRAME_X, FRAME_Y
    if name not in FRAMES:
        raise ValueError(f"unknown view {name!r}")
    _view = name
    FRAME_X, FRAME_Y = FRAMES[name][0] / 2, FRAMES[name][1] / 2
    side = 6.7 if name == "wide" else FRAME_X - 0.35
    BODY.x0, BODY.x1 = -side, side
    _type.set_type(name)


def narrow() -> bool:
    """True in the compact view: 9.6 wide, words 15% larger, parts one under another."""
    return _view == "compact"


def compare_mode(manifest: dict, compare) -> "str | None":
    """"ghost", "halves" or None: compareMode in src/shared/picture.ts, the same rule."""
    if not compare:
        return None
    names = list(compare.get("params") or {})
    return "ghost" if names and all(n in (manifest.get("ghost") or []) for n in names) else "halves"


def body(p) -> Area:
    """Where the picture goes: everything under the title, or the whole frame when there is none."""
    return BODY if p["title"] else Area(BODY.x0, BODY.y0, BODY.x1, 3.7)


def spread(values: Iterable[float], gap: float, lo: float, hi: float) -> list[float]:
    """Moves values apart until neighbours are `gap` from each other, staying between lo and hi."""
    values = [float(v) for v in values]
    n = len(values)
    if n < 2:
        return [min(max(v, lo), hi) for v in values]
    gap = min(gap, (hi - lo) / (n - 1))
    order = sorted(range(n), key=lambda i: values[i])
    out = [min(max(values[i], lo), hi) for i in order]
    for _ in range(60):
        moved = False
        for k in range(n - 1):
            need = gap - (out[k + 1] - out[k])
            if need > 1e-9:
                out[k] -= need / 2
                out[k + 1] += need / 2
                moved = True
        out[0], out[-1] = max(out[0], lo), min(out[-1], hi)
        if not moved:
            break
    for k in range(1, n):
        out[k] = max(out[k], out[k - 1] + gap)
    if out[-1] > hi:
        out[-1] = hi
        for k in range(n - 2, -1, -1):
            out[k] = min(out[k], out[k + 1] - gap)
    result = [0.0] * n
    for k, i in enumerate(order):
        result[i] = out[k]
    return result


# --- Shapes ------------------------------------------------------------------------------------

def _xyz(points) -> np.ndarray:
    a = np.asarray(points, dtype=float).reshape(len(points), -1)
    return a if a.shape[1] == 3 else np.hstack([a[:, :2], np.zeros((len(a), 1))])


def _corners(points) -> np.ndarray:
    """Straight segments as manimgl's quadratic path."""
    a = _xyz(points)
    out = np.empty((2 * len(a) - 1, 3))
    out[0::2] = a
    out[1::2] = (a[:-1] + a[1:]) / 2
    return out


def segments(paths, color=INK, width=4, opacity=1.0) -> VMobject:
    """Several polylines as one shape."""
    mob = VMobject(stroke_color=color, stroke_width=width, stroke_opacity=opacity)
    joined = []
    for path in paths:
        if len(path) < 2:
            continue
        if len(path) > 40:
            path = thin(path)
        pts = _corners(path)
        if joined:
            joined.append(joined[-1][-1:])
        joined.append(pts)
    if joined:
        points = np.concatenate(joined)
        mob.set_points(points)
        # Corner pieces between almost parallel bits of a finely sampled curve only leave specks.
        if len(points) > 60 and not _has_corner(points):
            mob.set_joint_type("no_joint")
    return mob


def thin(path, step=0.07) -> np.ndarray:
    """Drops points of a finely sampled curve that add no shape: pixel-sized strokes pile up into specks."""
    path = np.asarray(path, dtype=float)
    keep, last = [0], path[0]
    for i in range(1, len(path) - 1):
        d, ahead = path[i] - last, path[i + 1] - path[i]
        size, next_size = math.hypot(d[0], d[1]), math.hypot(ahead[0], ahead[1])
        turn = (d[0] * ahead[0] + d[1] * ahead[1]) < 0.995 * size * next_size
        if size >= step or (turn and size > 0.015):
            keep.append(i)
            last = path[i]
    return path[[*keep, len(path) - 1]]


def _has_corner(points) -> bool:
    a = np.diff(points[0::2, :2], axis=0)
    size = np.hypot(a[:, 0], a[:, 1])
    cos = (a[1:] * a[:-1]).sum(1) / np.maximum(size[1:] * size[:-1], 1e-12)
    return bool(((cos < 0.97) & (size[1:] > 1e-6) & (size[:-1] > 1e-6)).any())


def line(points, color=INK, width=4, opacity=1.0) -> VMobject:
    """A polyline through the points."""
    return segments([points], color, width, opacity)


def dashed(a, b, color=MUTED, width=2.5, dash=0.14, opacity=1.0) -> VMobject:
    a, b = np.array(a[:2], dtype=float), np.array(b[:2], dtype=float)
    length = float(np.hypot(*(b - a)))
    n = max(1, int(length / (2 * dash)))
    at = np.linspace(0, 1, 2 * n + 2)
    return segments([(a + (b - a) * at[2 * i], a + (b - a) * at[2 * i + 1]) for i in range(n + 1)],
                    color, width, opacity)


def polygon(points, color=BLUE, opacity=0.3, stroke=0.0, stroke_color=None) -> VMobject:
    """A closed filled shape."""
    mob = VMobject(fill_color=color, fill_opacity=opacity, stroke_color=stroke_color or color, stroke_width=stroke)
    if len(points) > 2:
        mob.set_points(_corners([*_xyz(points), _xyz(points)[0]]))
    return mob


def part_fill(points, color=BLUE, opacity=0.92) -> VMobject:
    """A closed filled shape of a named part, with what its color asks for: only a dashed outline where nothing is (EMPTY), and an edge where
    the color is nearly that of the page, as darkness is on a dark one."""
    if isinstance(color, _Empty):
        pts = np.asarray(points, dtype=float)[:, :2]
        return VGroup(*(dashed(a, b, color, 2.5, 0.1) for a, b in zip(pts, np.roll(pts, -1, 0)) if np.hypot(*(b - a)) > 1e-3))
    edge = _contrast(color, BG) < 1.6
    return polygon(points, color, opacity, 2.5 if edge else 0, MUTED if edge else None)


def ellipse(at, rx, ry=None, color=BLUE, opacity=1.0, stroke=0.0, stroke_color=None) -> VMobject:
    n, ry = 8, rx if ry is None else ry
    angle = np.linspace(0, 2 * np.pi, 2 * n + 1)
    reach = np.where(np.arange(2 * n + 1) % 2, 1 / np.cos(np.pi / n), 1.0)
    pts = np.stack([at[0] + rx * reach * np.cos(angle), at[1] + ry * reach * np.sin(angle), 0 * angle], 1)
    pts[-1] = pts[0]
    mob = VMobject(fill_color=color, fill_opacity=opacity, stroke_color=stroke_color or color, stroke_width=stroke)
    mob.set_points(pts)
    if opacity > 0.5 and rx > 0.1:
        mob.disc = str(color)       # for picture_problems: a solid thing that must not hide another one
    return mob


def dot(at, r=0.09, color=INK, opacity=1.0) -> VMobject:
    return ellipse(at, r, color=color, opacity=opacity)


def ring(at, r, color=INK, width=3, opacity=1.0) -> VMobject:
    mob = ellipse(at, r, color=color, opacity=0, stroke=width)
    return mob.set_stroke(opacity=opacity) if opacity < 1 else mob


def dots(points, r=0.05, color=INK, opacity=1.0) -> VMobject:
    """Many equal dots as one shape: cheap enough for hundreds of particles."""
    points = np.asarray(points, dtype=float).reshape(-1, len(points[0]) if len(points) else 2)[:, :2]
    mob = VMobject(stroke_width=0, stroke_opacity=0, fill_color=color, fill_opacity=0)
    if len(points):
        from text import Glyphs, outline_points
        angle = np.linspace(0, 2 * np.pi, 13)
        reach = np.where(np.arange(13) % 2, 1 / math.cos(math.pi / 6), 1.0)
        unit = np.stack([r * reach * np.cos(angle), r * reach * np.sin(angle)], 1)
        unit[-1] = unit[0]
        pts, starts = outline_points([unit + p for p in points])
        mob = Glyphs(pts, starts, color)
        if opacity < 1:
            mob.set_fill(opacity=opacity)
    return mob


def polygons(shapes, color=INK, opacity=1.0) -> VMobject:
    """Many filled polygons of one color as one shape."""
    from text import Glyphs, outline_points
    pts, starts = outline_points([_corners([*s, s[0]])[:, :2] for s in shapes if len(s) > 2])
    mob = Glyphs(pts, starts, color)
    return mob.set_fill(opacity=opacity) if opacity < 1 and len(pts) else mob


def band(top, bottom, color=INK, opacity=1.0) -> VMobject:
    """The area between two polylines with the same number of points, in narrow slices.

    One big polygon would be filled by triangles that all start in one corner and overlap many
    times; slices cost a fraction of that on a computer without a graphics card.
    """
    from text import Glyphs
    a, b = _xyz(top), _xyz(bottom)
    n = len(a) - 1
    if n < 1:
        return VMobject()
    corners = np.stack([b[:-1], b[1:], a[1:], a[:-1], b[:-1]], 1)     # (n, 5, 3)
    path = np.empty((n, 10, 3))
    path[:, 0:9:2] = corners
    path[:, 1:8:2] = (corners[:, :-1] + corners[:, 1:]) / 2
    path[:, 9] = corners[:, 4]                                        # ends the slice
    points = path.reshape(-1, 3)[:-1]
    starts = np.repeat(np.arange(n) * 10, 5)
    mob = Glyphs(points, starts, color)
    return mob.set_fill(opacity=opacity) if opacity < 1 else mob


def card(area: Area, color=FAINT, fill=PANEL, opacity=1.0, stroke=2.5, radius=0.16) -> VMobject:
    """A rounded rectangle."""
    r = max(1e-3, min(radius, area.w / 2 - 1e-3, area.h / 2 - 1e-3))
    pts = []
    for cx, cy, a0 in ((area.x1 - r, area.y1 - r, 0), (area.x0 + r, area.y1 - r, 90),
                       (area.x0 + r, area.y0 + r, 180), (area.x1 - r, area.y0 + r, 270)):
        angle = np.radians(a0 + np.linspace(0, 90, 5))
        reach = np.where(np.arange(5) % 2, 1 / math.cos(math.radians(22.5)), 1.0)
        arc = np.stack([cx + r * reach * np.cos(angle), cy + r * reach * np.sin(angle)], 1)
        if pts:
            pts.append(((pts[-1][-1] + arc[0]) / 2)[None])
        pts.append(arc)
    first = pts[0][0]
    pts.append(np.array([(pts[-1][-1] + first) / 2, first]))
    mob = VMobject(fill_color=fill, fill_opacity=opacity, stroke_color=color, stroke_width=stroke)
    mob.set_points(_xyz(np.concatenate(pts)))
    return mob


def bend_path(a, b, bend=0.0, n=24) -> np.ndarray:
    """Points from a to b along an arc that swells to the left by `bend` times the distance."""
    a, b = np.array(a[:2], dtype=float), np.array(b[:2], dtype=float)
    if abs(bend) < 1e-6:
        return np.stack([a + (b - a) * t for t in np.linspace(0, 1, 2 if n < 3 else n)])
    side = np.array([-(b - a)[1], (b - a)[0]]) * bend * 2
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * a + 2 * t * (1 - t) * ((a + b) / 2 + side) + t ** 2 * b


def point_along(path, share) -> np.ndarray:
    """The point at a share (0..1) of a polyline's length."""
    path = np.asarray(path, dtype=float)[:, :2]
    steps = np.hypot(*np.diff(path, axis=0).T)
    at = np.concatenate([[0], np.cumsum(steps)])
    d = min(max(share, 0.0), 1.0) * at[-1]
    return np.array([np.interp(d, at, path[:, 0]), np.interp(d, at, path[:, 1])])


def trim(path, start=0.0, end=0.0) -> np.ndarray:
    """A polyline without its first `start` and last `end` units of LENGTH, not shares: see `first_share` for a line that grows."""
    path = np.asarray(path, dtype=float)[:, :2]
    at = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(path, axis=0).T))])
    lo, hi = start, max(at[-1] - end, start + 1e-3)
    inside = path[(at > lo + 1e-6) & (at < hi - 1e-6)]
    ends = [np.array([np.interp(d, at, path[:, 0]), np.interp(d, at, path[:, 1])]) for d in (lo, hi)]
    return np.array([ends[0], *inside, ends[1]])


def first_share(path, share) -> np.ndarray:
    """The first `share` (0..1) of a polyline: a line that is being drawn. At 1 it is the whole line, to its very end."""
    path = np.asarray(path, dtype=float)[:, :2]
    if share >= 1 or len(path) < 2:
        return path
    at = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(path, axis=0).T))])
    here = max(float(share), 1e-3) * at[-1]
    return np.array([*path[at < here - 1e-9], [np.interp(here, at, path[:, 0]), np.interp(here, at, path[:, 1])]])


def arrow_on(path, color=INK, width=4, tip=0.2, opacity=1.0) -> VGroup:
    """An arrow that follows a polyline."""
    path = np.asarray(path, dtype=float)[:, :2]
    length = float(np.hypot(*np.diff(path, axis=0).T).sum())
    if length < 1e-3:
        return VGroup()
    tip = min(tip, length * 0.6)
    shaft = trim(path, 0, tip * 0.9)
    end, back = path[-1], shaft[-1]
    d = end - back
    d = d / max(np.hypot(*d), 1e-9)
    side = np.array([-d[1], d[0]]) * tip * 0.48
    base = end - d * tip
    return VGroup(line(shaft, color, width, opacity), polygon([end, base + side, base - side], color, opacity))


def arrow(a, b, color=INK, width=4, bend=0.0, buff=0.0, tip=0.2, opacity=1.0) -> VGroup:
    """An arrow from a to b that stops `buff` short of both ends."""
    path = bend_path(a, b, bend)
    if buff:
        length = float(np.hypot(*np.diff(path, axis=0).T).sum())
        path = trim(path, min(buff, length * 0.45), min(buff, length * 0.45))
    return arrow_on(path, color, width, tip, opacity)


def brace(a, b, color=MUTED, size=0.18, width=2.5) -> VMobject:
    """A bracket along a-b that points to the left of the direction of travel."""
    a, b = np.array(a[:2], dtype=float), np.array(b[:2], dtype=float)
    d = (b - a) / max(np.hypot(*(b - a)), 1e-9)
    up = np.array([-d[1], d[0]]) * size
    m = (a + b) / 2
    return segments([(a, a + up / 2, m + up / 2, m + up), (m + up / 2, b + up / 2, b)], color, width)


_type.INK_OF = lambda color: readable(dressed(color)) if dressed(color) is not color else color


def title(text) -> Label:
    """The box's heading, in the strip above BODY: one line, or two smaller ones in the compact view."""
    text, width = clean(text), 2 * BODY.x1 - 0.4
    one = label(text, 0.46, at=(0, 3.42), width=width, weight="SemiBold", smallest=0.34)
    if not (narrow() and one.cut):
        return one
    return label(text, 0.34, at=(0, 3.46), width=width, lines=2, weight="SemiBold")


def legend(entries, area: Area, size=0.3) -> VGroup:
    """(text, color) pairs: a swatch and a name, side by side; in two or more rows when the names are long
    and the area is high enough for them."""
    entries = [(t, c) for t, c in entries if clean(t)]
    out = VGroup()
    if not entries:
        return out
    wanted = [text_width(clean(t), size) + 0.75 for t, _ in entries]
    fitting = max(1, min(len(entries), int(area.h / (1.25 * sized(size)) + 1e-6)))
    for count in range(1, fitting + 1):
        each = -(-len(entries) // count)
        rows = [range(k, min(k + each, len(entries))) for k in range(0, len(entries), each)]
        if all(sum(wanted[i] for i in row) <= area.w for row in rows):
            break
    for row, place in zip(rows, area.rows(len(rows))):
        widths = [wanted[i] for i in row]
        if sum(widths) > area.w:
            widths = [min(w, area.w / len(row)) for w in widths]
        x = place.cx - sum(widths) / 2
        for i, w in zip(row, widths):
            text, color = entries[i]
            name = label(text, size, INK, at=(x + 0.42, place.cy), width=w - 0.62, align="left")
            name.stands_for = dressed(color)         # studio.curves: this is the name of the curve of that color
            if isinstance(color, _Empty) or _contrast(color, BG) < 1.6:      # what is not there, or as dark as the page: a small field with an edge
                out.add(part_fill([(x, place.cy - 0.09), (x + 0.32, place.cy - 0.09), (x + 0.32, place.cy + 0.09), (x, place.cy + 0.09)], color), name)
            else:
                out.add(line([(x, place.cy), (x + 0.32, place.cy)], color, 6), name)
            x += w
    return out


_POWERS = str.maketrans("-0123456789", "⁻⁰¹²³⁴⁵⁶⁷⁸⁹")


def _grouped(digits: str) -> str:
    """12345.5 as 12,345.5, or as 12 345,5 in a Polish picture. Four digits stand together."""
    whole, dot_, rest = digits.partition(".")
    pl = _type.language() == "pl"
    if len(whole) > 4:
        whole = f"{int(whole):,}".replace(",", _type.THIN if pl else ",")
    return whole + (("," if pl else ".") + rest if dot_ else "")


def _large(size) -> list:
    """(limit, what stands behind the number) from which a word replaces the zeros."""
    return [(1e12, "×10¹²"), (1e9, " mld"), (1e6, " mln")] if _type.language() == "pl" else [(1e12, "×10¹²"), (1e9, "×10⁹"), (1e6, "M")]


def _digits_of(value: float, digits, most=5) -> int:
    """As many digits as were asked for; else three, or up to `most` when the number is exactly that: 12.75 is not 12.8."""
    return digits or next((n for n in range(3, most + 1) if abs(value - float(f"{value:.{n}g}")) <= 1e-9 * abs(value)), 3)


def _rounded(value: float, digits: int) -> str:
    places = max(0, digits - 1 - int(math.floor(math.log10(abs(value)))))
    text = f"{abs(value):.{min(places, 6)}f}"
    return (text.rstrip("0").rstrip(".") or "0") if "." in text else text


def fmt(value: float, digits: "int | None" = None, within: "float | None" = None, size: float = 0.34) -> str:
    """A number as the language of the picture writes it: 1200, 3.5, 109,200, 1.2M, or 3,5, 109 200, 1,2 mln.
    Whole numbers are not rounded. `within` is the room it has at `size`: only when it is too long there, "109.2k" or
    "109,2 tys."."""
    value = float(value)
    if not math.isfinite(value):
        return "∞" if value > 0 else "−∞"
    size_, sign = abs(value), "−" if value < 0 else ""
    if size_ >= 1e15:
        power = int(math.floor(math.log10(size_)))
        return f"{sign}{_grouped(_rounded(size_ / 10.0 ** power, 2))}×10{str(power).translate(_POWERS)}"
    if value == 0:
        return "0"
    n = _digits_of(size_, digits)
    if size_ >= 1e6 and (size_ >= 1e9 or digits or n > 3 or not size_.is_integer() or abs(size_ - float(f"{size_:.3g}")) < 1):
        limit, unit = next((limit, unit) for limit, unit in _large(size_) if size_ >= limit)
        return sign + _grouped(_rounded(size_ / limit, n)) + unit
    text = _grouped(f"{size_:.0f}" if size_ >= 1e4 else _rounded(size_, n))
    if within and size_ >= 1e4 and text_width(sign + text, size) > within:
        short = [_grouped(_rounded(size_ / 1e3, n)) + (" tys." if _type.language() == "pl" else "k") for n in (4, 3)]
        # "109 200" is shorter than "109,2 tys.": the word only helps where it takes less room.
        text = next((t for t in short if text_width(sign + t, size) <= within), min([text, *short], key=lambda t: text_width(t, size)))
    return "0" if text == "0" else sign + text


def amount(value: float, unit: str = "", within: "float | None" = None, size: float = 0.34) -> str:
    """A number with its unit, short enough for `within` where that is possible."""
    unit = clean(unit)
    if not unit:
        return fmt(value, None, within, size)
    written = fmt(value, None, None if within is None else max(within - text_width(f" {unit}", size), 0.1), size)
    return f"{written} {after_number(written, unit, language())}"


def _exactly(value: float, digits: int) -> tuple[str, float]:
    """A number to so many digits, however large it is, and what it then says."""
    size = float(f"{abs(float(value)):.{digits}g}")
    if not 1e-6 <= size < 1e9 and size:
        text = fmt(value)
        return text, math.nan
    text = f"{size:.{max(0, digits)}f}".rstrip("0").rstrip(".") if size else "0"
    return ("−" if value < 0 and size else "") + _grouped(text), math.copysign(size, value)


def written_sum(form: str, values, work: Callable, unit: str = "", most: int = 8) -> str:
    """A sum with its result, `written_sum("{} × {}", (4, 36524.25), lambda a, b: a * b)`: "4 × 36,524.25 = 146,097". It holds with
    the numbers as they are written: they get as many digits as that takes, and where no number of them is enough, "≈" says so."""
    result = float(work(*values))
    for digits in range(3, most + 1):
        terms = [_exactly(v, digits) for v in values]
        if any(math.isnan(v) for _, v in terms):
            break
        if any(abs(v - given) > 1e-9 * abs(given) for (_, v), given in zip(terms, values)):
            continue
        for more in range(3, most + 1):
            end, says = _exactly(result, more)
            if abs(says - work(*(v for _, v in terms))) <= 1e-9 * max(abs(says), 1e-12):
                return f"{form.format(*(t for t, _ in terms))} = {end}" + (f" {after_number(end, clean(unit), language())}" if clean(unit) else "")
    end = _exactly(result, 5)[0]
    return f"{form.format(*(_exactly(v, 6)[0] for v in values))} ≈ {end}" + (f" {after_number(end, clean(unit), language())}" if clean(unit) else "")


def whole_things(value: float, unit: str) -> float:
    """For numbers a box works out: 54.1 cars are 54. A few stay as they are, or 2.4 a day would lose what matters."""
    return float(round(value)) if is_counted(unit) and abs(value) >= 5 else value


# --- What touches what -------------------------------------------------------------------------

def name_part(name: str, *parts):
    """Gives a drawn part (or several together) a name, for `touching` and for the places of moving parts."""
    parts = layers(list(parts))
    mob = parts[0] if len(parts) == 1 else VGroup(*parts)
    mob.part = str(name)
    return mob


def touching(one: str, other: str) -> VMobject:
    """Draws nothing. As long as it is in the picture, the two named parts must touch: the check measures the gap between them."""
    mob = VMobject()
    mob.must_touch = (str(one), str(other))
    return mob


def in_air(name: str) -> VMobject:
    """Draws nothing. A part that lay on something at the start is in the air in this picture, and is meant to be: thrown, falling, afloat."""
    mob = VMobject()
    mob.in_the_air = str(name)
    return mob


def keep_apart(*names) -> list:
    """Draws nothing. The named parts are solid: in no picture of the film does one reach into another."""
    out = []
    for k, one in enumerate(names):
        for other in names[k + 1:]:
            mob = VMobject()
            mob.must_be_apart = (str(one), str(other))
            out.append(mob)
    return out


def keep_inside(name: str, holder: str) -> VMobject:
    """Draws nothing. The first part stays whole within the second one: a grain in its pot."""
    mob = VMobject()
    mob.must_be_inside = (str(name), str(holder))
    return mob


def shows_state(**values) -> VMobject:
    """Draws nothing. "This picture is the one for load = 3": the check compares the numbers that stand in it with the facts for these values."""
    mob = VMobject()
    mob.is_state = {str(k): (float(v) if isinstance(v, (int, float, np.number)) and not isinstance(v, bool) else v) for k, v in values.items()}
    return mob


def locked(one: str, other: str, number_: float, other_number: float) -> VMobject:
    """Draws nothing. In this picture the two go as one, so the numbers written of them (speed, height, turns) are the same."""
    mob = VMobject()
    mob.is_locked = (str(one), str(other), float(number_), float(other_number))
    return mob


def phases(t: float, *lengths) -> list:
    """`reach, act = phases(t, 2, 1)`: t from 0 to 1 cut into stages of these lengths, one after the other. Each goes from 0 to 1 in its own time and stays there."""
    ends = np.cumsum([0.0, *(max(float(n), 0.0) for n in lengths)])
    at = min(max(float(t), 0.0), 1.0) * ends[-1]
    return [min(max((at - a) / (b - a), 0.0), 1.0) if b > a else float(at >= b) for a, b in zip(ends, ends[1:])]


def one_by_one(t: float, many: int) -> tuple:
    """`landed, way = one_by_one(t, 20)`: things sent one after another, t counts them. So many have landed, and the next one is on its way at this share of it,
    or None when none is."""
    landed = min(max(int(t + 1e-9), 0), int(many))
    return landed, None if landed >= many or t - landed < 1e-6 else float(t - landed)


TOUCHES = 0.06            # units: a gap that nobody sees


def _outlines(mob) -> tuple[list, list]:
    """Everything drawn of a part: ([(polyline, half of its stroke)], [closed filled polylines])."""
    lines, filled = [], []
    for m in mob.get_family():
        if isinstance(m, VMobject) and len(m.data):
            fill = m.data["fill_rgba"][:, 3].max() > 0.05
            stroke = float(m.data["stroke_width"].max()) if m.data["stroke_rgba"][:, 3].max() > 0.05 else 0.0
            if not fill and not stroke:
                continue
            for path in m.get_subpaths():
                a, b, c = path[0:-1:2, :2], path[1::2, :2], path[2::2, :2]
                n = min(len(a), len(b), len(c))
                if n:
                    points = np.concatenate([np.stack([a[:n], (a[:n] + 2 * b[:n] + c[:n]) / 4], 1).reshape(-1, 2), c[n - 1:n]])
                    lines.append((points, 0.005 * stroke))
                    if fill:
                        filled.append(points)
    return lines, filled


def _dense(points, step=0.03) -> np.ndarray:
    at = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))])
    along = np.linspace(0, at[-1], min(max(int(at[-1] / step), 1), 1500) + 1)
    return np.stack([np.interp(along, at, points[:, k]) for k in (0, 1)], 1)


def _inside(point, polygon_) -> bool:
    (x, y), a, b = point, polygon_, np.roll(polygon_, -1, 0)
    cross = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        return bool(np.count_nonzero(cross & (x < a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1]))) % 2)


def gap_between(one, other) -> float:
    """The empty space between two drawn parts, in units; 0 when they touch or one lies in the other."""
    (lines, filled), (lines2, filled2) = _outlines(one), _outlines(other)
    if not lines or not lines2:
        return math.inf
    if any(_inside(points[0], area) for points, _ in lines for area in filled2) or any(_inside(points[0], area) for points, _ in lines2 for area in filled):
        return 0.0
    least = math.inf
    for points, half in lines:
        a = _dense(points)
        for points2, half2 in lines2:
            far = np.maximum(np.maximum(points.min(0) - points2.max(0), points2.min(0) - points.max(0)), 0)
            if math.hypot(*far) - half - half2 < least:
                b = _dense(points2)
                least = min(least, *(float(np.sqrt(((a[k:k + 200, None] - b[None]) ** 2).sum(2).min())) - half - half2 for k in range(0, len(a), 200)))
    return max(least, 0.0)


def contacts(mobjects) -> list:
    """[(one name, other name, the gap between them, or None when one of them is not in the picture)] of every `touching`."""
    named, asked = {}, []
    for mob in (m for one in mobjects for m in one.get_family()):
        if hasattr(mob, "part"):
            named.setdefault(mob.part, []).append(mob)
        if hasattr(mob, "must_touch"):
            asked.append(mob.must_touch)
    return [(a, b, min(gap_between(x, y) for x in named[a] for y in named[b]) if a in named and b in named else None) for a, b in dict.fromkeys(asked)]


def contact_problems(mobjects) -> list[str]:
    """Parts that the box says touch, and that do not."""
    return [f'touching("{a}", "{b}"): ' + ("one of them is not in the picture: give both a name_part of that name" if gap is None else
            f"there is a gap of {gap:.2f} units between them: compute the place of the one from the place of the other, starting at the point where they meet")
            for a, b, gap in contacts(mobjects) if gap is None or gap > TOUCHES]


def _solids(mobjects) -> list:
    """(its name or None, everything that is drawn of it) of the parts of a picture, without words. What is inside a named part belongs to it."""
    out = []

    def walk(mob, name):
        name = getattr(mob, "part", name)
        if isinstance(mob, Label) or getattr(mob, "text", None) and mob.submobjects:
            return
        if isinstance(mob, VMobject) and len(mob.data):
            lines, filled = _outlines(mob) if not mob.submobjects else _outlines(mob.copy().set_submobjects([]))
            out.extend([(name, lines, filled)] if lines else [])
        for sub in mob.submobjects:
            walk(sub, name)

    for one in mobjects:
        walk(one, None)
    return out


def _below(points, half, others) -> float:
    """The room between the lower side of an outline and what is drawn there, in units."""
    low, high = points.min(0), points.max(0)
    under = _dense(points)
    under = under[under[:, 1] < low[1] + 0.35 * (high[1] - low[1])]
    least = math.inf
    for lines, filled in others:
        for area in filled:          # it stands in front of a card or a sky: no support, unless its lower edge reaches into it from above
            if _inside(((low[0] + high[0]) / 2, low[1]), area) and not _inside(((low[0] + high[0]) / 2, high[1]), area):
                return 0.0
        for points2, half2 in lines:
            if points2[:, 0].max() < low[0] - half2 or points2[:, 0].min() > high[0] + half2 or points2[:, 1].min() - half2 > low[1] + 0.35 * (high[1] - low[1]) or points2[:, 1].max() + half2 < low[1] - least:
                continue
            b = _dense(points2)
            b = b[(b[:, 0] > low[0] - 0.1) & (b[:, 0] < high[0] + 0.1)]
            if len(b):
                least = min(least, float(np.sqrt(((under[:, None] - b[None]) ** 2).sum(2).min())) - half - half2)
    return max(least, 0.0)


def resting(mobjects, only=None) -> dict:
    """{name: the room under it, in units} of every named part that is filled and no larger than a third of the picture; `only`: these alone. What lies
    on something has 0; what stands alone in the air has the way down to the next thing, or infinity."""
    solids, out = _solids(mobjects), {}
    for name in dict.fromkeys(n for n, _, filled in solids if n and filled and (only is None or n in only)):
        mine = [points for n, _, filled in solids if n == name for points in filled]
        body_ = max(mine, key=lambda p: float(np.prod(np.ptp(p, 0))))
        if max(np.ptp(body_, 0)) < 2 * FRAME_Y / 3:
            out[name] = _below(body_, max(h for n, lines, _ in solids if n == name for _, h in lines), [(lines, filled) for n, lines, filled in solids if n != name])
    return out


# --- Plots -------------------------------------------------------------------------------------

def nice_ticks(lo: float, hi: float, count: int = 6) -> list[float]:
    """Round numbers between two others. An axis from one whole number to another counts whole things: there is no month 2.5."""
    span = hi - lo
    if not span > 0 or not math.isfinite(span):
        return [lo]
    raw = span / max(count, 1)
    whole = span >= 5 and float(lo).is_integer() and float(hi).is_integer()
    if whole:
        raw = max(raw, 1.0)
    base = 10.0 ** math.floor(math.log10(raw))
    steps = (1, 2, 2.5, 5, 10)
    if whole and base == 1:
        steps = (1, 2, 3, 5, 10) if hi % 3 == 0 else (1, 2, 5, 10)
    step = next(m * base for m in steps if m * base >= raw * 0.999)
    first = math.ceil(lo / step - 1e-9)
    return [round(k * step, 12) for k in range(first, int(math.floor(hi / step + 1e-9)) + 1)]


def _ticks(lo, hi, room, each, size) -> list[float]:
    """Round numbers with `each` units of room apiece; with `size`, so few that their words stay apart."""
    for count in range(max(2, int(room / each)), 0, -1):
        ticks = nice_ticks(lo, hi, count)
        if size is None or len(ticks) < 2:
            break
        if max(text_width(w, size) for w in tick_words(ticks)) <= 0.86 * room * (ticks[1] - ticks[0]) / (hi - lo):
            break
    return ticks


def tick_words(ticks) -> list[str]:
    """Tick numbers with as many decimals as it takes to tell neighbours apart."""
    if len(ticks) < 2:
        return [fmt(t) for t in ticks]
    step, biggest = abs(ticks[1] - ticks[0]), max(abs(ticks[0]), abs(ticks[-1]))
    if biggest >= 1e15 or 0 < biggest < 1e-4:
        return [fmt(t) for t in ticks]
    unit, suffix = next(((u, w) for u, w in _large(biggest) if biggest >= u), (1, ""))
    places = next((n for n in range(7) if abs(round(step / unit, n) - step / unit) < 1e-6 * step / unit), 6)
    return ["0" if t == 0 else ("−" if t < 0 else "") + _grouped(f"{abs(t) / unit:.{places}f}") + suffix for t in ticks]


def value_range(values, zero=False, pad=0.08) -> tuple[float, float]:
    """A range that shows the values and is not ruined by one spike to infinity."""
    v = np.asarray(values, dtype=float).ravel()
    v = v[np.isfinite(v)]
    if not len(v):
        return -1.0, 1.0
    v = np.clip(v, -1e12, 1e12)
    lo, hi = float(v.min()), float(v.max())
    a, b = np.percentile(v, [4, 96])
    if hi - lo > 12 * max(b - a, 1e-9) and b > a:
        lo, hi = a - 0.4 * (b - a), b + 0.4 * (b - a)
    if zero:
        lo, hi = min(lo, 0.0), max(hi, 0.0)
    if hi - lo < 1e-9 * max(1.0, abs(hi)):
        half = max(abs(hi) * 0.5, 1.0)
        lo, hi = lo - half, hi + half
    extra = (hi - lo) * pad
    return lo - (0 if zero and lo == 0 else extra), hi + (0 if zero and hi == 0 else extra)


def far_from_zero(values) -> bool:
    """Whether what happens to these values would be a thin band on an axis from zero: body temperatures, years, pH."""
    v = np.asarray(values, dtype=float).ravel()
    v = v[np.isfinite(v)]
    if not len(v) or v.min() <= 0 <= v.max():
        return False
    size, spread = float(np.abs(v).max()), float(np.ptp(v))
    return 1e-6 * size < spread < 0.25 * size


def steady_range(values, zero=False) -> tuple[float, float]:
    """Like value_range, but it moves in coarse steps, so a slider changes the curve and not the axis."""
    lo, hi = value_range(values, zero, pad=0.02)
    v = np.asarray(values, dtype=float).ravel()
    v = v[np.isfinite(v)]
    if len(v):
        # The air around a curve never passes a full number that the values keep under: a chance of 99% has an axis to 100,
        # and what is never below zero has none below zero.
        low, high = float(v.min()), float(v.max())
        full = 10.0 ** math.ceil(math.log10(high) - 1e-12) if 0 < high < 1e300 else math.inf
        if high <= full * (1 + 1e-9) < hi:
            hi = full
        if low >= -0.005 * (high - low) and lo < 0 < high:
            lo = 0.0
    unit = 10.0 ** math.floor(math.log10(max(hi - lo, 1e-12)))
    step = unit * (0.5 if (hi - lo) / unit < 3 else 1 if (hi - lo) / unit < 6 else 2)
    return math.floor(lo / step + 1e-9) * step, math.ceil(hi / step - 1e-9) * step


# An axis with one of these words tells when something happens: without numbers nobody finds "tomorrow" on it.
_WHEN = re.compile(r"\b(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|sekund\w*|minut\w*|godzin\w*|dni|dzień|dnia|tydzień|tygodni\w*|miesiąc\w*|miesięcy|rok|roku|lata|lat)\b", re.I)


def one_axis(name: str, low: float, high: float) -> tuple[float, float]:
    """The ends of a scale that a box draws without a Plot. In a comparison both halves get the same ones for the same name (studio._one_scale),
    so that two sizes are never drawn alike that are not."""
    own = ("own", clean(name), float(low), float(high))
    if Plot.asked is not None:
        Plot.asked.append((own,))
    return Plot.shared.get(own, own[2:])


class Plot:
    """Axes with tick numbers in their own margins. `mob` is the drawing, `at` maps numbers to places."""

    noted = None      # a list while somebody wants to know which curves a picture has: studio.course
    asked = None      # a list while the axes of the two halves of a comparison are being compared: studio._one_scale
    shared: dict = {}     # {(name, from, to): (from, to)}: axes that both halves of a comparison have in common

    def __init__(self, area: Area, x, y, x_label="", y_label="", ticks=True, grid=True, x_ticks=True, y_ticks=True, margin=0.0, corner=""):
        """`corner`: a word at the right end of the line of `y_label`, such as "sketch"; or several, of which the first is taken that
        leaves the name of the axis whole."""
        self.x, self.y = (float(x[0]), float(x[1])), (float(y[0]), float(y[1]))
        asked = ("x", clean(x_label), *self.x), ("y", clean(y_label), *self.y)
        if Plot.asked is not None:
            Plot.asked.append(asked)
        self.x, self.y = Plot.shared.get(asked[0], self.x), Plot.shared.get(asked[1], self.y)
        x_ticks, y_ticks = ticks and x_ticks, ticks and y_ticks
        small, named = sized(0.25), sized(0.3)      # heights of a tick number and of an axis name
        across, up = (1.5, 0.95) if narrow() else (1.1, 0.7)    # room for one tick number
        self.names = (clean(x_label), clean(y_label))
        corners = [clean(c) for c in (corner if isinstance(corner, (tuple, list)) else [corner])]
        corner = corners[0]
        x_label, room_for_y = clean(x_label), bool(y_label or corner)     # " " keeps the place free for a label the box draws itself
        y_label = clean(y_label)
        bottom = (small + 0.21 if x_ticks else 0.12) + (named + 0.1 if x_label else 0)
        top = named + 0.2 if room_for_y else 0.12
        ys = _ticks(*self.y, area.h - bottom - top, up, None) if y_ticks else []
        widest = max([text_width(t, 0.25) for t in tick_words(ys)], default=-0.1) if y_ticks else -0.1
        left = max(0.24 + min(1.7, widest), margin, 0.6 if y_ticks else 0.15)
        self.margin = left
        inner = Area(area.x0 + left, area.y0 + bottom, area.x1 - 0.2, area.y1 - top)
        self.area = inner
        self.mob = VGroup()
        self.mob.plot_height = inner.h
        self.mob.when = x_label if not x_ticks and _WHEN.search(x_label) else ""
        self.beneath = []           # curves already drawn, (xs, ys): where another one lies on them, it is dashed
        xs = _ticks(*self.x, inner.w, across, 0.25) if x_ticks else []
        if grid:
            self.mob.add(segments(
                [[(self.px(v), inner.y0), (self.px(v), inner.y1)] for v in xs]
                + [[(inner.x0, self.py(v)), (inner.x1, self.py(v))] for v in ys], FAINT, 1.5, 0.75))
        zero_x = self.px(0) if self.x[0] <= 0 <= self.x[1] else inner.x0
        zero_y = self.py(0) if self.y[0] <= 0 <= self.y[1] else inner.y0
        self.zero = (zero_x, zero_y)
        self.mob.add(segments([[(inner.x0, zero_y), (inner.x1, zero_y)], [(zero_x, inner.y0), (zero_x, inner.y1)]],
                              MUTED, 2.5))
        self.from_zero = self.y[0] <= 0 <= self.y[1]
        if not self.from_zero:      # broken at the end where zero would be: this axis does not begin there
            end, way = (inner.y0, 1) if self.y[0] > 0 else (inner.y1, -1)
            tooth = [(inner.x0 + x, end + way * y) for x, y in ((0, 0.2), (-0.1, 0.27), (0.1, 0.37), (-0.1, 0.47), (0.1, 0.57), (0, 0.64))]
            if zero_x != inner.x0:
                self.mob.add(line([(inner.x0, inner.y0), (inner.x0, inner.y1)], MUTED, 2.5))
            self.mob.add(line([(inner.x0, end + way * 0.2), (inner.x0, end + way * 0.64)], BG, 6), line(tooth, INK, 3))
        gap = float(self.px(xs[1]) - self.px(xs[0])) if len(xs) > 1 else inner.w
        for v, word in zip(xs, tick_words(xs)):
            # A long number at the very end of the axis stands a little beside its place, not outside the picture.
            half = text_width(word, 0.25) / 2
            x = max(min(float(self.px(v)), area.x1 + 0.3 - half), area.x0 - 0.3 + half)
            self.mob.add(label(word, 0.25, MUTED, at=(x, inner.y0 - 0.15 - small * 0.55), width=gap))
        for v, word in zip(ys, tick_words(ys)):
            self.mob.add(label(word, 0.25, MUTED, at=(inner.x0 - 0.14, self.py(v)), width=left - 0.16, align="right"))
        if x_label:
            self.mob.add(label(x_label, 0.3, MUTED, at=(inner.x1, area.y0 + named * 0.57), width=inner.w, align="right"))
        fits = lambda c: text_width(c, 0.32) + (text_width(y_label, 0.3) + 0.6 if y_label else 0.1) <= inner.w        # noqa: E731
        corner = next(filter(fits, corners), corners[-1])
        aside = (text_width(corner, 0.32) + 0.05 if fits(corner) else min(text_width(corner, 0.32) + 0.05, 0.4 * inner.w)) if corner else 0.0
        if corner:
            self.mob.add(label(corner, 0.32, MUTED, at=(inner.x1, area.y1 - named * 0.67), width=aside, align="right"))
        if y_label:
            self.mob.add(label(y_label, 0.3, MUTED, at=(inner.x0, area.y1 - named * 0.67), width=area.x1 - inner.x0 - (aside + 0.4 if aside else 0), align="left"))

    def px(self, v):
        return self.area.x0 + (np.asarray(v, dtype=float) - self.x[0]) / (self.x[1] - self.x[0]) * self.area.w

    def py(self, v):
        return self.area.y0 + (np.asarray(v, dtype=float) - self.y[0]) / (self.y[1] - self.y[0]) * self.area.h

    def at(self, x, y) -> tuple[float, float]:
        """The place of (x, y), held at the edge of the plot."""
        a = self.area
        return (float(np.clip(self.px(x), a.x0, a.x1)), float(np.clip(self.py(np.nan_to_num(y)), a.y0, a.y1)))

    def runs(self, xs, ys) -> list[np.ndarray]:
        """The data as polylines clipped to the plot; gaps, infinities and jumps break the line."""
        px, py = self.px(xs), self.py(np.clip(np.where(np.isfinite(ys), ys, np.nan), -1e15, 1e15))
        a, runs, run = self.area, [], []
        for i in range(len(px) - 1):
            p, q = (px[i], py[i]), (px[i + 1], py[i + 1])
            part = None
            if np.isfinite(p[1]) and np.isfinite(q[1]) and not (
                    min(p[1], q[1]) < a.y0 - a.h and max(p[1], q[1]) > a.y1 + a.h):
                part = clip_segment(p, q, a)
            if part is None:
                if len(run) > 1:
                    runs.append(np.array(run))
                run = []
                continue
            if not run or abs(run[-1][0] - part[0][0]) > 1e-9 or abs(run[-1][1] - part[0][1]) > 1e-9:
                if len(run) > 1:
                    runs.append(np.array(run))
                run = [part[0]]
            run.append(part[1])
        if len(run) > 1:
            runs.append(np.array(run))
        return runs

    def curve(self, xs, ys, color=BLUE, width=5, opacity=1.0) -> VMobject:
        if Plot.noted is not None and width >= 4 and opacity > 0.6 and color != FAINT:
            Plot.noted.append((self, np.asarray(xs, dtype=float), np.asarray(ys, dtype=float), dressed(color)))
        runs = self.runs(np.asarray(xs, dtype=float), np.asarray(ys, dtype=float))
        if self.beneath and width >= 4 and opacity > 0.6:
            runs = [piece for run in runs for piece in self._opened(run)]
        return segments(runs, color, width, opacity)

    def on_top(self, points) -> np.ndarray:
        """Which of these places of a curve lie on one of the curves beneath: nobody could tell the two apart there."""
        out = np.zeros(len(points), bool)
        for xs, ys in self.beneath:
            px, py = self.px(xs), self.py(np.where(np.isfinite(ys), ys, np.nan))
            if len(px) > 1 and (np.diff(px) >= 0).all():
                out |= np.abs(np.interp(points[:, 0], px, py, np.nan, np.nan) - points[:, 1]) < 0.045
        return out

    def _opened(self, run) -> list:
        """A line with gaps where it lies on a curve beneath for a while, so that both are seen."""
        corners = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(run, axis=0).T))])
        along = np.union1d(corners, np.arange(0, corners[-1], 0.04))
        fine = np.stack([np.interp(along, corners, run[:, k]) for k in (0, 1)], 1)
        on = self.on_top(fine)
        if not on.any():
            return [run]
        gone = np.zeros(len(fine), bool)
        for a, b in stretches(on):
            if along[b] - along[a] > 0.5:
                gone[a:b + 1] = (along[a:b + 1] - along[a]) % 0.52 > 0.26
        return [fine[max(a - 1, 0):b + 1] for a, b in stretches(~gone) if b > a or a]

    def under(self, xs, ys, color=BLUE, opacity=0.3, base=0.0) -> VMobject:
        """The area between data and a base line."""
        a = self.area
        px = np.clip(self.px(xs), a.x0, a.x1)
        py = np.clip(self.py(np.nan_to_num(ys)), a.y0, a.y1)
        low = np.clip(self.py(np.broadcast_to(base, np.shape(xs))), a.y0, a.y1)
        return band(np.stack([px, py], 1), np.stack([px, low], 1), color, opacity)


def stretches(flags) -> list:
    """(first, last) of every run of True."""
    edges = np.flatnonzero(np.diff(np.concatenate([[False], np.asarray(flags, bool), [False]]).astype(int)))
    return [(int(a), int(b) - 1) for a, b in zip(edges[::2], edges[1::2])]


def clip_segment(p, q, a: Area):
    t0, t1 = 0.0, 1.0
    dx, dy = q[0] - p[0], q[1] - p[1]
    for d, lo, hi, at in ((dx, a.x0, a.x1, p[0]), (dy, a.y0, a.y1, p[1])):
        if abs(d) < 1e-12:
            if at < lo - 1e-9 or at > hi + 1e-9:
                return None
            continue
        r0, r1 = (lo - at) / d, (hi - at) / d
        if r0 > r1:
            r0, r1 = r1, r0
        t0, t1 = max(t0, r0), min(t1, r1)
        if t0 > t1:
            return None
    return ((p[0] + dx * t0, p[1] + dy * t0), (p[0] + dx * t1, p[1] + dy * t1))


# --- Motion ------------------------------------------------------------------------------------

class Live(Group):
    """A picture drawn anew from one number. `Live(f, 0)`, then scene.play(live.to(1, 3))."""

    def __init__(self, draw: Callable[[float], Any], start: float = 0.0):
        super().__init__()
        self.draw_at = draw
        self.show(start)

    def show(self, value: float):
        self.value = value
        self.set_submobjects(layers(self.draw_at(value)))
        return self

    def to(self, value: float, run_time: float = 3.0, rate_func=smooth) -> Animation:
        return _Drive(self, value, run_time, rate_func)


class _Drive(Animation):
    def __init__(self, live, end, run_time, rate_func):
        super().__init__(live, run_time=run_time, rate_func=rate_func)
        self.end = end

    def begin(self):
        self.start = self.mobject.value

    def interpolate(self, alpha):
        t = self.rate_func(min(max(alpha, 0.0), 1.0))
        self.mobject.show(self.start + (self.end - self.start) * t)

    def update_mobjects(self, dt):
        pass

    def finish(self):
        self.interpolate(1)


def layers(picture) -> list:
    """A picture as a flat list of mobjects, first one at the back."""
    if picture is None:
        return []
    if isinstance(picture, (list, tuple)):
        return [m for part in picture for m in layers(part)]
    return [picture]


def reveal(picture, run_time=0.8, lag=0.15) -> Animation:
    """Parts appear one after another."""
    parts = layers(picture)
    if len(parts) == 1 and not len(parts[0].data) and len(parts[0].submobjects) > 1:
        parts = list(parts[0].submobjects)
    parts = [m for m in parts if len(m.family_members_with_points())]
    if not parts:
        return Live(lambda v: None).to(1, run_time)
    return LaggedStart(*(FadeIn(m) for m in parts), lag_ratio=lag, run_time=run_time)


class Versus:
    """The other side of a comparison: its parameters `p`, its name `other`, and `name` of the box's own side.
    `halves`: the other side has a picture of its own; only use `p` to give both the same scale."""

    def __init__(self, p: Params, name: str, other: str, halves: bool = False):
        self.p, self.name, self.other, self.halves = p, name, other, halves


class Box:
    """One visualization with parameters. Subclasses set `manifest` and `build`, usually `animate` too."""

    manifest: dict = {}
    # {a text parameter: the role its thing is drawn in}, for `wearing`: its color follows its name where that says one.
    sides: dict = {}
    # The other side of a comparison, or None. A box with a "ghost" list draws it faint, still, from the
    # first frame, and writes both names, unless versus.halves.
    versus: "Versus | None" = None

    def facts(self, p) -> dict:
        """Numbers of the final picture, by the names in manifest["facts"]: number, bool, text or None."""
        return {}

    def remarks(self, p) -> list:
        """What these parameters ask for and the picture cannot show, a sentence each: a mark outside the axis. They stand
        among the warnings of `facts`, so that a plan is put right before anybody sees it."""
        return []

    def sentence(self, p) -> dict:
        """{"en": ..., "pl": ...}: what this picture shows, built from the parts that these parameters switch on. For a caption that nobody wrote."""
        return dict(self.manifest["says"])

    def build(self, p):
        """The final state: a mobject, or a list of them from back to front."""
        raise NotImplementedError

    def animate(self, scene, p):
        """3 to 6 seconds that end in what `build` returns."""
        scene.play(reveal(self.build(p), 2.0, 0.3))


def _digit(char, **_):
    """manimgl's numbers (axes labels, DecimalNumber) ask Text for each character; Text needs Pango."""
    mob = label(char, size=0.48)
    mob.font_size = 48
    return mob


_numbers.Text = _numbers.Tex = _digit


# --- Checking a picture ------------------------------------------------------------------------

def picture_problems(mobjects, strict: bool = False, whole: bool = False, room: bool = False) -> list[str]:
    """Words that touch other words and anything that leaves the frame of the current view. `strict` adds words
    too small to read where this view is shown, `whole` words that had to be cut, `room` flat plots and things that hide each other."""
    out, found, discs = [], [], []
    least = _type.TYPE[_view][1]
    reach = f"(the frame is x {-FRAME_X:.1f}..{FRAME_X:.1f}, y {-FRAME_Y:.0f}..{FRAME_Y:.0f})"

    def walk(mob):
        if isinstance(mob, Label) or getattr(mob, "text", None) and mob.submobjects:
            family = [m for m in mob.get_family() if len(m.data) and m.data["fill_rgba"][:, 3].max() > 0.05]
            if family:
                pts = np.concatenate([m.data["point"] for m in family])
                found.append((mob.text, pts[:, :2].min(0), pts[:, :2].max(0)))
                if isinstance(mob, Label):
                    if strict and mob.seen_size() < least - 1e-3:
                        out.append(f'the words "{mob.text[:40]}" are too small to read: {mob.seen_size():.2f} units, at least {least:.2f}')
                    if whole and mob.cut:
                        rows = mob.rows_needed()
                        out.append(f'the words "{mob.text[:40]}" were cut: ' + (f"whole they stand on {rows} lines, so give them lines={rows} and a place for {rows}" if rows else "give them more width")
                                   + ', or write the word that several of them share once, above them; never leave out the word that says what is measured ("driver: pressure" may not become "driver: fell")')
            return
        if len(mob.data) and isinstance(mob, VMobject):
            seen = mob.data["fill_rgba"][:, 3].max() > 0.05 or (
                mob.data["stroke_rgba"][:, 3].max() > 0.05 and mob.data["stroke_width"].max() > 0)
            lo, hi = mob.data["point"][:, :2].min(0), mob.data["point"][:, :2].max(0)
            if seen and (lo[0] < -FRAME_X - 0.02 or hi[0] > FRAME_X + 0.02 or lo[1] < -FRAME_Y - 0.02 or hi[1] > FRAME_Y + 0.02):
                out.append(f"a {type(mob).__name__} leaves the frame: x {lo[0]:.1f}..{hi[0]:.1f}, y {lo[1]:.1f}..{hi[1]:.1f} {reach}")
            if seen and hasattr(mob, "disc"):
                discs.append((mob.disc, (lo + hi) / 2, float((hi - lo).max()) / 2))
        if room and getattr(mob, "plot_height", 9) < 1.2:
            out.append(f"a plot is only {mob.plot_height:.1f} units high: too flat to see its curve, give it at least 1.2 or leave it out")
        for sub in mob.submobjects:
            walk(sub)

    for mob in mobjects:
        walk(mob)
    out += pile_problems(mobjects) if room else []
    for i, (text, lo, hi) in enumerate(found):
        if lo[0] < -FRAME_X or hi[0] > FRAME_X or lo[1] < -FRAME_Y or hi[1] > FRAME_Y:
            out.append(f'the text "{text[:40]}" leaves the frame {reach}')
        for other, lo2, hi2 in found[:i]:
            w, h = min(hi[0], hi2[0]) - max(lo[0], lo2[0]), min(hi[1], hi2[1]) - max(lo[1], lo2[1])
            if w > 0.02 and h > 0.02:
                out.append(f'the texts "{other[:30]}" and "{text[:30]}" overlap')
    for i, (color, at, r) in enumerate(discs if room and len(discs) <= 40 else []):
        for other, at2, r2 in discs[:i]:
            apart, small, big = float(np.hypot(*(at - at2))), min(r, r2), max(r, r2)
            # One in the middle of the other is a drawing of one thing: an eye, a nucleus, a glow.
            if color != other and small > 0.1 and apart > 0.35 * big and _covered(apart, small, big) > 0.5:
                out.append(f"two discs hide each other at ({at[0]:.1f}, {at[1]:.1f}): move them apart or make them smaller")
    return out[:8]


def _drawn(mobjects) -> list:
    """(low corner, high corner, color as three numbers, how many lines it is made of, whether it is only lines) of everything that is
    seen and is no word, except what has the color of the background."""
    out, ground = [], np.array(hex_to_rgb(shown(BG)))

    def walk(mob):
        if isinstance(mob, Label) or getattr(mob, "text", None) and mob.submobjects:
            return
        if len(mob.data) and isinstance(mob, VMobject):
            filled = mob.data["fill_rgba"][:, 3].max() > 0.05
            drawn = mob.data["stroke_rgba"][:, 3].max() > 0.05 and mob.data["stroke_width"].max() > 0
            color = mob.data["fill_rgba" if filled else "stroke_rgba"][0, :3]
            if (filled or drawn) and np.abs(color - ground).max() > 0.02:
                at = mob.data["point"][:, :2]
                out.append((at.min(0), at.max(0), color, len(mob.get_subpaths()), not filled))
        for sub in mob.submobjects:
            walk(sub)

    for mob in mobjects:
        walk(mob)
    return out


def pile_problems(mobjects) -> list[str]:
    """Many lines in a spot where nobody can tell one from another: mostly the very place that the question is about."""
    return [f"{lines} lines lie within {hi[0] - lo[0]:.2f} x {hi[1] - lo[1]:.2f} units at ({(lo[0] + hi[0]) / 2:.1f}, {(lo[1] + hi[1]) / 2:.1f}), so nobody sees what happens there: "
            "draw this place larger, with a scale chosen for these numbers"
            for lo, hi, _, lines, only_lines in _drawn(mobjects) if only_lines and lines >= 12 and float((hi - lo).max()) < 0.6]


def drawing_remarks(mobjects) -> list[str]:
    """What is often a fault in a new box and not always, for the model that wrote it to look at: a small drawing, and names that
    stand away from the thing in their color."""
    parts, out = _drawn(mobjects), []
    if not parts:
        return out
    size = np.max([hi for _, hi, *_ in parts], 0) - np.min([lo for lo, *_ in parts], 0)
    share = float(size[0] * size[1]) / (4 * FRAME_X * FRAME_Y)
    if share < 0.2:
        out.append(f"without its words the drawing takes only {100 * share:.0f}% of the picture: the place that answers the question should fill at least a third; "
                   "draw it larger, with fewer and shorter words")
    neutral = [np.array(hex_to_rgb(shown(c))) for c in (INK, MUTED, FAINT, PANEL, BG, GHOST)]
    far, lost = [], []
    for mob in (m for part in mobjects for m in part.get_family() if isinstance(m, Label) and len(m.submobjects)):
        color = np.array(hex_to_rgb(shown(mob.tint)))
        reads = re.search(r"\d", mob.text) and re.search(r"[^\W\d_]{3}", mob.text)
        if re.search(r"\d|:", mob.text) and not reads or len(mob.text) < 3 or any(np.abs(color - n).max() < 0.02 for n in neutral):
            continue
        x0, y0, x1, y1 = (*mob.get_corner((-1, -1, 0))[:2], *mob.get_corner((1, 1, 0))[:2])
        away = [(float(np.hypot(max(lo[0] - x1, x0 - hi[0], 0), max(lo[1] - y1, y0 - hi[1], 0))), np.abs(c - color).max() < 0.02) for lo, hi, c, *_ in parts]
        own = min((d for d, same in away if same), default=0.0)
        if reads:
            if own > 2.2 and min(d for d, _ in away) < 0.6:
                lost.append(f'"{mob.text[:30]}" ({own:.1f} units)')
            continue
        if own > 1.5 and min(d for d, _ in away) > 0.5:
            far.append(f'"{mob.text[:30]}" ({own:.1f} units)')
    if lost:
        out.append("read-outs that stand under another thing than the one in their color: " + ", ".join(lost[:3]) + ": write a number beside what it measures, in the same half or row, with the name of that thing in its words, "
                   "and give the others a number of their own (0 is one)")
    if far:
        out.append("words that stand away from what is drawn in their color: " + ", ".join(far[:4]) + ": "
                   "write each name at its place, or join them with a thin line; the same goes for every other name in a list beside the drawing")
    return out


def axis_problems(mobjects) -> list[str]:
    """For a box that a model wrote: an axis of days or years on which no day can be found."""
    return [f'the axis "{m.when[:40]}" tells when, but has no numbers: give its Plot x_ticks=True (y_ticks=False hides only the others)'
            for mob in mobjects for m in mob.get_family() if getattr(m, "when", "")]


def _covered(apart, small, big) -> float:
    """Which part of the smaller of two discs lies in the other."""
    if apart >= small + big:
        return 0.0
    if apart <= big - small:
        return 1.0
    a = math.acos((apart ** 2 + small ** 2 - big ** 2) / (2 * apart * small))
    b = math.acos((apart ** 2 + big ** 2 - small ** 2) / (2 * apart * big))
    return (small ** 2 * (a - math.sin(2 * a) / 2) + big ** 2 * (b - math.sin(2 * b) / 2)) / (math.pi * small ** 2)


__all__ = [n for n in dir() if not n.startswith("_") and n not in ("annotations", "headless", "lru_cache", "rgb_to_hex", "hex_to_rgb", "Any", "Callable", "Iterable", "after_number", "is_counted", "axis_problems", "pile_problems", "drawing_remarks", "contacts", "contact_problems", "gap_between", "TOUCHES", "resting", "LINKS", "own_colors", "check_declared", "contextlib", "dressed", "color_word", "colors_in", "is_gone", "name_color", "only_color")]
