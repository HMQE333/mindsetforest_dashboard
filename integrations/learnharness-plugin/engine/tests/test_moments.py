"""What the moments of a new box's film say against each other: moments.py."""

import pytest
from conftest import SHELF, source
from test_worker import worker  # noqa: F401

import fence
import studio

HEAD = '"hours": {"type": "int", "min": 0, "max": 9, "step": 1, "default": 3, "label": {"en": "h", "pl": "h"}}'
SPEC = '"degrees": {"label": {"en": "degrees", "pl": "stopnie"}}'
FACTS = 'return {"degrees": 15 * p.hours}'
PLAY = "live = Live(lambda t: self.picture(p, t), 0)\nscene.add(live)\nscene.wait(0.4)\nscene.play(live.to(3, 4, linear))"


def told(picture, animate=PLAY, **more):
    cls = fence.load(source("return self.picture(p, 3)", animate, HEAD, facts=FACTS, spec=SPEC, extra="def picture(self, p, t):\n    " + picture.replace("\n", "\n    "), **more))
    return studio.moments_of(cls, {"hours": 3})


CLOCK = 'now, steps = {}, {}\nreturn [dot((-3 + 0.7 * t, 0), 0.3), label(f"{{12 + now}}:00", 0.5, at=(0, 2), width=4), label(f"{{steps}} x 15 = {{15 * steps}}", 0.5, at=(0, -2), width=6)]'


def test_two_numbers_that_run_on_different_clocks_are_told():
    said = told(CLOCK.format("int(t + 0.5)", "int(t + 0.001)"))
    assert len(said) == 1 and "change at different moments" in said[0] and "ONE value" in said[0]
    assert told(CLOCK.format("int(t + 0.001)", "int(t + 0.001)")) == []


def test_smooth_numbers_and_numbers_that_count_other_things_are_left_alone():
    smooth = 'return [dot((-3 + t, 0), 0.3), label(f"{12 + t:.1f}", 0.5, at=(0, 2), width=4), label(f"{15 * t:.0f} deg", 0.5, at=(0, -2), width=6)]'
    assert told(smooth) == []
    other = 'return [dot((-3 + t, 0), 0.3), label(f"{int(t)} h", 0.5, at=(0, 2), width=4), label(f"{int(4 * t)} km", 0.5, at=(0, -2), width=6)]'
    assert told(other) == []


@pytest.mark.parametrize("shown, wrong", [("int(t + 0.001)", 0), ("t", 0), ("min(3, t * t / 2)", 1)])
def test_what_is_written_is_held_against_the_facts_of_the_state_shown(shown, wrong):
    number = "15 * int(t + 0.001)" if shown.startswith("int") else "15 * t"
    said = told(f'return [dot((-3 + t, 0), 0.3), label(f"{{{number}:.1f}} deg", 0.5, at=(0, 2), width=4), shows_state(hours={shown})]')
    assert len(said) == wrong and (not wrong or "the fact degrees is" in said[0])


def square(x, y, color, size=0.5):
    return f"polygon([({x} - {size}, {y} - {size}), ({x} + {size}, {y} - {size}), ({x} + {size}, {y} + {size}), ({x} - {size}, {y} + {size})], {color}, 1)"


def test_solid_things_that_go_through_each_other_are_told():
    through = told(f"return [{square('-3 + 2 * t', 0, 'BLUE')}, {square('3 - 2 * t', 0, 'GREEN')}]")
    assert len(through) == 1 and "go through each other" in through[0] and "blue" in through[0] and "green" in through[0]
    assert told(f"return [{square('-3 + 2 * t', 1.2, 'BLUE')}, {square('3 - 2 * t', 0, 'GREEN')}]") == []
    # What is on its way into something larger, or lies on it from the first, is meant.
    assert told(f"return [{square(0, 0, 'BLUE', 2)}, {square('-4 + 1.3 * t', 0, 'GREEN', 0.3)}]") == []


def test_what_leaves_its_pot_through_the_wall_is_told():
    pot = "card(Area(-2, -2, 2, 2), MUTED, PANEL)"
    said = told(f"return [{pot}, {square('0.62 * t', 0, 'YELLOW')}]")
    assert len(said) == 1 and "sticks out through the edge" in said[0]
    assert told(f"return [{pot}, {square('0.4 * t', 0, 'YELLOW')}]") == []


def test_what_the_box_itself_says_is_measured():
    parts = f'name_part("grain", {square("0.7 * t", 0, "YELLOW")}), name_part("pot", card(Area(-2, -2, 2, 2), MUTED, PANEL)), name_part("lid", {square(3.2, 0, "BLUE")})'
    said = told(f'return [{parts}, keep_inside("grain", "pot"), *keep_apart("grain", "lid")]')
    assert any("is said to stay in" in one for one in said)
    said = told(f'return [{parts.replace("0.7 * t", "0.9 * t")}, *keep_apart("grain", "lid")]')
    assert any("said to stay apart" in one for one in said)


def test_the_check_of_a_new_box_brings_it(worker):  # noqa: F811
    picture = CLOCK.format("int(t + 0.5)", "int(t + 0.001)").replace("\n", "\n    ")
    reply = worker.ask(op="check", source=source("return self.picture(p, p.hours)", PLAY.replace("live.to(3", "live.to(p.hours"), HEAD, facts=FACTS, spec=SPEC, extra="def picture(self, p, t):\n    " + picture, name="two_clocks").replace('"main": []', '"main": ["hours"]'))
    assert reply["ok"], reply
    assert any("change at different moments" in w for w in reply["table"][0]["warnings"])


def test_ours_have_none_of_it():
    for box_id in ("valve_by_itself", "shared_cost", "piano_keys", "stock_and_flow", "exchange"):
        cls = SHELF.builtin[box_id]
        assert not [one for one in studio.moments_of(cls, cls.manifest["example"]) if "different moments" in one], box_id


def test_a_reading_under_the_wrong_thing_is_told():
    far = source('return [dot((0, 3), 0.4, GREEN), card(Area(-2, -3, 2, -1.6), RED, RED), label("back: 33 %", 0.4, GREEN, at=(0, -3.4), width=4)]')
    near = far.replace("(0, -3.4)", "(0, 2.2)")
    said = [studio.example_remarks(fence.load(one)) for one in (far, near)]
    assert any("read-outs that stand under another thing" in r for r in said[0]) and not any("read-outs" in r for r in said[1])
