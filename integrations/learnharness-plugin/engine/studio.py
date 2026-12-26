"""Boxes in, pictures and films out. Used by worker.py, the tests and tools/look.py."""

from __future__ import annotations

import base64
import importlib.util
import io
import json
import os
import sys
import time

import box as kit
import fence
import headless

HERE = os.path.dirname(os.path.abspath(__file__))
HOLD = 0.8                # the final picture stays this long at the end of a film
GENERATED_SECONDS = {"load": 5.0, "frame": 10.0, "render": 45.0}
MAX_FILM = 12.0           # seconds of film; boxes aim for 3 to 6


class Shelf:
    """All boxes: ours from boxes/, generated ones from the learner's folder, through the fence."""

    def __init__(self, user_dir: str | None = None):
        self.user_dir = user_dir
        self.builtin, self.user, self.problems = {}, {}, {}
        for name in sorted(os.listdir(os.path.join(HERE, "boxes"))):
            if name.endswith(".py") and not name.startswith("_"):
                for cls in _module_boxes(os.path.join(HERE, "boxes", name)):
                    kit.check_manifest(cls.manifest)
                    if cls.manifest["id"] in self.builtin:
                        raise RuntimeError(f"two boxes are called {cls.manifest['id']}")
                    self.builtin[cls.manifest["id"]] = cls
        self.reload()

    def reload(self) -> None:
        self.user, self.problems = {}, {}
        if not self.user_dir or not os.path.isdir(self.user_dir):
            return
        for name in sorted(os.listdir(self.user_dir)):
            path = os.path.join(self.user_dir, name)
            if not name.endswith(".py") or not os.path.isfile(path):
                continue
            try:
                if os.path.getsize(path) > 4 * fence.MAX_SOURCE:
                    raise ValueError("the file is too large")
                with open(path, encoding="utf-8") as f, fence.limits(GENERATED_SECONDS["load"]):
                    cls = fence.load(f.read())
                if cls.manifest["id"] in self.builtin:
                    raise ValueError(f"{cls.manifest['id']} is the name of a built-in box")
                self.user[cls.manifest["id"]] = cls
            except (Exception, fence.FenceTimeout) as err:
                # One bad file must not take the shelf down.
                self.problems[name] = explain(err)

    def find(self, box_id: str):
        cls = self.builtin.get(box_id) or self.user.get(box_id)
        if cls is None:
            raise KeyError(f"no box called {box_id!r}")
        return cls, box_id not in self.builtin

    def catalog(self) -> list[dict]:
        return ([{**c.manifest, "origin": "builtin"} for c in self.builtin.values()]
                + [{**manifest_of(c), "origin": "user"} for c in self.user.values()])


def manifest_of(cls) -> dict:
    """The manifest as it was checked, whatever a generated box has done to its own copy since."""
    return json.loads(cls.sealed) if hasattr(cls, "sealed") else cls.manifest


def _module_boxes(path: str):
    name = "board_boxes_" + os.path.splitext(os.path.basename(path))[0]
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return [c for c in vars(module).values()
            if isinstance(c, type) and issubclass(c, kit.Box) and c is not kit.Box and c.__module__ == name]


def explain(err: BaseException) -> str:
    """One line a person, or the model that repairs the box, can act on."""
    if isinstance(err, fence.FenceTimeout):
        return "the box ran too long"
    if isinstance(err, KeyError) and err.args and isinstance(err.args[0], str):
        text = err.args[0]
    else:
        text = str(err)
    where = ""
    tb = err.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == "<generated box>":
            where = f"line {tb.tb_lineno}: "
        tb = tb.tb_next
    kind = "" if isinstance(err, (ValueError, RuntimeError, KeyError)) else type(err).__name__ + ": "
    return (where + kind + (text or type(err).__name__))[:600]


class _Guarded:
    """Limits for generated boxes only: ours are tested, and signals are not free."""

    def __init__(self, generated: bool, seconds: float, on_kill=None):
        self.context = fence.limits(seconds, on_kill) if generated else None

    def __enter__(self):
        if self.context:
            self.context.__enter__()

    def __exit__(self, *error):
        return self.context.__exit__(*error) if self.context else None


def picture(cls, params, width=854, generated=False, strict=False, on_kill=None):
    """(PIL image, normalized params) of the box's final state. `strict` refuses a poor layout."""
    p = kit.normalize(manifest_of(cls), params)
    width = min(max(int(width or 854), 160), 1920) // 2 * 2
    height = round(width * 9 / 16) // 2 * 2
    with _Guarded(generated, GENERATED_SECONDS["frame"], on_kill):
        parts = kit.layers(cls().build(p))
        if not any(m.family_members_with_points() for m in parts):
            raise ValueError("build returned nothing to draw")
        if strict:
            problems = kit.picture_problems(parts)
            if problems:
                raise ValueError("; ".join(problems))
        scene = headless.BoardScene(width, height, 24, kit.BG)
        try:
            scene.add(*parts)
            return scene.picture(), p
        finally:
            scene.camera.release()


def jpeg(image, quality=88) -> str:
    out = io.BytesIO()
    image.save(out, "JPEG", quality=quality, subsampling=0)
    return base64.b64encode(out.getvalue()).decode("ascii")


def film(cls, params, out, quality="draft", generated=False, on_kill=None):
    """Renders the box's animation to an mp4 that ends in exactly the picture `picture` gives."""
    if quality not in headless.QUALITY:
        raise ValueError(f"unknown quality {quality!r}")
    if not str(out).lower().endswith(".mp4"):
        raise ValueError("out must be a path ending in .mp4")
    if not os.path.isabs(out):
        raise ValueError("out must be an absolute path")
    p = kit.normalize(manifest_of(cls), params)
    width, height, fps, preset, crf = headless.QUALITY[quality]
    with _Guarded(generated, GENERATED_SECONDS["render"], on_kill):
        writer = headless.MovieWriter(out, width, height, fps, preset, crf)
        scene = headless.BoardScene(width, height, fps, kit.BG, writer)
        scene.max_seconds = MAX_FILM
        try:
            instance = cls()
            instance.animate(fence.Stage(scene), p)
            scene.clear()
            scene.add(*kit.layers(instance.build(p)))
            scene.wait(HOLD)
            seconds = writer.close()
        except BaseException:
            writer.abort()
            raise
        finally:
            scene.camera.release()
    return seconds, p


def extremes(manifest) -> list[dict]:
    """The example, and every number at its lowest, then at its highest: where layouts break."""
    numbers = {n: s for n, s in manifest["params"].items() if s["type"] in ("number", "int")}
    out = [dict(manifest["example"])]
    if numbers:
        out += [{n: s["min"] for n, s in numbers.items()}, {n: s["max"] for n, s in numbers.items()}]
    return out


def clock(function, *args, **kwargs):
    start = time.perf_counter()
    result = function(*args, **kwargs)
    return result, round((time.perf_counter() - start) * 1000)
