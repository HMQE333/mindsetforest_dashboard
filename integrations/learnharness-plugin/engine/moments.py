"""What about ten moments of a new box's film say against each other: numbers that run on different clocks, numbers that the state shown does not
have, solid things that go through one another or through the wall of what holds them. Sentences for whoever wrote the box."""

from __future__ import annotations

import math
import re

import numpy as np

import box as kit

LOOKS = 0.12            # seconds between two looks at the numbers
SHAPES = 0.12           # and between two looks at the shapes
DEEP = 0.14             # units: a thing that reaches so far into another one is seen to do so
_NUMBER = re.compile(r"(?<![\w.,])[-−]?\d{1,3}(?:[\u2009\u202f\u00a0 ]\d{3})+(?!\d)(?:[.,]\d+)?|[-−]?\d+(?:[.,]\d+)?")


def _numbers(text) -> list:
    out = []
    for found in _NUMBER.findall(text):
        digits = re.sub(r"[\u2009\u202f\u00a0 ]", "", found).replace("−", "-").replace(",", ".")
        out.append((float(digits), 0.5 * 10.0 ** -len(digits.partition(".")[2])))
    return out


def seen(label) -> bool:
    """Whether words are there, and not just fading in."""
    return any(len(m.data) and m.data["fill_rgba"][:, 3].max() > 0.5 for m in label.get_family() if isinstance(m, kit.VMobject))


def _labels(mobjects) -> dict:
    """{(words without their numbers, which of them): their numbers} of every text that can be seen."""
    out, count = {}, {}
    for m in (m for one in mobjects for m in one.get_family()):
        if isinstance(m, kit.Label) and m.text and seen(m):
            key = re.sub(r"\s+", " ", _NUMBER.sub("#", m.text))
            count[key] = count.get(key, 0) + 1
            if "#" in key:
                out[key, count[key]] = _numbers(m.text)
    return out


def _contours(mob) -> list:
    """The filled outlines of one drawn thing, each a polyline."""
    if not isinstance(mob, kit.VMobject) or not len(mob.data) or mob.data["fill_rgba"][:, 3].max() < 0.35:
        return []
    out = []
    for path in mob.get_subpaths():
        a, b, c = path[0:-1:2, :2], path[1::2, :2], path[2::2, :2]
        n = min(len(a), len(b), len(c))
        if n:
            out.append(np.concatenate([np.stack([a[:n], (a[:n] + 2 * b[:n] + c[:n]) / 4], 1).reshape(-1, 2), c[n - 1:n]]))
    return out


def _solids(mobjects) -> dict:
    """{(name or color, which of them): its outline} of the solid things: neither words nor dots nor what is as large as the picture. A part with a name counts as
    one thing, its largest outline."""
    out, count = {}, {}

    def add(name, points):
        size = np.ptp(points, 0)
        if size.min() < 0.2 or size.max() > 1.2 * kit.FRAME_Y:
            return
        count[name] = count.get(name, 0) + 1
        out[name, count[name]] = points

    def walk(mob):
        if isinstance(mob, kit.Label) or getattr(mob, "text", None) and mob.submobjects:
            return
        if hasattr(mob, "part"):
            found = [c for m in mob.get_family() for c in _contours(m)]
            if found:
                add(mob.part, max(found, key=lambda p: float(np.prod(np.ptp(p, 0)))))
            return
        for points in _contours(mob):
            add(("shape", kit.color_word(mob.data["fill_rgba"][0, :3])), points)
        for sub in mob.submobjects:
            walk(sub)

    for one in mobjects:
        walk(one)
    return out


def _within(points, area) -> np.ndarray:
    """Which of these points lie in a closed outline."""
    a, b = area, np.roll(area, -1, 0)
    x, y = points[:, 0, None], points[:, 1, None]
    cross = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        at = a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1])
    return (cross & (x < at)).sum(1) % 2 == 1


def _deep(one, other) -> float:
    """How far one outline reaches into the other, at most; 0 where they do not overlap."""
    low, high = np.maximum(one.min(0), other.min(0)), np.minimum(one.max(0), other.max(0))
    if (high - low <= DEEP).any():
        return 0.0
    least = 0.0
    for a, b in ((one, other), (other, one)):
        a = kit._dense(a, 0.08)
        inside = a[_within(a, b)]
        if len(inside):
            rim = kit._dense(b, 0.08)
            least = max(least, float(np.sqrt(((inside[:, None] - rim[None]) ** 2).sum(2)).min(1).max()))
    return least


def _called(key) -> str:
    (name, k) = key
    return f'"{name}"' if isinstance(name, str) else f"{'an' if name[1] == 'orange' else 'a'} {name[1]} thing"


def looked_at(cls, params, play, final) -> list[str]:
    """`play(look)` runs the film and calls `look(second, mobjects)` at every picture; `final()` gives the last picture."""
    words, shapes, said = [], [], []

    def look(at, mobjects):
        if not words or at - words[-1][0] >= LOOKS - 1e-6:
            words.append((at, _labels(mobjects)))
            state = [m.is_state for one in mobjects for m in one.get_family() if hasattr(m, "is_state")]
            said.append((at, state[-1] if state else None))
        if not shapes or at - shapes[-1][0] >= SHAPES - 1e-6:
            family = [m for one in mobjects for m in one.get_family()]
            shapes.append((at, _solids(mobjects), {m.must_be_apart for m in family if hasattr(m, "must_be_apart")}, {m.must_be_inside for m in family if hasattr(m, "must_be_inside")}))

    play(look)
    # The last picture stands for itself: the film may have been looked at a moment before its end.
    end, last = words[-1][0] + LOOKS if words else 0.0, final()
    look(end, last)
    return [*_clocks(words), *_states(cls, params, words, said), *_through(shapes)][:5]


def _tracks(words) -> dict:
    """{(text, which number of it): [(second, value, half of its last digit)]} of every number that changes on the way."""
    out = {}
    for at, labels in words:
        for key, numbers in labels.items():
            for k, (value, half) in enumerate(numbers):
                out.setdefault((*key, k), []).append((at, value, half))
    return {key: run for key, run in out.items() if len({v for _, v, _ in run}) > 1}


def _clocks(words) -> list[str]:
    """Two numbers that count the same steps, each at another moment: "13:00" beside "0 x 15"."""
    steps = {}
    for key, run in _tracks(words).items():
        jumps = [(b[0], a[1], b[1]) for a, b in zip(run, run[1:]) if b[1] != a[1]]
        ways = {np.sign(b - a) for _, a, b in jumps}
        if 2 <= len(jumps) <= 12 and len(ways) == 1 and len(run) > 3 * len(jumps):
            steps[key] = jumps, run
    keys, out = [key for k, key in enumerate(steps) if key[:2] not in [other[:2] for other in list(steps)[:k]]], []
    for i, one in enumerate(keys):
        for two in keys[:i]:
            (jumps, run), (jumps2, run2) = steps[one], steps[two]
            apart = [b[0] - a[0] for a, b in zip(jumps, jumps2)]
            pace = float(np.median(np.diff([at for at, *_ in jumps])))         # farther apart than a step is one after the other
            if one[:2] == two[:2] or abs(len(jumps) - len(jumps2)) > 1 or len(apart) < 2 or min(map(abs, apart)) < 0.2 or max(map(abs, apart)) > pace:
                continue
            at = min(jumps[0][0], jumps2[0][0]) + min(abs(apart[0]), 0.6) / 2
            now = [min(r, key=lambda v: abs(v[0] - at))[1] for r in (run, run2)]
            out.append(f'the numbers of "{two[0][:30]}" and "{one[0][:30]}" count the same steps, but change at different moments, about {float(np.median(np.abs(apart))):.1f} s apart: '
                       f"at {at:.1f} s they stand there as {now[1]:g} and {now[0]:g}. Work out ONE value for the moment, round it once, and take every number and the drawing from it")
            break
        if len(out) == 2:
            break
    return out


def _states(cls, params, words, said) -> list[str]:
    """Numbers that are not those of the state that the picture says it shows."""
    if not any(state for _, state in said):
        return []
    end = kit.Params({**params, **next(s for _, s in reversed(said) if s)})
    last, out = cls().facts(end), {}
    final = words[-1][1]
    linked = {}
    for key, numbers in final.items():
        for k, (value, half) in enumerate(numbers):
            names = [n for n, f in last.items() if type(f) in (int, float) and abs(abs(f) - abs(value)) <= 1.01 * half]
            if len(names) == 1:
                linked[(*key, k)] = names[0]
    many = [j for j, (_, s) in enumerate(said) if s]
    for j in many[::max(len(many) // 10, 1)]:
        at, state = said[j]
        try:
            now = cls().facts(kit.Params({**params, **state}))
        except (ValueError, ArithmeticError, IndexError, KeyError, TypeError):
            continue
        for key, name in linked.items():
            numbers = words[j][1].get(key[:2])
            if numbers is None or len(numbers) <= key[2] or type(now[name]) not in (int, float):
                continue
            value, half = numbers[key[2]]
            if abs(abs(value) - abs(now[name])) > 1.05 * half + 0.03 * abs(last[name]):
                shown_ = ", ".join(f"{n} = {v:g}" if isinstance(v, (int, float)) else f"{n} = {v}" for n, v in state.items())
                out.setdefault(name, f'at {at:.1f} s the picture says that it shows {shown_}, where the fact {name} is {now[name]:g}, and "{key[0][:40]}" has {value:g} there: write what the same method gives for that moment')
    return list(out.values())[:2]


def _through(shapes) -> list[str]:
    out, seen, many = {}, {}, {}
    for _, solids, *_ in shapes:        # things without a name are told apart by their order, so only while there are as many of them as mostly
        for name in {name for name, _ in solids}:
            many.setdefault(name, []).append(sum(n == name for n, _ in solids))
    many = {name: max(set(counts), key=counts.count) for name, counts in many.items()}
    shapes = [(at, {key: p for key, p in solids.items() if isinstance(key[0], str) or sum(n == key[0] for n, _ in solids) == many[key[0]]}, *rest) for at, solids, *rest in shapes]
    for at, solids, *_ in shapes:
        for key, points in solids.items():
            seen.setdefault(key, []).append((at, points))
    moved = {key: max(float(np.hypot(*((b.min(0) + b.max(0)) / 2 - (a.min(0) + a.max(0)) / 2))) for _, b in run for _, a in run[:1]) for key, run in seen.items()}
    size = {key: float(np.median([np.prod(np.ptp(p, 0)) for _, p in run])) for key, run in seen.items()}

    def told(kind, at, text):
        out.setdefault(kind, []).append((at, text))

    for at, solids, apart, inside in shapes:
        by_name = {}
        for (name, _), points in solids.items():
            by_name.setdefault(name, []).append(points)
        for a, b in apart:
            for one in by_name.get(a, []):
                for other in by_name.get(b, []):
                    if one is not other and (deep := _deep(one, other)) > 0.06:
                        told(("apart", a, b), at, f'"{a}" and "{b}" are said to stay apart, and at {at:.1f} s one reaches {deep:.2f} units into the other')
        for a, b in inside:
            for one in by_name.get(a, []):
                rooms = by_name.get(b, [])
                points = kit._dense(one, 0.08)
                if rooms and not any(_within(points, room).mean() > 0.97 for room in rooms):
                    told(("inside", a, b), at, f'"{a}" is said to stay in "{b}", and at {at:.1f} s a part of it is outside')
    for i, one in enumerate(list(seen)):
        for two in list(seen)[:i]:
            if max(size[one], size[two]) > 4 * min(size[one], size[two]) or max(moved[one], moved[two]) < 0.3 or len(seen) > 24:
                continue
            both = [(at, _deep(s[one], s[two])) for at, s, *_ in shapes if one in s and two in s]
            # Side by side at first or in the end, and one through the other on the way.
            if len(both) > 2 and min(both[0][1], both[-1][1]) == 0 and (worst := max(both, key=lambda b: b[1]))[1] > DEEP:
                told(("pass", str(one[0]), str(two[0])), worst[0], f"{_called(two)} and {_called(one)} go through each other: at {worst[0]:.1f} s one reaches {worst[1]:.2f} units into the other. "
                     "Give each a way of its own, or let one wait; if one truly goes into the other, draw that")
    for key, run in seen.items():
        for room, walls in seen.items():
            if size[room] < 4 * size[key] or moved[room] > 0.05 or moved[key] < 0.05 or len(seen) > 40:
                continue
            wall = walls[0][1]
            share = [(at, float(_within(kit._dense(p, 0.08), wall).mean()), p) for at, p in run]
            if share[0][1] < 0.97:
                continue
            out_ = [(at, s) for at, s, p in share if 0.02 < s < 0.97 and _deep(p, wall) > DEEP / 2]
            if len(out_) > 1 and (out_[-1][0] == share[-1][0] or share[-1][1] > 0.97):         # it does not go out: it sticks in the wall, or comes back through it
                told(("wall", str(key[0]), str(room[0])), out_[0][0], f"{_called(key)} lies inside {_called(room)} at the start, and from {out_[0][0]:.1f} s on a part of it sticks out through the edge: "
                     'keep its whole outline inside (its middle plus its size), and say keep_inside("it", "what holds it")')
    return [text for _, text in sorted((rows[0] for rows in out.values()), key=lambda r: r[0])][:3]
