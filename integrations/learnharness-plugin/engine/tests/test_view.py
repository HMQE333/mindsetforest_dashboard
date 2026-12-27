"""Two views, and words that can be read in both: 11 px or more where the picture is shown, nothing over
anything else, nothing outside. Measured on the shapes that are drawn, not on what a box says about itself."""

import json
import math
import os
import re
import shutil
import subprocess

import numpy as np
import pytest
from conftest import ENGINE, SHELF, source
from PIL import Image

import box as kit
import fence
import headless
import studio
import text as type_
from tools.look import PHONE, stretched

IDS = sorted(SHELF.builtin)
PLUGIN = os.path.join(ENGINE, "..")


def polish_examples():
    node, file = shutil.which("node"), os.path.join(PLUGIN, "src", "backend", "board", "examples-pl.ts")
    if not node or not os.path.isfile(file):
        return {}
    script = f"import {{ pathToFileURL }} from 'node:url'; const m = await import(pathToFileURL({json.dumps(os.path.abspath(file))}).href); console.log(JSON.stringify(m.EXAMPLES_PL))"
    done = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, encoding="utf-8", timeout=30)
    return json.loads(done.stdout) if done.returncode == 0 else {}


POLISH = polish_examples()


@pytest.fixture(autouse=True)
def wide_again():
    yield
    assert kit._view == "wide", "a picture left the kit in another view"
    kit.set_view("wide")


def words_in(parts):
    return [m for part in parts for m in part.get_family() if isinstance(m, kit.Label) and len(m.submobjects)]


def cases(cls):
    m = cls.manifest
    polish = {**m["example"], **POLISH.get(m["id"], {})}
    example, *ends = studio.extremes(m)
    yield "default", {}, True
    yield "example", example, True
    yield "Polish example", polish, True
    for name, end in zip(("lowest", "highest"), ends):
        yield name, end, False
        yield f"Polish, {name}", {**polish, **end}, False
    yield "long words", stretched(m), False
    if ends:
        yield "long words, highest", {**stretched(m), **ends[-1]}, False


@pytest.mark.parametrize("view", ["wide", "compact"])
@pytest.mark.parametrize("box_id", IDS)
def test_every_word_can_be_read(box_id, view):
    cls, wrong = SHELF.builtin[box_id], []
    for name, params, whole in cases(cls):
        with studio.seen_in(cls, view):
            try:
                parts = studio._parts(cls, kit.normalize(cls.manifest, params))
            except ValueError as err:
                assert "above zero" in str(err) or "nothing" in str(err), err   # scale_ladder without a positive number
                continue
            wrong += [f"{name}: {problem}" for problem in kit.picture_problems(parts, strict=True, whole=whole)]
            # The rule again, without the kit's help: 11 px where this view is at its narrowest.
            pixels = PHONE[view] / kit.FRAMES[view][0]
            wrong += [f"{name}: {w.text!r} is {w.seen_size() * pixels:.1f} px" for w in words_in(parts) if w.seen_size() * pixels < 10.9]
    assert not wrong, "\n".join(wrong)


# --- The kit -------------------------------------------------------------------------------------

def test_words_never_get_too_small():
    for view, least in (("wide", 0.30), ("compact", 0.33)):
        kit.set_view(view)
        for asked in (0.1, 0.22, 0.3, 0.34, 0.5):
            for width in (None, 0.8, 3):
                for lines in (1, 2):
                    mob = kit.label("nadzwyczajnie długie słowa", asked, width=width, lines=lines, smallest=0.1)
                    assert mob.size >= least - 1e-9 and mob.seen_size() == pytest.approx(mob.size)
                    assert width is None or mob.get_width() <= width + 0.03
        assert kit.label("a", 0.5).size == pytest.approx(0.5 if view == "wide" else 0.575)
        assert kit.text_width("Zażółć", 0.4) == pytest.approx(kit.label("Zażółć", 0.4).get_width(), abs=0.06)
        assert kit.formula("x", 0.2).size >= least
    kit.set_view("wide")


def test_cut_and_scaled_words_are_noticed():
    assert kit.label("a very long sentence", 0.34, width=1).cut and not kit.label("short", 0.34, width=3).cut
    assert not kit.label("and so on…", 0.34, width=3).cut
    assert kit.reading("a very long name", "42 kg", width=2).cut and not kit.reading("name", "42 kg", width=4).cut
    small = kit.label("words", 0.34).scale(0.5)
    assert "too small" in kit.picture_problems([small], strict=True)[0] and not kit.picture_problems([small])
    assert "cut" in kit.picture_problems([kit.label("a very long sentence", width=1)], whole=True)[0]
    turned = kit.label("words", 0.34).rotate(math.pi / 2)
    assert not kit.picture_problems([turned], strict=True)


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_tick_numbers_stay_apart(view):
    kit.set_view(view)
    for x in ((0, 10), (0, 1), (0, 123456), (-0.004, 0.004), (1e6, 2.3e6), (-1e10, 1e10), (0, 0.00012)):
        for area in (kit.BODY, *kit.BODY.split(0.5, 0.4), kit.Area(0, 0, 3.5, 2.5)):
            plot = kit.Plot(area, x, x, "nazwa osi", "druga nazwa")
            assert kit.picture_problems([plot.mob], strict=True) == [], (x, area.w)
    kit.set_view("wide")


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_a_long_title_fits_its_strip(view):
    kit.set_view(view)
    text = ("Dlaczego kawa wypita po południu nie pozwala zasnąć aż do późnej nocy, serio")[:70]
    mob = kit.title(text)
    assert not mob.cut and kit.picture_problems([mob], strict=True) == []
    assert mob.get_bottom()[1] >= kit.BODY.y1 - 0.02
    kit.set_view("wide")


def test_legend_takes_a_second_row_when_it_has_the_height():
    kit.set_view("compact")
    entries = [("dawka przyjęta rano", kit.BLUE), ("dawka przyjęta wieczorem", kit.YELLOW)]
    tall = kit.legend(entries, kit.Area(-4, 0, 4, 1))
    assert not any(m.cut for m in tall if isinstance(m, kit.Label)) and kit.picture_problems([tall], strict=True) == []
    kit.set_view("wide")


# --- Frames, halves, films -----------------------------------------------------------------------

EDGES = source("return [line([(-FRAME_X, 0), (FRAME_X, 0)], RED, 6), label('ok', at=(0, 1))]", name="edges")
NARROW = source("a, b = body(p).split(0.5)\nreturn [title(p.title), card(a), card(b), label('stos' if narrow() else 'obok', at=a.center, width=a.w)]",
                params='"title": {"type": "text", "max": 9, "default": "", "label": {"en": "t", "pl": "t"}}', name="stacked")
OLD = source("return [line([(-6.5, -3), (6.5, -3)], RED, 6), label('szeroko', at=(5, 1))]", name="old_box")


def test_the_picture_has_the_shape_of_its_view(shelf):
    cls = shelf.builtin["orbit"]
    assert studio.picture(cls, {}, 640)[0].size == (640, 360)
    assert studio.picture(cls, {}, 326, view="compact")[0].size == (326, 272)
    with pytest.raises(ValueError):
        studio.picture(cls, {}, view="tall")


def red_reach(image):
    red = (np.asarray(image).astype(int) @ [1, -1, -1]) > 60
    columns = np.nonzero(red.any(0))[0]
    return (columns[0] / image.width, (columns[-1] + 1) / image.width) if len(columns) else None


@pytest.mark.parametrize("view", ["wide", "compact"])
def test_nothing_is_squashed_or_clipped(view):
    """The numbers of the frame live in five places; the two ends of a line show if one was forgotten."""
    lo, hi = red_reach(studio.picture(fence.load(EDGES), {}, 640, True, view=view)[0])
    assert lo < 0.01 and hi > 0.99
    ball = fence.load(source("return dot((0, 0), 2, RED)"))
    image = studio.picture(ball, {}, 640, True, view=view)[0]
    red = (np.asarray(image).astype(int) @ [1, -1, -1]) > 60
    across, high = red.any(0).sum(), red.any(1).sum()
    assert abs(across - high) <= 2 and across == pytest.approx(4 * image.height / 8, abs=3)


def test_a_box_can_stack_its_parts():
    cls = fence.load(NARROW)
    for view, word in (("wide", "obok"), ("compact", "stos")):
        with studio.seen_in(cls, view):
            assert [m.text for m in words_in(studio._parts(cls, kit.normalize(cls.manifest, {})))] == [word]


def test_a_box_from_before_is_shown_whole_in_the_compact_view(tmp_path):
    cls = fence.load(OLD)
    wide, compact = (studio.picture(cls, {}, 640, True, view=v)[0] for v in ("wide", "compact"))
    assert compact.size == (640, 534)
    a, b = red_reach(wide), red_reach(compact)
    assert a == pytest.approx(b, abs=0.01) and a[0] > 0
    studio.film(cls, {}, str(tmp_path / "a.mp4"), generated=True, view="compact")
    assert last_picture(tmp_path / "a.mp4").size == (720, 600)
    with pytest.raises(ValueError, match="compact"):
        studio.picture(cls, {}, 640, True, strict=True, view="compact")


COMPARE = {"params": {"damping": 0}, "name": "z tarciem", "other": "bez tarcia"}


def test_the_rule_for_comparing_is_the_page_s():
    m = {"ghost": ["a", "b"]}
    assert [kit.compare_mode(m, c) for c in (None, {"params": {"a": 1}}, {"params": {"a": 1, "c": 2}}, {"params": {}})] == [None, "ghost", "halves", "halves"]
    file = os.path.join(PLUGIN, "src", "shared", "picture.ts")
    if os.path.isfile(file):
        text = open(file, encoding="utf-8").read()
        assert re.search(r"NAME_STRIP = ([\d.]+)", text)[1] == str(studio.STRIP)
        assert re.search(r"compact: \{ w: ([\d.]+), h: 8 \}", text)[1] == str(kit.FRAMES["compact"][0]) and "128 / 9" in text
        assert f"WIDE_FROM = {PHONE['wide']}" in text


@pytest.mark.parametrize("view, size", [("wide", (640, 292)), ("compact", (640, 1176))])
def test_two_halves(shelf, view, size, monkeypatch):
    cls = shelf.builtin["oscillator"]
    monkeypatch.setitem(cls.manifest, "ghost", [])
    image, p = studio.picture(cls, {"damping": 0.5}, 640, view=view, compare=COMPARE)
    assert image.size == size and p["damping"] == 0.5
    # "This" is the second one, and each half is exactly the box's own compact picture.
    w = 320 if view == "wide" else 640
    own = np.asarray(studio.picture(cls, {"damping": 0.5}, w, view="compact")[0]).astype(int)
    half = np.asarray(image.crop((image.width - w, image.height - own.shape[0], image.width, image.height))).astype(int)
    assert np.abs(half - own)[:, 4:-4].mean() < 0.5
    assert image.width / image.height == pytest.approx(19.2 / 8.8 if view == "wide" else 9.6 / 17.6, abs=0.01)


def test_both_halves_know_each_other(shelf, monkeypatch):
    cls, seen = shelf.builtin["oscillator"], []
    build = cls.build
    monkeypatch.setattr(cls, "build", lambda self, p: seen.append((p["damping"], self.versus)) or build(self, p))
    for ghost in ([], ["damping"]):
        monkeypatch.setitem(cls.manifest, "ghost", ghost)
        seen.clear()
        studio.picture(cls, {"damping": 0.5}, 320, compare=COMPARE)
        got = [(own, v.p["damping"], v.name, v.other, v.halves) for own, v in seen[-2:]]       # before them each was looked at for its axes
        assert got == ([(0.5, 0, "z tarciem", "bez tarcia", False)] if ghost else
                       [(0, 0.5, "bez tarcia", "z tarciem", True), (0.5, 0, "z tarciem", "bez tarcia", True)])


def last_picture(path, back=0.1, info=None):
    seconds = film_info(path)[2]
    out = str(path) + ".png"
    subprocess.run([headless.ffmpeg_path(), "-y", "-loglevel", "error", "-ss", f"{seconds - back:.3f}", "-i", str(path), "-frames:v", "1", out], check=True)
    return Image.open(out).convert("RGB")


def film_info(path):
    text = subprocess.run([headless.ffmpeg_path(), "-i", str(path)], capture_output=True, text=True).stderr
    w, h = map(int, re.search(r"yuv420p.*?(\d{3,4})x(\d{3,4})", text).groups())
    a, b, c = re.search(r"Duration: (\d+):(\d+):([\d.]+)", text).groups()
    return w, h, int(a) * 3600 + int(b) * 60 + float(c)


@pytest.mark.parametrize("view, compare, size", [
    ("compact", None, (720, 600)), ("wide", COMPARE, (1152, 528)), ("compact", COMPARE, (576, 1056)),
])
def test_films_end_in_the_picture(shelf, tmp_path, view, compare, size, monkeypatch):
    cls = shelf.builtin["oscillator"]
    monkeypatch.setitem(cls.manifest, "ghost", [])
    out = tmp_path / "ż" / "a.mp4"
    seconds, p = studio.film(cls, {}, str(out), view=view, compare=compare)
    w, h, long = film_info(out)
    assert (w, h) == size == studio.film_size(cls.manifest, "draft", view, compare) and long == pytest.approx(seconds, abs=0.05)
    assert open(out, "rb").read(4096).index(b"moov") < 200
    still, _ = studio.picture(cls, p, w, view=view, compare=compare)
    assert still.size == size
    assert np.abs(np.asarray(last_picture(out)).astype(int) - np.asarray(still).astype(int)).mean() < 4
    assert os.listdir(out.parent) == ["a.mp4", "a.mp4.png"] or sorted(os.listdir(out.parent)) == ["a.mp4", "a.mp4.png"]


def test_a_shorter_half_waits_for_the_longer(shelf, tmp_path):
    cls = fence.load(source("return dot((0, 0), 1, RED)", params='"t": {"type": "number", "min": 0.2, "max": 3, "step": 0.1, "default": 0.5, "label": {"en": "t", "pl": "t"}}',
                            animate="scene.play(Live(lambda s: dot((0, 0), 0.2 + s, RED), 0).to(0.8, p.t))"))
    out = str(tmp_path / "a.mp4")
    seconds, _ = studio.film(cls, {}, out, generated=True, view="wide", compare={"params": {"t": 3}, "name": "short", "other": "long"})
    assert seconds == pytest.approx(3.8, abs=0.05)
    image = np.asarray(last_picture(out)).astype(int) @ [1, -1, -1] > 60
    assert image[:, :570].any() and image[:, 582:].any()


@pytest.mark.slow
@pytest.mark.parametrize("box_id", IDS)
def test_compact_film(box_id, tmp_path):
    cls = SHELF.builtin[box_id]
    out = tmp_path / "a.mp4"
    seconds, p = studio.film(cls, cls.manifest["example"], str(out), view="compact")
    assert 3 <= seconds <= 7.5 and film_info(out)[:2] == (720, 600)
    still = np.asarray(studio.picture(cls, p, 720, view="compact")[0]).astype(int)
    for back in (0.1, (round(studio.HOLD * 24) + 1) / 24 + 0.005):
        assert np.abs(np.asarray(last_picture(out, back)).astype(int) - still).mean() < 4


def test_clipping_holds_in_the_compact_view_too(shelf, monkeypatch):
    """The macOS trap of test_boxes.py: each pass draws only the region it touches."""
    draw = lambda c: np.asarray(studio.picture(c, c.manifest["example"], 720, view="compact")[0]).astype(int)  # noqa: E731
    clipped = {i: draw(c) for i, c in shelf.builtin.items()}
    monkeypatch.setattr(headless.BoardCamera, "_scissor", lambda self, box, width, height: (0, 0, width, height))
    assert not [i for i, c in shelf.builtin.items() if (np.abs(clipped[i] - draw(c)).max(2) > 90).sum() > 60]


def test_views_can_alternate(shelf):
    """One process draws for the panel and the window in turn; nothing of one may stay in the other."""
    cls = shelf.builtin["function_plot"]
    first = [np.asarray(studio.picture(cls, {}, 640, view=v)[0]) for v in ("wide", "compact")]
    again = [np.asarray(studio.picture(cls, {}, 640, view=v)[0]) for v in ("wide", "compact")]
    assert all((a == b).all() for a, b in zip(first, again))
    assert type_._floor == type_.TYPE["wide"][1] and kit.BODY.x1 == 6.7
