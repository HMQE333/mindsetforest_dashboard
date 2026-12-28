"""What a new box declares about its own parts, held against its film: `links` in the manifest. A sentence of the box ("the glove presses the film") names
two parts; here the program looks whether the drawing does what the sentence says, in every picture."""

from __future__ import annotations

import numpy as np

import box as kit
from hues import color_word

LOOKS = 0.08            # seconds between two looks
STIRS = 0.08            # units: a change of shape or place that somebody sees
ON = 0.06               # units beside a line at which a dot still runs on it
SMALL = 0.8             # units: what is no larger travels as a point
LEAP = 1.3              # units from one look to the next: farther is a new start, not a way
EVEN = 0.05             # share by which two equal numbers may differ
ALIKE = 0.12            # and two equal sizes, before somebody sees it


class _Part:
    """Everything that is drawn under one name in one picture."""

    def __init__(self, mobs):
        self.mobs, self.lines, self.filled, self.colors = mobs, [], [], set()
        for mob in mobs:
            lines, filled = kit._outlines(mob)
            self.lines += lines
            self.filled += filled
        for m in (m for mob in mobs for m in mob.get_family() if isinstance(m, kit.VMobject) and len(m.data)):
            kind = "fill_rgba" if m.data["fill_rgba"][:, 3].max() > 0.3 else "stroke_rgba"
            if m.data[kind][:, 3].max() > 0.3:
                self.colors.add(color_word(m.data[kind][0, :3]))
        self.points = np.concatenate([p for p, _ in self.lines]) if self.lines else np.zeros((0, 2))

    def __bool__(self):
        return bool(self.lines)

    def size(self, k) -> float:
        return float(np.ptp(self.points[:, k]))

    def pieces(self) -> np.ndarray:
        """The middles of the small things it consists of; of a large one the middle of all."""
        small = [(p.min(0) + p.max(0)) / 2 for p, _ in self.lines if np.ptp(p, 0).max() < SMALL]
        return np.array(small if small else [(self.points.min(0) + self.points.max(0)) / 2])[:300]

    def gap(self, other) -> float:
        return min(kit.gap_between(a, b) for a in self.mobs for b in other.mobs)

    def ink(self, points, room=0.0) -> np.ndarray:
        """Which of these points lie on what is drawn of it."""
        out = np.zeros(len(points), bool)
        for path, half in self.lines:
            out |= _away(points, path) <= half + room
        for area in self.filled:
            out |= [kit._inside(p, area) for p in points]
        return out

    def hull(self) -> np.ndarray:
        return _hull(self.points)


def _away(points, path) -> np.ndarray:
    """How far each point is from a polyline."""
    a, d = path[:-1], np.diff(path, axis=0)
    to = points[:, None] - a[None]
    s = np.clip((to * d).sum(2) / np.maximum((d ** 2).sum(1), 1e-12), 0, 1)
    return np.sqrt(((to - s[..., None] * d) ** 2).sum(2)).min(1)


def _hull(points) -> np.ndarray:
    """The outline of a rubber band round these points."""
    points = np.unique(np.round(points, 4), axis=0)
    if len(points) < 3:
        return points
    turn = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])      # noqa: E731
    sides = []
    for row in (points, points[::-1]):
        side: list = []
        for p in row:
            while len(side) > 1 and turn(side[-2], side[-1], p) <= 0:
                side.pop()
            side.append(p)
        sides += side[:-1]
    return np.array(sides)


def _crosses(p, q, path, deep=False) -> bool:
    """Whether the way from p to q cuts a polyline; `deep`: farther from its ends than half that way, for between two looks a way that turns in an opening is
    seen as a straight one that cuts the corner."""
    a, b = path[:-1], path[1:]
    turn = lambda o, u, v: (u[..., 0] - o[..., 0]) * (v[..., 1] - o[..., 1]) - (u[..., 1] - o[..., 1]) * (v[..., 0] - o[..., 0])      # noqa: E731
    side, other = turn(a, b, p), turn(a, b, q)
    cut = (side * other < 0) & (turn(p, q, a) * turn(p, q, b) < 0)
    if not deep or not cut.any():
        return bool(cut.any())
    at = p + (q - p) * (side[cut] / (side[cut] - other[cut]))[:, None]
    return bool((np.minimum(*(np.hypot(*(at - end).T) for end in (path[0], path[-1]))) > np.hypot(*(q - p)) / 2).any())


def _ways(before, after) -> list:
    """(from, to) of each piece between two looks: by their order as long as none leaps, else those that are each other's nearest."""
    if len(before) == len(after) and np.hypot(*(after - before).T).max() < LEAP:
        pairs = list(zip(before, after))
    else:
        far = np.sqrt(((before[:, None] - after[None]) ** 2).sum(2))
        pairs = [(before[i], after[j]) for i, j in enumerate(far.argmin(1)) if far[:, j].argmin() == i]
    return [(p, q) for p, q in pairs if 1e-3 < np.hypot(*(q - p)) < LEAP]


def _drawn(mobjects) -> tuple[dict, list]:
    """({name: what is drawn of it}, [(one, other, the number of each)] of those said to be locked)."""
    found, locked = {}, []
    for m in (m for one in mobjects for m in one.get_family()):
        if hasattr(m, "part"):
            found.setdefault(m.part, []).append(m)
        if hasattr(m, "is_locked"):
            locked.append(m.is_locked)
    return {name: part for name, mobs in found.items() if (part := _Part(mobs))}, locked


class _Film:
    """One run of the film: what it looks like at every look, only of the parts that are spoken of."""

    def __init__(self, names):
        self.names, self.looks = names, []

    def look(self, at, mobjects):
        if not self.looks or at - self.looks[-1][0] >= LOOKS - 1e-6:
            parts, locked = _drawn(mobjects)
            self.looks.append((at, {n: p for n, p in parts.items() if n in self.names}, locked))


def _moves(film, one, other) -> str:
    start = next((parts[other] for _, parts, _ in film.looks if other in parts), None)
    if start is None:
        return ""
    first = kit._dense(start.points, 0.05)
    for at, parts, _ in film.looks:
        if other not in parts:
            continue
        gap = parts[one].gap(parts[other]) if one in parts else None
        if gap is not None and gap <= kit.TOUCHES:
            return ""
        now = kit._dense(parts[other].points, 0.05)
        far = np.sqrt(((now[:, None] - first[None]) ** 2).sum(2))
        stirred = max(float(far.min(1).max()), float(far.min(0).max()))
        if stirred > STIRS or parts[other].colors != start.colors:
            what = f"has changed by {stirred:.2f} units" if stirred > STIRS else "has another color"
            where = f'"{one}" is still {gap:.2f} units away from it' if gap is not None else f'"{one}" is not even in the picture'
            return (f'at {at:.1f} s "{other}" {what}, while {where}: nothing may happen to it before it is touched. Split the time, `reach, act = phases(t, 2, 1)`: '
                    f'"{one}" comes with reach and stops where they meet, "{other}" changes with act alone')
    return ""


def _along(film, one, ways) -> str:
    seen = set()
    for at, parts, _ in film.looks:
        if one not in parts:
            continue
        spots, there = parts[one].pieces(), [n for n in ways if n in parts]
        on = {}
        for n in there:
            on[n] = parts[n].ink(spots, ON)
            if not parts[n].filled and len(parts[n].lines) > 1:           # a pipe is drawn as its two walls
                hull = parts[n].hull()
                on[n] = on[n] | (np.array([kit._inside(p, hull) for p in spots]) if len(hull) > 2 else False)
        seen |= {n for n in there if on[n].any()}
        astray = ~np.any([on[n] for n in there], 0) if there else np.ones(len(spots), bool)
        if astray.any():
            x, y = _place(spots[int(np.argmax(astray))])
            return f'at {at:.1f} s "{one}" runs beside {_list(ways)} (at {x}/{y} % from the left / from below): take its way from the very points with which these are drawn'
        for a, b in zip(ways, ways[1:]):
            if b in there and on[b].any() and a in there and (gap := parts[a].gap(parts[b])) > kit.TOUCHES:
                return f'at {at:.1f} s "{one}" has come to "{b}", but there is a gap of {gap:.2f} units between "{a}" and "{b}": each link of the chain begins where the one before it ends'
    if missed := [n for n in ways if n not in seen]:
        return f'"{one}" never runs through {_list(missed)}: what the words name as the link between two things has to carry it, not lie beside its way'
    return ""


def _through(film, one, wall, must) -> str:
    passed, last = False, None
    for at, parts, _ in film.looks:
        now = parts[one].pieces() if one in parts else None
        if now is not None and wall in parts:
            hit, hull = parts[wall].ink(now), parts[wall].hull()
            low, high = hull.min(0) - 0.1, hull.max(0) + 0.1
            near = [(p, q) for p, q in _ways(last, now) if (np.maximum(p, q) > low).all() and (np.minimum(p, q) < high).all()] if last is not None else []
            for p, q in near:
                if any(_crosses(p, q, path, True) for path, _ in parts[wall].lines):
                    hit, now_ = np.array([True]), np.array([q])
                    break
                passed |= len(hull) > 1 and (_crosses(p, q, np.concatenate([hull, hull[:1]])) or bool(kit._inside(q, hull)))
            else:
                now_ = now
            if hit.any():
                x, y = _place(now_[int(np.argmax(hit))])
                return f'at {at:.1f} s "{one}" is in the solid part of "{wall}" (at {x}/{y} % from the left / from below): lead its way through the middle of the opening, first to it, then on from it'
        last = now
    return "" if passed or not must else f'"{one}" is said to pass "{wall}", and in the whole film it never gets through: draw its way before the opening, in it and behind it'


def _joined(film, one, other) -> str:
    for at, parts, _ in film.looks:
        if one in parts and other in parts and (gap := parts[one].gap(parts[other])) > kit.TOUCHES:
            return f'at {at:.1f} s there is a gap of {gap:.2f} units between "{one}" and "{other}", which are said to be joined: compute the place of the one from the place of the other'
    return ""


def _locked(film) -> list[str]:
    for at, _, locked in film.looks:
        for one, other, a, b in locked:
            if abs(a - b) > EVEN * max(abs(a), abs(b), 1e-9):
                return [f'at {at:.1f} s "{one}" and "{other}" are locked together, and their numbers are {a:.3g} and {b:.3g}: '
                        "as long as they are locked both have one number. Let them become equal first, and lock then"]
    return []


def _place(at) -> tuple:
    return tuple(round(100 * (0.5 + float(at[k]) / 2 / size)) for k, size in enumerate((kit.FRAME_X, kit.FRAME_Y)))


def _list(names) -> str:
    return " and ".join(f'"{n}"' for n in names)


def in_film(links, run, example=True) -> tuple[list[str], set]:
    """`run(look)` plays the film and gives every picture to `look(second, mobjects)`. `example`: here all that is declared has to happen. (What is
    wrong, the pairs that were locked in some picture)."""
    film = _Film({n for link in links for n in (link[0], *link[2:])})
    run(film.look)
    there, out = {n for _, parts, _ in film.looks for n in parts}, []
    for one, verb, *others in links:
        if verb == "locked to":
            continue
        if lost := [n for n in (one, *others) if n not in there]:
            if example:
                out.append(f'links speak of {_list(lost)}, and no picture has a part of that name: name_part("{lost[0]}", ...)')
        elif verb == "moves":
            out.append(_moves(film, one, others[0]))
        elif verb == "along" and example:
            out.append(_along(film, one, others))
        elif verb == "through":
            out.append(_through(film, one, others[0], example))
        elif verb == "joined to":
            out.append(_joined(film, one, others[0]))
    return [text for text in out if text] + _locked(film), {frozenset(pair[:2]) for *_, locked in film.looks for pair in locked}


def never_locked(links, held) -> list[str]:
    """Pairs that the manifest calls locked and that no picture of any film does."""
    return [f'"{one}" is said to be locked to "{other}", and no picture says when: put locked("{one}", "{other}", its number, the number of the other) into every picture in which they are'
            for one, verb, other, *_ in links if verb == "locked to" and frozenset((one, other)) not in held]


def sizes(links, mobjects, view) -> list[str]:
    """What is said to be as wide or as tall as another, in one finished picture."""
    parts, _ = _drawn(mobjects)
    out = []
    for one, verb, *others in links:
        k = {"as wide as": 0, "as tall as": 1}.get(verb)
        if k is None or one not in parts or others[0] not in parts:
            continue
        a, b = parts[one].size(k), parts[others[0]].size(k)
        if abs(a - b) > ALIKE * max(a, b):
            out.append(f'in the {view} view "{one}" is {a:.2f} units {verb[3:-3]} and "{others[0]}" {b:.2f}, and they are said to be equal: work out ONE size that fits both places and draw both with it')
    return out


# --- What is seen without being declared ---------------------------------------------------------

def _shapes(mobjects) -> dict:
    """{(color, filled, which of them): the shape} of all that is drawn and is no word."""
    out, count = {}, {}

    def walk(mob):
        if isinstance(mob, kit.Label) or getattr(mob, "text", None) and mob.submobjects:
            return
        if isinstance(mob, kit.VMobject) and len(mob.data):
            shape = _Part([mob if not mob.submobjects else mob.copy().set_submobjects([])])
            if shape and shape.colors:
                key = (min(shape.colors), bool(shape.filled))
                count[key] = count.get(key, 0) + 1
                out[(*key, count[key])] = shape
        for sub in mob.submobjects:
            walk(sub)

    for one in mobjects:
        walk(one)
    return out


def early_effects(run) -> list[str]:
    """Something that is fastened at its ends and bends under a thing which has not come to it yet, and which lies on it later."""
    looks: list = []

    def look(at, mobjects):
        if not looks or at - looks[-1][0] >= 0.12 - 1e-6:
            looks.append((at, _shapes(mobjects)))

    run(look)
    first = looks[0][1]
    # Known by color and order, so only while there are as many of them, each of as many points.
    kinds = [sorted(key[:2] for key in shapes) for _, shapes in looks]
    if any(kind != kinds[0] for kind in kinds) or len(first) > 60:
        steady = {key for key in first if all(sum(k == key[:2] for k in kind) == sum(k == key[:2] for k in kinds[0]) for kind in kinds)}
    else:
        steady = set(first)
    way = {key: [np.hypot(*(shapes[key].points - first[key].points).T) for _, shapes in looks] for key in steady if all(len(shapes[key].points) == len(first[key].points) for _, shapes in looks)}
    bent = [key for key, rows in way.items() if max(r.max() for r in rows) > STIRS and all(r.min() < 0.02 for r in rows) and first[key].size(0) + first[key].size(1) > 1]
    comes = [key for key, rows in way.items() if max(r.min() for r in rows) > 0.25 and all(np.ptp(r) < 0.03 for r in rows)]
    for one in bent:
        for other in comes:
            gaps = [shapes[other].gap(shapes[one]) for _, shapes in looks]
            if gaps[0] < 0.2 or min(gaps) > 0.08:
                continue
            met = next(i for i, g in enumerate(gaps) if g <= 0.08)
            for k, gap in enumerate(gaps[:met]):
                if gap > 0.12 and way[one][k].max() > STIRS:
                    # Where it bends most is where the other will lie: else the two have nothing to do with each other.
                    if np.hypot(*(looks[met][1][other].points - looks[k][1][one].points[int(way[one][k].argmax())]).T).min() > 0.5:
                        break
                    return [f"at {looks[k][0]:.1f} s {'an' if one[0] == 'orange' else 'a'} {one[0]} {'shape' if one[1] else 'line'} gives way by {way[one][k].max():.2f} units, and the {other[0]} thing that comes to it is still {gap:.2f} units away: unless it acts "
                            "from afar (a magnet, a gust), it has to touch first: `reach, act = phases(t, 2, 1)`, the way with reach and the bending with act"]
    return []


def odd_colors(mobjects, own) -> list[str]:
    """Of things that are drawn alike some have the color that belongs to them (`own`) and some one of the palette that no word in the picture has."""
    own = {str(c).lower() for c in own}
    palette = {kit.shown(c).lower() for c in kit.SERIES} - own
    family = [m for one in mobjects for m in one.get_family()]
    spoken = {str(kit.shown(t)).lower() for m in family if isinstance(m, kit.Label) for t in (m.tint, getattr(m, "stands_for", m.tint))}
    seen = []
    for m in family:
        if isinstance(m, kit.Label) or not isinstance(m, kit.VMobject) or not len(m.data):
            continue
        filled = m.data["fill_rgba"][:, 3].max() > 0.05
        if filled or m.data["stroke_rgba"][:, 3].max() > 0.05:
            seen.append((kit.rgb_to_hex(m.data["fill_rgba" if filled else "stroke_rgba"][0, :3]).lower(), filled, float(m.data["stroke_width"].max()), np.ptp(m.data["point"][:, :2], 0)))
    for color, filled, width, size in seen:
        for other, filled2, width2, size2 in seen if color in own else ():
            if other in palette and other not in spoken and filled == filled2 and abs(width - width2) < 1.1 and np.abs(size - size2).max() < 0.15 * max(size.max(), 0.3) + 0.05:
                name = color_word(kit.hex_to_rgb(other))
                return [f"of things that are drawn alike some have their own color ({color_word(kit.hex_to_rgb(color))}) and some are {name}, and no word says what {name} means: a thing keeps its real color through the whole film; "
                        "tell neighbours apart by a gap, an edge or a darker shade of the same color"]
    return []
