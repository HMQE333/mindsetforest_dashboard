"""Boxes about things that happen step by step: calls that return, strands that are copied, stages that change one thing."""

import re

import numpy as np

from box import *
from boxes.common import ease, two_words


class CallStack(Box):
    manifest = {
        "id": "call_stack",
        "title": {"en": "Calls that wait and return", "pl": "Wywołania, które czekają i wracają"},
        "says": {"en": "Each call opens another and waits; from the deepest one the results come back up, one by one.",
                 "pl": "Każde wywołanie otwiera następne i czeka; od najgłębszego wyniki wracają w górę, jeden po drugim."},
        "always": {"en": "until the one it made returns",
                   "pl": "każde wywołanie czeka, aż wróci to, które samo otworzyło; wyniki wracają w odwrotnej kolejności"},
        "regime": "moment up to the number of calls goes down, then back",
        "good_for": ["recursion", "call stack", "factorial", "function calls", "nested tasks", "delegation", "divide and conquer",
                     "rekurencja", "silnia", "stos wywołań", "zagnieżdżenie", "funkcja woła funkcję", "programowanie"],
        "shape": ["nesting", "there and back", "waiting"],
        "params": {
            "title": TITLE,
            "calls": items(["fact(3)", "fact(2)", "fact(1)"], "Calls, outermost first", "Wywołania, od zewnętrznego", 2, 8, max=20),
            "results": items(["6", "2", "1"], "Result of each", "Wynik wywołania na tym samym miejscu", 2, 8, max=10),
            "moment": integer(0, 16, 16, "Calls and returns so far", "Ile wywołań i powrotów już było"),
            "waiting_name": words("waiting", "Word for waiting", "Słowo: czeka", max=24),
            "returns_name": words("returns", "Word for returning", "Słowo: oddaje", max=24),
        },
        "facts": {
            "depth": fact("calls made", "ile wywołań otwarto"), "waiting": fact("calls waiting for another", "ile wywołań czeka"),
            "returned": fact("calls that have returned", "ile wywołań wróciło"), "finished": fact("the outermost call has its result", "zewnętrzne ma swój wynik"),
        },
        "main": ["moment"], "ghost": [],
        "example": {"calls": ["factorial(4) = 4 · ?", "factorial(3) = 3 · ?", "factorial(2) = 2 · ?", "factorial(1) = 1"], "results": ["24", "6", "2", "1"]},
    }

    def _state(self, p):
        n = min(len(p.calls), len(p.results))
        now = min(p.moment, 2 * n)
        return n, now, min(now, n), max(now - n, 0)

    def facts(self, p):
        n, _, made, back = self._state(p)
        return {"depth": made, "waiting": max(made - back - 1, 0), "returned": back, "finished": back == n}

    def _setup(self, p):
        self.n, self.now, _, _ = self._state(p)
        n = self.n
        # Places wide enough for the largest count, so that nothing jumps while it is counted.
        self.slots, area = two_words(body(p), p.waiting_name + ": 8", p.returns_name + ": 8", 0.36, "bottom", ends=False)
        strips = area.rows(n)
        high = min(strips[0].h * (0.72 if n < 7 else 0.8), 1.0)
        # Every call stands one step deeper: down is into the call, up is back out of it.
        step = min((area.w * (0.13 if narrow() else 0.3)) / max(n - 1, 1), 0.9)
        lane = 1.05 if narrow() else 2.4
        wide = min(area.w - lane - step * (n - 1), 7.0 if narrow() else 6.4)
        left = area.cx - (wide + step * (n - 1) + lane) / 2
        self.cards = [Area(left + step * k, s.cy - high / 2, left + step * k + wide, s.cy + high / 2) for k, s in enumerate(strips)]
        self.step, self.gap = step, strips[0].h - high
        self.right = area.x1
        results = max((text_width(clean(v), 0.4, ) for v in p.results[:n]), default=0) * 1.08 + 0.1
        self.badge = min(max(results, 0.9), wide * 0.34)
        self.base = [title(p.title)]

    def _draw(self, p, t):
        """t counts calls, then returns; a fraction is the way into or out of a call."""
        n, parts = self.n, []
        down, up = min(t, n), max(t - n, 0)
        made, back = int(np.ceil(down - 1e-9)), int(up + 1e-9)
        done = lambda k: k >= n - back                      # noqa: E731
        for k in range(made):
            s = ease((down - k) / 0.7)
            box = self.cards[k]
            if k:
                above, x = self.cards[k - 1], box.x0 + min(0.35, box.w / 8)
                a, b = (x, above.y0), (x, box.y1)
                parts.append(arrow(a, (x, a[1] + (b[1] - a[1]) * max(s, 0.3)), MUTED, 4, tip=min(0.18, self.gap * 0.7)))
            active = (k == made - 1 and back == 0) or k == n - 1 - back
            color = GREEN if done(k) else YELLOW if active else BLUE
            shift = (1 - s) * self.step
            box = Area(box.x0 - shift, box.y0, box.x1 - shift, box.y1)
            badge = self.badge
            text = Area(box.x0, box.y0, box.x1 - badge - 0.2, box.y1)
            parts += [card(box, color, PANEL, max(s, 0.3), 4 if active else 2.5, 0.1),
                      label(p.calls[k], 0.36, INK, at=(text.x0 + 0.2, text.cy), width=text.w - 0.25, align="left", height=box.h - 0.06)]
            if done(k):
                parts.append(label(p.results[k], 0.4, GREEN, at=(box.x1 - 0.18, box.cy), width=badge, align="right", weight="SemiBold"))
            elif not active:
                parts.append(dots([(box.x1 - 0.3 - 0.24 * j, box.cy) for j in range(3)], 0.06, BLUE))
        # Every result goes up by a hook of its own, out of the top half of one card into the bottom half of the card that
        # waits for it: a single line past all of them would say that one result is handed to everybody.
        for k in range(n - 1, 0, -1):
            order = n - k                                     # this return happens between order and order + 1
            s = ease((up - order) / 0.75) if up >= order else -1
            if s < 0 or order > self.now - n + (1 if t > self.now else 0):
                continue
            path = self._hook(k)
            if s > 0.05:
                cut = path if s >= 1 else trim(path, 0, (1 - s) * float(np.hypot(*np.diff(path, axis=0).T).sum()))
                parts.append(arrow_on(cut, GREEN, 4, 0.2))
                value = label(p.results[k], 0.34, GREEN, at=(path[1][0] + 0.14, (path[1][1] + path[2][1]) / 2), width=4, align="left", weight="SemiBold")
                if s < 1:
                    value = label(p.results[k], 0.36, BG, at=cut[-1], width=2.4, weight="SemiBold")
                    half = max(value.get_width() / 2, 0.12) + 0.14
                    parts += [card(Area(cut[-1][0] - half, cut[-1][1] - 0.27, cut[-1][0] + half, cut[-1][1] + 0.27), YELLOW, YELLOW, 1, 0, 0.12), value]
                elif len(value.submobjects) and value.get_width() < self.right + 0.1 - path[1][0] - 0.14:
                    parts.append(value)
        waiting = max(made - back - 1, 0)
        parts += [reading(p.waiting_name, str(waiting), 0.36, BLUE, **self.slots[0]),
                  reading(p.returns_name, str(back), 0.36, GREEN, **self.slots[1])]
        return parts

    def _hook(self, k):
        """The way of a result from call k to the call above it."""
        a, b = self.cards[k], self.cards[k - 1]
        x, off = a.x1 + 0.38, a.h * 0.2
        return np.array([(a.x1 + 0.06, a.cy + off), (x, a.cy + off), (x, b.cy - off), (b.x1 + 0.06, b.cy - off)])

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.now)]

    def animate(self, scene, p):
        self._setup(p)
        n, now = self.n, self.now
        live = Live(lambda t: self._draw(p, t), min(now, 1))
        scene.add(*self.base, live)
        scene.wait(0.5)
        if now > 1:
            scene.play(live.to(min(now, n), 0.4 + 0.35 * min(now, n), linear))
        if now > n:
            scene.wait(0.3)
            scene.play(live.to(now, 0.6 + 0.45 * (now - n), linear))
        if now < 3:
            scene.wait(1.5)


class TemplateCopy(Box):
    manifest = {
        "id": "template_copy",
        "title": {"en": "Copying from a template", "pl": "Kopiowanie według wzoru"},
        "says": {"en": "Two strands part; each old one decides what its new partner is.",
                 "pl": "Dwie nici się rozchodzą, a każda stara wyznacza kawałek po kawałku, jaka będzie jej nowa partnerka."},
        "always": {"en": "one fixed rule of what fits what",
                   "pl": "dwie nici się rozchodzą; każda stara dostaje nową partnerkę, kawałek po kawałku, według jednej stałej reguły"},
        "good_for": ["DNA replication", "base pairing", "copying", "template", "mutation", "complementary strand", "genetics",
                     "replikacja DNA", "kopiowanie DNA", "zasady azotowe", "mutacja", "nić", "helisa", "komplementarność"],
        "shape": ["copying", "matching pairs", "two from one"],
        "params": {
            "title": TITLE,
            "template": items(["A", "T", "G", "C", "T", "A"], "Pieces of one old strand", "Kawałki jednej starej nici", 3, 10, max=3),
            "pairs": items(["A-T", "G-C"], "What fits what, as A-T", "Co pasuje do czego, w postaci A-T", 1, 8, max=7),
            "progress": number(0, 100, 100, "Progress, %", "Ile już skopiowano, %", 1),
            "wrong": integer(0, 10, 0, "Wrong piece (0 = none)", "Miejsce złego kawałka (0 = brak)"),
            "old_name": words("old strand", "Name of the old strands", "Nazwa starych nici", max=24),
            "new_name": words("new strand", "Name of the new strands", "Nazwa nowych nici", max=24),
        },
        "facts": {
            "copied": fact("places copied", "skopiowane miejsca"), "complete": fact("both copies are whole", "obie kopie są pełne"),
            "mismatches": fact("wrong pieces", "złe kawałki"),
            "without_partner": fact("pieces no rule gives a partner to", "kawałki bez partnera w regułach", max=0,
                                    why="some pieces of `template` stand in no pair; add them to `pairs`"),
        },
        "main": ["progress", "wrong"], "ghost": [],
        "example": {"template": ["A", "T", "G", "C", "C", "A", "T", "G"], "pairs": ["A-T", "G-C"], "progress": 100},
    }

    def _strands(self, p):
        rule = {}
        for text in p.pairs:
            two = [clean(t) for t in text.replace("–", "-").split("-", 1)]
            if len(two) == 2 and all(two):
                rule.setdefault(two[0].lower(), two[1])
                rule.setdefault(two[1].lower(), two[0])
        top = list(p.template)
        bottom = [rule.get(clean(t).lower()) for t in top]
        n = len(top)
        copied = min(int(np.floor(n * p.progress / 100 + 1e-9)), n)
        bad = p.wrong if 1 <= p.wrong <= n and bottom[p.wrong - 1] else 0
        other = next((piece for piece in [*[clean(t) for t in top], *[b for b in bottom if b]]
                      if bad and clean(piece).lower() != clean(bottom[bad - 1]).lower()), "")
        return top, bottom, copied, (bad if other else 0), other

    def facts(self, p):
        top, bottom, copied, bad, _ = self._strands(p)
        return {"copied": copied, "complete": copied == len(top), "mismatches": 1 if 0 < bad <= copied else 0,
                "without_partner": sum(b is None for b in bottom)}

    def _setup(self, p):
        self.top, self.bottom, _, self.bad, self.other = self._strands(p)
        wide = text_width(p.old_name + p.new_name, 0.34) + 1.6 > BODY.w
        foot, area = body(p).cut("bottom", 1.0 if wide else 0.55, 0.1)
        self.area, n, self.made = area, len(self.top), {}
        self.pitch = min(area.w / n, 1.5)
        self.x0 = area.cx - self.pitch * (n - 1) / 2
        self.w, self.h = min(self.pitch * (0.92 if n > 7 else 0.8), 1.2) / 2, 0.34
        self.near = self.h + 0.14                     # half the distance of two partners
        self.far = min(area.h / 4, 1.75)              # how far apart the two copies end
        # The fork is open over about two pieces, and a new piece needs one more to snap on.
        self.reach = 2.2
        copied = self.facts(p)["copied"]
        self.end = copied + 2.0 if copied else 2.0 * n * p.progress / 100
        self.base = [title(p.title), legend([(p.old_name, BLUE), (p.new_name, YELLOW)], foot, 0.34)]

    def _apart(self, k, u):
        """How open the fork is at piece k (0..1) when it has moved u pieces."""
        return ease((u - k) / self.reach)

    def _rail(self, u, side, outer, k0, k1):
        ks = np.linspace(k0, k1, max(int((k1 - k0) * 8), 2) + 1)
        off = np.array([self.near + (self.far - self.near + self.near) * self._apart(k, u) for k in ks])
        y = self.area.cy + side * (off + (self.h + 0.08) * (1 if outer else 1))
        return np.stack([self.x0 + ks * self.pitch, y], 1)

    def _piece(self, key, text, x, y, color):
        """The card of one piece and its letter. Made once and moved: at rest they are the same objects."""
        if key not in self.made:
            box = Area(-self.w, -self.h, self.w, self.h)
            self.made[key] = (card(box, color, PANEL, 1, 3, 0.1), label(text, 0.38, INK, width=box.w - 0.06, weight="SemiBold"), (0.0, 0.0))
        back, letter, at = self.made[key]
        if abs(at[0] - x) + abs(at[1] - y) > 1e-6:
            by = np.array([x - at[0], y - at[1], 0.0])
            back, letter = back.copy().shift(by), letter.copy().shift(by)
            self.made[key] = (back, letter, (x, y))
        self.cards.append(back)
        self.letters.append(letter)

    def _draw(self, p, u):
        n, cy, parts, rungs, bad_marks = len(self.top), self.area.cy, [], [], []
        self.cards, self.letters = [], []      # all cards, then all letters: two strokes of the brush instead of forty
        for side in (1, -1):
            parts.append(line(self._rail(u, side, True, -0.45, n - 0.55), BLUE, 6))
        for k in range(n):
            x, open_ = self.x0 + k * self.pitch, self._apart(k, u)
            old = self.near + self.far * open_
            pair = (self.top[k], self.bottom[k] or "?")
            if open_ < 0.02 and self.bottom[k]:
                rungs.append([(x, cy - self.near + self.h), (x, cy + self.near - self.h)])
            # The new piece leaves the pool in the middle once the fork has passed, and snaps on.
            s = ease(u - k - self.reach + 0.2)
            for side, piece, partner in ((1, pair[0], pair[1]), (-1, pair[1], pair[0])):
                self._piece((k, side), piece, x, cy + side * old, BLUE)
                if s <= 0 or partner == "?" or piece == "?":
                    continue
                wrong = side > 0 and self.bad == k + 1
                goal = cy + side * (old - 2 * self.near - (0.16 if wrong else 0))
                from_x, from_y = x + self.pitch * 1.3, cy
                at = (from_x + (x - from_x) * s, from_y + (goal - from_y) * s)
                if s < 1 and u - k < self.reach + 0.05:
                    continue
                self._piece((k, side, "new"), self.other if wrong else partner, *at, RED if wrong else YELLOW)
                if s >= 0.999:
                    if wrong:
                        bad_marks.append(x)
                    else:
                        rungs.append([(x, cy + side * (old - self.h)), (x, goal + side * self.h)])
        parts.insert(0, segments(rungs, INK, 5, 0.9))
        # The new backbones, as far as they are whole.
        whole = int(np.floor(u - self.reach - 0.8 + 1e-6)) + 1
        if whole >= 1:
            ks = np.linspace(-0.45, min(whole, n) - 0.55, 40)
            for side in (1, -1):
                y = [cy + side * (self.near + self.far * self._apart(k, u) - 2 * self.near - self.h - 0.08) for k in ks]
                parts.insert(0, line(np.stack([self.x0 + ks * self.pitch, y], 1), YELLOW, 6))
        parts += [*self.cards, *self.letters]
        for x in bad_marks:
            y = cy + self.far - self.near - self.h - 0.45
            parts.append(segments([[(x - 0.14, y - 0.14), (x + 0.14, y + 0.14)], [(x - 0.14, y + 0.14), (x + 0.14, y - 0.14)]], RED, 7))
        return parts

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.end)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda u: self._draw(p, u), -0.5)
        scene.add(*self.base, live)
        scene.wait(0.7)
        scene.play(live.to(max(self.end, 0.0), 4.4, linear))


# What a thing is called says its color, where it says one. Whole words only: "białko" and "szarpie" name no color.
_COLORS = [(re.compile(rf"\b(?:{words_})\b", re.I), re.compile(rf"\b(?:{verbs})\b", re.I), hex_) for words_, verbs, hex_ in (
    (r"zielon\w*|zieleń|green", r"(?:z|za|po)?ziele(?:ni|nie)\w*", "#4CA64C"),
    (r"czerwon\w*|czerwień|red", r"(?:s|za|po)?czerwien\w*|reddens", "#D94A44"),
    (r"niebiesk\w*|blue", r"(?:z|po)?niebieszcz\w*", "#4A8FE0"),
    (r"żółt\w*|yellow", r"(?:z|po|za)?żółk\w*|yellows", "#F0CB3C"),
    (r"pomarańczow\w*|orange", r"(?:s)?pomarańczowi\w*", "#EE8A32"),
    (r"fiolet\w*|purple|violet", r"(?:s|z)?fiolet?owi\w*", "#9660C8"),
    (r"różow\w*|pink", r"(?:z|po|za)?różowi\w*", "#EE8FB4"),
    (r"brązow\w*|brown", r"(?:z|po|za)?brązowi\w*|(?:z)?brunatni\w*|browns", "#8C5E3A"),
    (r"czarn(?:y|a|e|ego|ej|ą|ym|ych|o)|czerń|black", r"(?:s|po|za)?czerni\w*|blackens", "#0B0B0D"),
    (r"biał(?:y|a|e|ego|ej|ą|ym|ych)|biel|biało|white", r"(?:z|po)?biel(?:e|a)\w*|whitens", "#F6F6F2"),
    (r"szar(?:y|a|e|ego|ej|ą|ym|ych|ość|o)|grey|gray", r"(?:po|z)?szarz\w*", "#8E9299"))]
_NEUTRAL = "#8391A5"
UNSURE = "unsure"
_DENIED = re.compile(r"\b(?:nie|bez|już|traci|z|od|ze|not|no|never|without|loses|from|than)\b", re.I)
# Something happens to its color, or to the color of one part of it.
_COLORING = re.compile(r"\b(?:kolor\w*|barw\w*|\w{0,3}farb\w*|\w{0,3}mal(?:ow|uj)\w*|\w{0,3}blak\w*|\w{0,3}ciemni\w*|\w{0,4}jaśni\w*|\w{0,3}rumieni\w*|wybiel\w*|"
                       r"colou?r\w*|dye\w*|paint\w*|darken\w*|lighter in|fades?|bleach\w*)\b", re.I)
_BATH = re.compile(r"\b(?:\w{0,3}farb\w*|\w{0,3}mal(?:ow|uj)\w*|kąpiel\w*|lakier\w*|dye\w*|paint\w*|bath|varnish\w*)\b", re.I)
_PART = re.compile(r"\b(?:reszt\w*|częś\w+|tylko|brzeg\w*|środek|środku|skórk\w*|wierzch\w*|miejsc\w*|rest|parts?|only|edges?|middle|crust|places|spots?|plam\w*)\b", re.I)


def color_named(text):
    """The one color that these words give a thing, or None: none is named, several are, or one is denied or lost."""
    said = clean(text)
    found = [hex_ for noun, verb, hex_ in _COLORS if noun.search(said) or verb.search(said)]
    return found[0] if len(found) == 1 and not _DENIED.search(said) else None


def color_after(stage, change):
    """What a stage does to the color of the thing: a color, None when it does nothing to it, UNSURE when it does something that these words
    leave open. "wax on yellow" and "red cells arrive" speak of a color that is not the thing's own."""
    stage, change = clean(stage), clean(change)
    found = [(noun, verb, hex_) for noun, verb, hex_ in _COLORS if noun.search(change) or verb.search(change)]
    bath = [hex_ for noun, verb, hex_ in _COLORS if noun.search(stage) or verb.search(stage)]
    if not found:
        if _PART.search(change) and (bath or _COLORING.search(stage)):
            return UNSURE
        if bath:
            return bath[0] if len(bath) == 1 and _BATH.search(stage) and not _DENIED.search(stage) else UNSURE
        return UNSURE if _COLORING.search(change) or _COLORING.search(stage) else None
    if len(found) > 1 or _DENIED.search(change) or _PART.search(change) or bath and bath != [found[0][2]]:
        return UNSURE
    noun, verb, hex_ = found[0]
    # It turns yellow, it is dyed "na czerwono", or the words end in the color: "crisp and brown". Before another noun the color is that one's.
    own = verb.search(change) or re.search(rf"\b(?:turns?|goes|becomes?|robi się|staje się|jest)\s+(?:\w+\s+)?(?:{noun.pattern})", change, re.I)
    last = re.search(rf"(?:{noun.pattern})\W*$", change, re.I) and not re.search(r"\b(?:na|on|over|w|in|pod|under)\s+\w+\W*$", change, re.I)
    dyed = re.search(r"\bna (?:zielono|czerwono|niebiesko|żółto|pomarańczowo|fioletowo|różowo|brązowo|czarno|biało|szaro)\b", change, re.I)
    return hex_ if own or last or dyed else UNSURE


def colors_through(start, stages, changes, end, amount=False):
    """The color of the thing at the start, after every stage and at the end; None where none is known. Right or none at all: a color that is carried on
    after a stage that did something else to it says something untrue, and so does one that is suddenly gone. `amount`: what is
    left of light or water does not have the color of what it is in."""
    names = [UNSURE if color_named(name) is None and (any(noun.search(clean(name)) for noun, *_ in _COLORS) or _COLORING.search(clean(name))) else color_named(name) for name in (start, end)]
    after = [color_after(*pair) for pair in zip(stages, changes)]
    if UNSURE in [*names, *after]:
        return [None] * (len(after) + 1), None
    tints = [names[0]]
    for k, one in enumerate(after):
        tints.append(one or (None if amount and k == 0 else tints[-1]))
    return tints, names[1] or tints[-1]


class ProcessSteps(Box):
    manifest = {
        "id": "process_steps",
        "title": {"en": "One thing through every stage", "pl": "Jedna rzecz przez wszystkie etapy"},
        "says": {"en": "One thing goes through the stages in order; behind each one it stands as that stage left it.",
                 "pl": "Jedna rzecz przechodzi kolejne etapy; za każdym widać, co z niej zostało i co się w niej zmieniło."},
        "always": {"en": "one thing in this order; its color is drawn only when every stage tells it",
                   "pl": "jedna rzecz przechodzi etapy w tej kolejności; wraca tylko tam, gdzie narysowano drogę powrotną"},
        "regime": "offices, procedures, data; a stretch where shape or place changes. moment k holds it after stage k",
        "good_for": ["process", "stages", "how it is made", "digestion", "signal path", "recipe", "from raw to finished", "law making", "procedure", "appeal",
                     "proces", "etapy", "jak powstaje", "trawienie", "krok po kroku", "przetwarzanie", "droga ustawy", "procedura", "odwołanie", "ile zostaje"],
        "shape": ["sequence", "transformation step by step", "one way"],
        "params": {
            "title": TITLE,
            "stages": items(["cut", "cook", "serve"], "Stages", "Etapy, po kolei", 2, 6, max=20),
            "changes": items(["smaller", "soft", "on the plate"], "What it does to the thing", "Co każdy etap z tym robi", 2, 6, max=24),
            "left": items([], "Left after each, % (empty = all)", "Ile zostaje po każdym etapie, % (puste = wszystko); jedna liczba więcej z przodu = na początku", 0, 7, item="number"),
            "left_name": words("", "Word for what is left", "Słowo na to, co zostało", max=24),
            "start_name": words("", "What goes in", "Co wchodzi", max=28), "end_name": words("", "Result of the last", "Co daje ostatni etap", max=28),
            "back_from": integer(0, 6, 0, "Back from stage (0 = none)", "Etap, z którego może wrócić (0 = żaden)"),
            "back_to": integer(1, 6, 1, "Back to", "Etap, do którego wraca"),
            "back_name": words("again", "Name of the way back", "Nazwa drogi powrotnej", max=24, used_when={"back_from": [1, 2, 3, 4, 5, 6]}),
            "moment": integer(0, 6, 6, "Hold after stage", "Zatrzymaj po etapie"),
        },
        "facts": {"stages": fact("stages in all", "ile jest etapów"), "passed": fact("stages passed", "ile etapów za nim"),
                  "finished": fact("it has passed them all", "przeszło wszystkie"),
                  "left_now": fact("how much of it is left", "ile z tego zostało", unit="%"),
                  "largest_loss_at": fact("the stage that takes most away", "etap, który zabiera najwięcej"),
                  "goes_back_to": fact("the stage it may go back to", "etap, do którego może wrócić")},
        "main": ["moment"], "ghost": [],
        "example": {"stages": ["mouth", "stomach", "small intestine", "large intestine"],
                    "changes": ["ground and wetted", "acid takes it apart", "food goes into the blood", "water is taken back"], "left": [100, 95, 30, 12],
                    "start_name": "a bite of bread", "end_name": "what is left"},
    }

    def _count(self, p):
        n = min(len(p.stages), len(p.changes))
        return n, min(p.moment, n)

    def _end(self, p):
        """The name of what comes out, unless it is something that already stood behind an earlier stage: then it is not what the last one gave."""
        n = self._count(p)[0]
        stems = lambda text: {w[:5] for w in re.findall(r"\w{3,}", clean(text).lower())}      # noqa: E731
        end, before = stems(p.end_name), stems(" ".join([*p.stages[:n - 1], *p.changes[:n - 1]]))
        last = stems(f"{p.stages[n - 1]} {p.changes[n - 1]}")
        return "" if end and end <= before and not end & last else p.end_name

    def _left(self, p):
        """How much there is at the start and after every stage, in %. A list longer than the stages begins with the start itself."""
        given = [min(max(float(v), 0.0), 100.0) for v in p.left]
        n = self._count(p)[0]
        start = given.pop(0) if len(given) > n else 100.0
        return [start, *(given[k] if k < len(given) else given[-1] if given else 100.0 for k in range(n))]

    def _back(self, p):
        """(stage it may leave, stage it returns to), counted from 0, or None."""
        n = self._count(p)[0]
        return (p.back_from - 1, p.back_to - 1) if 0 < p.back_from <= n and p.back_to < p.back_from else None

    def facts(self, p):
        n, passed = self._count(p)
        left, back = self._left(p), self._back(p)
        lost = [a - b for a, b in zip(left, left[1:])]
        return {"stages": n, "passed": passed, "finished": passed == n, "left_now": round(left[passed], 2) if p.left else None,
                "largest_loss_at": p.stages[lost.index(max(lost))] if max(lost) > 0 else None, "goes_back_to": p.stages[back[1]] if back else None}

    def remarks(self, p):
        """Nothing after the very first stage: has it been taken away, or was there never any? Only a number for the start says it."""
        n, left = self._count(p)[0], self._left(p)
        if 0 < len(p.left) <= n and left[1] == 0:
            return [f"left is 0 after the first stage and nothing says how much there was before: put one more number in front, {[0, *(f'{v:g}' for v in left[1:])]} if there never was any, 100 instead of the first 0 if that stage takes it all".replace("'", "")]
        return []

    def _setup(self, p):
        area = body(p)
        n, self.now = self._count(p)
        self.n, self.left, self.measured = n, self._left(p), bool(p.left)
        self.known = len(p.left) > n                 # is it said how much there is before the first stage?
        self.tints, self.end_tint = colors_through(p.start_name, p.stages[:n], p.changes[:n], p.end_name, self.measured)
        self.base = [title(p.title)]
        self.gates, self.names, self.notes = [], [], []
        # "Red dyeing" is not written in pink: a stage named after a color has that one.
        roles = {"#4CA64C": GREEN, "#D94A44": RED, "#4A8FE0": BLUE, "#F0CB3C": YELLOW, "#EE8A32": ORANGE, "#9660C8": PURPLE, "#EE8FB4": PINK}
        colors = [roles.get(color_named(p.stages[k]), SERIES[k % len(SERIES)]) for k in range(n)]
        self.colors = colors
        back = self._back(p)
        if self.measured:
            under, area = area.cut("bottom", 0.55, 0.05)
            self.measure = lambda passed: [reading(p.left_name, f"{fmt(self.left[passed])}%", 0.38, INK, at=under.center, width=under.w)] if passed or self.known else []
        else:
            self.measure = lambda passed: []
        if narrow():
            # Downwards: the road on the left, the stage across it, what it does on the right.
            side = 1.0 if back else 0.0          # for the way back
            head, rest = area.cut("top", 0.7, 0.05)
            foot, rest = rest.cut("bottom", 0.7, 0.05)
            road = area.x0 + side + 0.7
            strips = rest.rows(n)
            high = min(strips[0].h - 0.1, 1.15)
            self.r = min(high * 0.42, 0.42)
            self.stops = [(road, head.cy), *((road, s.cy) for s in strips), (road, foot.cy)]
            half = (area.x1 - road - 0.75) * 0.48
            for k, s in enumerate(strips):
                self.gates.append(Area(road - 0.6, s.cy - high / 2, road + 0.6, s.cy + high / 2))
                self.names.append(label(p.stages[k], 0.36, colors[k], at=(road + 0.75, s.cy), width=half - 0.12, height=strips[0].h, align="left", weight="SemiBold"))
                self.notes.append(label(p.changes[k], 0.34, INK, at=(road + 0.78 + half, s.cy), width=area.x1 - road - 0.78 - half, height=strips[0].h, align="left"))
            self.ends = [label(p.start_name, 0.36, MUTED, at=(road + 0.75, head.cy), width=area.x1 - road - 0.75, align="left"),
                         label(self._end(p), 0.4, INK, at=(road + 0.75, foot.cy), width=area.x1 - road - 0.75, align="left", weight="SemiBold")]
        else:
            side = 1.8
            over, area = area.cut("top", 1.0, 0.0) if back else (None, area)
            first, rest = area.cut("left", side, 0.05)
            last, rest = rest.cut("right", side, 0.05)
            columns = rest.columns(n, 0.12)
            tall = 0.72 if n > 4 else 1.05
            words_ = [label(p.stages[k], 0.38, colors[k], width=c.w - 0.06, height=2.0, weight="SemiBold") for k, c in enumerate(columns)]
            above = max(w.get_height() for w in words_)
            y = min(area.cy + 0.35, area.y1 - above - 0.25 - tall)
            self.r = min(columns[0].w * 0.4, tall * 0.8, 0.8)
            self.stops = [(first.cx, y), *((c.cx, y) for c in columns), (last.cx, y)]
            for k, c in enumerate(columns):
                wide = min(c.w * 0.46, 1.0)
                self.gates.append(Area(c.cx - wide, y - tall, c.cx + wide, y + tall))
                self.names.append(words_[k].shift(np.array([c.cx, y + tall + 0.2 + above / 2, 0.0])))
                note = label(p.changes[k], 0.34, INK, width=c.w - 0.06, height=y - tall - 0.15 - area.y0)
                self.notes.append(note.shift(np.array([c.cx, y - tall - 0.2 - note.get_height() / 2, 0.0])))
            self.ends = [label(p.start_name, 0.34, MUTED, at=(first.cx, y - tall - 0.7), width=side, height=1.8),
                         label(self._end(p), 0.36, INK, at=(last.cx, y - tall - 0.7), width=side, height=1.8, weight="SemiBold")]
        for name in self.names[self.now:]:           # where the film holds, the stages after it stay faint
            name.set_fill(MUTED)
        if back:
            a, b = (self.gates[k] for k in back)
            if narrow():
                x = area.x0 + 0.25
                path = [(a.x0 - 0.05, a.cy), (x, a.cy), (x, b.cy), (b.x0 - 0.05, b.cy)]
                name = label(p.back_name, 0.34, ORANGE, width=max(abs(a.cy - b.cy) - 0.1, 1.6), lines=2).rotate(np.pi / 2).shift(np.array([x + 0.42, (a.cy + b.cy) / 2, 0]))
            else:
                y0 = max(w.get_corner((0, 1, 0))[1] for w in self.names) + 0.12
                x0, x1, y1 = a.cx, b.cx, over.cy - 0.15
                path = [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]
                name = label(p.back_name, 0.34, ORANGE, at=((x0 + x1) / 2, y1 + 0.3), width=6)
            self.base += [arrow_on(path, ORANGE, 4, 0.2), name]

    def _thing(self, at, passed, r=None, opacity=1.0, tint=None):
        """The thing itself: a disc as large as what is left of it, in the color its words name, else in none that means anything.
        Where something is gone, a thin ring keeps the size it had at the start. No slices: they would look like shares.
        A rest above nothing is always seen, and nothing at all has a 0 in its ring."""
        whole, left = r or self.r, self.left[passed]
        turn = np.linspace(0, 2 * np.pi, 41)
        parts = [polygon(np.stack([at[0] + whole * np.cos(turn), at[1] + whole * np.sin(turn)], 1), BG, 1, 1.5, MUTED)] if left < 99.9 else []        # the way does not shine through
        if left <= 0:
            return [*parts, label("0", 0.3, MUTED, at=at, width=2 * whole)]
        r = max(whole * (left / 100) ** 0.5, min(0.12, 0.45 * whole))
        if opacity < 1:
            parts.append(dot(at, r, BG))     # the way does not shine through
        parts.append(dot(at, r, real(tint or self.tints[passed] or _NEUTRAL), opacity))
        return [*parts, ring(at, r, INK, 3, opacity)]

    def _draw(self, p, t):
        """t counts stages: at k + 1 it stands behind stage k. Inside a gate it slows down and changes."""
        n, stops = self.n, np.array(self.stops, dtype=float)
        # Between two stages the thing rests half way, so that a stopped picture shows which are passed.
        half = [stops[0], *((stops[k] + stops[k + 1]) / 2 for k in range(1, n)), stops[-1]]
        k = min(int(t + 1e-9), n)
        s = t - k
        if s <= 1e-9:
            at, passed = half[k], k
        else:
            s = float(s)
            a, gate, b = half[k], stops[k + 1], half[k + 1]
            at = a + (gate - a) * ease(s / 0.4) if s < 0.4 else gate if s < 0.65 else gate + (b - gate) * ease((s - 0.65) / 0.35)
            passed = k + (s >= 0.52)
        parts = [line([stops[0], stops[-1]], FAINT, 5)]
        if np.hypot(*(at - stops[0])) > 0.05:
            parts.append(line([stops[0], at], MUTED, 5))
        for j, gate in enumerate(self.gates):
            on = j < passed
            here = s > 1e-9 and j == k
            parts.append(card(gate, self.colors[j] if on or here else FAINT, self.colors[j] if here else PANEL, 0.35 if here else 1, 4 if here else 2.5, 0.12))
            parts.append(self.names[j])
            if on:
                parts.append(self.notes[j])
            if self.measured and on and not (here and s < 0.8):       # what this stage has left of it stays to be seen
                parts += self._thing(gate.center, j + 1)
            if not self.measured and not (here and 0.2 < s < 0.8):      # nothing is measured: the stage only has its place in the order
                parts.append(label(str(j + 1), min(0.7, 1.1 * gate.h), self.colors[j] if on else FAINT, at=gate.center, width=gate.w, weight="SemiBold"))
        parts.append(self.ends[0])
        parts += self._thing(tuple(stops[0]), 0, opacity=0.6) if np.hypot(*(at - stops[0])) > 0.05 else []
        if passed == n and s <= 1e-9:
            parts.append(self.ends[1])
        # On the road it is small enough to fit between two gates; inside one it grows, to be looked at.
        # At the start and at the end it is as large as in the gates: the size says how much there is.
        near = max(1 - t / 0.15, 1 - (n - t) / 0.15, 0)
        small = min(self.r, 0.27) + max(self.r - 0.27, 0) * min(near, 1)
        size = small + (self.r - small) * ease(min(s - 0.15, 0.85 - s) / 0.2)
        if t < n - 1e-9 or n == 0:
            moving = self._thing(tuple(at), passed, size)
        else:
            moving = self._thing(tuple(stops[-1]), n, tint=self.end_tint)
        return [*parts, *moving, *self.measure(passed)]

    def build(self, p):
        self._setup(p)
        return [*self.base, *self._draw(p, self.now)]

    def animate(self, scene, p):
        self._setup(p)
        live = Live(lambda t: self._draw(p, t), 0)
        scene.add(*self.base, live)
        scene.wait(0.5)
        if self.now:
            scene.play(live.to(self.now, 0.6 + 0.95 * self.now if self.now < 5 else 5.2, linear))
        else:
            scene.wait(2)
