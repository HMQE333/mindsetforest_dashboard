"""The board engine: JSON lines on stdin, one JSON line back per request. See DESIGN.md, Engine contract.

    python worker.py --user-boxes <folder>

Only protocol JSON may reach stdout, and manimgl, ffmpeg and GL drivers all like to print, so the
first thing that happens here, before any import, is that file descriptor 1 becomes stderr.
"""

import json
import os
import sys

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
os.dup2(2, 1)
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


def send(message: dict) -> None:
    _protocol.write(json.dumps(message, ensure_ascii=False, allow_nan=False) + "\n")
    _protocol.flush()


def _user_boxes(argv) -> "str | None":
    if "--user-boxes" in argv:
        at = argv.index("--user-boxes") + 1
        if at < len(argv):
            return os.path.abspath(argv[at])
    return None


def main() -> int:
    folder = _user_boxes(sys.argv[1:])
    try:
        import fence
        import headless
        import studio
        headless.gl_context()
        shelf = studio.Shelf(folder)
        # The first picture compiles shaders and loads fonts: pay for that before anybody waits.
        studio.jpeg(studio.picture(shelf.builtin["function_plot"], {})[0])
    except Exception as err:
        send({"ready": False, "error": f"{type(err).__name__}: {err}"[:600]})
        return 1
    send({"ready": True, "manim": headless.MANIM_VERSION, "boxes": len(shelf.builtin) + len(shelf.user)})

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
            return {"boxes": len(shelf.builtin) + len(shelf.user), "problems": shelf.problems}
        if op == "frame":
            cls, generated = shelf.find(request.get("box"))
            ((image, params), ms) = studio.clock(
                studio.picture, cls, request.get("params"), request.get("width") or 854, generated, on_kill=on_kill)
            return {"jpeg": studio.jpeg(image), "params": params, "ms": ms}
        if op == "render":
            cls, generated = shelf.find(request.get("box"))
            ((seconds, params), ms) = studio.clock(
                studio.film, cls, request.get("params"), str(request.get("out") or ""),
                request.get("quality") or "draft", generated, on_kill)
            return {"path": os.path.abspath(request["out"]), "seconds": round(seconds, 3), "params": params, "ms": ms}
        if op == "check":
            return check(request.get("source"), on_kill)
        raise ValueError(f"unknown op {op!r}")

    def check(source, on_kill) -> dict:
        """A generated box must pass the fence, load, draw its example and extremes, and animate."""
        import tempfile
        stage = "fence"
        try:
            fence.check(source, fence.namespace())
            stage = "load"
            with fence.limits(studio.GENERATED_SECONDS["load"], on_kill):
                cls = fence.load(source)
            if cls.manifest["id"] in shelf.builtin:
                raise ValueError(f"{cls.manifest['id']} is the name of a built-in box: choose another id")
            stage, image = "frame", None
            for params in studio.extremes(cls.manifest):
                try:
                    drawn, _ = studio.picture(cls, params, 640, True, strict=True, on_kill=on_kill)
                except Exception as err:
                    raise ValueError(f"{studio.explain(err)} (with parameters {json.dumps(params)[:200]})") from None
                image = image or drawn
            stage = "render"
            with tempfile.TemporaryDirectory(prefix="lh-check-") as folder:
                seconds, _ = studio.film(cls, cls.manifest["example"], os.path.join(folder, "check.mp4"),
                                         "draft", True, on_kill)
            return {"manifest": {**studio.manifest_of(cls), "origin": "user"}, "jpeg": studio.jpeg(image), "seconds": round(seconds, 3)}
        except (Exception, fence.FenceTimeout) as err:
            return {"ok": False, "error": studio.explain(err), "stage": stage}

    for text in sys.stdin.buffer:
        if not text.strip():
            continue
        request_id = None
        try:
            request = json.loads(text.decode("utf-8"))
            if not isinstance(request, dict):
                raise ValueError("a request must be a JSON object")
            request_id = request.get("id")
            reply = {"id": request_id, "ok": True, **handle(request)}
        except (Exception, fence.FenceTimeout) as err:
            reply = {"id": request_id, "ok": False, "error": studio.explain(err)}
        try:
            send(reply)
        except (BrokenPipeError, OSError):
            return 0
        except ValueError as err:  # a NaN that slipped into params
            send({"id": request_id, "ok": False, "error": str(err)})
    return 0


if __name__ == "__main__":
    code = main()
    _protocol.close()
    sys.exit(code)
