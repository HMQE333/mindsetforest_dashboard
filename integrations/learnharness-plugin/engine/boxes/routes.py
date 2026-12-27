"""Boxes about what passes between places and people: a way through a network, a talk of several sides."""

import math
import re
from functools import lru_cache

import numpy as np

from box import *
from boxes.common import ease, frame_of, plate


def _key(name):
    return clean(name).lower()


@lru_cache(maxsize=64)
def _settle(column, links, shape):
    """Heights (-0.5..0.5) for places whose columns are fixed, such that few links cross each other or run through a third place.
    A search by small random moves, always the same one. A slider that breaks a link does not move the map: it is remembered."""
    n, rng = len(column), np.random.default_rng(3)
    x = np.array(column, dtype=float)
    x = x / max(x.max(), 1) * shape
    members = [[k for k in range(n) if column[k] == c] for c in sorted(set(column))]
    apart = min([1.0] + [1 / (len(m) - 1) for m in members if len(m) > 1])      # neighbours of one column
    y = np.zeros(n)
    for m in members:
        gap = min(0.6, 1 / max(len(m) - 1, 1))
        for j, k in enumerate(m):
            y[k] = (j - (len(m) - 1) / 2) * gap
    ends = np.array(links, dtype=int).reshape(-1, 2)

    def cost(y):
        total = 0.0
        for m in members:
            v = np.sort(y[m])
            if len(m) > 1:
                total += 40 * float(np.maximum(min(0.24, apart) - np.diff(v), 0).sum()) * 10
        if not len(ends):
            return total
        p, q = np.stack([x, y], 1)[ends[:, 0]], np.stack([x, y], 1)[ends[:, 1]]
        d = q - p
        total += 0.25 * float(np.hypot(*d.T).sum()) - 0.4 * float(np.abs(y).mean())
        # Distance of every place from every link it does not belong to.
        size = np.maximum((d ** 2).sum(1), 1e-9)
        for k in range(n):
            at = np.array([x[k], y[k]])
            s = np.clip(((at - p) * d).sum(1) / size, 0, 1)
            far = np.hypot(*(p + d * s[:, None] - at).T)
            total += 6 * float((np.maximum(0.14 - far, 0) / 0.14)[(ends != k).all(1)].sum())
        cross = lambda u, v: u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]          # noqa: E731
        i, j = np.triu_indices(len(ends), 1)
        free = (ends[i, 0] != ends[j, 0]) & (ends[i, 0] != ends[j, 1]) & (ends[i, 1] != ends[j, 0]) & (ends[i, 1] != ends[j, 1])
        i, j = i[free], j[free]
        a, b = cross(d[i], p[j] - p[i]) * cross(d[i], q[j] - p[i]), cross(d[j], p[i] - p[j]) * cross(d[j], q[i] - p[j])
        return total + 3 * int(((a < 0) & (b < 0)).sum())

    best = cost(y)
    for _ in range(700):
        new = y.copy()
        k = int(rng.integers(n))
        same = [j for j in range(n) if column[j] == column[k] and j != k]
        if same and rng.random() < 0.4:
            j = same[int(rng.integers(len(same)))]
            new[k], new[j] = y[j], y[k]
        else:
            new[k] = np.clip(y[k] + rng.normal(0, 0.25), -0.5, 0.5)
        now = cost(new)
        if now < best - 1e-9:
            y, best = new, now
    # In the middle, and as high as the frame lets it be.
    y -= (y.max() + y.min()) / 2
    y *= min(1 / max(np.ptp(y), 1e-9), 1.7)
    return tuple(float(v) for v in y)


class Route(Box):
    manifest = {
        "id": "route",
        "title": {"en": "The shortest way, and the detour", "pl": "Najkrótsza droga i objazd"},
        "says": {"en": "What travels takes the cheapest way through the network; when a link fails it goes round, if there is a way round.",
                 "pl": "To, co podróżuje, wybiera najtańszą drogę w sieci; gdy łącze padnie, idzie naokoło, o ile jest którędy."},
        "always": {"en": "one thing from start to goal over drawn links, the shortest way still open",
                   "pl": "jedna rzecz idzie od startu do celu tylko po narysowanych połączeniach, zawsze najkrótszą otwartą drogą"},
        "regime": "links as \"A - B: 5\" (length, time or cost) or with a name \"A - B: bridge 5\"; lengths are fixed: not for roads that slow down when full",
        "good_for": ["internet packet", "routing", "undersea cable cut", "roads and detours", "supply chain", "power grid", "metro map", "blocked artery", "shortest path", "trade route",
                     "pakiet w internecie", "trasa", "objazd", "zerwany kabel", "łańcuch dostaw", "sieć energetyczna", "metro", "zator w żyle", "najkrótsza droga", "szlak handlowy"],
        "shape": ["network", "path", "failure and detour"],
        "params": {
            "title": TITLE,
            "places": items(["home", "bridge", "tunnel", "work"], "Places", "Miejsca", 2, 9, max=14),
            "links": items(["home - bridge: 5", "home - tunnel: 8", "bridge - work: 4", "tunnel - work: 6"], "Links", "Połączenia: A - B: nazwa długość", 1, 14, max=80),
            "start": words("", "Start (empty = first)", "Start (puste = pierwsze miejsce)", max=14),
            "goal": words("", "Goal (empty = last)", "Cel (puste = ostatnie miejsce)", max=14),
            "broken": integer(0, 14, 0, "The broken link (0 = none)", "Które połączenie zerwane (0 = żadne)"),
            "closed": words("", "Closed place", "Zamknięte miejsce (puste = żadne)", max=14),
            "thing_name": words("way", "Word before the length of the way", "Słowo przed długością drogi", max=24),
            "unit": words("", "Unit", "Jednostka długości, czasu lub kosztu", max=10),
        },
        "facts": {
            "way": fact("the way it takes", "droga, którą idzie"), "length": fact("length of that way", "długość tej drogi"),
            "usual_length": fact("length when nothing has failed", "długość, gdy nic nie zawiodło"), "longer_by": fact("how much longer the detour is", "o ile dłuższy jest objazd"),
            "arrives": fact("there is still a way to the goal", "do celu nadal da się dojść"),
            "lost_links": fact("links that name no place of the list", "połączenia, które nie nazywają miejsc z listy", max=0,
                               why="write every link as \"A - B\", \"A - B: 5\" or \"A - B: bridge 5\" with names exactly as in places"),
        },
        "main": ["broken"], "ghost": [],
        "example": {"places": ["Lisbon", "Madrid", "Paris", "Munich", "Milan", "Vienna"],
                    "links": ["Lisbon - Madrid: 6", "Madrid - Paris: 10", "Madrid - Milan: 16", "Paris - Munich: 8", "Milan - Vienna: 9", "Munich - Vienna: 4", "Milan - Munich: 5"],
                    "broken": 4, "thing_name": "the parcel travels", "unit": "h"},
    }

    # --- The network ---

    def _network(self, p):
        """(names, links as (a, b, length, number in the list), how many links make no sense, start, goal)."""
        names = []
        for name in p.places:
            if _key(name) not in map(_key, names):
                names.append(name)
        index = {_key(n): k for k, n in enumerate(names)}
        links, lost, seen = [], 0, set()
        self.said = {}              # the name of a link, where it has one
        for number_, text in enumerate(p.links, 1):
            found = self._parse(text, index)
            if found is None or found[0] == found[1]:
                lost += 1
                continue
            pair = tuple(sorted(found[:2]))
            if pair not in seen:
                seen.add(pair)
                links.append((*found[:3], number_))
                self.said[number_] = found[3]
        first, last = index.get(_key(p.start), 0), index.get(_key(p.goal), len(names) - 1)
        return names, links, lost, first, last

    @staticmethod
    def _parse(text, index):
        """(a, b, length, name) of "A - B: 5" or "A - B: bridge 5". A place may hold a hyphen itself, so every split is tried."""
        text = clean(text)
        length, name = 1.0, ""
        found = re.search(r"[:=(]\s*((?:[^\d:=(]*[^\W\d_][^:=(]*?)?)[\s,]*(?<![\d.,])(\d+(?:[.,]\d+)?)\D*$", text) or re.search(r"[:=(]\s*()(\d+(?:[.,]\d+)?)[^:]*$", text)
        if found:
            name, length, text = found.group(1).strip(" ,"), float(found.group(2).replace(",", ".")), text[:found.start()]
        elif found := re.search(r":\s*([^:\d]+)$", text):         # a name and no length
            name, text = found.group(1), text[:found.start()]
        for cut in re.finditer(r"\s*(?:<?[-–—→]+>?|>)\s*", text):
            a, b = _key(text[:cut.start()]), _key(text[cut.end():])
            if a in index and b in index:
                return index[a], index[b], length, name
        return None

    @staticmethod
    def _shortest(count, links, first, last, broken=0, closed=-1):
        """(length, places on the way), or (None, []) when there is none."""
        near = [[] for _ in range(count)]
        for a, b, length, number_ in links:
            if number_ != broken and closed not in (a, b):
                near[a].append((b, length))
                near[b].append((a, length))
        best, before, done = {first: 0.0}, {}, set()
        while True:
            open_ = [k for k in best if k not in done]
            if not open_:
                return None, []
            k = min(open_, key=lambda j: (best[j], j))
            if k == last:
                way = [k]
                while way[-1] != first:
                    way.append(before[way[-1]])
                return best[k], way[::-1]
            done.add(k)
            for j, length in near[k]:
                if best[k] + length < best.get(j, math.inf) - 1e-12:
                    best[j], before[j] = best[k] + length, k

    def _ways(self, p):
        names, links, lost, first, last = self._network(p)
        closed = next((k for k, n in enumerate(names) if _key(n) == _key(p.closed)), -1) if p.closed else -1
        usual = self._shortest(len(names), links, first, last)
        now = (None, []) if closed in (first, last) else self._shortest(len(names), links, first, last, p.broken, closed)
        return names, links, lost, closed, usual, now

    def facts(self, p):
        names, _, lost, _, (usual, _), (length, way) = self._ways(p)
        return {"way": " > ".join(names[k] for k in way) or None, "length": None if length is None else round(length, 4), "usual_length": None if usual is None else round(usual, 4),
                "longer_by": None if length is None or usual is None else round(length - usual, 4), "arrives": length is not None, "lost_links": lost}

    # --- The picture ---

    @staticmethod
    def _spots(names, links, first, last, area, half):
        """Places in columns by how many links they are from the start, the goal in the last one."""
        n, near = len(names), [set() for _ in names]
        for a, b, _, _ in links:
            near[a].add(b)
            near[b].add(a)
        depth, front = {first: 0}, [first]
        while front:
            front = [j for k in front for j in sorted(near[k]) if j not in depth and not depth.update({j: depth[k] + 1})]
        for k in range(n):          # what no link reaches stands somewhere in the middle
            depth.setdefault(k, max(max(depth.values()) // 2, 1))
        if n > 1:
            depth[last] = max(max(d for k, d in depth.items() if k != last) + (1 if n > 3 else 0), depth[last], 1)
        # Never more columns than have room; the far ones share the last but one.
        most = max(2, int(area.w / (2 * half[0] + 0.45) + 1e-6))
        depth = {k: d if d <= most - 1 else most - 1 if k == last else max(most - 2, 1) for k, d in depth.items()}
        used = sorted(set(depth.values()))
        column = [used.index(depth[k]) for k in range(n)]
        heights = _settle(tuple(column), tuple((a, b) for a, b, _, _ in links), round(area.w / area.h, 1))
        wide, tall = area.w - 2 * half[0], area.h - 2 * half[1] - 0.1
        return [np.array([area.x0 + half[0] + wide * (column[k] / max(len(used) - 1, 1)), area.cy + heights[k] * tall]) for k in range(n)]

    def _setup(self, p):
        self.names, self.links, _, self.closed, (self.usual, old), (self.length, now) = self._ways(p)
        first, last = self._network(p)[3:]
        area = body(p)
        self.foot, field = area.cut("bottom", sized(0.4) * 1.5, 0.1)
        w = 0.95 if narrow() else 1.05
        h = 0.42 if any(text_width(clean(n), 0.28) > 2 * w - 0.12 for n in self.names) else 0.34      # two lines, or one
        self.half, self.field = np.array([w, h]), field
        self.spots = self._spots(self.names, self.links, first, last, field, self.half)
        self.old, self.now = old, now
        # A link that would run through a third place swings round it.
        self.paths = {}
        for a, b, _, number_ in self.links:
            self.paths[number_] = self._path(a, b)
        self.on = {tuple(sorted(pair)): number_ for *pair, _, number_ in self.links}
        self.lengths, taken = {}, [(*(spot - self.half), *(spot + self.half)) for spot in self.spots]
        for a, b, length, number_ in sorted(self.links, key=lambda link_: link_[3] != p.broken):       # the one that fails chooses first
            if self.said.get(number_) and (word := self._named(number_, length, taken + self._cross(p, number_), number_ == p.broken)) is not None:
                taken.append(frame_of(word))
                x0, y0, x1, y1 = frame_of(word)
                self.lengths[number_] = [card(Area(x0 - 0.07, y0 - 0.05, x1 + 0.07, y1 + 0.05), BG, BG, 1, 0, 0.06), word]
                continue
            # In the middle of its link, or as near to it as no other number and no place stands.
            for share in (0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8):
                word = label(fmt(length), 0.32, INK, at=point_along(self.paths[number_], share), width=1.2)
                x0, y0, x1, y1 = frame_of(word)
                if not any(x0 < u1 + 0.08 and x1 > u0 - 0.08 and y0 < v1 + 0.08 and y1 > v0 - 0.08 for u0, v0, u1, v1 in taken):
                    if self.said.get(number_):          # the name found no room, and whoever wrote it learns that
                        word.cut, word.asked = True, clean(p.links[number_ - 1])
                    taken.append((x0, y0, x1, y1))
                    self.lengths[number_] = plate(word)
                    break
        self.weighed = any(length != 1 for *_, length, _ in self.links) or any(self.said.values())
        self.cards = [self._card(k, first, last) for k in range(len(self.names))]
        self.base = [title(p.title)]
        self.failed = p.broken if p.broken in self.paths else 0
        self.fails = bool(self.failed) or self.closed >= 0

    def _cross(self, p, number_):
        """Where the red cross will stand, if this is the link that fails: its name stays readable beside it."""
        x, y = point_along(self.paths[number_], 0.5)
        return [(x - 0.25, y - 0.25, x + 0.25, y + 0.25)] if number_ == p.broken else []

    def _named(self, number_, length, taken, fails=False):
        """"bridge" over "40", on its link or right beside it, where it touches no place, no other word and no other link."""
        path, name = self.paths[number_], self.said[number_]
        numbered = any(v != 1 for *_, v, _ in self.links)
        others = np.concatenate([v[2:-2] for k, v in self.paths.items() if k != number_] or [np.zeros((0, 2))])
        f = self.field
        for text, wide in (((f"{name}: {fmt(length)}" if numbered else name), 5.0), ([name, fmt(length)] if numbered else name, 1.7), *([(name, 5.0)] if fails else [])):
            two = isinstance(text, list)
            word = label(" ".join(text) if two else text, 0.32, INK, width=max(text_width(name, 0.32) + 0.05, 0.6) if two else wide, lines=3 if two else 1)
            if word.cut:
                continue
            half = np.array([word.get_width(), word.get_height()]) / 2
            # A short link would vanish under a long word: that one stands beside it.
            free = float(np.hypot(*np.diff(path, axis=0).T).sum()) - 2 * self.half[0]
            for off in (None, 0.12, 0.3, 0.5) if free > 2 * half[0] + 0.5 else (0.12, 0.3, 0.5):
                for share in (0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8):
                    on, along = point_along(path, share), point_along(path, share + 0.02) - point_along(path, share - 0.02)
                    across = np.array([-along[1], along[0]]) / max(np.hypot(*along), 1e-9)
                    for way in ((1, -1) if off else (0,)):
                        # So far beside the line that the corner of the word does not touch it.
                        at = on + way * across * (abs(across[0]) * half[0] + abs(across[1]) * half[1] + (off or 0))
                        lo, hi = at - half, at + half
                        if lo[0] < f.x0 or hi[0] > f.x1 or lo[1] < f.y0 or hi[1] > f.y1:
                            continue
                        if any(lo[0] < u1 + 0.08 and hi[0] > u0 - 0.08 and lo[1] < v1 + 0.08 and hi[1] > v0 - 0.08 for u0, v0, u1, v1 in taken):
                            continue
                        if len(others) and (np.abs(others - at) < half + 0.06).all(1).any():
                            continue
                        return word.shift(np.array([*(at - np.array(word.get_center()[:2])), 0.0]))
        return None

    def _path(self, a, b):
        p, q = self.spots[a], self.spots[b]
        for bend in (0, 0.18, -0.18, 0.32, -0.32, 0.5, -0.5):
            path = bend_path(p, q, bend, 41)
            inside = (path[:, 1] > self.field.y0).all() and (path[:, 1] < self.field.y1).all()
            if inside and not any((np.abs(path - spot) < self.half + 0.08).all(1).any() for k, spot in enumerate(self.spots) if k not in (a, b)):
                break
        return path

    def _card(self, k, first, last):
        x, y = self.spots[k]
        w, h = self.half
        color = GREEN if k == first else YELLOW if k == last else BLUE
        box = Area(x - w, y - h, x + w, y + h)
        if k == self.closed:
            return [card(box, RED, PANEL, 1, 3, 0.12), label(self.names[k], 0.34, MUTED, at=box.center, width=2 * w - 0.12, height=2 * h),
                    segments([[(box.x0, box.y0), (box.x1, box.y1)], [(box.x0, box.y1), (box.x1, box.y0)]], RED, 3, 0.7)]
        return [card(box, color, PANEL, 1, 3.5 if k in (first, last) else 2.5, 0.12), label(self.names[k], 0.34, INK, at=box.center, width=2 * w - 0.12, height=2 * h)]

    def _along(self, way):
        """One line from the first place of a way to its last."""
        out = []
        for a, b in zip(way, way[1:]):
            number_ = self.on[tuple(sorted((a, b)))]
            path = self.paths[number_]
            out.append(path if np.hypot(*(path[0] - self.spots[a])) < 1e-6 else path[::-1])
        return np.concatenate(out) if out else np.array([self.spots[way[0]]] * 2) if way else None

    def _draw(self, p, t):
        """0 to 1 the usual way, 1 to 2 something fails, 2 to 3 the way that is left."""
        broken = self.failed if t >= 1 or not self.fails else 0
        parts = []
        for number_, path in self.paths.items():
            dead = number_ == broken
            if dead:
                middle = point_along(path, 0.5)
                parts += [segments([path[k:k + 2] for k in range(0, len(path) - 1, 3)] if len(path) > 4 else [path], RED, 4, 0.8),
                          segments([[middle + (-0.2, -0.2), middle + (0.2, 0.2)], [middle + (-0.2, 0.2), middle + (0.2, -0.2)]], RED, 7)]
            else:
                parts.append(line(path, FAINT, 5))
        way = self.old if t <= 1 or not self.fails else self.now
        whole = self._along(way) if way else None
        color = GREEN if not self.fails or t <= 1 else ORANGE
        if self.fails and t > 1 and self.old and self.old != self.now:      # the usual way stays, faint
            parts.append(line(self._along(self.old), GREEN, 3, 0.4))
        s = 1.0 if t >= 3 or 1 <= t < 2 and not self.fails else ease(t) if t < 1 else ease(t - 2) if t > 2 else 0.0
        traveller = []
        if whole is not None and s > 0:
            length = float(np.hypot(*np.diff(whole, axis=0).T).sum())
            done = trim(whole, 0, (1 - s) * length) if s < 1 else whole
            parts.append(line(done, color, 7))
            if s < 1:
                traveller = [dot(done[-1], 0.2, YELLOW)]
        words_ = []
        if self.weighed:
            for a, b, length, number_ in self.links:
                if number_ == broken:           # a name beside it stays: which one is closed is what they ask
                    word = self.lengths.get(number_, [None])[-1]
                    if not self.said.get(number_) or word is None or word.cut:
                        continue
                words_ += self.lengths.get(number_, [])
        cards = [m for k, c in enumerate(self.cards) for m in (c if k != self.closed or t >= 1 else [c[0], c[1]])]
        length = self.usual if t <= 1 or not self.fails else self.length
        if s >= 0.999 or t < 1:
            said = "∞" if length is None else amount(length, p.unit)
            if s >= 0.999:
                more = f" (+{fmt(length - self.usual)})" if self.fails and t > 1 and length is not None and self.usual is not None and length > self.usual else ""
                words_.append(reading(p.thing_name, said + more, 0.4, color if length is not None else RED, at=self.foot.center, width=self.foot.w))
        elif length is None and t >= 2:
            words_.append(reading(p.thing_name, "∞", 0.4, RED, at=self.foot.center, width=self.foot.w))
        return [*parts, *traveller, *cards, *words_]         # it goes in behind a place, never over its name

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, 3 if self.now or not self.fails else 2.999)]

    def animate(self, scene, p):
        self._setup(p)
        # Beside its other side, what has failed has failed from the first picture on.
        failed = bool(self.versus and self.fails)
        live = Live(lambda t: self._draw(p, t), 2 if failed else 0)
        scene.add(*self.base, live)
        scene.wait(0.4)
        if failed:
            scene.wait(0.4)
            scene.play(live.to(3 if self.now else 2.999, 2.2, linear))
            return
        scene.play(live.to(1, 2.0, linear))
        if not self.fails:
            scene.play(live.to(3, 0.8, linear))
            return
        scene.wait(0.5)
        scene.play(live.to(2, 0.5, linear))
        scene.play(live.to(3 if self.now else 2.999, 2.2, linear))


class Exchange(Box):
    manifest = {
        "id": "exchange",
        "title": {"en": "Who says what to whom", "pl": "Kto co komu mówi"},
        "says": {"en": "Several sides, one message after another: who starts, who must answer, and what waits for what.",
                 "pl": "Kilka stron i wiadomość po wiadomości: kto zaczyna, kto musi odpowiedzieć i co na co czeka."},
        "always": {"en": "time runs down; an arrow is one message, sent after the one above it",
                   "pl": "czas biegnie w dół; każda strzałka to jedna wiadomość od strony do strony, wysłana dopiero po tej nad nią"},
        "regime": "after a lost message nothing more is sent; not for things done at the same time",
        "good_for": ["protocol", "handshake", "HTTPS", "court case", "who files what", "negotiation", "payment by card", "nerve signal", "doctor and patient", "e-mail delivery", "login",
                     "protokół", "sprawa w sądzie", "kto składa wniosek", "negocjacje", "płatność kartą", "sygnał nerwowy", "logowanie", "wymiana wiadomości", "procedura w urzędzie"],
        "shape": ["conversation", "order of messages", "several sides"],
        "params": {
            "title": TITLE,
            "sides": items(["customer", "shop"], "Sides", "Strony", 2, 4, max=18),
            "messages": items(["customer > shop: order", "shop > customer: bill", "customer > shop: money"], "As A > B: what",
                              "Wiadomości po kolei, w postaci A > B: co", 1, 8, max=90),
            "moment": integer(0, 8, 8, "Messages sent", "Ile wiadomości już wysłano"),
            "lost": integer(0, 8, 0, "The lost one (0 = none)", "Która wiadomość ginie (0 = żadna)"),
        },
        "facts": {
            "sent": fact("messages sent", "wysłane wiadomości"), "arrived": fact("messages that arrived", "wiadomości, które doszły"),
            "waits": fact("the side that waits in vain", "strona, która czeka na próżno"), "last_to": fact("the side that got the last one", "strona, która dostała ostatnią"),
            "without_side": fact("messages from or to nobody on the list", "wiadomości od lub do kogoś spoza listy", max=0,
                                 why="write every message as \"A > B: what\" with names exactly as in sides"),
        },
        "main": ["moment", "lost"], "ghost": [],
        "example": {"sides": ["phone", "terminal", "bank"], "messages": ["terminal > phone: how much and to whom", "phone > terminal: one-time code", "terminal > bank: may I take it?",
                                                                      "bank > terminal: yes, there is enough", "terminal > phone: paid"]},
    }

    def _talk(self, p):
        """(names, messages as (from, to, words), how many name nobody)."""
        index, out, lost = {_key(n): k for k, n in enumerate(p.sides)}, [], 0
        for text in p.messages:
            found = re.match(r"\s*(.+?)\s*(?:->|→|>)\s*(.+?)\s*(?::\s*(.*))?$", clean(text))
            a, b = (index.get(_key(found.group(k))) for k in (1, 2)) if found else (None, None)
            if a is None or b is None:
                lost += 1
                continue
            out.append((a, b, found.group(3) or ""))
        return p.sides, out, lost

    def _state(self, p):
        """(messages sent, the lost one counted from 1 or 0)."""
        count = len(self._talk(p)[1])
        gone = p.lost if 0 < p.lost <= count else 0
        return min(p.moment, count, gone or count), gone

    def facts(self, p):
        names, talk, nobody = self._talk(p)
        sent, gone = self._state(p)
        dead = bool(gone) and sent == gone
        waits = None
        if dead:        # whoever the message was for never learns of it; the sender waits for the answer
            waits = names[talk[gone - 1][0]] if gone < len(talk) and talk[gone][0] == talk[gone - 1][1] else names[talk[gone - 1][1]]
        arrived = sent - (1 if dead else 0)
        return {"sent": sent, "arrived": arrived, "waits": waits, "last_to": names[talk[arrived - 1][1]] if arrived else None, "without_side": nobody}

    def _setup(self, p):
        names, self.talk, _ = self._talk(p)
        self.sent, self.gone = self._state(p)
        area = body(p)
        n, rows = len(names), max(len(self.talk), 1)
        columns = area.columns(n, 0.2)
        high = max(0.62, *(label(v, 0.36, width=min(columns[0].w, 3.8) - 0.14, height=1.35, weight="SemiBold").get_height() + 0.24 for v in names))
        head, field = area.cut("top", high, 0.15)
        self.x = [c.cx for c in columns]
        half = min(columns[0].w / 2, 1.9)
        self.base = [title(p.title), segments([[(x, head.y0), (x, area.y0)] for x in self.x], FAINT, 4)]
        self.color = [SERIES[k % len(SERIES)] for k in range(n)]
        for k, x in enumerate(self.x):
            box = Area(x - half, head.y0, x + half, head.y1)
            self.base += [card(box, self.color[k], PANEL, 1, 3, 0.12), label(names[k], 0.36, INK, at=box.center, width=box.w - 0.14, height=box.h, weight="SemiBold")]
        self.rows, line_ = [], sized(0.34) * 1.3
        strip = min(field.h / rows, 1.3)
        two = strip > 2 * line_ + 0.2
        for j, (a, b, text) in enumerate(self.talk):
            y = field.y1 - strip * (j + 1) + min(0.2, strip * 0.25)
            x0, x1 = self.x[a], self.x[b]
            if a == b:
                x1 = x0 + 0.6
            # The words stand over the middle of the arrow and may be wider than it.
            room = max(abs(x1 - x0) - 0.3, min(area.w, 4.6 if narrow() else 5.4)) if not two else max(abs(x1 - x0) - 0.3, 3.0)
            word = label(text, 0.34, INK, width=room, lines=2 if two else 1)
            if word.cut:
                word = label(text, 0.34, INK, width=area.w - 0.2, lines=2 if two else 1)
            wide = word.get_width() / 2 if len(word.submobjects) else 0
            middle = min(max((x0 + x1) / 2, area.x0 + wide + 0.05), area.x1 - wide - 0.05)
            word.shift(np.array([middle, y + 0.12 + (word.get_height() / 2 if len(word.submobjects) else 0) + 0.04, 0.0]))
            self.rows.append((a, (x0, y), (x1, y), word))

    def _draw(self, p, t):
        parts = []
        for j, (a, start, end, word) in enumerate(self.rows[:self.sent]):
            s = ease((t - j) / 0.75)
            if t <= j:
                break
            lost = self.gone == j + 1
            reach = s * (0.55 if lost else 1)
            tip = (start[0] + (end[0] - start[0]) * reach, start[1])
            if s > 0.04:
                parts += [arrow(start, tip, RED if lost else self.color[a], 5, tip=0.22), dot(start, 0.09, self.color[a])]
            if lost and s >= 0.999:
                x, y = tip[0] + (0.25 if end[0] > start[0] else -0.25), tip[1]
                parts.append(segments([[(x - 0.17, y - 0.17), (x + 0.17, y + 0.17)], [(x - 0.17, y + 0.17), (x + 0.17, y - 0.17)]], RED, 7))
            if s > 0.3:
                parts += plate(word)
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.sent)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        if self.sent:
            scene.play(live.to(self.sent, min(1.2 + 0.7 * self.sent, 5.4), linear))
        if self.sent < 3:
            scene.wait(1.5)
