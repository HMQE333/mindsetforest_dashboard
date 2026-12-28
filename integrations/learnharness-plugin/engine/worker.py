"""The board engine: JSON lines on stdin, one JSON line back per request. See DESIGN.md, Engine contract.

    python worker.py --user-boxes <folder> [--packs <folder>]

`--packs` names another folder of extra packs than packs/ beside this file; tests use it.

Only protocol JSON may reach stdout, and manimgl, ffmpeg and GL drivers all like to print, so the
first thing that happens here, before any import, is that file descriptor 1 becomes stderr.

Drawing happens in the main thread, one request after another. A second thread reads the requests, so
that a `cancel` is seen while something is being drawn.
"""

import atexit
import json
import os
import sys
import threading
from collections import deque

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
os.dup2(2, 1)
# A thread waits on the requests all the time. On Windows a child process that inherited that same handle
# would hang, so no child can: they get an empty input.
_requests = os.fdopen(os.dup(0), "rb")
_nothing = os.open(os.devnull, os.O_RDONLY)
os.dup2(_nothing, 0)
os.close(_nothing)
sys.stdout = sys.stderr
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def _keep_the_package_clean():
    """The app refuses to update a plugin whose installed files changed. Python may keep compiled files
    of manimgl and the rest beside them, in the private environment, but none here."""
    from importlib.machinery import SourceFileLoader
    write = SourceFileLoader.set_data

    def set_data(self, path, data, **options):
        if not os.path.abspath(path).startswith(HERE + os.sep):
            write(self, path, data, **options)

    SourceFileLoader.set_data = set_data


_keep_the_package_clean()


_sending = threading.Lock()


def send(message: dict) -> None:
    line = json.dumps(message, ensure_ascii=False, allow_nan=False) + "\n"
    with _sending:
        _protocol.write(line)
        _protocol.flush()


class Inbox:
    """Requests in the order they came. A waiting one that is cancelled is answered at once, from the
    reading thread; the running one learns it from `wanted`, which every frame asks."""

    def __init__(self, lines):
        self.lines, self.changed = lines, threading.Condition()
        self.waiting, self.running, self.cancelled, self.ended = deque(), None, False, False

    def read(self) -> None:
        try:
            for text in self.lines:
                if not text.strip():
                    continue
                try:
                    request = json.loads(text.decode("utf-8"))
                    if not isinstance(request, dict):
                        raise ValueError("a request must be a JSON object")
                except Exception as err:
                    request = err
                if isinstance(request, dict) and request.get("op") == "cancel":
                    self.cancel(request.get("target"))
                    continue
                with self.changed:
                    self.waiting.append(request)
                    self.changed.notify()
        except (OSError, ValueError):
            pass
        with self.changed:      # nobody is left to answer: finish what runs, drop the rest
            self.ended = True
            self.waiting.clear()
            self.changed.notify()

    def cancel(self, target) -> None:
        if target is None:
            return
        with self.changed:
            if self.running is not None and self.running.get("id") == target:
                self.cancelled = True
                return
            found = next((r for r in self.waiting if isinstance(r, dict) and r.get("id") == target), None)
            if found is None:
                return
            self.waiting.remove(found)
        try:
            send(cancelled(target))
        except OSError:
            pass

    def next(self):
        """The next request, an exception for a line that was none, or None at the end."""
        with self.changed:
            self.running, self.cancelled = None, False
            while not self.waiting and not self.ended:
                self.changed.wait()
            if not self.waiting:
                return None
            request = self.waiting.popleft()
            self.running = request if isinstance(request, dict) else None
            return request


def cancelled(request_id) -> dict:
    return {"id": request_id, "ok": False, "cancelled": True, "error": "cancelled"}


def _folder(argv, option) -> "str | None":
    if option in argv:
        at = argv.index(option) + 1
        if at < len(argv):
            return os.path.abspath(argv[at])
    return None


def main() -> int:
    folder, extra = _folder(sys.argv[1:], "--user-boxes"), _folder(sys.argv[1:], "--packs")
    try:
        import fence
        import headless
        import studio
        headless.gl_context()
        shelf = studio.Shelf(folder, extra) if extra else studio.Shelf(folder)
        # The first picture compiles shaders and loads fonts: pay for that before anybody waits.
        studio.jpeg(studio.picture(shelf.builtin["function_plot"], {})[0])
        headless.ffmpeg_path()
    except Exception as err:
        send({"ready": False, "error": f"{type(err).__name__}: {err}"[:600]})
        return 1
    send({"ready": True, "manim": headless.MANIM_VERSION, "boxes": len(shelf.ids())})

    inbox = Inbox(_requests)
    headless.wanted = lambda: not inbox.cancelled
    threading.Thread(target=inbox.read, daemon=True).start()

    def handle(request: dict) -> dict:
        op = request.get("op")

        def on_kill():
            send({"id": request.get("id"), "ok": False, "error": "the box ran too long and was stopped", "fatal": True})

        if op == "catalog":
            reply = {"boxes": shelf.catalog()}
            if shelf.problems:
                reply["problems"] = shelf.problems
            return reply
        if op == "reload":
            shelf.reload()
            return {"boxes": len(shelf.ids()), "problems": shelf.problems}
        view = request.get("view") or "wide"
        if op == "frame":
            cls, generated = shelf.find(request.get("box"))
            ((image, params), ms) = studio.clock(
                studio.picture, cls, request.get("params"), request.get("width") or 854, generated, on_kill=on_kill,
                view=view, compare=request.get("compare"), theme=request.get("theme"), lang=request.get("lang"))
            return {"jpeg": studio.jpeg(image), "params": params, "width": image.width, "height": image.height, "ms": ms}
        if op == "render":
            cls, generated = shelf.find(request.get("box"))
            quality = request.get("quality") or "draft"
            ((seconds, params), ms) = studio.clock(
                studio.film, cls, request.get("params"), str(request.get("out") or ""), quality, generated, on_kill,
                view, request.get("compare"), request.get("theme"), request.get("lang"))
            width, height = studio.film_size(studio.manifest_of(cls), quality, view, request.get("compare"))
            return {"path": os.path.abspath(request["out"]), "seconds": round(seconds, 3), "params": params,
                    "width": width, "height": height, "ms": ms}
        if op == "sheet":
            cls, generated = shelf.find(request.get("box"))
            ((jpeg, width, height, shown), ms) = studio.clock(
                studio.contact_sheet, cls, request.get("params"), request.get("film"), view, request.get("compare"), request.get("theme"),
                request.get("lang"), request.get("moments"), bool(request.get("ends")), generated, on_kill)
            return {"jpeg": jpeg, "width": width, "height": height, "moments": shown, "ms": ms}
        if op == "facts":
            cls, generated = shelf.find(request.get("box"))
            many = request.get("params")
            if not isinstance(many, list) or len(many) > 200:
                raise ValueError("params must be a list of at most 200 sets of parameters")
            return {"rows": studio.fact_rows(cls, many, generated, on_kill, words=bool(request.get("words")), course=bool(request.get("course")), lang=request.get("lang"))}
        if op == "check":
            return check(request.get("source"), on_kill, request.get("lang"))
        raise ValueError(f"unknown op {op!r}")

    def check(source, on_kill, request_lang=None) -> dict:
        """A generated box must pass the fence, load, give its facts, draw its example and extremes in both views, and animate."""
        import tempfile
        import box as kit
        stage = "fence"
        try:
            fence.check(source, fence.namespace())
            stage = "load"
            with fence.limits(studio.GENERATED_SECONDS["load"], on_kill):
                cls = fence.load(source)
            if cls.manifest["id"] in shelf.builtin or cls.manifest["id"] in shelf.packs:
                raise ValueError(f"{cls.manifest['id']} is the name of a built-in box: choose another id")
            kit.check_manifest(studio.manifest_of(cls), full=True)
            kit.check_declared(studio.manifest_of(cls))
            stage = "facts"
            table = studio.fact_table(cls, True, on_kill)
            stage, image = "frame", None
            for k, params in enumerate(studio.extremes(studio.manifest_of(cls))):
                for view in ("wide", "compact"):
                    try:
                        drawn, _ = studio.picture(cls, params, 640, True, True, on_kill, view, whole=k == 0)
                    except Exception as err:
                        raise ValueError(f"{studio.explain(err)} (with parameters {json.dumps(params)[:200]})") from None
                    image = image or drawn
            stage = "render"
            for view in ("wide", "compact"):
                problems = studio.watch(cls, cls.manifest["example"], view, True, on_kill)
                if problems:
                    raise ValueError(f"during the film in the {view} view: " + "; ".join(problems[:3]))
            if wrong := studio.broken_links(cls, on_kill):
                raise ValueError("; ".join(wrong[:3]))
            with fence.limits(studio.GENERATED_SECONDS["frame"], on_kill):
                table[0]["moves"], table[0]["touching"] = studio.moves(cls, cls.manifest["example"])
                table[0]["warnings"] += studio.example_remarks(cls, request_lang, (table[0]["moves"], table[0]["touching"]))
            table[0]["warnings"] += studio.moments_of(cls, cls.manifest["example"], on_kill) + studio.side_faults(cls, on_kill)
            with tempfile.TemporaryDirectory(prefix="lh-check-") as folder:
                made = os.path.join(folder, "check.mp4")
                seconds, _ = studio.film(cls, cls.manifest["example"], made, "draft", True, on_kill, lang=request_lang)
                sheet = studio.contact_sheet(cls, cls.manifest["example"], made, lang=request_lang, many=5, ends=True, generated=True, on_kill=on_kill)[0]
                narrow = studio.contact_sheet(cls, cls.manifest["example"], view="compact", lang=request_lang, generated=True, on_kill=on_kill)[0]
            return {"manifest": {**kit.complete_manifest(studio.manifest_of(cls)), "origin": "user"}, "jpeg": studio.jpeg(image), "sheet": sheet, "narrow": narrow,
                    "texts": studio.texts_of(cls, cls.manifest["example"], request_lang), "table": table, "seconds": round(seconds, 3)}
        except (Exception, fence.FenceTimeout) as err:
            return {"ok": False, "error": studio.explain(err), "stage": stage}

    while (request := inbox.next()) is not None:
        request_id = request.get("id") if isinstance(request, dict) else None
        try:
            if not isinstance(request, dict):
                raise request
            reply = {"id": request_id, "ok": True, **handle(request)}
        except headless.Cancelled:
            reply = cancelled(request_id)
        except (Exception, fence.FenceTimeout) as err:
            reply = {"id": request_id, "ok": False, "error": studio.explain(err)}
        try:
            send(reply)
        except OSError:  # nobody reads the answers; the reading thread may sit in a read that nothing ends
            atexit._run_exitfuncs()
            os._exit(0)
        except ValueError as err:  # a NaN that slipped into params
            send({"id": request_id, "ok": False, "error": str(err)})
    return 0


if __name__ == "__main__":
    code = main()
    _protocol.close()
    sys.exit(code)
