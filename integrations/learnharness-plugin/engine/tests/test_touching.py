"""What a new box says about its parts is measured: whether they touch, and which way they go."""

import json

import box as kit
import fence
import pytest
import studio
from conftest import source
from test_worker import worker  # noqa: F401

ESCAPE = """
gap = {gap}
wheel = name_part("wheel", ring((0, 0), 1.5, MUTED, 4))
tip = (0, 1.5 + (gap if {when} else 0))
return [wheel, name_part("arm", line([(0, 3), tip], RED, 6)), touching("arm", "wheel")]
"""


def escape(gap=0.0, when="True"):
    body = ESCAPE.format(gap=gap, when=when).strip()
    return source(f"return self.picture(p, 1)", animate="scene.play(Live(lambda u: self.picture(p, u), 0).to(1, 2, linear))",
                  extra="def picture(self, p, u):\n" + "\n".join("    " + row for row in body.split("\n")), name="catch_box")


def test_a_gap_between_parts_that_are_said_to_touch_is_refused_with_its_size(worker):  # noqa: F811
    assert worker.ask(op="check", source=escape(0))["ok"]
    still = worker.ask(op="check", source=escape(0.3))
    assert not still["ok"] and 'touching("arm", "wheel")' in still["error"] and "gap of 0.2" in still["error"]
    passing = worker.ask(op="check", source=escape(0.3, "0.4 < u < 0.6"))        # both the first and the last picture are right
    assert not passing["ok"] and passing["stage"] == "render" and "gap of" in passing["error"]


def test_a_name_that_is_not_drawn_is_said(worker):  # noqa: F811
    reply = worker.ask(op="check", source=escape(0).replace('touching("arm", "wheel")', 'touching("arm", "rim")'))
    assert not reply["ok"] and "not in the picture" in reply["error"]


@pytest.mark.parametrize("a, b, gap", [
    (kit.line([(0, 0), (1, 0)], width=0.1), kit.line([(0, 1), (1, 1)], width=0.1), 1),
    (kit.line([(0, 0), (2, 2)]), kit.line([(0, 2), (2, 0)]), 0),                                 # they cross
    (kit.dot((0, 0), 0.2), kit.dot((1, 0), 0.3), 0.5),
    (kit.dot((0, 0), 0.05), kit.polygon([(-2, -2), (2, -2), (2, 2), (-2, 2)]), 0),              # inside
    (kit.dot((0, 0), 0.05), kit.ring((0, 0), 1, width=2), 0.94),                                  # inside a ring is not on it
    (kit.VGroup(kit.dot((-3, 0), 0.1), kit.dot((3, 0), 0.1)), kit.dot((3.5, 0), 0.1), 0.3),
])
def test_the_gap_is_the_one_that_is_seen(a, b, gap):
    assert kit.gap_between(a, b) == pytest.approx(gap, abs=0.03) == pytest.approx(kit.gap_between(b, a), abs=0.03)


def test_a_line_that_grows_ends_where_the_whole_one_does():
    path = [(0, 0), (2, 0), (2, 2)]
    assert kit.first_share(path, 1)[-1].tolist() == [2, 2] and kit.first_share(path, 0.75)[-1].tolist() == [2, 1]
    assert kit.first_share(path, 0.25).tolist() == [[0, 0], [1, 0]]
    assert kit.trim(path, 0, 1)[-1].tolist() == [2, 1], "trim cuts off lengths, not shares"


def test_the_guide_says_what_the_numbers_of_the_helpers_are():
    guide = open(studio.os.path.join(studio.HERE, "AUTHORING.md"), encoding="utf-8").read()
    assert "`trim(points, start, end)` cuts off LENGTHS" in guide
    for helper in ("first_share(", "name_part(", "touching("):
        assert helper in guide and helper[:-1] in fence.namespace()


FLOCK = """
parts = []
for k in range(6):
    way = {way}
    parts.append(dot((way * (6 * u - 3), k - 2.5), 0.15, BLUE))
return [*parts, name_part("hand", card(Area(-1 + u, 3, 0 + u, 3.5), RED, RED))]
"""


def flock(way):
    body = FLOCK.format(way=way).strip()
    return source("return self.picture(p, 1)", animate="scene.play(Live(lambda u: self.picture(p, u), 0).to(1, 2, linear))",
                  extra="def picture(self, p, u):\n" + "\n".join("    " + row for row in body.split("\n")), name="flock_box")


def test_the_check_tells_where_moving_parts_come_from_and_go(worker):  # noqa: F811
    first = worker.ask(op="check", source=flock("1"))["table"][0]
    hand = first["moves"][0]
    assert hand["part"] == "hand" and hand["from"][0] < hand["middle"][0] < hand["to"][0] and hand["seconds"][0] <= 0.1 and hand["seconds"][1] == 2
    assert len([m for m in first["moves"] if "small blue" in m["part"]]) == 6
    assert not any("mirrored" in w for w in first["warnings"])
    turned = worker.ask(op="check", source=flock("-1 if k < 3 else 1"))["table"][0]
    assert any("3 go to the left and 3 to the right" in w for w in turned["warnings"])


def test_a_hold_that_nobody_measured_is_named(worker):  # noqa: F811
    held = escape(0).replace('"en": "s"', '"en": "the arm holds the wheel"')
    assert not any("which parts touch" in w for w in worker.ask(op="check", source=held)["table"][0]["warnings"])
    assert worker.ask(op="check", source=held)["table"][0]["touching"][0]["parts"] == ["arm", "wheel"]
    silent = held.replace(', touching("arm", "wheel")', "")
    assert any('"holds"' in w and "which parts touch" in w for w in worker.ask(op="check", source=silent)["table"][0]["warnings"]), json.dumps(silent)


# --- What only a close look at the film shows ------------------------------------------------------------

BALL = """
cup = line([(-2, 0), (2, 0)], MUTED, 6)
parts = [cup, line([(-3, 2), (3, 2)], BLUE, 4), name_part("ball", dot((-1 + 2 * u, {height}), 0.3, YELLOW))]
{more}
return parts
"""


def film_of(text, extra="", **kind):
    params = '"brakes": {"type": "number", "min": 0, "max": 10, "step": 1, "default": 0, "label": {"en": "brakes", "pl": "hamuje"}}'
    code = source("return self.picture(p, 1)", animate="scene.play(Live(lambda u: self.picture(p, u), 0).to(1, 2, linear))", params=params, facts='return {"size": p.brakes}',
                  extra="def picture(self, p, u):\n" + "\n".join("    " + row for row in text.strip().split("\n")), name="ball_box").replace('"main": []', '"main": ["brakes"]')
    return code


@pytest.mark.parametrize("height, more, found", [
    ("0.33", "", None),                                                      # it rolls along
    ("0.33 + 0.5 * u", "", "hangs in the air"),
    ("0.33 + 0.5 * u", 'parts.append(in_air("ball"))', None),               # it is meant to
    ("0.33 + 0.5 * u * (p.brakes > 5)", "", "with brakes = 10")])          # not in the example, but at the end of the slider
def test_what_lay_on_something_does_not_hang_in_the_air(height, more, found):
    told = studio.side_faults(fence.load(film_of(BALL.format(height=height, more=more))))
    assert told == [] if found is None else len(told) == 1 and found in told[0] and '"ball"' in told[0] and "0.5" in told[0], told


@pytest.mark.parametrize("way, found", [
    ("3 * u - 1.5", False), ("3 * u - 1.5 + (1 if u > 0.5 else 0)", True), ("-1.5 if u < 0.5 else 1.5", False),       # moves; moves and leaps; a mark that goes to the next place
    ("-1.5 + 3 * smooth(min(max(u - 0.5, 0) / 0.3, 1))", False)])                                                       # quick, but seen
def test_a_leap_between_two_pictures_is_told_with_its_moment(way, found):
    told = studio.side_faults(fence.load(film_of(f"return [ring(({way}, 0), 0.4, ORANGE, 5)]")))
    assert bool(told) == found, told
    if found:
        assert len(told) == 1 and "an orange line" in told[0] and "from the picture at 1.0 s" in told[0]


def test_a_new_box_is_looked_at_right_around_its_great_change_and_in_the_narrow_view(worker):  # noqa: F811
    jerk = film_of('at = 0.3 if u < 0.6 else 1.2\nreturn [dot((3 * u, at), 0.3, YELLOW), label("STOP" if u >= 0.6 else "goes on", 0.4, INK, at=(0, -2), width=4)]')
    cls = fence.load(jerk)
    *_, told = studio.contact_sheet(cls, {}, generated=True)
    near = [m["at"] for m in told if m["what"] == "close"]
    assert len(near) == 4 and near[1] <= 1.2 + 0.05 <= near[2] + 0.05 and near[-1] - near[0] < 0.7 and told[-1]["what"] == "narrow view"
    # A comparison is looked at in the same way, and one of ours, which is known, stays as short as it was.
    *_, both = studio.contact_sheet(cls, {}, generated=True, compare={"params": {"brakes": 5}, "name": "a", "other": "b"})
    assert [m["what"] for m in both].count("close") == 4 and both[-1]["what"] == "narrow view"
    assert len(studio.contact_sheet(studio.Shelf().builtin["bars"], {})[3]) == 3
    assert worker.ask(op="check", source=jerk)["ok"]


SIDES = """
left, right = BODY.{cut}
return [label("meadow", 0.4, GREEN, at=left.center, width=3), label("lawn", 0.4, YELLOW, at=right.center, width=3), label({word}, 0.36, INK, at=(0, -3.6), width=9)]
"""


@pytest.mark.parametrize("cut, word, found", [("split(0.5, 0.2)", '"Po prawej gleba chudnie"', True), ("split(0.5, 0.2)", '"On the right it dries"', True), ("split(0.5, 0.2)", '"The lawn dries, right?"', False),
                                              ("columns(2, 0.2)", '"Po prawej gleba chudnie"', False)])
def test_words_of_place_must_hold_in_both_views(cut, word, found):
    cls = fence.load(film_of(SIDES.format(cut=cut, word=word)))
    told = [w for w in studio.example_remarks(cls) if "narrow view the parts stand" in w]
    assert bool(told) == found
    assert studio.fact_rows(cls, [{}], True, words=True)[0]["turned"] is cut.startswith("split")
