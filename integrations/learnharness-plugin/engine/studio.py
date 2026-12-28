"""Boxes in, pictures and films out. Used by worker.py, the tests and tools/look.py."""

from __future__ import annotations

import base64
import contextlib
import functools
import importlib.util
import io
import json
import math
import os
import re
import sys
import tempfile
import time
import weakref

import numpy as np

import box as kit
import extras
import fence
import headless
import links
import moments
import shelf
from hues import color_word, name_color, only_color

HERE = os.path.dirname(os.path.abspath(__file__))
HOLD = 0.8                # the final picture stays this long at the end of a film
GENERATED_SECONDS = {"load": 5.0, "facts": 10.0, "frame": 10.0, "render": 45.0}
MAX_TABLE = 16            # rows that a model reads to see whether a new box is true
MAX_FILM = 12.0           # seconds of film; boxes aim for 3 to 6


class Shelf:
    """All boxes: ours from boxes/, those of extra packs (extras.py), generated ones from the learner's folder, through the fence."""

    def __init__(self, user_dir: str | None = None, packs_dir: str | None = os.path.join(HERE, "packs")):
        self.user_dir = user_dir
        self.builtin, self.user, self.problems = {}, {}, {}
        for name in sorted(os.listdir(os.path.join(HERE, "boxes"))):
            if name.endswith(".py") and not name.startswith("_"):
                for cls in _module_boxes(os.path.join(HERE, "boxes", name)):
                    kit.check_manifest(cls.manifest)
                    if cls.manifest["id"] in self.builtin:
                        raise RuntimeError(f"two boxes are called {cls.manifest['id']}")
                    self.builtin[cls.manifest["id"]] = cls
        self.builtin = {i: self.builtin[i] for i in shelf.in_order(self.builtin)}
        found, self.pack_problems = extras.read(packs_dir, self.builtin, _module_boxes, explain)
        self.packs = {box_id: pack for pack in found for box_id in pack.boxes}
        for place, why in self.pack_problems.items():
            print(f"[board] left out: {place}: {why}", file=sys.stderr)
        self.reload()

    def reload(self) -> None:
        self.user, self.problems = {}, dict(self.pack_problems)
        if not self.user_dir or not os.path.isdir(self.user_dir):
            return
        for name in sorted(os.listdir(self.user_dir)):
            path = os.path.join(self.user_dir, name)
            if not name.endswith(".py") or not os.path.isfile(path):
                continue
            try:
                if os.path.getsize(path) > 4 * fence.MAX_SOURCE:
                    raise ValueError("the file is too large")
                with open(path, encoding="utf-8") as f, fence.limits(GENERATED_SECONDS["load"]):
                    cls = fence.load(f.read())
                if cls.manifest["id"] in self.builtin:
                    raise ValueError(f"{cls.manifest['id']} is the name of a built-in box")
                self.user[cls.manifest["id"]] = cls
                if cls.manifest["id"] in self.packs:      # what the learner has came first, and their boards use it
                    self.problems[f"packs/{self.packs[cls.manifest['id']].name}: {cls.manifest['id']}"] = "the learner has a box of that name; theirs is shown"
            except (Exception, fence.FenceTimeout) as err:
                # One bad file must not take the shelf down.
                self.problems[name] = explain(err)

    def find(self, box_id: str):
        """(the box, was it generated)"""
        if box_id in self.builtin:
            return self.builtin[box_id], False
        if box_id in self.user:
            return self.user[box_id], True
        if box_id in self.packs:
            return self.packs[box_id].boxes[box_id], False
        raise KeyError(f"no box called {box_id!r}")

    def ids(self) -> list[str]:
        """Built-in ones first, then those of packs, the learner's last: the start of the planner's prompt stays the same."""
        return [*self.builtin, *(i for i in self.packs if i not in self.user), *self.user]

    def catalog(self) -> list[dict]:
        return ([{**shelf.for_planner(i, kit.complete_manifest(c.manifest)), "origin": "builtin"} for i, c in self.builtin.items()]
                + [{**pack.manifest(i), "group": "MORE, OF ALL KINDS"} for i, pack in self.packs.items() if i not in self.user]
                + [{**kit.complete_manifest(manifest_of(c)), "origin": "user"} for c in self.user.values()])


def manifest_of(cls) -> dict:
    """The manifest as it was checked, whatever a generated box has done to its own copy since."""
    return json.loads(cls.sealed) if hasattr(cls, "sealed") else cls.manifest


def _module_boxes(path: str, prefix: str = "board_boxes_"):
    name = prefix + os.path.splitext(os.path.basename(path))[0]
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return [c for c in vars(module).values()
            if isinstance(c, type) and issubclass(c, kit.Box) and c is not kit.Box and c.__module__ == name]


def explain(err: BaseException) -> str:
    """One line a person, or the model that repairs the box, can act on."""
    if isinstance(err, fence.FenceTimeout):
        return "the box ran too long"
    if isinstance(err, KeyError) and err.args and isinstance(err.args[0], str):
        text = err.args[0]
    else:
        text = str(err)
    where = ""
    tb = err.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == "<generated box>":
            where = f"line {tb.tb_lineno}: "
        tb = tb.tb_next
    kind = "" if isinstance(err, (ValueError, RuntimeError, KeyError)) else type(err).__name__ + ": "
    return (where + kind + (text or type(err).__name__))[:600]


class _Guarded:
    """Limits for generated boxes only: ours are tested, and signals are not free."""

    def __init__(self, generated: bool, seconds: float, on_kill=None):
        self.context = fence.limits(seconds, on_kill) if generated else None

    def __enter__(self):
        if self.context:
            self.context.__enter__()

    def __exit__(self, *error):
        return self.context.__exit__(*error) if self.context else None


# --- Views and comparison ------------------------------------------------------------------------

_W, _H = kit.FRAMES["compact"]
# "shrunk": a wide picture, whole, in the middle of a compact one.
SHAPES = {"wide": kit.FRAMES["wide"], "compact": (_W, _H), "shrunk": (kit.FRAMES["wide"][0], kit.FRAMES["wide"][0] * _H / _W)}
STRIP = 0.8               # height of the name above each half of a comparison; NAME_STRIP in picture.ts
HALF = {"draft": (576, 480), "good": (960, 800)}
_fits_compact: "weakref.WeakKeyDictionary" = weakref.WeakKeyDictionary()


@contextlib.contextmanager
def painted(theme):
    """Colors of this theme inside, of the dark one again after."""
    try:
        kit.set_theme(theme or "dark")
        yield
    finally:
        kit.set_theme("dark")


@contextlib.contextmanager
def speaking(lang, *several):
    """Numbers written as in this language inside: `lang`, or that of the words in these parameters."""
    texts = [t for p in several if p for v in p.values() for t in (v if isinstance(v, (list, tuple)) else [v]) if isinstance(t, str)]
    try:
        kit.set_language(lang, texts)
        yield
    finally:
        kit.set_language("en")


def _sides_words(p, versus, compare):
    """What the two sides of a comparison say, for `speaking`."""
    return [p, versus.p if versus else None, *([{"names": [str(compare.get("name") or ""), str(compare.get("other") or "")]}, compare["params"]] if compare else [])]


@contextlib.contextmanager
def seen_in(cls, view: str):
    """The kit draws for this view inside, and for the wide one again after."""
    try:
        _set_view(cls, "wide" if view == "shrunk" else view)
        yield
    finally:
        _set_view(cls, "wide")


def _set_view(cls, name: str) -> None:
    kit.set_view(name)
    scope = getattr(cls.build, "__globals__", {})     # `from box import *` copied these two numbers
    for key in ("FRAME_X", "FRAME_Y"):
        if key in scope:
            scope[key] = getattr(kit, key)


def _box(cls, versus=None):
    box = cls()
    box.versus = versus
    return box


def _parts(cls, p, versus=None) -> list:
    with kit.wearing(cls.sides, p):
        parts = kit.layers(_box(cls, versus).build(p))
    if not any(m.family_members_with_points() for m in parts):
        raise ValueError("build returned nothing to draw")
    return parts


def _framing(cls, p, versus, view: str, generated: bool) -> str:
    """A box written before there was a compact view may not fit it: then its wide picture is shown whole."""
    if view != "compact" or not generated:
        return view

    def fits(params, other=None):
        try:
            return not kit.picture_problems(_parts(cls, params, other))
        except Exception:
            return False

    with seen_in(cls, "compact"):
        if cls not in _fits_compact:     # decided for the box, so that a slider does not flip the layout
            m = manifest_of(cls)
            _fits_compact[cls] = all(fits(kit.normalize(m, params)) for params in extremes(m))
        return "compact" if _fits_compact[cls] and fits(p, versus) else "shrunk"


def _sides(manifest, params, compare):
    """(p, None) alone, or (p, Versus) with a ghost, or for two halves [(p, Versus, name, is it this one)] in the order in
    which they stand: the other one first (before, after), or this one when `compare.first` is "name" (as they were named)."""
    p = kit.normalize(manifest, params)
    mode = kit.compare_mode(manifest, compare)
    if mode is None:
        return p, None, None
    given = params if isinstance(params, dict) else {}
    that = kit.normalize(manifest, {**given, **compare["params"]})
    name, other = (kit.clean(compare.get(key) or "")[:40] for key in ("name", "other"))
    if mode == "ghost":
        return p, kit.Versus(that, name, other), None
    whole, (p, that) = p, _titled_once(manifest, p, that)
    halves = [(that, kit.Versus(p, other, name, True), other, False), (p, kit.Versus(that, name, other, True), name, True)]
    return whole, None, halves[::-1] if compare.get("first") == "name" else halves


def _titled_once(manifest, *sides) -> list:
    """Over two halves stand the names of the sides. A title that both have would be there twice, so it stands in neither:
    the board has it over the picture."""
    if manifest["params"].get("title", {}).get("type") != "text" or len({p.title for p in sides}) > 1:
        return list(sides)
    return [kit.Params({**p, "title": ""}) for p in sides]


OTHER_SCALE = {"en": "other scale", "pl": "inna skala"}


@contextlib.contextmanager
def _one_scale(cls, halves):
    """The same quantity has one scale in both halves of a comparison, or the names over them say that it has not: two different heights must not
    look alike. Boxes that see to it by themselves are left as they are. Gives the halves, renamed where the scales stay apart."""
    seen, apart, shared = [], False, {}
    for side, other, *_ in halves:
        kit.Plot.asked = []
        try:
            with seen_in(cls, "compact"):
                _parts(cls, side, other)
        except (headless.Cancelled, fence.FenceTimeout):
            raise
        except Exception:           # the picture itself will say what is wrong
            pass
        finally:
            seen.append(kit.Plot.asked)
            kit.Plot.asked = None
    if len(seen[0]) == len(seen[1]):
        for axes in zip(*seen):
            for one, two in zip(*axes):
                if one == two or one[:2] != two[:2]:        # alike, or not the same quantity
                    continue
                low, high = min(one[2], two[2]), max(one[3], two[3])
                if min(one[3] - one[2], two[3] - two[2]) < 0.2 * (high - low):      # on one scale the smaller one could not be read
                    apart = True
                else:
                    shared[one] = shared[two] = (low, high)
    word = OTHER_SCALE[kit._type.language()]
    try:
        kit.Plot.shared = shared
        yield [(side, other, f"{name} ({word})" if apart and k else name, strong) for k, (side, other, name, strong) in enumerate(halves)]
    finally:
        kit.Plot.shared = {}


def _check_compare(compare):
    if compare is not None and not (isinstance(compare, dict) and isinstance(compare.get("params"), dict)):
        raise ValueError("compare needs params, name and other")
    if compare is not None and compare.get("first") not in (None, "name", "other"):
        raise ValueError('compare.first is "name" or "other"')
    return compare


def _view(view) -> str:
    view = view or "wide"
    if view not in kit.FRAMES:
        raise ValueError(f"unknown view {view!r}")
    return view


def _even(x: float) -> int:
    return max(2, round(x / 2) * 2)


def _page(view, half, halves):
    """The still part of two halves: (page, where each half goes, the line between them). Side by side when
    wide, else one under the other."""
    from PIL import Image
    w, h = half
    strip = _even(w * STRIP / _W)
    page = Image.new("RGB", (2 * w, h + strip) if view == "wide" else (w, 2 * (h + strip)), kit.shown(kit.BG))
    corners = [(0, 0), (w, 0) if view == "wide" else (0, h + strip)]
    for (x, y), (_, _, name, strong) in zip(corners, halves):
        page.paste(_name(name, strong, w, strip, kit._theme), (x, y))
    rule = (w - 1, 0, w + 1, page.height) if view == "wide" else (0, h + strip - 1, w, h + strip + 1)
    return page, [(x, y + strip) for x, y in corners], rule


@functools.lru_cache(maxsize=32)
def _name(text, strong, width, height, theme):       # `theme` only tells the pictures apart in the cache
    kit.set_view("compact")
    try:
        words = kit.label(text, 0.4, kit.INK if strong else kit.MUTED, at=(0, 0), width=_W - 0.8, weight="SemiBold")
        return _draw([words], width, height, (_W, STRIP))
    finally:
        kit.set_view("wide")


def _draw(parts, width, height, frame):
    scene = headless.BoardScene(width, height, 24, kit.shown(kit.BG), frame=frame)
    try:
        scene.add(*parts)
        return scene.picture()
    finally:
        scene.camera.release()


def _still(cls, p, versus, view, width, height, generated, strict=False, whole=False):
    framing = view if strict else _framing(cls, p, versus, view, generated)
    with seen_in(cls, framing):
        parts = _parts(cls, p, versus)
        if strict:
            problems = kit.picture_problems(parts, strict=True, whole=whole, room=whole) + kit.contact_problems(parts) + (kit.axis_problems(parts) if generated else [])
            if problems:
                raise ValueError(f"in the {view} view: " + "; ".join(problems))
        return _draw(parts, width, height, SHAPES[framing])


def picture(cls, params, width=854, generated=False, strict=False, on_kill=None, view="wide", compare=None, whole=False, theme="dark", lang=None):
    """(PIL image, normalized params) of the box's final state. `strict` refuses a poor layout, `whole` cut words."""
    view, compare = _view(view), _check_compare(compare)
    width = min(max(int(width or 854), 160), 1920) // 2 * 2
    p, versus, halves = _sides(manifest_of(cls), params, compare)
    with painted(theme), speaking(lang, *_sides_words(p, versus, compare)), _Guarded(generated, GENERATED_SECONDS["frame"], on_kill):
        if not halves:
            height = _even(width * _H / _W) if view == "compact" else round(width * 9 / 16) // 2 * 2
            return _still(cls, p, versus, view, width, height, generated, strict, whole), p
        half = _even(width / 2 if view == "wide" else width)
        half = half, _even(half * _H / _W)
        with _one_scale(cls, halves) as halves:
            page, places, rule = _page(view, half, halves)
            for (side, other, *_), place in zip(halves, places):
                page.paste(_still(cls, side, other, "compact", *half, generated, strict, whole), place)
        page.paste(kit.shown(kit.FAINT), rule)
        return page, p


def jpeg(image, quality=88) -> str:
    out = io.BytesIO()
    image.save(out, "JPEG", quality=quality, subsampling=0)
    return base64.b64encode(out.getvalue()).decode("ascii")


def _play(cls, p, versus, view, out, size, encode, generated) -> float:
    """One box's film, its animation and then the picture that `picture` gives. Returns its seconds."""
    framing = _framing(cls, p, versus, view, generated)
    with seen_in(cls, framing):
        writer = headless.MovieWriter(out, *size, *encode)
        try:
            scene = headless.BoardScene(*size, encode[0], kit.shown(kit.BG), writer, SHAPES[framing])
            scene.max_seconds = MAX_FILM
            try:
                box = _box(cls, versus)
                with kit.wearing(cls.sides, p):
                    box.animate(fence.Stage(scene), p)
                    scene.clear()
                    scene.add(*kit.layers(box.build(p)))
                    scene.wait(HOLD)
                return writer.close()
            finally:
                scene.camera.release()
        except BaseException:
            writer.abort()
            raise


def watch(cls, params, view, generated=False, on_kill=None) -> list[str]:
    """Runs the animation without drawing it and says what is wrong in its first picture, or stays wrong for more than a
    moment: words over words, or anything outside the frame. Things may pass each other. Parts that the box says touch must do so
    in every picture that says it."""
    found, apart = {}, {}

    class Watched(headless.BoardScene):
        def update_frame(self, dt=0, force_draw=False):
            headless.check_wanted()
            self.increment_time(dt)
            if self.time > MAX_FILM:
                raise RuntimeError(f"the animation is longer than {MAX_FILM:.0f} s")
            self.update_mobjects(dt)
            for problem in kit.contact_problems(self.mobjects):
                apart.setdefault(problem.split(":")[0], f"at {self.time:.1f} s {problem}")
            if self.time >= self.next_look:
                self.next_look = self.time + 0.4
                self.looks += 1
                for problem in kit.picture_problems(self.mobjects):
                    # The moving words change ("3 of 5"), the place where they stand does not.
                    found.setdefault(re.sub(r"[\d.]+", "#", problem), [problem, []])[1].append(self.looks)

        next_look, looks = 0.0, 0

        def emit_frame(self):
            pass

        def wait(self, duration=None, *_, **__):
            self.update_frame(0)
            self.increment_time(self.default_wait_time if duration is None else float(duration))

    p = kit.normalize(manifest_of(cls), params)
    with _Guarded(generated, GENERATED_SECONDS["render"], on_kill), seen_in(cls, view):
        scene = Watched(160, 90, 12, kit.BG, None, SHAPES[view])
        try:
            _box(cls).animate(fence.Stage(scene), p)
        finally:
            scene.camera.release()
    return [*apart.values()] + [problem for problem, looks in found.values() if looks[0] == 1 or any(b - a == 1 and c - b == 1 for a, b, c in zip(looks, looks[1:], looks[2:]))]


def _place(lo, hi) -> list:
    """The middle of something, in % of the picture from its left and from its lower edge."""
    return [round(100 * (0.5 + float(lo[k] + hi[k]) / 4 / size)) for k, size in enumerate((kit.FRAME_X, kit.FRAME_Y))]


def moves(cls, params, generated=False, on_kill=None) -> tuple[list, list]:
    """Where the parts that travel are when they come, half way and at the end, named ones first:
    [{"part": ..., "from": [x, y], "middle": [x, y], "to": [x, y], "seconds": [first, last]}] in % from the left and from below. And what the box said touches:
    [{"parts": [a, b], "seconds": [first, last], "of": how long the film is}]."""
    looks: list = []

    class Followed(headless.BoardScene):
        def update_frame(self, dt=0, force_draw=False):
            headless.check_wanted()
            self.increment_time(dt)
            if self.time > MAX_FILM:
                raise RuntimeError(f"the animation is longer than {MAX_FILM:.0f} s")
            self.update_mobjects(dt)
            self.look()

        def look(self):
            named, plain = {}, {}
            touching = {m.must_touch for one in self.mobjects for m in one.get_family() if hasattr(m, "must_touch")}
            for m in (m for one in self.mobjects for m in one.get_family()):
                if hasattr(m, "part") and (seen := kit._drawn([m])):
                    named[m.part] = np.min([lo for lo, *_ in seen], 0), np.max([hi for _, hi, *_ in seen], 0)
            for lo, hi, color, *_ in kit._drawn(self.mobjects):
                plain.setdefault((color_word(color), bool(np.max(hi - lo) < 0.9)), []).append((lo, hi))
            looks.append((float(self.time), named, plain, touching))

        def emit_frame(self):
            pass

        def wait(self, duration=None, *_, **__):
            self.update_frame(0)
            self.increment_time(self.default_wait_time if duration is None else float(duration))

    p = kit.normalize(manifest_of(cls), params)
    with _Guarded(generated, GENERATED_SECONDS["render"], on_kill), seen_in(cls, "wide"):
        scene = Followed(160, 90, 12, kit.BG, None, SHAPES["wide"])
        try:
            _box(cls).animate(fence.Stage(scene), p)
            scene.clear()
            scene.add(*_parts(cls, p))
            scene.look()
        finally:
            scene.camera.release()
    whole, out = looks[-1][0], []

    def follow(name, seen):
        """`seen`: [(second, (low corner, high corner))] of one thing for as long as it is there."""
        first, last = seen[0], seen[-1]
        middle = min(seen, key=lambda one: abs(one[0] - (first[0] + last[0]) / 2))
        way = [_place(*one[1]) for one in (first, middle, last)]
        size = [float(np.max(hi - lo)) for _, (lo, hi) in (first, middle, last)]
        if max(abs(a - b) for one in way for two in way for a, b in zip(one, two)) >= 4 and max(size) < 1.5 * min(size) + 0.2:
            out.append({"part": name, "from": way[0], "middle": way[1], "to": way[2], "seconds": [round(first[0], 1), round(last[0], 1)]})

    for name in dict.fromkeys(name for look in looks for name in look[1]):
        follow(name, [(look[0], look[1][name]) for look in looks if name in look[1]])
    for kind in dict.fromkeys(kind for look in looks for kind in look[2]):
        # Things without a name are told apart by their order, so only while there are as many of them: the longest such time.
        many, best, start = [len(look[2].get(kind, [])) for look in looks], (0, 0), 0
        for k in range(1, len(many) + 1):
            if k == len(many) or many[k] != many[start]:
                if many[start] and k - start > best[1] - best[0]:
                    best = start, k
                start = k
        run = looks[best[0]:best[1]]
        if run and len(run[0][2][kind]) <= 40:
            n = len(run[0][2][kind])
            for k in range(n):
                follow(("small " if kind[1] else "") + kind[0] + (f", {k + 1} of {n}" if n > 1 else ""), [(look[0], look[2][kind][k]) for look in run])
    said = [{"parts": list(pair), "seconds": [round(times[0], 1), round(times[-1], 1)], "of": round(whole, 1)}
            for pair in dict.fromkeys(pair for look in looks for pair in sorted(look[3])) if (times := [look[0] for look in looks if pair in look[3]])]
    return out[:16], said[:12]


HANGS = 0.12             # units of air under a thing that lay on something
LEAPS = 0.3              # units between two neighbouring pictures


def course_of(cls, params, generated=False, on_kill=None, versus=None) -> tuple[list, list]:
    """What only a close look at the film shows. ([what is wrong in it, a sentence each], [(second, how much changes there)]): a thing that lay on something
    and later hangs in the air, a thing that is somewhere else in the next picture; and the moments at which words, contacts or parts come or go."""
    pictures: list = []

    class Near(headless.BoardScene):
        def update_frame(self, dt=0, force_draw=False):
            headless.check_wanted()
            self.increment_time(dt)
            if self.time > MAX_FILM:
                raise RuntimeError(f"the animation is longer than {MAX_FILM:.0f} s")
            self.update_mobjects(dt)
            self.look()

        def look(self):
            family = [m for one in self.mobjects for m in one.get_family()]
            places: dict = {}
            for m in family:
                if hasattr(m, "part") and (seen := kit._drawn([m])):
                    places[m.part] = [((np.min([lo for lo, *_ in seen], 0) + np.max([hi for _, hi, *_ in seen], 0)) / 2, None)]
            for lo, hi, color, _, only_lines in kit._drawn(self.mobjects):       # without a name: known by its color, its size and its place in the order
                places.setdefault((color_word(color), only_lines), []).append(((lo + hi) / 2, float(np.hypot(*(hi - lo)))))
            free = {m.in_the_air for m in family if hasattr(m, "in_the_air")}
            # Whoever lay on something in the first picture is looked at in every later one.
            under = kit.resting(self.mobjects, None if not pictures else self.lay) if not pictures or self.lay else {}
            if not pictures:
                self.lay = {name for name, room in under.items() if room <= kit.TOUCHES}
            words = frozenset(re.sub(r"[-−\d.,]+", "#", m.text) for m in family if isinstance(m, kit.Label) and m.text and moments.seen(m))
            holds = frozenset(m.must_touch for m in family if hasattr(m, "must_touch"))
            pictures.append((float(self.time), places, {n: room for n, room in under.items() if n in self.lay and n not in free}, words, holds))

        def emit_frame(self):
            pass

        def wait(self, duration=None, *_, **__):
            self.update_frame(0)
            self.increment_time(self.default_wait_time if duration is None else float(duration))

    p = params if isinstance(params, kit.Params) else kit.normalize(manifest_of(cls), params)
    with _Guarded(generated, GENERATED_SECONDS["render"], on_kill), seen_in(cls, "wide"):
        scene = Near(160, 90, 12, kit.BG, None, SHAPES["wide"])
        try:
            _box(cls, versus).animate(fence.Stage(scene), p)
            scene.clear()
            scene.add(*_parts(cls, p, versus))
            scene.look()
        finally:
            scene.camera.release()
    wrong, changes = [], []
    for name in pictures[0][2]:
        gaps = [(room, at) for at, _, under, *_ in pictures if (room := under.get(name)) is not None]
        room, at = max(gaps)
        if room > HANGS and sum(one > HANGS for one, _ in gaps) > 1:
            wrong.append(f'"{name}" lies on something at the start, and at {at:.1f} s it hangs in the air' + (f", {room:.2f} units above what is under it" if math.isfinite(room) else " with nothing under it")
                         + f': let it slide or roll along what carries it, or, if it is meant to fly, float or fall, add in_air("{name}") to the pictures in which it does')
    leaps: list = []
    for key in dict.fromkeys(key for _, places, *_ in pictures for key in places):
        rows = [places.get(key, []) for _, places, *_ in pictures]
        for k in range(max(map(len, rows))):
            way = [float(np.hypot(*(b[k][0] - a[k][0]))) if len(a) == len(b) > k and (a[k][1] is None or abs(a[k][1] - b[k][1]) <= 0.1 * b[k][1] + 0.02) else 0.0 for a, b in zip(rows, rows[1:])]
            if not isinstance(key, str) and sum(0.005 < far < LEAPS for far in way) < 6:      # a mark that only goes from place to place
                continue
            for i, far in enumerate(way):
                beside = max(way[i - 1] if i else 0.0, way[i + 1] if i + 1 < len(way) else 0.0)
                if far > LEAPS and far > 4 * max(beside, 0.02):
                    leaps.append((pictures[i][0], pictures[i + 1][0], far, f'"{key}"' if isinstance(key, str) else f"{'an' if key[0] == 'orange' else 'a'} {key[0]} {'line' if key[1] else 'shape'}", isinstance(key, str), _place(rows[i][k][0], rows[i][k][0])))
    # Named ones first, and of many things that leap together one.
    said: set = set()
    for a, b, far, name, _, (x, y) in sorted(leaps, key=lambda one: (not one[4], -one[2])):
        if a not in said:
            said.add(a)
            wrong.append(f"{name} (at {x}/{y} % from the left / from below) leaps {far:.1f} units from the picture at {a:.1f} s to the next at {b:.1f} s: nobody sees how it gets there. If it moves, let that take at least 0.3 s, by a law of its own "
                         "that begins when the thing does; a mark that only goes to the next place may leap")
    for (_, before, _, words, holds), (at, after, _, words2, holds2) in zip(pictures, pictures[1:]):
        named = {n for n in before if isinstance(n, str)} ^ {n for n in after if isinstance(n, str)}
        much = 3 * len(holds ^ holds2) + min(len(words ^ words2), 2) + len(named) + (3 if any(at == b for _, b, *_ in leaps) else 0)
        if much:
            changes.append((at, much))
    return wrong[:5], changes


def turning_points(changes, seconds, most=2) -> list[float]:
    """The moments of the greatest changes, half a second and more apart, in the order of the film. What comes in evenly all along has none."""
    chosen: list = []
    for at, much in sorted(changes, key=lambda one: (-one[1], one[0])):
        if much >= 2 and 0.05 < at < seconds - 0.02 and all(abs(at - other) >= 0.5 for other in chosen):
            chosen.append(at)
    return sorted(chosen[:most])


def _run(cls, p, view, look) -> None:
    """Plays the film without drawing it and gives every picture to `look(second, mobjects)`."""
    class Looked(headless.BoardScene):
        def update_frame(self, dt=0, force_draw=False):
            headless.check_wanted()
            self.increment_time(dt)
            if self.time > MAX_FILM:
                raise RuntimeError(f"the animation is longer than {MAX_FILM:.0f} s")
            self.update_mobjects(dt)
            look(float(self.time), self.mobjects)

        def emit_frame(self):
            pass

        def wait(self, duration=None, *_, **__):
            self.update_frame(0)
            self.increment_time(self.default_wait_time if duration is None else float(duration))

    scene = Looked(160, 90, 12, kit.BG, None, SHAPES[view])
    try:
        _box(cls).animate(fence.Stage(scene), p)
    finally:
        scene.camera.release()


def moments_of(cls, params, on_kill=None) -> list[str]:
    """What the numbers and the solid things of a film say against each other on the way: moments.py."""
    p = kit.normalize(manifest_of(cls), params)
    with _Guarded(True, GENERATED_SECONDS["render"], on_kill), seen_in(cls, "wide"):
        play = lambda look: _run(cls, p, "wide", look)      # noqa: E731
        kit.own_colors.clear()
        parts = _parts(cls, p)
        return [*links.early_effects(play), *links.odd_colors(parts, kit.own_colors), *moments.looked_at(cls, p, play, lambda: parts)][:6]


def _other_ways(m) -> list:
    """The example, and each main parameter alone at its other ends: [(what is set, parameters)]."""
    ways = [("", {})]
    for name in complete_main(m)[:3]:
        spec, now = m["params"][name], kit.normalize(m, m["example"])[name]
        values = spec["options"] if spec["type"] == "choice" else (False, True) if spec["type"] == "bool" else [int(v) if spec["type"] == "int" else v for v in _ends(spec, now)]
        ways += [(f"with {name} = {value}: ", {name: value}) for value in values if value != now][:3]
    return ways


def broken_links(cls, on_kill=None) -> list[str]:
    """What the manifest declares of the parts (`links`) and the film or the last picture does not do: links.py."""
    m = manifest_of(cls)
    declared, out, held = m.get("links"), [], set()
    if not isinstance(declared, list):
        return []
    start = time.perf_counter()
    for k, (said, other) in enumerate(_other_ways(m)):
        for view in ("wide", "compact") if k == 0 else ("wide",):
            if out or k and time.perf_counter() - start > 12:
                break
            p = kit.normalize(m, {**m["example"], **other})
            try:
                with _Guarded(True, GENERATED_SECONDS["render"], on_kill), seen_in(cls, view):
                    def run(look):
                        last = [0.0]
                        _run(cls, p, view, lambda at, mobjects: (last.__setitem__(0, at), look(at, mobjects)))      # noqa: B023
                        look(last[0] + links.LOOKS, _parts(cls, p))      # noqa: B023
                    wrong, pairs = links.in_film(declared, run, k == 0)
                    wrong += links.sizes(declared, _parts(cls, p), view)
            except (ValueError, ArithmeticError, IndexError, KeyError, TypeError):
                if k == 0:
                    raise
                continue            # the stills at the ends have been checked before
            held |= pairs
            out += [f"{said}in the {view} view, {text}" if not text.startswith("in the") else said + text for text in wrong]
    return out or links.never_locked(declared, held)


def side_faults(cls, on_kill=None) -> list[str]:
    """`course_of` for the example and for each main parameter at its other ends: what goes wrong only when somebody brakes is not in the example."""
    m, out = manifest_of(cls), {}
    start = time.perf_counter()
    for said, other in _other_ways(m):
        if time.perf_counter() - start > 12:      # a slow box: the example has been looked at
            break
        try:
            for fault in course_of(cls, {**m["example"], **other}, True, on_kill)[0]:
                out.setdefault(re.sub(r"[\d.]+", "#", fault), said + fault)
        except fence.FenceTimeout:
            break
        except (ValueError, ArithmeticError, IndexError, KeyError, TypeError):       # the stills at the ends have been checked before
            continue
    return list(out.values())[:6]


def film_size(manifest, quality="draft", view="wide", compare=None) -> tuple:
    if kit.compare_mode(manifest, compare) != "halves":
        return headless.SIZES[quality][_view(view)]
    w, h = HALF[quality]
    h += _even(w * STRIP / _W)
    return (2 * w, h) if _view(view) == "wide" else (w, 2 * h)


def film(cls, params, out, quality="draft", generated=False, on_kill=None, view="wide", compare=None, theme="dark", lang=None):
    """Renders the box's animation to an mp4 that ends in exactly the picture `picture` gives."""
    if quality not in headless.QUALITY:
        raise ValueError(f"unknown quality {quality!r}")
    if not str(out).lower().endswith(".mp4"):
        raise ValueError("out must be a path ending in .mp4")
    if not os.path.isabs(out):
        raise ValueError("out must be an absolute path")
    view, compare = _view(view), _check_compare(compare)
    p, versus, halves = _sides(manifest_of(cls), params, compare)
    fps, preset, crf = encode = headless.QUALITY[quality]
    with painted(theme), speaking(lang, *_sides_words(p, versus, compare)), _Guarded(generated, GENERATED_SECONDS["render"], on_kill):
        if not halves:
            return _play(cls, p, versus, view, out, headless.SIZES[quality][view], encode, generated), p
        half = HALF[quality]
        with _one_scale(cls, halves) as halves, tempfile.TemporaryDirectory(prefix="lh-halves-") as folder:
            page, places, rule = _page(view, half, halves)
            films = [os.path.join(folder, f"{i}.mp4") for i in range(2)]
            # Encoded twice, so the first time almost without loss.
            seconds = max(_play(cls, side, other, "compact", path, half, (fps, "ultrafast", 8), generated)
                          for (side, other, *_), path in zip(halves, films))
            headless.lay_out(page, films, places, (rule, kit.shown(kit.FAINT)), seconds, fps, preset, crf, out)
        return seconds, p


def contact_sheet(cls, params, path=None, view="wide", compare=None, theme="dark", lang=None, many=3, ends=False, generated=False, on_kill=None):
    """(JPEG as base64, width, height, [{"at": second, "what": ...}]): a finished film as one picture to look at. `path` is a film that is
    there already; without one a draft is made. `ends` adds the last picture with the first main slider at its lowest and at its
    highest, and the narrow view. A new box also gets four pictures right around each great change of its film, and always the narrow view: what
    hangs in the air for a moment, or leaps, is not in pictures that are a second apart."""
    import sheet
    many = min(max(int(many or 3), 2), 7)
    with tempfile.TemporaryDirectory(prefix="lh-sheet-") as folder:
        if not path:
            path = os.path.join(folder, "film.mp4")
            film(cls, params, path, "draft", generated, on_kill, view, compare, theme, lang)
        found, seconds = sheet.moments(path, [k / (many - 1) for k in range(many)], HOLD)
        near = []
        if generated:
            moving = max(seconds - HOLD, 1e-6)
            try:
                p, versus, halves = _sides(manifest_of(cls), params, compare)
                changes = [one for side, other, *_ in halves or [(p, versus)] for one in course_of(cls, side, True, on_kill, other)[1]]
            except (ValueError, ArithmeticError, IndexError, KeyError, TypeError):
                changes = []
            for at in turning_points(changes, moving):
                around = [min(max(at + off, 0), moving) for off in (-0.25, -0.05, 0.08, 0.3)]
                near.append(sheet.moments(path, [t / moving for t in around], HOLD)[0])
    named = ["start", *(["middle"] if many == 3 else [f"{k}/{many - 1} of the way" for k in range(1, many - 1)]), "end"]
    shots, extra, beside = [(f"{what}, {at:.1f} s", image) for what, (at, image) in zip(named, found)], [], None
    told = [{"at": round(at, 2), "what": what} for what, (at, _) in zip(named, found)]
    m = manifest_of(cls)
    close = [[(f"close, {at:.2f} s", image) for at, image in row] for row in near]
    told += [{"at": round(at, 2), "what": "close"} for row in near for at, _ in row]
    slider = next((n for n in complete_main(m) if m["params"][n]["type"] in ("number", "int")), None)
    look = dict(generated=generated, on_kill=on_kill, theme=theme, lang=lang)
    given = params if isinstance(params, dict) else {}
    if ends and not compare:
        for at in _ends(m["params"][slider], kit.normalize(m, given)[slider]) if slider else ():
            extra.append((f"last picture with {slider} = {at:g}", picture(cls, {**given, slider: at}, 854, **look)[0]))
            told.append({"what": f"{slider} = {at:g}"})
    if (ends and not compare or generated) and view != "compact":
        beside = ("the same, narrow view", picture(cls, given, 640, view="compact", compare=compare, **look)[0])
        told.append({"what": "narrow view"})
    page = sheet.compose(shots, extra, beside, close)
    data = sheet.packed(page)
    return base64.b64encode(data).decode("ascii"), page.width, page.height, told


def _ends(spec, value) -> tuple:
    """Where a slider stops. A `wide` one has room for any unit: there it goes a few times beyond the value."""
    if not spec.get("wide"):
        return spec["min"], spec["max"]
    reach = 4 * abs(value) or 1
    return max(spec["min"], -reach if spec["min"] < 0 else 0), min(spec["max"], reach)


def complete_main(manifest) -> list:
    return kit.complete_manifest(manifest)["main"]


# --- Facts ---------------------------------------------------------------------------------------

def fact_rows(cls, many, generated=False, on_kill=None, strict=False, words=False, course=False, lang=None) -> list[dict]:
    """What the box computes for each set of parameters, with a warning where its own bounds are left. With `words` also
    which texts a view cuts, with `course` also what each curve does. "turned": side by side in the wide view, one under the other in the narrow one."""
    m = kit.complete_manifest(manifest_of(cls))
    rows = []
    with _Guarded(generated, GENERATED_SECONDS["facts"], on_kill):
        for params in many:
            headless.check_wanted()
            p = kit.normalize(m, params)
            got = cls().facts(kit.Params(p)) if m["facts"] else {}
            if not isinstance(got, dict) or set(got) != set(m["facts"]):
                names = sorted(map(str, got)) if isinstance(got, dict) else type(got).__name__
                raise ValueError(f"facts must return exactly {sorted(m['facts'])}, it returned {names}")
            facts = {name: _value(name, got[name], strict) for name in m["facts"]}
            rows.append({"params": dict(p), "facts": facts,
                         "warnings": [w for name, spec in m["facts"].items() if (w := _warning(name, spec, facts[name]))]
                         + _only_numbers(p) + _out_of_reach(m, params, p) + ([] if generated else list(cls().remarks(p))),
                         "says": dict(m["says"]) if generated else cls().sentence(p)})
            with speaking(lang, p):
                if words:
                    rows[-1]["cuts"] = cuts(cls, p)
                    rows[-1]["tints"], wrong = tints(cls, p)
                    rows[-1]["warnings"] += wrong
                    rows[-1]["turned"] = turned(cls, p)
                if course and (seen := curves(cls, p)):
                    rows[-1]["course"] = seen
            if words and generated:         # a built-in box is known; one that a model wrote was seen by nobody
                rows[-1]["drawn"] = drawn_things(cls, p)
                if len(rows) <= 4:
                    rows[-1]["moves"], rows[-1]["touching"] = moves(cls, p)
    return rows


def _value(name, value, strict):
    if hasattr(value, "item") and getattr(value, "size", 2) == 1:
        value = value.item()
    if isinstance(value, float):
        if not math.isfinite(value):
            if strict:
                raise ValueError(f"the fact {name} is {value}: return None for what never happens")
            return None
        return float(f"{value:.6g}")
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, str):
        return kit.clean(value)[:160]
    raise ValueError(f"the fact {name} must be a number, True, False, a short text or None, not {type(value).__name__}")


_COUNT = re.compile(r"[-−+~]?\d[\d\s.,]*(?:[·x×*]\s*10\s*[\^]?\s*[-−⁻]?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]+)?")
_TIMES = {"tys": 1e3, "k": 1e3, "thousand": 1e3, "mln": 1e6, "milion": 1e6, "million": 1e6, "m": 1e6, "mld": 1e9, "miliard": 1e9, "bn": 1e9}


def _only_numbers(p) -> list[str]:
    """Names that only repeat the value they stand beside ("10 mln km" at 1e7 km): the picture then names nothing."""
    names, values = p.get("names"), p.get("values")
    if not (isinstance(names, list) and isinstance(values, list) and names and isinstance(names[0], str)):
        return []
    empty = []
    for name, value in zip(names, values):
        found = _COUNT.search(name)
        if not found or len(re.findall(r"[^\W\d_]{2,}", name)) > 2:
            continue
        thing = bool(re.search(r"[^\W\d_]{3,}", name[:found.start()]))     # "earnings 120 thousand" names a thing and tells it apart
        rest = name[found.end():].strip().lower()
        try:
            count = float(re.match(r"[-+]?[\d.]+", found.group().replace(" ", "").replace(",", ".").replace("−", "-").lstrip("~")).group().rstrip("."))
        except (AttributeError, ValueError):
            continue
        # "1 mln km" says itself that it is a count; "pH 6" and "5 km" only repeat the value.
        times = next((v for k, v in _TIMES.items() if len(k) > 1 and rest.startswith(k)), 1)
        # "whipped cream 30%" and "30% whipped cream" say what it is; behind "10 million" the first word is only the unit.
        behind = [w for w in rest.split() if not any(len(k) > 1 and w.startswith(k) for k in _TIMES)][1:]
        if thing and not re.fullmatch(r"\W*(?:około|about|over|ponad|value|wartość)\W*", name[:found.start()].lower()) or any(re.search(r"[^\W\d_]{4,}", w) for w in behind):
            continue
        if (times > 1 or "10" in found.group()[2:]) or (value and any(abs(c - value) <= 1e-6 * abs(value) for c in (count, count * times))):
            empty.append(name)
    if 2 * len(empty) < min(len(names), len(values)) or len(empty) < 2:
        return []
    return [f"names says only numbers ({', '.join(empty[:3])}): put there the things that have these values, each by its own name"]


# Which list a "number of the ..." points into: past its end it points at nothing, and the picture stresses nothing.
_POINTS_INTO = {("bars", "highlight"): "names", ("bars", "against"): "names", ("cycle", "highlight"): "stages", ("analogy_bridge", "break_at"): "known_parts",
                ("route", "broken"): "links", ("exchange", "lost"): "messages", ("linked_records", "changed"): "entries", ("template_copy", "wrong"): "template",
                ("process_steps", "back_from"): "stages", ("flow_path", "driven_at"): "places"}


def _out_of_reach(m, given, p) -> list[str]:
    """What was asked for and is not drawn: a number that a limit has cut, or the number of a thing that is not there."""
    out = []
    for name, spec in m["params"].items():
        if spec["type"] not in ("number", "int"):
            continue
        asked = kit._to_number(given.get(name)) if isinstance(given, dict) else None
        if asked is not None and not spec["min"] <= asked <= spec["max"]:
            out.append(f"{name} was to be {asked:g}, but this box draws only {spec['min']:g} to {spec['max']:g}: choose another unit (thousands, years for days), so that all values fit")
        many = _POINTS_INTO.get((m["id"], name))
        if many and p[name] > len(p[many]):
            out.append(f"{name} is {p[name]}, but there are only {len(p[many])} {many}: nothing is marked")
    return out


def _asks(manifest, p):
    """Every text the learner sees: (parameter, or parameter[place], its words)."""
    for name, spec in manifest["params"].items():
        if spec["type"] == "text" and p[name]:
            yield name, kit.clean(p[name])
        elif spec["type"] == "list" and spec["item"] == "text":
            for k, text in enumerate(p[name]):
                yield f"{name}[{k + 1}]", kit.clean(text)
                if ">" in text:         # "whole > part", "A > B: what": the picture shows the pieces, each in its own place
                    for piece in [*re.split(r"\s*-?>\s*", kit.clean(text)), *re.split(r"\s*(?:-?>|:\s)\s*", kit.clean(text))]:
                        yield f"{name}[{k + 1}]", piece


def texts_of(cls, params, lang=None) -> list[str]:
    """Every text in the last picture of a film, whole, each once: to be read beside the facts."""
    p = kit.normalize(manifest_of(cls), params)
    with speaking(lang, p), seen_in(cls, "wide"):
        found = [m.asked for part in _parts(cls, p) for m in part.get_family() if isinstance(m, kit.Label) and m.asked]
    return list(dict.fromkeys(t[:200] for t in found))[:60]


_N = r"(\d{1,3}(?:[\u2009\u202f\u00a0 ]\d{3})+(?!\d)(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:[.,]\d+)?)(?:\s?(tys\.|mln|mld|k|M)(?![^\W\d_]))?([⁰¹²³⁴⁵⁶⁷⁸⁹]*)"
_SUM = re.compile(rf"(?<![\d.,^]){_N}(?:\s*(?:%|[^\W\d_][^\W\d_/²³.]{{0,9}})?\s*[×·*+−/÷]\s*[−-]?{_N})+\s*(?:%|[^\W\d_][^\W\d_/²³.]{{0,9}})?\s*([=≈])\s*(?:około |about )?[−-]?{_N}(?:×10([⁰¹²³⁴⁵⁶⁷⁸⁹]+))?(?![.,]?\d|\s*[×·*+/÷^⁰¹²³⁴⁵⁶⁷⁸⁹])")
_PLAIN = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹", "0123456789")


def _count(text, times, power, english) -> tuple:
    """(the number, half of what its last digit is worth)"""
    text = re.sub(r"[\u2009\u202f\u00a0 ]", "", text)
    text = text.replace(",", "") if english and re.fullmatch(r"\d{1,3}(,\d{3})+(\.\d+)?", text) else text.replace(",", ".")
    size = {"tys.": 1e3, "k": 1e3, "mln": 1e6, "M": 1e6, "mld": 1e9}.get(times, 1)
    value, last = float(text) * size, size * 10.0 ** -len(text.partition(".")[2]) / 2
    return (value ** int(power.translate(_PLAIN)), 0.0) if power else (value, last)


def false_sums(texts, english=True, exact=False) -> list[str]:
    """Sums in the words of a picture that do not hold with the numbers as they stand there: "4 × 36,524 = 146,097". With `exact` a result
    that is only rounded needs "≈" too."""
    out = []
    for text in texts:
        for found in _SUM.finditer(text):
            whole = found.group()
            if "%" in whole and re.search(r"[+−]", whole):
                continue
            left, sign, right = re.split(r"\s*([=≈])\s*", whole, maxsplit=1)
            parts = [(m.start(), _count(m[1], m[2], m[3], english)[0] / (100 if left[m.end():m.end() + 2].strip().startswith("%") else 1)) for m in re.finditer(_N, left)]
            signs = [next((c for c in left[a:b] if c in "×·*+−/÷"), "×") for (a, _), (b, _) in zip(parts, parts[1:])]
            sums = [parts[0][1]]
            for sign_, (_, value) in zip(signs, parts[1:]):
                if sign_ in "×·*":
                    sums[-1] *= value
                elif sign_ in "/÷":
                    sums[-1] = sums[-1] / value if value else math.nan
                else:
                    sums.append(value if sign_ == "+" else -value)
            m = re.search(_N, right)
            says, half = _count(m[1], m[2], m[3], english)
            if tail := re.search(r"×10([⁰¹²³⁴⁵⁶⁷⁸⁹]+)$", right):
                says, half = (v * 10.0 ** int(tail[1].translate(_PLAIN)) for v in (says, half))
            off = abs(abs(sum(sums)) - says)
            if off > (max(1.01 * half, 0.02 * says) if sign == "≈" else 1e-9 * max(says, 1e-9) if exact else 1.01 * half):
                out.append(f'"{whole.strip()}" does not hold with the numbers as they are written: give them more digits (written_sum does that) or write "≈"')
    return out


# Neighbours that somebody may call by one name: a dim white is grey, a dark orange brown.
_ALIKE = ({"white", "grey", "black"}, {"brown", "orange", "red"}, {"pink", "red", "purple"}, {"teal", "blue", "green"}, {"orange", "yellow"}, {"blue", "purple"})


def tints(cls, p) -> tuple[list, list]:
    """([{"name": a name in the picture, "color": the color its thing has there, or "empty outline"}], [a sentence for each name of a color
    that is written or drawn in another one])."""
    try:
        with seen_in(cls, "wide"):
            labels = [m for part in _parts(cls, p) for m in part.get_family() if isinstance(m, kit.Label) and m.asked and len(m.submobjects)]
    except (ValueError, ArithmeticError, IndexError, KeyError, TypeError):      # the picture itself will say what is wrong
        return [], []
    neutral, out, wrong = {kit.shown(c) for c in (kit.INK, kit.MUTED, kit.FAINT, kit.PANEL, kit.BG, kit.GHOST)}, {}, []
    for m in labels:
        color = getattr(m, "stands_for", m.tint)
        name = re.sub(r"\s*[:=(].*$|(?<=\w),? [-−+~≈]?\d.*$", "", m.asked).strip()
        if name and len(re.findall(r"[^\W\d_]", name)) > 1 and (hasattr(m, "stands_for") or isinstance(color, type(kit.EMPTY)) or kit.shown(color) not in neutral and kit._contrast(color, kit.BG) > 1.6):
            out.setdefault(name[:60], "empty outline" if isinstance(color, type(kit.EMPTY)) else color_word(kit.hex_to_rgb(kit.shown(color))))
    for name, seen in out.items():
        means = color_word(kit.hex_to_rgb(name_color(name))) if only_color(name) else seen
        if means != seen and not any({means, seen} <= group for group in _ALIKE):
            wrong.append(f'"{name}" is the name of a color, and this picture draws it in {seen}: take a box that shows the color, or name the thing without it')
    return [{"name": n, "color": c} for n, c in list(out.items())[:24]], wrong


def drawn_things(cls, params) -> list[dict]:
    """What the last picture has besides its words, the largest first: color, width and height in % of the picture, place, and how many alike there are.
    For somebody who only reads and has to know whether "the grey trace" can be seen at all."""
    p, seen = kit.normalize(manifest_of(cls), params), {}
    with seen_in(cls, "wide"):
        frame = 2 * np.array([kit.FRAME_X, kit.FRAME_Y])
        for lo, hi, color, *_ in kit._drawn(_parts(cls, p)):
            w, h = (round(float(v)) for v in 100 * (hi - lo) / frame)
            x, y = (float(v) for v in (lo + hi) / 2 / frame)
            side, level = "left" if x < -0.17 else "right" if x > 0.17 else "middle", "top" if y > 0.17 else "bottom" if y < -0.17 else ""
            one = seen.setdefault((color_word(color), w, h), {"color": color_word(color), "w": w, "h": h, "at": f"{side}, {level}" if level else side, "n": 0})
            one["n"] += 1
    size = lambda one: max(one["w"], one["h"])
    by_size = sorted(seen.values(), key=lambda one: -size(one))
    # The small ones are what this is for: of each color the smallest stays in, whatever is left out.
    least = {one["color"]: one for one in by_size}
    kept = [one for k, one in enumerate(by_size) if k < 10 or least[one["color"]] is one]
    return kept[:16]


def example_remarks(cls, lang=None, moving=None) -> list[str]:
    """What the drawing of the example should be looked at for, in either view, each once."""
    p, out = kit.normalize(manifest_of(cls), manifest_of(cls)["example"]), {}
    for view in ("compact", "wide"):
        with speaking(lang, p), seen_in(cls, view):
            for text in kit.drawing_remarks(_parts(cls, p)):
                out.setdefault(re.sub(r"[\d.]+", "#", text)[-60:], f"in the {view} view: {text}")
    travel, said = moving or moves(cls, manifest_of(cls)["example"])
    words_of_place = place_words(cls, p, lang)
    with speaking(lang, p):
        sums = false_sums(texts_of(cls, p, lang), kit._type.language() == "en")
    return [*out.values(), *words_of_place, *sums, *same_beginnings(cls), *against_the_stream(travel), *([] if said or isinstance(manifest_of(cls).get("links"), list) else untold_contacts(cls))]


_SIDES = re.compile(r"\b(?:po (?:prawej|lewej)(?: stronie)?|z (?:prawej|lewej)(?: strony)?|(?:prawa|lewa) (?:strona|połowa)|(?:na|u) (?:górze|dole)|on the (?:right|left)|(?:right|left)[- ]hand|"
                    r"(?:left|right) (?:side|half|panel|picture)|at the (?:top|bottom)|(?:upper|lower) (?:half|panel|picture))\b", re.I)


def turned(cls, p) -> bool:
    """Whether things that stand side by side in the wide view stand one under the other in the narrow one: "on the right" is then untrue in one of them."""
    spots = []
    for view in ("wide", "compact"):
        with seen_in(cls, view):
            try:
                labels = [m for part in _parts(cls, p) for m in part.get_family() if isinstance(m, kit.Label) and m.asked and len(m.submobjects)]
            except Exception:       # the picture itself will say what is wrong
                return False
        asked = [m.asked for m in labels]
        spots.append({m.asked: m.get_center()[:2] for m in labels if asked.count(m.asked) == 1})
    both = [k for k in spots[0] if k in spots[1]]
    for a in both:
        for b in both:
            (x, y), (u, v) = spots[0][b] - spots[0][a], spots[1][b] - spots[1][a]
            if x > 2.5 and abs(y) < 0.6 * x and v < -1 and u < 0.5 * abs(v):
                return True
    return False


def place_words(cls, p, lang=None) -> list[str]:
    m = manifest_of(cls)
    said = [t for text in (m["says"], m.get("always") or {}) for t in text.values()] + [t for _, t in _asks(m, p)] + texts_of(cls, p, lang)
    found = next((hit.group() for text in said if (hit := _SIDES.search(text))), None)
    return [f'the words say "{found}", but in the narrow view the parts stand one under the other: name the thing itself (its name, its color), in the caption and in what is said too'] if found and turned(cls, p) else []


def against_the_stream(travel) -> list[str]:
    """Things that are drawn alike and travel in opposite directions: often one of them is a mirrored formula."""
    groups: dict = {}
    for one in travel:
        if found := re.match(r"(.*), \d+ of \d+$", one["part"]):
            groups.setdefault(found[1], []).append(one["to"][0] - one["from"][0])
    return [f"of {len(ways)} moving things that look the same ({kind}) {left} go to the left and {right} to the right over the whole film: if the words do not say so, "
            "a formula is mirrored for some of them (compute the path for a positive number and turn the picture over)"
            for kind, ways in groups.items() if (left := sum(w < -15 for w in ways)) and (right := sum(w > 15 for w in ways)) and len(ways) > 2]


_CONTACT = re.compile(r"\b(?:holds?|held|catch(?:es)?|caught|push(?:es)?|pulls?|grips?|locks?|rests? on|hangs?|fastened|attached|tied|hits?|strikes?|presses|supports?"
                      r"|trzyma\w*|łapi\w*|chwyta\w*|pcha\w*|ciągni\w*|zaczepi\w*|przymocowan\w*|przyczepi\w*|wisi|uderza\w*|opiera\w*|naciska\w*|podpiera\w*|blokuj\w*)\b", re.I)


def untold_contacts(cls) -> list[str]:
    """Words of a hold or a push in a box that does not say which of its parts touch: nobody has measured whether they do."""
    m, p = manifest_of(cls), kit.normalize(manifest_of(cls), manifest_of(cls)["example"])
    words = [t for text in (m["says"], m.get("always") or {}) for t in text.values()] + [t for _, t in _asks(m, p)]
    found = next((hit.group() for text in words if (hit := _CONTACT.search(text))), None)
    if not found:
        return []
    return [f'the words say "{found}", but nothing says which parts touch: give both a name_part(...) and declare it in "links", ["one", "moves", "other"] or ["one", "joined to", "other"], so that the gap is measured']


def beginning(cls, params, versus=None, view="compact") -> bytes:
    """The first picture of the film, as something that can be compared."""
    class Seen(Exception):
        pass

    class First(headless.BoardScene):
        shapes = b""

        def update_frame(self, dt=0, force_draw=False):
            self.update_mobjects(dt)
            for m in (m for one in self.mobjects for m in one.get_family() if len(m.data)):
                fields = m.data.dtype.names
                self.shapes += b"".join(np.round(m.data[f], 3).tobytes() for f in ("point", "fill_rgba", "stroke_rgba", "rgba") if f in fields)
            raise Seen

        def emit_frame(self):
            pass

        def wait(self, *_, **__):
            self.update_frame(0)

    with seen_in(cls, view):
        scene = First(160, 90, 12, kit.BG, None, SHAPES[view])
        try:
            _box(cls, versus).animate(fence.Stage(scene), kit.normalize(manifest_of(cls), params))
        except Seen:
            pass
        finally:
            scene.camera.release()
    return scene.shapes


def same_beginnings(cls) -> list[str]:
    """Choices and switches that the first picture of the film does not show although the last one does: beside its other side
    such a film begins as the very thing it is compared with."""
    m, out = manifest_of(cls), []
    for name in m.get("main") or []:
        spec = m["params"][name]
        if spec["type"] not in ("choice", "bool"):
            continue
        sides = [{**m["example"], name: v} for v in (spec["options"][:6] if spec["type"] == "choice" else (False, True))]
        facts = [cls().facts(kit.normalize(m, side)) for side in sides]
        if any(f != facts[0] for f in facts) and len({beginning(cls, side) for side in sides}) == 1:
            out.append(f"the film begins the same whatever {name} is, so in a comparison one half looks like the other at first: show {name} from the first picture on and move only what both have")
    return out


def cuts(cls, p) -> list[str]:
    """Which texts of these parameters are cut in the picture, in which view, and how much of them would fit. All of them at once:
    whoever mends one and hears of the next one only then has to be asked twice."""
    found: dict = {}
    for view in ("compact", "wide"):
        with seen_in(cls, view):
            try:
                labels = [m for part in _parts(cls, p) for m in part.get_family() if isinstance(m, kit.Label) and m.cut and len(m.submobjects)]
            except Exception:       # the picture itself will say what is wrong
                continue
        for mob in labels:
            asked = [(len(text), name, text) for name, text in _asks(manifest_of(cls), p) if len(text) > 2 and text in mob.asked]
            if not asked:
                continue
            _, name, text = max(asked)
            kept = mob.text.split("…")[0].replace("- ", "")
            fits = max(len(kept) - mob.asked.find(text), 3)
            one = found.setdefault((name, mob.asked), [set(), text, fits, mob.text])       # two parts of one path are two texts
            one[0].add(view)
            if fits < one[2]:
                one[2:] = fits, mob.text
    return [f'cut in the picture ({"both views" if len(views) == 2 else min(views) + " view"}): {name} "{text}" shows "{shows}"; at most {fits} characters there'
            for (name, _), (views, text, fits, shows) in found.items()][:32]


def curves(cls, p) -> list[dict]:
    """What each curve of the final picture does, at most four, read off the numbers that are drawn."""
    kit.Plot.noted = []
    try:
        labels = [m for part in _parts(cls, p) for m in part.get_family() if isinstance(m, kit.Label) and len(m.submobjects)]
        noted = kit.Plot.noted
    except Exception:
        return []
    finally:
        kit.Plot.noted = None
    out, seen = [], set()

    def short(v):
        return float(f"{v:.4g}")

    for plot, xs, ys, color in noted:
        ys = np.broadcast_to(ys, xs.shape) if ys.shape != xs.shape and ys.size == 1 else ys
        good = np.isfinite(xs) & np.isfinite(ys) if ys.shape == xs.shape and xs.ndim == 1 else np.zeros(0, bool)
        if good.sum() < 5:
            continue
        x, y = xs[good], ys[good]
        key = (short(x[0]), short(x[-1]), short(y[0]), short(y[-1]), short(y[len(y) // 2]))
        if key in seen:
            continue
        seen.add(key)
        # The curve goes by the words in its own color, else by the name of the axis.
        name = next((m.asked for m in labels if color in (m.tint, getattr(m, "stands_for", None)) and len(re.findall(r"[^\W\d_]", m.asked)) > 1), "") or plot.names[1] or "curve"
        top, low, middle = int(np.argmax(y)), int(np.argmin(y)), int(np.argmin(np.abs(x - (x[0] + x[-1]) / 2)))
        out.append({"name": re.sub(r":\s*[-−\d].*$", "", name)[:40], **({"x": plot.names[0]} if plot.names[0] else {}),
                    "first": short(y[0]), "middle": short(y[middle]), "last": short(y[-1]),
                    "highest": short(y[top]), "highest_at": short(x[top]), "lowest": short(y[low]), "lowest_at": short(x[low])})
    return out[:4]


def _warning(name, spec, value):
    if "is" in spec:
        wrong = value is not spec["is"]
    else:
        wrong = type(value) in (int, float) and (value < spec.get("min", value) or value > spec.get("max", value))
    if not wrong:
        return None
    said = "never" if value is None else str(value).lower() if isinstance(value, bool) else f"{value:g}" if isinstance(value, float) else value
    return f"{name} is {said}: {spec.get('why', '')}"


def fact_table(cls, generated=False, on_kill=None) -> list[dict]:
    """The example, then each number alone at its lowest and at its highest, a main one also in the middle. Then, for facts that are
    words or true and false, one row for every value that some place of a main slider gives and no row had yet. Raises where
    the box cannot be trusted."""
    m = manifest_of(cls)
    example, main = m["example"], m.get("main") or []

    def places(s, shares):
        return [round(v) if s["type"] == "int" else round(v, 6) for v in (s["min"] + (s["max"] - s["min"]) * share for share in shares)]

    numbers = {n: s for n, s in m["params"].items() if s["type"] in ("number", "int")}
    first = [{**example, n: v} for n in [*[n for n in main if n in numbers], *[n for n in numbers if n not in main]]
             for v in places(numbers[n], (0, 0.5, 1) if n in main else (0, 1))]
    cases = [example] + first[:MAX_TABLE - 4]
    rows = fact_rows(cls, cases, generated, on_kill, strict=True)
    if len(rows) > 1 and all(row["facts"] == rows[0]["facts"] for row in rows):
        raise ValueError("facts are the same whatever the numbers are: compute them from p, with the functions that draw the picture")
    said = {(k, v) for row in rows for k, v in row["facts"].items() if isinstance(v, (bool, str))}
    more = [{**example, n: v} for n in main if n in numbers for v in places(numbers[n], np.linspace(0.05, 0.95, 13))]
    for row in fact_rows(cls, more, generated, on_kill, strict=True):
        new = {(k, v) for k, v in row["facts"].items() if isinstance(v, (bool, str))} - said
        if new and len(rows) < MAX_TABLE:
            rows.append(row)
            said |= new
    if rows[0]["warnings"]:
        raise ValueError("the example itself misleads: " + "; ".join(rows[0]["warnings"]))
    return rows


def extremes(manifest) -> list[dict]:
    """The example, and every number at its lowest, then at its highest: where layouts break."""
    numbers = {n: s for n, s in manifest["params"].items() if s["type"] in ("number", "int")}
    out = [dict(manifest["example"])]
    if numbers:
        out += [{n: s["min"] for n, s in numbers.items()}, {n: s["max"] for n, s in numbers.items()}]
    return out


def clock(function, *args, **kwargs):
    start = time.perf_counter()
    result = function(*args, **kwargs)
    return result, round((time.perf_counter() - start) * 1000)
