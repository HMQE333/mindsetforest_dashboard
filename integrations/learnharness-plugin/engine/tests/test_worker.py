"""The protocol, spoken to a real worker process."""

import base64
import json
import os
import subprocess
import sys
import time

import pytest
from conftest import ENGINE, source

BAD_BOX = source("import os\nreturn os", name="bad_box")
X = '"x": {"type": "number", "min": -4, "max": 4, "step": 0.1, "default": 0, "label": {"en": "x", "pl": "x"}}'
GOOD_BOX = source("return [title('ok'), dot((p.x, 0), 0.5, BLUE)]", animate="scene.play(reveal(self.build(p), 3.0))", name="good_box",
                  params=X, facts='return {"place": p.x}', spec='"place": {"label": {"en": "place", "pl": "miejsce"}}').replace('"main": []', '"main": ["x"]')


class Worker:
    def __init__(self, folder, *more):
        env = {k: v for k, v in os.environ.items() if k != "DISPLAY"}
        self.process = subprocess.Popen([sys.executable, os.path.join(ENGINE, "worker.py"), "--user-boxes", str(folder), *more],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, cwd="/")
        self.ready = json.loads(self.process.stdout.readline())
        self.next = 0

    def raw(self, data: bytes):
        self.process.stdin.write(data + b"\n")
        self.process.stdin.flush()
        return json.loads(self.process.stdout.readline())

    def ask(self, **message):
        self.next += 1
        reply = self.raw(json.dumps({"id": self.next, **message}).encode())
        assert reply["id"] == self.next
        return reply


@pytest.fixture(scope="module")
def worker(tmp_path_factory):
    folder = tmp_path_factory.mktemp("boxes")
    (folder / "bad.py").write_text(BAD_BOX)
    (folder / "good.py").write_text(GOOD_BOX)
    w = Worker(folder)
    w.folder = folder
    yield w
    w.process.stdin.close()
    assert w.process.wait(10) == 0


def test_ready_and_catalog(worker):
    assert worker.ready["ready"] is True and worker.ready["manim"].startswith("1.7")
    reply = worker.ask(op="catalog")
    assert reply["ok"] and len(reply["boxes"]) == worker.ready["boxes"]
    origins = {b["id"]: b["origin"] for b in reply["boxes"]}
    assert origins["good_box"] == "user" and origins["orbit"] == "builtin" and "bad_box" not in origins
    assert "imports are not allowed" in reply["problems"]["bad.py"]


def test_frame(worker):
    reply = worker.ask(op="frame", box="orbit", params={"eccentricity": 7, "x": 1}, width=640)
    assert reply["ok"] and base64.b64decode(reply["jpeg"])[:2] == b"\xff\xd8"
    assert reply["params"]["eccentricity"] == 0.85 and "x" not in reply["params"] and reply["ms"] >= 0


def test_the_language_of_a_request_and_the_words_of_a_new_box(worker):
    row = {"names": ["a", "b"], "values": [1.5, 109200]}
    pl, en = (worker.ask(op="frame", box="bars", params=row, width=640, lang=lang)["jpeg"] for lang in ("pl", "en"))
    assert pl != en and en == worker.ask(op="frame", box="bars", params=row, width=640)["jpeg"]
    reply = worker.ask(op="check", source=source("return [title('ok'), label(f'{p.x:.1f} min', at=(0, 1), width=4), dot((p.x / 9, 0), 0.5, BLUE)]", animate="scene.play(reveal(self.build(p), 3.0))", name="other_box",
                       params='"x": {"type": "number", "min": 0, "max": 9, "step": 0.1, "default": 4.6, "label": {"en": "x", "pl": "x"}}', facts='return {"size": p.x}').replace('"main": []', '"main": ["x"]'), lang="pl")
    assert reply["ok"], reply
    assert reply["texts"] == ["ok", "4,6 min"]


def test_live_frames_are_fast(worker):
    times = []
    for k in range(20):
        start = time.perf_counter()
        assert worker.ask(op="frame", box="feedback_loop", params={"gain": 0.1 + k / 20}, width=854)["ok"]
        times.append(time.perf_counter() - start)
    assert sorted(times)[10] < 0.5  # 60 ms alone on four cores; the bound leaves room for a busy machine


def test_render(worker, tmp_path):
    out = str(tmp_path / "deep" / "żółw.mp4")
    reply = worker.ask(op="render", box="bars", params={}, quality="draft", out=out)
    assert reply["ok"] and reply["path"] == out and os.path.getsize(out) > 5000 and reply["seconds"] > 3
    reply = worker.ask(op="render", box="good_box", params={}, quality="good", out=str(tmp_path / "b.mp4"))
    assert reply["ok"]


def test_errors_do_not_kill_it(worker):
    for request, word in (({"op": "frame", "box": "nope"}, "no box"), ({"op": "dance"}, "unknown op"), ({}, "unknown op"),
                          ({"op": "render", "box": "orbit", "out": "relative.mp4"}, "absolute"),
                          ({"op": "render", "box": "orbit", "out": "/tmp/x.exe"}, ".mp4"),
                          ({"op": "render", "box": "orbit", "quality": "huge", "out": "/tmp/x.mp4"}, "quality"),
                          ({"op": "render", "box": "orbit", "out": os.path.join(ENGINE, "worker.py", "x.mp4")}, ""),
                          ({"op": "frame", "box": "function_plot", "params": {"expression": "import os"}}, "expression"),
                          ({"op": "check", "source": None}, "source")):
        reply = worker.ask(**request)
        assert reply["ok"] is False and word in reply["error"], reply
    for garbage in (b"garbage", b"[1]", b"\xff\xfe", b'{"id": 1, "op": '):
        assert worker.raw(garbage)["ok"] is False
    assert worker.ask(op="frame", box="orbit")["ok"]


def test_check(worker):
    good = worker.ask(op="check", source=GOOD_BOX.replace("good_box", "fresh_box"))
    assert good["ok"] and good["manifest"]["id"] == "fresh_box" and good["jpeg"]
    small = worker.ask(op="check", source=source("return ring((0, 0), 1)", facts='return {"size": 1}', name="small_box"))
    assert small["ok"] and "at least a third" in small["table"][0]["warnings"][0]
    for text, stage in ((BAD_BOX, "fence"), ("class (", "fence"), (GOOD_BOX.replace("good_box", "orbit"), "load"),
                        (GOOD_BOX.replace('"max": 4', '"max": -9'), "load"),
                        (source("return dot((undefined_later, 0))\nundefined_later = 1"), "frame"),
                        (source("return []"), "frame"), (source("return dot((9, 0), 1)"), "frame"),
                        (source("return [label('one'), label('two')]"), "frame"),
                        (source(animate="scene.play(Live(lambda t: 1 / 0, 0).to(1, 1))"), "render"),
                        (source(animate="scene.wait(5)\nscene.wait(5)\nscene.wait(5)"), "render")):
        reply = worker.ask(op="check", source=text)
        assert reply["ok"] is False and reply["stage"] == stage, (stage, reply)


def test_reload(worker):
    (worker.folder / "new.py").write_text(GOOD_BOX.replace("good_box", "new_box"))
    before = worker.ask(op="catalog")
    assert worker.ask(op="reload")["boxes"] == len(before["boxes"]) + 1
    assert worker.ask(op="frame", box="new_box", params={"x": 2})["ok"]


def test_box_that_prints_nothing_breaks_nothing(worker):
    """Anything written to file descriptor 1 by a library goes to stderr, so every reply parses."""
    assert worker.ask(op="frame", box="flow_field")["ok"]


@pytest.mark.slow
@pytest.mark.skipif(os.name != "posix", reason="kill timer needs SIGALRM here")
def test_hang_in_one_c_call_ends_the_process(tmp_path):
    """sum over a huge generator can be interrupted; a single C call cannot, and then the worker goes down by itself."""
    code = '''
import sys, time
sys.path.insert(0, %r)
import fence
with fence.limits(0.2):
    time.sleep(60)
''' % ENGINE
    start = time.time()
    done = subprocess.run([sys.executable, "-c", code.replace("import fence", "import fence; fence.GRACE = 0.5")], capture_output=True)
    assert done.returncode != 0 and time.time() - start < 10


def test_closing_stdin_ends_it(tmp_path):
    w = Worker(tmp_path)
    w.process.stdin.close()
    assert w.process.wait(10) == 0


def test_downloaded_mesa_is_loaded_first_and_by_its_path(monkeypatch, tmp_path):
    """Only the call can be checked here; that Windows then draws with it is a job for the Windows CI."""
    import ctypes

    import headless
    seen = []
    monkeypatch.setattr(ctypes, "WinDLL", lambda path, winmode=0: seen.append((path, winmode)), raising=False)
    monkeypatch.delenv("GALLIUM_DRIVER", raising=False)
    monkeypatch.setenv("LH_SOFTWARE_GL", str(tmp_path))
    if os.name != "nt":
        headless._software_gl()
        assert seen == []
    monkeypatch.setattr(headless.os, "name", "nt")
    headless._software_gl()
    monkeypatch.undo()
    assert seen == [(os.path.join(str(tmp_path), "opengl32.dll"), 8)]


def test_a_picture_can_be_asked_for_in_either_view(worker, tmp_path):
    for view, size in ((None, (640, 360)), ("wide", (640, 360)), ("compact", (640, 534))):
        reply = worker.ask(op="frame", box="good_box", params={}, width=640, **({"view": view} if view else {}))
        assert reply["ok"] and (reply["width"], reply["height"]) == size
    reply = worker.ask(op="render", box="orbit", params={}, view="compact", out=str(tmp_path / "a.mp4"))
    assert reply["ok"] and (reply["width"], reply["height"]) == (720, 600)
    for wrong in ({"view": "tall"}, {"compare": 5}, {"compare": {"name": "x"}}):
        assert worker.ask(op="frame", box="orbit", params={}, **wrong)["ok"] is False
    reply = worker.ask(op="frame", box="orbit", params={}, width=640, compare={"params": {"pull_name": "x", "eccentricity": 0.1}})
    assert reply["ok"] and reply["width"] == 640
