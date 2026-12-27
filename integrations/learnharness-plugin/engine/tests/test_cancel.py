"""A film nobody wants any more ends at its next frame, in the same worker, and leaves nothing behind."""

import json
import os
import queue
import threading
import time

import pytest
from conftest import source
from test_worker import Worker

# Slow by its own work at every frame: a fast machine films ten empty seconds in a third of one.
SLOW_BOX = source("return dot((0, 0), 1)", animate="scene.play(Live(lambda t: [dot((t, k / 200), 1) for k in range(80)][0], 0).to(3, 10))", name="slow_box")


class Talker(Worker):
    """Writes and reads apart, as the app does."""

    def __init__(self, folder):
        super().__init__(folder)
        self.lines = queue.Queue()
        threading.Thread(target=lambda: [self.lines.put(json.loads(line)) for line in self.process.stdout], daemon=True).start()

    def send(self, **message):
        self.process.stdin.write(json.dumps(message).encode() + b"\n")
        self.process.stdin.flush()

    def answer(self, seconds=20):
        return self.lines.get(timeout=seconds)


@pytest.fixture(scope="module")
def talker(tmp_path_factory):
    folder = tmp_path_factory.mktemp("boxes")
    (folder / "slow.py").write_text(SLOW_BOX)
    t = Talker(folder)
    yield t
    t.process.stdin.close()
    assert t.process.wait(10) == 0


HALVES = {"compare": {"params": {"damping": 0}, "name": "a", "other": "b"}}


@pytest.mark.parametrize("box, more, after", [
    ("slow_box", {}, 0.4), ("orbit", {"quality": "good"}, 0.5), ("orbit", {"view": "compact"}, 0.05), ("oscillator", HALVES, 0.6),
])
def test_a_running_film_stops(talker, tmp_path, box, more, after):
    out = tmp_path / "a.mp4"
    out.write_bytes(b"the film from before")
    talker.send(id=1, op="render", box=box, params={}, out=str(out), **more)
    time.sleep(after)
    begun = time.perf_counter()
    talker.send(op="cancel", target=1)
    assert talker.answer() == {"id": 1, "ok": False, "cancelled": True, "error": "cancelled"}
    assert time.perf_counter() - begun < 0.6      # about 50 ms alone; room for a busy machine
    assert os.listdir(tmp_path) == ["a.mp4"] and out.read_bytes() == b"the film from before"
    talker.send(id=2, op="frame", box="orbit", params={}, width=320)
    assert talker.answer()["ok"]
    assert talker.process.poll() is None


def test_a_waiting_request_is_answered_at_once(talker, tmp_path):
    talker.send(id=1, op="render", box="slow_box", params={}, out=str(tmp_path / "a.mp4"))
    for k in (2, 3):
        talker.send(id=k, op="render", box="orbit", params={}, out=str(tmp_path / f"{k}.mp4"))
    talker.send(op="cancel", target=2)
    first = talker.answer(2)
    assert first["id"] == 2 and first["cancelled"] is True
    talker.send(op="cancel", target=1)
    assert talker.answer(2)["cancelled"] is True
    done = talker.answer()
    assert done["id"] == 3 and done["ok"] and sorted(os.listdir(tmp_path)) == ["3.mp4"]


def test_a_check_gives_way(talker):
    talker.send(id="check", op="check", source=SLOW_BOX.replace("slow_box", "other_box"))
    time.sleep(0.7)
    talker.send(op="cancel", target="check")
    reply = talker.answer(3)
    assert reply["id"] == "check" and reply["cancelled"] is True and "stage" not in reply


def test_a_cancel_for_nobody_is_ignored(talker):
    for target in (99, None, [1], {"a": 1}, "x"):
        talker.send(op="cancel", target=target)
    talker.send(id=5, op="frame", box="orbit", params={}, width=320)
    reply = talker.answer()
    assert reply["id"] == 5 and reply["ok"]
    talker.send(op="cancel", target=5)            # already answered: the next one must not suffer
    talker.send(id=6, op="frame", box="orbit", params={}, width=320)
    reply = talker.answer()
    assert reply["id"] == 6 and reply["ok"] and talker.lines.empty()


def test_the_end_of_input_finishes_what_runs_and_drops_the_rest(tmp_path):
    t = Talker(tmp_path)
    for k in (1, 2, 3, 4):
        t.send(id=k, op="render", box="orbit", params={}, out=str(tmp_path / f"{k}.mp4"))
    time.sleep(0.2)
    t.process.stdin.close()
    assert t.process.wait(15) == 0
    assert t.answer(1)["ok"] and t.lines.empty() and os.listdir(tmp_path) == ["1.mp4"]


def test_children_cannot_touch_the_requests(tmp_path):
    """On Windows a child that inherits the handle the reading thread waits on hangs with it."""
    code = "import os, sys\nsys.argv = ['w']\nimport worker\nprint(os.read(0, 10) == b'', worker._requests.fileno() > 2, os.get_inheritable(worker._requests.fileno()), file=sys.stderr)"
    import subprocess
    import sys
    from conftest import ENGINE
    done = subprocess.run([sys.executable, "-c", code], cwd=ENGINE, input=b"secret\n", capture_output=True, timeout=30,
                          env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
    assert done.stderr.decode().split() == ["True", "True", "False"], done.stderr
