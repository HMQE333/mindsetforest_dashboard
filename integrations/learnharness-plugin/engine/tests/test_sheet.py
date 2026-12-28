"""One picture of a film, for a model that looks at it."""

import base64
import io

import pytest
import sheet
import studio
from PIL import Image
from test_worker import GOOD_BOX, worker  # noqa: F401

FROG = {"title": "Kawa", "inflow": 12}


def opened(jpeg):
    data = base64.b64decode(jpeg)
    return Image.open(io.BytesIO(data)).convert("RGB"), len(data)


def test_a_film_that_is_there_is_looked_at_and_not_drawn_again(shelf, tmp_path, monkeypatch):
    cls, path = shelf.find("stock_and_flow")[0], str(tmp_path / "f.mp4")
    seconds, p = studio.film(cls, FROG, path)
    last = studio.picture(cls, FROG, 854)[0]
    monkeypatch.setattr(studio, "film", None)
    monkeypatch.setattr(studio, "picture", None)
    jpeg, w, h, told = studio.contact_sheet(cls, FROG, path)
    image, size = opened(jpeg)
    assert size < 300_000 and 1200 <= image.width == w <= 1500 and image.height == h
    assert [m["what"] for m in told] == ["start", "middle", "end"]
    assert told[0]["at"] == 0 and 0.3 * seconds < told[1]["at"] < 0.6 * seconds and abs(told[2]["at"] - seconds) < 0.1
    found, _ = sheet.moments(path, (0, 0.5, 1), studio.HOLD)
    a, b = (list(one.resize((64, 36)).convert("L").tobytes()) for one in (found[-1][1], last))
    assert sum(abs(x - y) for x, y in zip(a, b)) / len(a) < 4, "the end of the sheet is the picture that stays"
    assert found[0][1].tobytes() != found[1][1].tobytes() != found[2][1].tobytes()


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_both_sides_of_a_comparison_are_on_it(shelf, view):
    jpeg, w, h, told = studio.contact_sheet(shelf.find("stock_and_flow")[0], FROG, view=view, compare={"params": {"inflow": 3, "title": "Herbata"}, "name": "kawa", "other": "herbata"})
    image, size = opened(jpeg)
    assert size < 300_000 and 1200 <= w <= 1500 and len(told) == 3
    assert w > 1.5 * h


def test_a_new_box_comes_with_five_moments_the_ends_of_its_slider_and_the_narrow_view(worker):  # noqa: F811
    reply = worker.ask(op="check", source=GOOD_BOX.replace('"good_box"', '"seen_box"'))
    assert reply["ok"], reply
    image, size = opened(reply["sheet"])
    assert size < 300_000 and image.width > 1200
    # The narrow film too: its first and its middle picture were seen by nobody.
    small, size = opened(reply["narrow"])
    assert size < 300_000 and small.width > 1200 and small.tobytes() != image.tobytes()
    again = worker.ask(op="sheet", box="good_box", params={}, moments=5, ends=True)
    assert again["ok"], again
    assert [m["what"] for m in again["moments"]] == ["start", "1/4 of the way", "2/4 of the way", "3/4 of the way", "end", "x = -4", "x = 4", "narrow view"]
    assert all("at" in m for m in again["moments"][:5])


def test_the_start_and_the_middle_of_five_moments_are_large():
    page = sheet.compose([(str(k), Image.new("RGB", (854, 480), (40 * k + 40, 0, 0))) for k in range(5)])
    many = {k: sum(n for n, c in page.getcolors(1 << 24) if abs(c[0] - 40 * k - 40) < 3 and c[1] < 3) for k in range(5)}
    assert min(many[0], many[2]) > 1.9 * max(many[1], many[3])


def test_what_cannot_be_looked_at_is_an_answer_and_not_an_end(worker, tmp_path):  # noqa: F811
    assert "no film" in worker.ask(op="sheet", box="good_box", params={}, film=str(tmp_path / "none.mp4"))["error"]
    (tmp_path / "bad.mp4").write_bytes(b"no film at all")
    assert "cannot be read" in worker.ask(op="sheet", box="good_box", params={}, film=str(tmp_path / "bad.mp4"))["error"]
    assert worker.ask(op="catalog")["ok"]


def test_a_slider_with_room_for_any_unit_stops_near_its_value():
    assert studio._ends({"min": -100000, "max": 100000, "wide": True}, 12) == (-48, 48)
    assert studio._ends({"min": 0, "max": 100000, "wide": True}, 12) == (0, 48)
    assert studio._ends({"min": 2, "max": 9}, 5) == (2, 9)
