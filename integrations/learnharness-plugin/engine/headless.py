"""Imports manimgl without its command line habits and renders its mobjects off screen.

manimgl is written for a person at a terminal: importing it parses sys.argv, reads
custom_config.yml from the current folder, opens a disk cache and expects a window. This module
gives it a private folder and an empty command line, and then replaces three things:

- the GL context: one per process, shared by every scene (EGL without a display on Linux);
- the camera: draws in painter's order with as few passes as possible. manimgl clears and composites
  a 4K float texture for every filled group, which is what makes it slow on a software GL;
- the file writer: H.264 yuv420p with faststart, through the ffmpeg that ships with imageio-ffmpeg.
"""

from __future__ import annotations

import atexit
import os
import shutil
import subprocess
import sys
import tempfile
import time
import zlib

_WORK_PREFIX = "lh-board-engine-"


def _software_gl() -> None:
    """Windows without OpenGL 3.3: the learner may have downloaded Mesa, which draws on the processor. Its
    opengl32.dll must be in the process before anything asks Windows for one of that name."""
    folder = os.environ.get("LH_SOFTWARE_GL")
    if not folder or os.name != "nt":
        return
    import ctypes
    os.environ.setdefault("GALLIUM_DRIVER", "llvmpipe")
    # 8 = LOAD_WITH_ALTERED_SEARCH_PATH: its other half, libgallium_wgl.dll, is looked for beside it.
    ctypes.WinDLL(os.path.join(os.path.abspath(folder), "opengl32.dll"), winmode=8)


_software_gl()


def _sweep_old_work_dirs(root: str) -> None:
    """A killed worker cannot clean up after itself, so the next one does."""
    limit = time.time() - 2 * 24 * 3600
    try:
        for name in os.listdir(root):
            path = os.path.join(root, name)
            if name.startswith(_WORK_PREFIX) and os.path.isdir(path) and os.path.getmtime(path) < limit:
                shutil.rmtree(path, ignore_errors=True)
    except OSError:
        pass


def _import_manim():
    root = tempfile.gettempdir()
    _sweep_old_work_dirs(root)
    work = tempfile.mkdtemp(prefix=_WORK_PREFIX)
    atexit.register(shutil.rmtree, work, ignore_errors=True)
    with open(os.path.join(work, "custom_config.yml"), "w", encoding="utf-8") as f:
        # JSON is YAML: quoting a Windows path by hand would be a trap.
        import json
        f.write(json.dumps({
            "directories": {"base": work, "cache": os.path.join(work, "cache")},
            "log_level": "ERROR",
        }))
    os.environ.setdefault("MPLBACKEND", "Agg")
    os.environ.setdefault("MPLCONFIGDIR", os.path.join(root, "lh-board-engine-mpl"))
    argv, cwd = sys.argv, os.getcwd()
    sys.argv = ["manimgl"]
    os.chdir(work)
    try:
        import pyglet
        pyglet.options["shadow_window"] = False
        if sys.platform.startswith("linux") and not os.environ.get("DISPLAY"):
            pyglet.options["headless"] = True
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            import manimlib
    finally:
        sys.argv = argv
        os.chdir(cwd)
    return manimlib


manimlib = _import_manim()

import moderngl  # noqa: E402
import numpy as np  # noqa: E402
import OpenGL.GL as gl  # noqa: E402
from manimlib.camera import camera as _camera_module, camera_frame as _frame_module  # noqa: E402
from manimlib.camera.camera import Camera  # noqa: E402
from manimlib.mobject.mobject import Mobject  # noqa: E402
from manimlib.mobject.types.vectorized_mobject import VMobject  # noqa: E402
from manimlib.scene import scene as _scene_module  # noqa: E402
from manimlib.scene.scene import Scene  # noqa: E402
from manimlib import shader_wrapper as _wrapper_module  # noqa: E402
from manimlib.shader_wrapper import VShaderWrapper  # noqa: E402



def _no_textures(path, ctx):
    raise RuntimeError("pictures from files are not available here")


# Any mobject takes texture_paths; a generated box must not read files through it.
_wrapper_module.image_path_to_texture = _no_textures

MANIM_VERSION = str(getattr(manimlib, "__version__", "?"))
FRAME_W, FRAME_H = 128 / 9, 8.0


def _use_frame(width: float, height: float) -> None:
    """The part of the plane that fills the picture. manimgl holds it as constants, in two modules."""
    global FRAME_W, FRAME_H
    if (width, height) != (FRAME_W, FRAME_H):
        FRAME_W, FRAME_H = width, height
        _camera_module.FRAME_WIDTH, _camera_module.FRAME_HEIGHT = width, height
        _frame_module.FRAME_SHAPE = (width, height)


class Cancelled(BaseException):
    """Nobody wants this picture or film any more. Not an Exception, so nothing swallows it."""


def wanted() -> bool:
    """The worker puts a real question here: False ends the current drawing at its next frame."""
    return True


def check_wanted() -> None:
    if not wanted():
        raise Cancelled("cancelled")

_ctx = None


def gl_context():
    """The process-wide GL context."""
    global _ctx
    if _ctx is None:
        errors = []
        attempts = [{"backend": "egl"}, {}] if sys.platform.startswith("linux") else [{}]
        for kwargs in attempts:
            try:
                _ctx = moderngl.create_standalone_context(require=330, **kwargs)
                break
            except Exception as err:  # each backend raises its own kind
                errors.append(f"{kwargs.get('backend', 'default')}: {err}")
        if _ctx is None:
            raise RuntimeError("no OpenGL 3.3 context (" + "; ".join(errors) + ")")
        _ctx.gc_mode = "auto"  # free buffers of mobjects that were thrown away
    return _ctx


_targets: dict = {}       # (w, h) -> framebuffer
_backdrops: dict = {}     # (w, h) -> the part of the picture that stands still
_fill_canvases: dict = {}  # (w, h) -> manimgl's (fill fbo, composite vao, depth fbo)
_quads: dict = {}         # (w, h) -> the corners of the part of that canvas to copy
_size = (854, 480)
_make_fill_canvas = VShaderWrapper.get_fill_canvas.__wrapped__


def _fill_canvas(ctx):
    if _size not in _fill_canvases:
        config = manimlib.manim_config.camera
        previous = config.resolution
        config.resolution = _size
        try:
            canvas, composite, depth = _make_fill_canvas(ctx)
            _quads[_size] = ctx.buffer(reserve=32, dynamic=True)
            composite = ctx.simple_vertex_array(composite.program, _quads[_size], "texcoord", mode=moderngl.TRIANGLE_STRIP)
            _fill_canvases[_size] = canvas, composite, depth
        finally:
            config.resolution = previous
    return _fill_canvases[_size]


VShaderWrapper.get_fill_canvas = staticmethod(_fill_canvas)


class _Batch:
    """Consecutive vector shapes that one draw call can paint without changing what covers what."""

    __slots__ = ("key", "first", "data", "box", "strokes", "fills", "borders")

    def __init__(self, key, first):
        self.key, self.first = key, first
        self.data, self.strokes = [], []
        self.box = None
        self.fills = self.borders = False


def _hits(box, others) -> bool:
    x0, y0, x1, y1 = box
    return any(x0 < b[2] and b[0] < x1 and y0 < b[3] and b[1] < y1 for b in others)


class BoardCamera(Camera):
    """Camera that draws into a shared off-screen buffer, clipping every pass to what it touches."""

    def __init__(self, window=None, resolution=(854, 480), fps=24, frame=(128 / 9, 8.0), **kwargs):
        global _size
        self.view_shape = (float(frame[0]), float(frame[1]))
        _use_frame(*self.view_shape)
        _size = (int(resolution[0]), int(resolution[1]))
        self.wrappers: dict = {}
        self.signs: list = []      # what the previous frame was made of
        self.kept = 0              # how many of its first shapes are stored in _backdrops
        self.kept_view = None
        super().__init__(window=None, resolution=_size, fps=fps, frame_config=dict(frame_shape=self.view_shape), **kwargs)

    def init_context(self) -> None:
        self.ctx = gl_context()
        self.ctx.enable(moderngl.PROGRAM_POINT_SIZE)
        self.ctx.enable(moderngl.BLEND)

    def init_fbo(self) -> None:
        if _size not in _targets:
            _targets[_size] = self.get_fbo(samples=0)
        self.window_fbo = None
        self.fbo_for_files = self.draw_fbo = self.fbo = _targets[_size]
        self.fbo.use()

    def get_raw_fbo_data(self, dtype: str = "f1") -> bytes:
        return self.fbo.read(viewport=self.fbo.viewport, components=self.n_channels, dtype=dtype)

    def capture(self, *mobjects) -> None:
        """Draws the scene. Shapes at the back that did not change since the last frame are drawn once
        and then copied, so a graph with one moving curve costs one curve."""
        _use_frame(*self.view_shape)
        order = [m for m in painters_order(mobjects) if not hasattr(m, "euler_axes")]  # not the camera frame
        self.refresh_uniforms()
        view = (self.uniforms["view"], self.uniforms["frame_scale"], tuple(self.frame.get_center()))
        old, signs, same = self.signs, [], 0
        for mob in order:
            sign = (id(mob), len(mob.data), zlib.crc32(mob.data.tobytes()), mob.stroke_behind if isinstance(mob, VMobject) else None)
            signs.append(sign)
            if same == len(signs) - 1 and same < len(old) and old[same] == sign:
                same += 1
            elif same < len(signs) - 1:
                signs += [None] * (len(order) - len(signs))  # the rest cannot matter for the next prefix
                break
        self.signs = signs
        if view != self.kept_view:
            same = self.kept = 0
            self.kept_view = view
        self.fbo.scissor = None
        if self.kept and self.kept <= same and (same - self.kept) * 4 <= same:
            self.ctx.copy_framebuffer(self.fbo, _backdrops[_size])
            first = self.kept
        else:
            self.clear()
            first = 0
            if same >= 3:
                self._paint(order[:same])
                if _size not in _backdrops:
                    _backdrops[_size] = self.get_fbo(samples=0)
                self.ctx.copy_framebuffer(_backdrops[_size], self.fbo)
                first = same
            self.kept = first
        self._paint(order[first:])

    def _paint(self, order) -> None:
        self.fbo.use()
        counts: dict = {}
        batch = None
        for mob in order:
            if not isinstance(mob, VMobject):
                self._draw(batch, counts)
                batch = None
                self._draw_other(mob)  # alone, without its family: the family is walked here
                continue
            data = mob.data
            has_fill = bool(data["fill_rgba"][:, 3].any())
            has_stroke = bool(data["stroke_rgba"][:, 3].any() and data["stroke_width"].any())
            if not (has_fill or has_stroke):
                continue
            box = _flat_box(mob, data)
            key = (mob.stroke_behind, mob.depth_test, *(
                tuple(v) if isinstance(v, np.ndarray) else v for v in mob.uniforms.values()))
            if batch is None or key != batch.key or (has_fill and _hits(box, batch.strokes)):
                self._draw(batch, counts)
                batch = _Batch(key, mob)
            batch.data.append(mob.get_shader_data())
            batch.fills |= has_fill
            batch.borders |= has_fill and bool(data["fill_border_width"].any())
            if has_stroke:
                batch.strokes.append(box)
            b = batch.box
            batch.box = box if b is None else (
                min(b[0], box[0]), min(b[1], box[1]), max(b[2], box[2]), max(b[3], box[3]))
        self._draw(batch, counts)
        self.fbo.scissor = None

    def _draw_other(self, mob) -> None:
        self.fbo.scissor = None
        wrapper = mob.get_shader_wrapper(self.ctx)
        wrapper.read_in([mob.get_shader_data()])
        wrapper.update_program_uniforms(self.uniforms)
        wrapper.pre_render()
        wrapper.render()

    def _scissor(self, box, width, height):
        """Pixels a batch can touch, or None when the view is turned and the simple sum is wrong."""
        frame = self.frame
        if not np.allclose(frame.uniforms["orientation"], (0, 0, 0, 1), atol=1e-6):
            return (0, 0, width, height)
        cx, cy = frame.get_center()[:2]
        sx, sy = width / frame.get_width(), height / frame.get_height()
        pad = 3
        x0 = int((box[0] - cx) * sx + width / 2) - pad
        y0 = int((box[1] - cy) * sy + height / 2) - pad
        x1 = int((box[2] - cx) * sx + width / 2) + pad + 1
        y1 = int((box[3] - cy) * sy + height / 2) + pad + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, width), min(y1, height)
        return (x0, y0, x1 - x0, y1 - y0) if x1 > x0 and y1 > y0 else None

    def _draw(self, batch, counts) -> None:
        if batch is None or not batch.data:
            return
        w, h = self.fbo.size
        region = self._scissor(batch.box, w, h)
        if region is None:
            return
        index = counts[batch.key] = counts.get(batch.key, -1) + 1
        pool = self.wrappers.setdefault(batch.key, [])
        if index == len(pool):
            mob = batch.first
            pool.append(VShaderWrapper(
                ctx=self.ctx, vert_data=mob.data, mobject_uniforms=dict(mob.uniforms),
                stroke_behind=mob.stroke_behind, depth_test=mob.depth_test))
        wrapper = pool[index]
        wrapper.read_in(batch.data)
        wrapper.update_program_uniforms(self.uniforms)
        wrapper.pre_render()
        if batch.fills and wrapper.stroke_behind and batch.strokes:
            wrapper.render_stroke()
        if batch.fills:
            self._draw_fill(wrapper, region, batch.borders)
        if batch.strokes and not (batch.fills and wrapper.stroke_behind):
            wrapper.render_stroke()

    def _draw_fill(self, wrapper, region, borders) -> None:
        """manimgl's fill pass, limited to the region: see VShaderWrapper.render_fill."""
        canvas, composite, _ = wrapper.fill_canvas
        scale = canvas.size[0] / self.fbo.size[0]
        canvas.scissor = tuple(int(v * scale) for v in region)
        canvas.use()
        canvas.clear(viewport=None)
        gl.glBlendFuncSeparate(gl.GL_SRC_ALPHA, gl.GL_ONE_MINUS_SRC_ALPHA,
                               gl.GL_ONE_MINUS_DST_ALPHA, gl.GL_ONE)
        wrapper.fill_vao.render()
        if borders:
            gl.glBlendFunc(gl.GL_ONE, gl.GL_ONE)
            gl.glBlendEquation(gl.GL_MAX)
            wrapper.fill_border_vao.render()
        # The copy is limited by its corners, not by a scissor: with one, macOS lost pieces of labels.
        w, h = self.fbo.size
        x0, x1, y0, y1 = region[0] / w, (region[0] + region[2]) / w, region[1] / h, (region[1] + region[3]) / h
        _quads[self.fbo.size].write(np.array([x0, y0, x0, y1, x1, y0, x1, y1], "f4"))
        self.fbo.use()
        gl.glBlendFunc(gl.GL_ONE, gl.GL_ONE_MINUS_SRC_ALPHA)
        gl.glBlendEquation(gl.GL_FUNC_ADD)
        composite.render()
        gl.glBlendFunc(gl.GL_SRC_ALPHA, gl.GL_ONE_MINUS_SRC_ALPHA)

    def release(self) -> None:
        for pool in self.wrappers.values():
            for wrapper in pool:
                wrapper.release()
        self.wrappers = {}


def _flat_box(mob, data):
    pts = data["point"]
    lo, hi = pts.min(0), pts.max(0)
    pad = 0.005 * float(data["stroke_width"].max()) + 0.02
    return (float(lo[0]) - pad, float(lo[1]) - pad, float(hi[0]) + pad, float(hi[1]) + pad)


def painters_order(mobjects):
    """Every mobject with points, back to front: z_index first, then the order they were added."""
    out = []

    def walk(mob, z):
        z = mob.z_index or z  # a layer passes its height to what is inside it
        if len(mob.data):
            out.append((z, len(out), mob))
        for sub in mob.submobjects:
            walk(sub, z)

    for mob in mobjects:
        walk(mob, 0)
    out.sort(key=lambda item: item[:2])
    return [item[2] for item in out]


_ffmpeg = None


def ffmpeg_path() -> str:
    global _ffmpeg
    if _ffmpeg is None:
        try:
            import imageio_ffmpeg
            _ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        except Exception:
            _ffmpeg = shutil.which("ffmpeg")
    if not _ffmpeg:
        raise RuntimeError("ffmpeg not found: install imageio-ffmpeg")
    return _ffmpeg


QUALITY = {
    # fps, x264 preset, crf
    "draft": (24, "ultrafast", 22),
    "good": (30, "veryfast", 19),
}
SIZES = {
    "draft": {"wide": (854, 480), "compact": (720, 600)},
    "good": {"wide": (1280, 720), "compact": (1080, 900)},
}
_ENCODE = ["-c:v", "libx264", "-profile:v", "main", "-colorspace", "bt709", "-color_primaries", "bt709",
           "-color_trc", "bt709", "-movflags", "+faststart"]
_NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}


class MovieWriter:
    """Pipes raw frames to ffmpeg; the target appears only when the whole file is good."""

    def __init__(self, out: str, width: int, height: int, fps: int, preset: str, crf: int):
        self.out = os.path.abspath(out)
        os.makedirs(os.path.dirname(self.out), exist_ok=True)
        self.temp = self.out + f".{os.getpid()}.part.mp4"
        self.frames = 0
        self.fps = fps
        self.log = tempfile.TemporaryFile()
        self.process = subprocess.Popen([
            ffmpeg_path(), "-y", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{width}x{height}", "-r", str(fps), "-i", "-",
            "-an", "-vf", "vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
            *_ENCODE, "-preset", preset, "-crf", str(crf), self.temp,
        ], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=self.log, **_NO_WINDOW)

    def write(self, raw: bytes, times: int = 1) -> None:
        try:
            for _ in range(times):
                self.process.stdin.write(raw)
        except OSError:
            raise RuntimeError("ffmpeg stopped: " + self._errors())
        self.frames += times

    def _errors(self) -> str:
        self.process.wait()
        self.log.seek(0)
        return self.log.read().decode("utf-8", "replace").strip()[-400:] or "no message"

    def close(self) -> float:
        self.process.stdin.close()
        code = _finished(self.process)
        if code != 0 or not self.frames:
            message = self._errors() if code else "nothing was drawn"
            self.abort()
            raise RuntimeError("ffmpeg failed: " + message)
        self.log.close()
        os.replace(self.temp, self.out)
        return self.frames / self.fps

    def abort(self) -> None:
        try:
            if self.process.poll() is None:
                self.process.kill()
            self.process.wait()
        finally:
            for stream in (self.process.stdin, self.log):
                try:
                    stream.close()
                except OSError:
                    pass
            if os.path.exists(self.temp):
                os.remove(self.temp)


def _finished(process) -> int:
    """Waits for ffmpeg, as long as somebody wants the film."""
    while True:
        try:
            return process.wait(0.03)
        except subprocess.TimeoutExpired:
            check_wanted()


def lay_out(page, films, places, line, seconds, fps, preset, crf, out) -> None:
    """Films side by side on a still page (a PIL image), with a line between: ((x0, y0, x1, y1), color).
    A film that ends early holds its last picture."""
    out = os.path.abspath(out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    temp = out + f".{os.getpid()}.part.mp4"
    with tempfile.TemporaryDirectory(prefix="lh-page-") as folder, tempfile.TemporaryFile() as log:
        still = os.path.join(folder, "page.png")
        page.save(still)
        chain = ["[0:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[p0]"]
        for i, (x, y) in enumerate(places):
            chain.append(f"[{i + 1}:v]tpad=stop_mode=clone:stop_duration={seconds:.3f}[f{i}]")
            chain.append(f"[p{i}][f{i}]overlay={x}:{y}[p{i + 1}]")
        (x0, y0, x1, y1), color = line
        chain.append(f"[p{len(places)}]drawbox=x={x0}:y={y0}:w={x1 - x0}:h={y1 - y0}:color={color}:t=fill[out]")
        process = subprocess.Popen([
            ffmpeg_path(), "-y", "-loglevel", "error", "-loop", "1", "-framerate", str(fps), "-i", still,
            *(part for film in films for part in ("-i", film)), "-filter_complex", ";".join(chain),
            "-map", "[out]", "-an", "-t", f"{seconds:.3f}", "-r", str(fps), "-pix_fmt", "yuv420p",
            *_ENCODE, "-preset", preset, "-crf", str(crf), temp,
        ], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=log, **_NO_WINDOW)
        try:
            if _finished(process):
                log.seek(0)
                raise RuntimeError("ffmpeg failed: " + log.read().decode("utf-8", "replace").strip()[-400:])
            os.replace(temp, out)
        except BaseException:
            if process.poll() is None:
                process.kill()
            process.wait()
            if os.path.exists(temp):
                os.remove(temp)
            raise


_scene_module.Camera = BoardCamera  # the only camera a scene here may build


class BoardScene(Scene):
    """A manimgl scene whose frames go to a MovieWriter, or nowhere."""

    def __init__(self, width: int, height: int, fps: int, background: str, writer: MovieWriter | None = None,
                 frame: tuple = (128 / 9, 8.0)):
        self.writer = writer
        self.max_seconds = 20.0
        super().__init__(file_writer_config=dict(write_to_movie=False, quiet=True),
                         camera_config=dict(resolution=(width, height), fps=fps, background_color=background, frame=frame))

    def assemble_render_groups(self):
        # The camera does its own batching, from self.mobjects.
        self.render_groups = []

    def update_frame(self, dt: float = 0, force_draw: bool = False) -> None:
        check_wanted()
        self.increment_time(dt)
        if self.time > self.max_seconds:
            raise RuntimeError(f"the animation is longer than {self.max_seconds:.0f} s")
        self.update_mobjects(dt)
        if not self.skip_animations or force_draw:
            self.camera.capture(*self.mobjects)

    def emit_frame(self) -> None:
        if self.writer and not self.skip_animations:
            self.writer.write(self.camera.get_raw_fbo_data())

    def wait(self, duration=None, stop_condition=None, note=None, ignore_presenter_mode=False):
        duration = self.default_wait_time if duration is None else float(duration)
        if stop_condition is not None or any(m.has_updaters() for m in self.mobjects):
            return super().wait(duration, stop_condition)
        # Nothing moves: draw once, repeat the picture.
        times = max(1, round(duration * self.camera.fps))
        self.update_frame(0, force_draw=True)
        self.increment_time(times / self.camera.fps)
        if self.writer and not self.skip_animations:
            self.writer.write(self.camera.get_raw_fbo_data(), times)

    def picture(self):
        """The current state as an RGB PIL image."""
        self.update_frame(0, force_draw=True)
        return self.camera.get_image().convert("RGB")
