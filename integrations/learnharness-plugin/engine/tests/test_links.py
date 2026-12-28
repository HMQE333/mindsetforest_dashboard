"""What a new box declares about its parts is held against its film: links.py, box.check_declared."""

import pytest
from conftest import source
from test_worker import worker  # noqa: F401

import box as kit
import fence
import studio

FILM = "live = Live(lambda t: self.picture(p, t), 0)\nscene.add(live)\nscene.wait(0.3)\nscene.play(live.to(1, 3, linear))"


def made(picture, links, params="", more="", main="", film=FILM):
    text = source("return self.picture(p, 1)", film, params, extra="def picture(self, p, t):\n    " + picture.replace("\n", "\n    "), more=f'{more}, "links": {links!r}'.lstrip(", "))
    return text.replace('"main": []', f'"main": [{main}]')


def broken(*args, **more):
    return studio.broken_links(fence.load(made(*args, **more)))


# --- One thing moves another -----------------------------------------------------------------------------

BELL = '''{split}
hand = name_part("hand", dot((0, 1.3 + 1.5 * (1 - reach) - 0.8 * act), 0.3, ORANGE))
return [name_part("skin", line([(-2 + 0.1 * k, 1 - 0.8 * act * math.exp(-(0.1 * k - 2) ** 2)) for k in range(41)], BLUE, {width})), hand]'''


def test_nothing_gives_way_before_it_is_touched():
    good = BELL.format(split="reach, act = phases(t, 2, 1)", width=4)
    assert broken(good, [["hand", "moves", "skin"]]) == []
    # One number for the way there and for what comes of it: the end is right, the middle is not.
    said = broken(BELL.format(split="reach, act = t, t", width=4), [["hand", "moves", "skin"]])
    assert len(said) == 1 and '"skin" has changed by' in said[0] and "still" in said[0] and "phases(" in said[0]


def test_a_thing_that_is_lit_before_the_touch_is_told():
    lamp = 'reach, act = phases(t, 2, 1)\nreturn [name_part("lamp", dot((0, 0), 0.4, YELLOW if {when} else MUTED)), name_part("plug", dot((3 - 2.3 * reach, 0), 0.3, BLUE))]'
    assert broken(lamp.format(when="act > 0"), [["plug", "moves", "lamp"]]) == []
    assert "has another color" in broken(lamp.format(when="t > 0.3"), [["plug", "moves", "lamp"]])[0]


def test_what_gives_way_too_early_is_told_without_a_declaration():
    remarks = lambda split: [one for one in studio.moments_of(fence.load(made(BELL.format(split=split, width=4), "nothing is said about it")), {}) if "gives way" in one]      # noqa: E731
    assert len(remarks("reach, act = t, t")) == 1 and not remarks("reach, act = phases(t, 2, 1)")


# --- What one thing hands to another ---------------------------------------------------------------------

CHAIN = '''way = [(-4, 0), (0, 0), (0, -2), (4, -2)]
return [name_part("tank", dot((-4, 0), 0.5, BLUE)), name_part("pipe", line([(-4, 0), (0, 0), (0, {end})], MUTED, 8)), name_part("hose", line([({x}, -2), (4, -2)], GREEN, 6)),
        name_part("bowl", dot((4, -2), 0.5, TEAL)), name_part("water", dots([point_along({way}, (t + k / 8) % 1) for k in range(8)], 0.07, YELLOW))]'''
LINK = [["water", "along", "tank", "pipe", "hose", "bowl"]]


def test_what_is_handed_on_runs_through_every_link():
    assert broken(CHAIN.format(end=-2, x=0, way="way"), LINK) == []
    beside = broken(CHAIN.format(end=-2, x=0, way="[(-4, 0), (0, 0), (4, -1.4)]"), LINK)
    assert "runs beside" in beside[0]
    apart = broken(CHAIN.format(end=-2, x=0.4, way="[(-4, 0), (0, 0), (0, -2), (4, -2)]"), LINK)
    assert apart and ("gap of" in apart[0] or "runs beside" in apart[0])
    missed = broken(CHAIN.format(end=-2, x=0, way="[(-4, 0), (0, 0), (0, -2)]"), LINK)
    assert "never runs through" in missed[0] and '"bowl"' in missed[0]


def test_water_between_the_two_walls_of_a_pipe_is_in_it():
    pipe = 'return [name_part("pipe", line([(-4, 0.4), (4, 0.4)], INK, 4), line([(-4, -0.4), (4, -0.4)], INK, 4)), name_part("water", dots([(-3.5 + 7 * ((t + k / 5) % 1), 0.1) for k in range(5)], 0.08, BLUE))]'
    assert broken(pipe, [["water", "along", "pipe"]]) == []


# --- An opening -------------------------------------------------------------------------------------------

WALL = '''holes = [1, -1]
ball = {ball}
return [name_part("wall", line([(0, 3), (0, 1.3)], MUTED, 9), line([(0, 0.7), (0, -0.7)], MUTED, 9), line([(0, -1.3), (0, -3)], MUTED, 9)), name_part("ball", dot(ball, 0.12, YELLOW))]'''


@pytest.mark.parametrize("ball, wrong", [
    ("point_along([(-4, 0), (0, 1), (4, 0.3)], t)", ""), ("(-4 + 8 * t, 0)", "solid part"), ("(-4 + 3.5 * t, 0)", "never gets through"), ("(-4 + 8 * t, 2.6)", "solid part")])
def test_what_passes_an_opening_goes_through_it(ball, wrong):
    said = broken(WALL.format(ball=ball), [["ball", "through", "wall"]])
    assert (wrong in said[0]) if wrong else said == [], said


def test_many_that_pass_one_after_another_and_those_that_have_landed():
    many = '''landed, way = one_by_one(6 * t, 6)
rest = lambda k: (3 + 0.2 * k, 1.5 - 0.4 * k)
spots = [rest(k) for k in range(landed)] + ([] if way is None else [point_along([(-4, 0), (0, 1), rest(landed)], way)])
return [label(f"sent: {landed}", 0.4, INK, at=(0, 3.5), width=4), ''' + WALL.split("return [")[1].replace("dot(ball, 0.12, YELLOW)", "dots(spots or [(-4, 0)], 0.12, YELLOW)")
    assert broken(many, [["ball", "through", "wall"]]) == []


def test_the_helpers_for_stages():
    assert kit.phases(0, 2, 1) == [0, 0] and kit.phases(1, 2, 1) == [1, 1] and kit.phases(1 / 3, 2, 1) == [pytest.approx(0.5), 0]
    for t in kit.np.linspace(0, 1, 50):
        reach, act = kit.phases(t, 2, 1)
        assert act == 0 or reach == pytest.approx(1)
    assert kit.one_by_one(0, 3) == (0, None) and kit.one_by_one(1.25, 3) == (1, 0.25) and kit.one_by_one(3, 3) == (3, None) and kit.one_by_one(9, 3) == (3, None)


# --- Joined, locked, equal ---------------------------------------------------------------------------------

def test_what_is_joined_is_joined_in_every_picture():
    cup = 'return [name_part("cup", dot((3 * t, 0), 0.5, BLUE)), name_part("handle", dot(({x}, 0), 0.3, BLUE))]'
    assert broken(cup.format(x="3 * t + 0.75"), [["handle", "joined to", "cup"]]) == []
    assert "gap of" in broken(cup.format(x="4 * t + 0.75"), [["handle", "joined to", "cup"]])[0]


def test_what_is_locked_has_one_number_whichever_way_the_box_is_set():
    turn = 'parts = [name_part("gear", dot((-1, 0), 0.8, BLUE)), name_part("axle", dot((1, 0), 0.4, RED))]\nspeed = {speed}\nreturn parts + ([locked("gear", "axle", 1, speed)] if {when} else [])'
    way, switch = [["gear", "locked to", "axle"]], '"on": {"type": "bool", "default": False, "label": {"en": "on", "pl": "on"}}'
    given = dict(params=switch, main='"on"')
    assert broken(turn.format(speed="1", when="p.on"), way, **given) == []
    late = broken(turn.format(speed="0.6 + 0.4 * t", when="p.on"), way, **given)
    assert "with on = True" in late[0] and "their numbers are 1 and 0.6" in late[0]
    assert broken(turn.format(speed="0.6 + 0.4 * t", when="p.on and t >= 0.95"), way, **given) == []
    assert "no picture says when" in broken(turn.format(speed="1", when="False"), way, **given)[0]


def test_what_is_called_equal_is_equal_in_both_views():
    two = 'left, right = body(p).split(0.5, 0.4)\nsize = {size}\nreturn [name_part(n, polygon([(a.cx - w / 2, a.cy - 0.3), (a.cx + w / 2, a.cy - 0.3), (a.cx + w / 2, a.cy + 0.3), (a.cx - w / 2, a.cy + 0.3)], BLUE, 1)) for n, a, w in (("beam", left, size), ("arch", right, {other}))]'
    title = '"title": {"type": "text", "max": 10, "default": "", "label": {"en": "t", "pl": "t"}}'
    assert broken(two.format(size="min(left.w, right.w) * 0.8", other="size"), [["beam", "as wide as", "arch"]], params=title) == []
    said = broken(two.format(size="4", other="min(4, right.h * 0.6)"), [["beam", "as wide as", "arch"]], params=title)
    assert len(said) == 1 and said[0].startswith("in the compact view")


def test_a_name_that_is_not_drawn_is_told():
    assert "no picture has a part of that name" in broken('return [name_part("cup", dot((t, 0), 0.5))]', [["hand", "moves", "cup"]])[0]


# --- A thing keeps its color -------------------------------------------------------------------------------

def test_of_things_drawn_alike_none_has_a_color_that_nobody_explains():
    rows = 'white = real("#F4EBD0")\nreturn [*[line([(-2, 0.3 * k), (2, 0.3 * k)], {color}, 5) for k in range(6)], {word}dot((3 * t, -2), 0.2, white)]'
    told = lambda color, word="": [one for one in studio.moments_of(fence.load(made(rows.format(color=color, word=word), "rods that lie there")), {}) if "drawn alike" in one]      # noqa: E731
    assert len(told("ORANGE if k % 2 else white")) == 1
    assert not told("mix(white, INK, 0.3) if k % 2 else white") and not told("ORANGE if k % 2 else white", 'label("dyed rods", 0.4, ORANGE, at=(0, 3), width=4), ')


# --- What the manifest has to say ------------------------------------------------------------------------------

KIND = '"kind": {"type": "choice", "options": ["steep", "flat"], "default": "flat", "label": {"en": "slope", "pl": "stok"}}'


def test_a_new_box_names_its_choices_in_both_languages_and_says_what_touches(worker):  # noqa: F811
    picture = 'return [dot((t if p.kind == "steep" else -t, 0), 1)]'
    names = '"option_names": {"steep": {"en": "steep slope", "pl": "stromy stok"}, "flat": {"en": "flat", "pl": "płaski"}}'
    good = made(picture, "one disc alone, nothing to touch", KIND, names, '"kind"')
    ask = lambda text: worker.ask(op="check", source=text)      # noqa: E731
    reply = ask(good)
    assert reply["ok"], reply
    assert reply["manifest"]["option_names"]["steep"]["pl"] == "stromy stok" and isinstance(reply["manifest"]["links"], str)
    for part in (names, '"pl": "stromy stok"', '"flat": {"en": "flat", "pl": "płaski"}'):
        said = ask(good.replace(part, {names: '"option_names": {}', '"pl": "stromy stok"': '"pl": ""'}.get(part, '"x": {"en": "x", "pl": "x"}')))
        assert not said["ok"] and "in their own language" in said["error"] and "option_names" in said["error"], said
    for links in ("[]", "'no'", "[['a', 'kisses', 'b']]", "[['a', 'moves']]", "[['a', 'moves', 'b', 'c']]", "[['a', 'moves', 'a']]"):
        said = ask(good.replace("'one disc alone, nothing to touch'", links))
        assert not said["ok"] and said["stage"] == "load" and "links" in said["error"], said
    # A box that the learner had before is shown as it was.
    assert fence.load(source("return dot((0, 0), 1)")).manifest["id"] == "test_box"


def test_the_check_refuses_what_the_film_denies(worker):  # noqa: F811
    said = worker.ask(op="check", source=made(BELL.format(split="reach, act = t, t", width=4), [["hand", "moves", "skin"]]))
    assert not said["ok"] and said["stage"] == "render" and "before it is touched" in said["error"], said


# --- Words that do not fit -------------------------------------------------------------------------------------

def test_a_label_that_was_cut_says_how_it_would_stand_whole(worker):  # noqa: F811
    text = made('return [dot((t, -2), 0.5), label("maszynista: ciśnienie spada", 0.34, INK, at=(0, 1), width=2.6{lines})]'.replace("{lines}", ""), "one disc alone, nothing to touch")
    said = worker.ask(op="check", source=text)
    assert not said["ok"] and "lines=2" in said["error"] and "never leave out the word that says what is measured" in said["error"], said
    assert worker.ask(op="check", source=text.replace("width=2.6", "width=2.6, lines=2"))["ok"]
