"""The fence around boxes that a model wrote.

A generated box is Python, and Python cannot be made safe from the inside. This is a fence, not a
sandbox: it keeps honest mistakes and simple mischief away from files, processes and the network,
and it is one of three layers (the others are the separate worker process, and the time and memory
limits below).

How it works: the source is parsed and every node is compared with lists of what is allowed.
- No imports, no underscores in names or attributes, no try, with, match, global, yield or decorators.
- Free names must come from the namespace built here: our shapes and helpers, a few manimgl classes,
  a numpy with only array math in it, harmless builtins.
- Attributes must be in ATTRIBUTES. The two exceptions cannot reach foreign objects: `self.anything`,
  because methods can only be called on the box itself (the class cannot be named and `self` cannot be
  rebound), and `p.speed`, which is rewritten to p["speed"].
- Strings have no `format` method; f-strings are fine, their expressions are checked like the rest.
- Arithmetic and every numpy function that can make a large array go through functions that refuse absurd
  sizes before anything is allocated: only Linux has a memory limit worth the name.
"""

from __future__ import annotations

import ast
import contextlib
import ctypes
import json
import math
import os
import random
import re
import sys
import threading
import time
import types

import numpy as np

MAX_SOURCE = 20_000
MAX_NODES = 6_000


class FenceError(ValueError):
    """The source uses something a box may not use."""


class FenceTimeout(BaseException):
    """Raised inside the box when it runs too long. Not an Exception, so nothing swallows it."""


# --- What a box may touch ----------------------------------------------------------------------

NUMPY = """
abs absolute add all amax amin angle any append arange arccos arccosh arcsin arcsinh arctan arctan2 arctanh
argmax argmin argsort array asarray atleast_1d atleast_2d average cbrt ceil clip column_stack concatenate conj
convolve copy cos cosh count_nonzero cross cumprod cumsum deg2rad degrees diff digitize divide dot e ediff1d exp exp2 expm1 eye fabs
flip fliplr flipud floor fmax fmin full gradient histogram hstack hypot identity imag inf interp isclose isfinite isin isinf isnan
kron linspace log log10 log1p log2 logspace max maximum mean median meshgrid min minimum mod multiply nan
nan_to_num nanmax nanmean nanmin nansum negative newaxis nonzero ones ones_like outer percentile pi polyfit polyval power prod ptp quantile
rad2deg radians ravel real repeat reshape roll rot90 round searchsorted sign sin sinc sinh sort sqrt square squeeze stack std
subtract sum tan tanh tile trace transpose tri tril triu unique unwrap var vstack where zeros zeros_like
float64 int64
""".split()
LINALG = "norm det inv solve eig eigh eigvals matrix_power".split()

MANIM = """
VGroup VMobject Group Mobject Circle Dot Ellipse Arc ArcBetweenPoints Line DashedLine Arrow Vector Polygon Polyline
RegularPolygon Triangle Rectangle Square RoundedRectangle Annulus AnnularSector Sector CubicBezier NumberLine Axes
NumberPlane ParametricCurve FunctionGraph DotCloud GlowDot ValueTracker StreamLines VectorField
ShowCreation Uncreate Write DrawBorderThenFill ShowIncreasingSubsets FadeIn FadeOut FadeTransform GrowFromPoint
GrowFromCenter GrowFromEdge GrowArrow Indicate Flash CircleIndicate FlashAround ShowPassingFlash ApplyWave
WiggleOutThenIn MoveAlongPath Rotating Rotate Transform ReplacementTransform TransformFromCopy MoveToTarget
FadeToColor ScaleInPlace ShrinkToCenter Restore ApplyMatrix AnimationGroup Succession LaggedStart LaggedStartMap
UpdateFromFunc UpdateFromAlphaFunc always_redraw
linear smooth rush_into rush_from slow_into double_smooth there_and_back there_and_back_with_pause running_start
overshoot wiggle lingering exponential_decay
ORIGIN UP DOWN LEFT RIGHT IN OUT UL UR DL DR PI TAU DEG DEGREES
interpolate inverse_interpolate color_gradient interpolate_color
""".split()

BUILTINS = {n: __builtins__[n] if isinstance(__builtins__, dict) else getattr(__builtins__, n) for n in """
abs all any bool dict divmod enumerate filter float frozenset int isinstance len list map max min range reversed
round set slice sorted str sum tuple zip True False None
""".split()}

MATH = """acos acosh asin asinh atan atan2 atanh ceil copysign cos cosh degrees dist e erf exp fabs floor fmod
gamma gcd hypot inf isclose isfinite isinf isnan log log10 log2 nan pi radians sin sinh sqrt tan tanh tau""".split()

NP_RANDOM = "rand randn randint uniform normal choice permutation".split()      # the guide lists them too
RANDOM = "random uniform randint choice shuffle gauss sample choices seed".split()

ATTRIBUTES = frozenset(NUMPY) | frozenset(LINALG) | frozenset(MATH) | frozenset(RANDOM) | frozenset(NP_RANDOM) | frozenset("""
linalg random build animate manifest
play wait add remove bring_to_front bring_to_back clear
x0 y0 x1 y1 w h cx cy center inset cut split columns rows
versus p name other halves facts accumulate
px py at runs curve under mob area zero show to
append extend insert pop index count items keys values get update copy reverse sort join split strip lstrip rstrip
upper lower title capitalize replace startswith endswith find isdigit setdefault discard union
intersection difference
T shape size ndim astype tolist flatten ravel reshape mean sum min max std var argmin argmax cumsum clip dot
transpose any all round real imag conj
shift scale rotate stretch move_to next_to to_edge to_corner align_to set_x set_y set_z arrange arrange_in_grid
set_width set_height set_max_width set_max_height set_color set_fill set_stroke set_opacity set_style
set_color_by_gradient set_submobject_colors_by_gradient set_z_index set_points set_points_as_corners
set_points_smoothly make_smooth add_line_to add_points_as_corners add_smooth_curve_to add_quadratic_bezier_curve_to
add_cubic_bezier_curve_to add_arc_to close_path start_new_path clear_points append_points
put_start_and_end_on set_length set_angle set_radius set_radii set_glow_factor become match_width match_height
match_color match_style surround replace flip apply_matrix apply_function apply_complex_function
get_center get_top get_bottom get_left get_right get_corner get_edge_center get_width get_height get_x get_y get_z
get_start get_end get_start_and_end get_length get_angle get_vector get_unit_vector get_points get_anchors
get_color get_fill_color get_stroke_color get_opacity point_from_proportion pfp get_num_points get_radius
set_value get_value increment_value animate generate_target target save_state restore
add_updater clear_updaters suspend_updating resume_updating submobjects family_members_with_points get_family
c2p p2c coords_to_point point_to_coords n2p p2n number_to_point get_graph get_parametric_curve i2gp
input_to_graph_point get_axes get_x_axis get_y_axis x_axis y_axis x_range y_range get_v_line get_h_line
get_v_line_to_graph get_h_line_to_graph get_area_under_graph get_riemann_rectangles get_tangent_line
slope_of_tangent angle_of_tangent add_tip set_backstroke set_shading fade text
""".split())

_NODES = (
    ast.Module, ast.ClassDef, ast.FunctionDef, ast.arguments, ast.arg, ast.Return, ast.Assign, ast.AugAssign,
    ast.AnnAssign, ast.For, ast.While, ast.If, ast.Expr, ast.Pass, ast.Break, ast.Continue, ast.Nonlocal,
    ast.BoolOp, ast.NamedExpr, ast.BinOp, ast.UnaryOp, ast.Lambda, ast.IfExp, ast.Dict, ast.Set, ast.ListComp,
    ast.SetComp, ast.DictComp, ast.GeneratorExp, ast.Compare, ast.Call, ast.FormattedValue, ast.JoinedStr,
    ast.Constant, ast.Attribute, ast.Subscript, ast.Starred, ast.Name, ast.List, ast.Tuple, ast.Slice,
    ast.comprehension, ast.keyword, ast.Load, ast.Store,
    ast.And, ast.Or, ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Mod, ast.Pow, ast.FloorDiv, ast.MatMult,
    ast.Invert, ast.Not, ast.UAdd, ast.USub, ast.Eq, ast.NotEq, ast.Lt, ast.LtE, ast.Gt, ast.GtE, ast.Is, ast.IsNot,
    ast.In, ast.NotIn, ast.BitAnd, ast.BitOr,
)
_WHY = {
    ast.Import: "imports are not allowed: np, math, random, manim shapes and the helpers are already there",
    ast.ImportFrom: "imports are not allowed: np, math, random, manim shapes and the helpers are already there",
    ast.Try: "try is not allowed: let an error show", ast.With: "with is not allowed",
    ast.Raise: "raise is not allowed", ast.Global: "global is not allowed", ast.Delete: "del is not allowed",
}
# Models write these out of habit. They bind only names a box has anyway (our np, not numpy), and
# they are dropped, never run. Saves a round of repairs.
_IDLE_IMPORTS = {"import numpy as np", "import math", "import random", "from manimlib import *", "from box import *"}


# --- Checking ----------------------------------------------------------------------------------

_OPERATORS = {ast.Pow: "_pow", ast.Mult: "_mul", ast.Mod: "_mod", ast.Add: "_add", ast.Sub: "_sub", ast.Div: "_div"}


class _Guard(ast.NodeTransformer):
    def __init__(self, names, own, methods, class_name):
        self.names, self.own, self.methods, self.class_name = names, own, methods, class_name
        self.in_method = False

    def stop(self, node, why):
        raise FenceError(f"line {getattr(node, 'lineno', '?')}: {why}")

    def visit(self, node):
        if not isinstance(node, _NODES):
            self.stop(node, _WHY.get(type(node), f"{type(node).__name__} is not allowed"))
        return super().visit(node)

    def name(self, node, name):
        if name.startswith("_") or name.endswith("__"):
            self.stop(node, f"names with a leading underscore are not allowed ({name})")

    def visit_ClassDef(self, node):
        self.stop(node, "only one class is allowed, at the top level")

    def visit_FunctionDef(self, node):
        self.name(node, node.name)
        if node.decorator_list:
            self.stop(node, "decorators are not allowed")
        if node.name in self.names or node.name in self.methods or node.name in ("self", "p"):
            self.stop(node, f"{node.name} is already taken: pick another function name")
        self.function(node, method=False)
        return node

    def function(self, node, method):
        a = node.args
        params = [*a.posonlyargs, *a.args, *a.kwonlyargs, *filter(None, (a.vararg, a.kwarg))]
        for i, arg in enumerate(params):
            self.name(node, arg.arg)
            arg.annotation = None
            if arg.arg == "self" and not (method and i == 0):
                self.stop(node, "self may only be the first parameter of a method")
            if arg.arg in self.methods or arg.arg == self.class_name:
                self.stop(node, f"parameter {arg.arg} has the name of a method: rename it")
        for default in [*a.defaults, *filter(None, a.kw_defaults)]:
            if method and not _literal(default):
                self.stop(node, "defaults of a method must be plain values")
        node.returns = None
        a.defaults = [self.visit(d) for d in a.defaults]
        a.kw_defaults = [d and self.visit(d) for d in a.kw_defaults]
        if not isinstance(node, ast.Lambda):
            node.body = [self.visit(b) for b in node.body]
        else:
            node.body = self.visit(node.body)

    def visit_Lambda(self, node):
        self.function(node, method=False)
        return node

    def visit_AnnAssign(self, node):
        if node.value is None:
            self.stop(node, "a declaration without a value is not needed")
        return self.visit(ast.copy_location(ast.Assign(targets=[node.target], value=node.value), node))

    def visit_Name(self, node):
        self.name(node, node.id)
        if isinstance(node.ctx, ast.Store) and node.id in ("self", "p"):
            self.stop(node, f"{node.id} cannot be reassigned")
        if node.id == "Box":
            self.stop(node, "Box can only be the base of the class")
        if node.id == "self" and not self.in_method:
            self.stop(node, "self exists only inside methods")
        if node.id in self.methods or node.id == self.class_name:
            self.stop(node, f"{node.id} is a method: call it as self.{node.id}(...), or rename the variable")
        if isinstance(node.ctx, ast.Load) and node.id not in self.names and node.id not in self.own:
            self.stop(node, f"unknown name {node.id}")
        return node

    def visit_Attribute(self, node):
        self.name(node, node.attr)
        base = node.value
        if isinstance(base, ast.Name) and base.id == "p" and node.attr != "get":
            if not isinstance(node.ctx, ast.Load):
                self.stop(node, "parameters cannot be changed")
            return ast.copy_location(
                ast.Subscript(value=self.visit(base), slice=ast.Constant(node.attr), ctx=ast.Load()), node)
        if not (isinstance(base, ast.Name) and base.id == "self"):
            if not isinstance(node.ctx, ast.Load):
                self.stop(node, "attributes can only be set on self")
            if node.attr not in ATTRIBUTES:
                self.stop(node, f"attribute .{node.attr} is not allowed")
            if node.attr in ("outer", "repeat") and not (isinstance(base, ast.Name) and base.id == "np"):
                self.stop(node, f"write np.{node.attr}(a, b)")
        node.value = self.visit(base)
        return node

    def visit_comprehension(self, node):
        if node.is_async:
            self.stop(node.target, "async is not allowed")
        return self.generic_visit(node)

    def visit_keyword(self, node):
        if node.arg is None:
            self.stop(node.value, "** in a call is not allowed: write the arguments out")
        self.name(node.value, node.arg)
        node.value = self.visit(node.value)
        return node

    def visit_BinOp(self, node):
        self.generic_visit(node)
        guard = _OPERATORS.get(type(node.op))
        if guard is None or (isinstance(node.left, ast.Constant) and isinstance(node.right, ast.Constant)
                             and all(isinstance(c.value, (int, float)) and abs(c.value) < 100 for c in (node.left, node.right))):
            return node
        return ast.copy_location(ast.Call(func=ast.Name(id=guard, ctx=ast.Load()), args=[node.left, node.right], keywords=[]), node)

    def visit_AugAssign(self, node):
        self.generic_visit(node)
        if isinstance(node.op, (ast.Pow, ast.Mult)) and isinstance(node.target, ast.Name):
            read = ast.copy_location(ast.Name(id=node.target.id, ctx=ast.Load()), node)
            call = ast.Call(func=ast.Name(id="_pow" if isinstance(node.op, ast.Pow) else "_mul", ctx=ast.Load()),
                            args=[read, node.value], keywords=[])
            return ast.copy_location(ast.Assign(targets=[node.target], value=ast.copy_location(call, node)), node)
        if isinstance(node.op, (ast.Pow, ast.Mult, ast.Mod)):
            self.stop(node, "write x = x * y here instead of *=, **= or %=")
        return node

    def visit_Constant(self, node):
        if isinstance(node.value, bytes):
            self.stop(node, "bytes are not allowed")
        if isinstance(node.value, int) and abs(node.value) > 10 ** 15:
            self.stop(node, "that number is too large")
        return node

    def visit_FormattedValue(self, node):
        node.value = self.visit(node.value)
        if node.format_spec is not None and not all(
                isinstance(v, ast.Constant) and len(v.value) <= 8 and all(int(n) <= 100 for n in re.findall(r"\d+", v.value))
                for v in node.format_spec.values):
            self.stop(node, "only a short fixed format is allowed in an f-string, with a width of at most 100")
        return node


def _literal(node) -> bool:
    try:
        ast.literal_eval(node)
        return True
    except (ValueError, TypeError, SyntaxError, MemoryError, RecursionError):
        return False


def _stored_names(tree) -> set:
    """Every name the source gives a value to, in any scope. A name read before it is set is Python's problem."""
    names = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            names.add(node.id)
        elif isinstance(node, ast.arg):
            names.add(node.arg)
        elif isinstance(node, ast.FunctionDef):
            names.add(node.name)
    return names


def _free_method_names(method, methods, taken) -> None:
    """`kind = self.kind(p)` is fine Python and common: the variable gets another name in the tree, here and wherever it is read."""
    mine = {n.id for n in ast.walk(method) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)} & methods
    for old in mine:
        new = old + "_"
        while new in taken or new in methods:
            new += "_"
        for node in ast.walk(method):
            if isinstance(node, ast.Name) and node.id == old:
                node.id = new
            elif isinstance(node, ast.Nonlocal):
                node.names = [new if n == old else n for n in node.names]


def check(source: str, names) -> tuple[ast.Module, str, dict]:
    """The guarded tree, the class name and the manifest. Raises FenceError with a line and a reason."""
    if not isinstance(source, str) or len(source) > MAX_SOURCE:
        raise FenceError(f"the source must be text of at most {MAX_SOURCE} characters")
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError, MemoryError) as err:
        raise FenceError(f"syntax error: {err}") from None
    if sum(1 for _ in ast.walk(tree)) > MAX_NODES:
        raise FenceError("the source is too long")
    body = [n for n in tree.body if not (isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant))
            and not (isinstance(n, (ast.Import, ast.ImportFrom)) and ast.unparse(n) in _IDLE_IMPORTS)]
    classes = [n for n in body if isinstance(n, ast.ClassDef)]
    if len(classes) != 1:
        raise FenceError("the source must define exactly one class, class Name(Box)")
    box = classes[0]
    if (len(box.bases) != 1 or not isinstance(box.bases[0], ast.Name) or box.bases[0].id != "Box"
            or box.keywords or box.decorator_list or getattr(box, "type_params", None)):
        raise FenceError(f"line {box.lineno}: the class must be exactly: class {box.name}(Box):")
    if box.name.startswith("_") or box.name in names:
        raise FenceError(f"line {box.lineno}: {box.name} is taken, pick another class name")

    manifest, methods = None, {}
    for node in box.body:
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            continue
        if isinstance(node, ast.FunctionDef):
            if node.name.startswith("_") or node.decorator_list or getattr(node, "type_params", None):
                raise FenceError(f"line {node.lineno}: method {node.name}: no underscores and no decorators")
            if not node.args.args or node.args.args[0].arg != "self" or node.args.posonlyargs:
                raise FenceError(f"line {node.lineno}: the first parameter of {node.name} must be self")
            methods[node.name] = node
        elif (isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)
              and node.targets[0].id == "manifest"):
            try:
                manifest = ast.literal_eval(node.value)
            except (ValueError, TypeError, SyntaxError, MemoryError, RecursionError):
                raise FenceError(f"line {node.lineno}: manifest must be a plain dict of literal values") from None
        else:
            raise FenceError(f"line {node.lineno}: the class may hold only `manifest = {{...}}` and methods")
    if not isinstance(manifest, dict):
        raise FenceError("the class needs manifest = {...}")
    if "build" not in methods:
        raise FenceError("the class needs a method build(self, p)")

    for method in methods.values():
        _free_method_names(method, set(methods), _stored_names(tree) | set(names))
    taken = set(names) & set(methods) - {"build", "animate"}
    if taken:
        raise FenceError(f"method {sorted(taken)[0]} has the name of a helper: rename it")
    guard = _Guard(frozenset(names), _stored_names(tree), frozenset(methods), box.name)
    new_body = []
    for node in body:
        if node is box:
            guard.in_method = True
            for method in methods.values():
                guard.function(method, method=True)
            guard.in_method = False
            box.body = list(methods.values())
            box.bases = [ast.copy_location(ast.Name(id="Box", ctx=ast.Load()), box)]
            new_body.append(box)
        elif isinstance(node, ast.Assign) or isinstance(node, ast.FunctionDef):
            new_body.append(guard.visit(node))
        else:
            why = _WHY.get(type(node), "at the top level only functions, constants and the class are allowed")
            raise FenceError(f"line {node.lineno}: {why}")
    tree.body = new_body
    return ast.fix_missing_locations(tree), box.name, manifest


# --- Running -----------------------------------------------------------------------------------

MAX_ARRAY = 5_000_000     # numbers in one array


def _room(total) -> None:
    if not abs(total) <= MAX_ARRAY:
        raise ValueError("arrays are limited to 5 million numbers")


def _meet(a, b) -> None:
    """Two arrays of different shapes can make a far larger one."""
    if isinstance(a, np.ndarray) and isinstance(b, np.ndarray) and a.shape != b.shape:
        n = max(a.ndim, b.ndim)
        _room(math.prod(map(max, (1,) * (n - a.ndim) + a.shape, (1,) * (n - b.ndim) + b.shape)))


def _pow(a, b):
    if isinstance(a, int) and isinstance(b, int) and (abs(b) > 64 or abs(a) > 10 ** 6):
        return float(a) ** b
    _meet(a, b)
    return a ** b


def _mul(a, b):
    for seq, n in ((a, b), (b, a)):
        if isinstance(seq, (str, list, tuple)) and isinstance(n, (int, np.integer)) and len(seq) * int(n) > 100_000:
            raise ValueError("that sequence would be too long")
    if isinstance(a, int) and isinstance(b, int) and a.bit_length() + b.bit_length() > 256:
        return float(a) * float(b)
    _meet(a, b)
    return a * b


def _mod(a, b):
    if isinstance(a, str):
        raise ValueError("use an f-string instead of %")
    _meet(a, b)
    return a % b


def _add(a, b):
    _meet(a, b)
    return a + b


def _sub(a, b):
    _meet(a, b)
    return a - b


def _div(a, b):
    _meet(a, b)
    return a / b


def _range(*args):
    r = range(*args)
    if len(r) > 200_000:
        raise ValueError("range is limited to 200000 steps")
    return r


def _only(source, allowed):
    """An object with just the allowed functions of a module; the module itself stays out of reach."""
    return types.SimpleNamespace(**{n: getattr(source, n) for n in allowed if hasattr(source, n)})


def _count(shape) -> int:
    return math.prod(int(v) for v in shape) if isinstance(shape, (tuple, list, np.ndarray)) else int(shape)


def _steps(start, stop=None, step=1, *_, **__):
    start, stop = (0, start) if stop is None else (start, stop)
    return (stop - start) / step


# How many numbers each of these is about to make. Everything else in NUMPY makes at most as many as it
# is given, or two or three times that.
_SIZES = {
    "zeros": lambda shape, *_, **__: _count(shape),
    "ones": lambda shape, *_, **__: _count(shape),
    "full": lambda shape, *_, **__: _count(shape),
    "eye": lambda N, M=None, *_, **__: _count((N, N if M is None else M)),
    "identity": lambda n, *_, **__: _count((n, n)),
    "tri": lambda N, M=None, *_, **__: _count((N, N if M is None else M)),
    "linspace": lambda start, stop, num=50, *_, **__: _count(num) * max(np.size(start), np.size(stop)),
    "logspace": lambda start, stop, num=50, *_, **__: _count(num) * max(np.size(start), np.size(stop)),
    "arange": _steps,
    "repeat": lambda a, repeats, *_, **__: np.size(a) * int(repeats) if np.size(repeats) == 1 else int(np.sum(repeats)),
    "tile": lambda A, reps: np.size(A) * _count(reps),
    "outer": lambda a, b, *_, **__: np.size(a) * np.size(b),
    "kron": lambda a, b: np.size(a) * np.size(b),
    "meshgrid": lambda *xi, **__: math.prod(np.size(x) for x in xi) * len(xi),
    "histogram": lambda a, bins=10, *_, **__: np.size(bins) if np.ndim(bins) else 0 if isinstance(bins, str) else int(bins),
    **{name: lambda arrays, *_, **__: sum(np.size(a) for a in arrays) for name in ("concatenate", "stack", "hstack", "vstack", "column_stack")},
}


_DRAWS = {
    "rand": lambda *shape: _count(shape), "randn": lambda *shape: _count(shape),
    "randint": lambda low, high=None, size=1, *_, **__: _count(size or 1), "uniform": lambda low=0, high=1, size=1: _count(size or 1),
    "normal": lambda loc=0, scale=1, size=1: _count(size or 1), "choice": lambda a, size=1, *_, **__: _count(size or 1),
    "permutation": lambda x: int(x) if np.ndim(x) == 0 else 0,
}


def _sized(function, count):
    """Refuses arrays of absurd size before numpy tries to allocate them."""
    def call(*args, **kwargs):
        try:
            total = count(*args, **kwargs)
            total = abs(total) if total == total else math.inf
        except (TypeError, ValueError, AttributeError, ZeroDivisionError, OverflowError):
            total = 0       # numpy says better than we could what is wrong with these
        _room(total)
        return function(*args, **kwargs)
    return call


def _import(name, *rest):
    """Some numpy functions import a part of numpy when they are called, and Python looks for the way to do it
    in the caller. No source can reach this: names with underscores and import statements are refused."""
    if name.split(".")[0] != "numpy" or name not in sys.modules:
        raise ImportError(f"{name} is not available in a box")
    return _builtins.__import__(name, *rest)


def namespace() -> dict:
    """The names a generated box can use. Built once per box, so one box cannot poison another."""
    import box as kit
    import manimlib

    numpy = _only(np, NUMPY)
    for name, count in _SIZES.items():
        setattr(numpy, name, _sized(getattr(np, name), count))
    numpy.linalg = _only(np.linalg, LINALG)
    generator = random.Random(7)
    numpy.random = types.SimpleNamespace(**{
        n: _sized(getattr(np.random.RandomState(7), n), _DRAWS[n]) for n in NP_RANDOM})
    names = {n: getattr(manimlib, n) for n in MANIM if hasattr(manimlib, n)}
    hidden = {"faded", "readable", "seen_tone", "said_colors", "free_color", "wearing", "Box", "check_manifest", "normalize", "picture_problems", "Params", "ITEM_CHARS", "np", "math", "re",
              "compile_expression", "one_axis", "number", "integer", "choice", "words", "items", "switch", "TITLE",
              "fact", "known_digits", "set_view", "set_theme", "set_language", "guess_language", "THEMES", "LIGHT", "shown", "FRAMES", "Versus", "MOVABLE", "complete_manifest", "compare_mode"}
    names.update({n: getattr(kit, n) for n in kit.__all__ if n not in hidden and not isinstance(getattr(kit, n), types.ModuleType)})
    names["Tex"] = names["MathTex"] = kit.formula
    # Constants are copied: UP += 1 in one box must not move every other box.
    names = {k: v.copy() if isinstance(v, (np.ndarray, list, dict)) else v for k, v in names.items()}
    names.update(BUILTINS)
    names.update(range=_range, np=numpy, math=_only(math, MATH), random=_only(generator, RANDOM),
                 Box=kit.Box, Text=_plain_text, DEG=math.pi / 180)
    return names


def _plain_text(text, font_size=34, color="#E8ECF2", **_):
    """manimgl's Text for a model that writes it from habit: our label, at about the same size."""
    import box as kit
    return kit.label(text, size=float(font_size) / 100, color=color, width=13)


def load(source: str):
    """Checks the source and returns the box class, with its manifest attached and validated."""
    import box as kit
    names = namespace()
    tree, class_name, manifest = check(source, names)
    kit.check_manifest(manifest)
    scope = {**names, "__name__": "generated_box", "_pow": _pow, "_mul": _mul, "_mod": _mod,
             "_add": _add, "_sub": _sub, "_div": _div,
             "__builtins__": {"__build_class__": BUILTINS_BUILD_CLASS, "__import__": _import}}
    try:
        code = compile(tree, "<generated box>", "exec")
    except (SyntaxError, ValueError, RecursionError) as err:  # legal tree, illegal program: return outside a function
        raise FenceError(f"syntax error: {err}") from None
    exec(code, scope)
    cls = scope[class_name]
    cls.manifest = manifest
    cls.sealed = json.dumps(manifest)  # a box can change its own dict while it runs; this copy it cannot
    return cls


import builtins as _builtins  # noqa: E402
BUILTINS_BUILD_CLASS = _builtins.__build_class__


class Stage:
    """What a box gets as `scene`: only the things an animation needs."""

    __slots__ = ("play", "wait", "add", "remove", "bring_to_front", "bring_to_back")

    def __init__(self, scene):
        def play(*animations, **options):
            scene.play(*animations, **{k: v for k, v in options.items() if k in ("run_time", "rate_func", "lag_ratio")})

        def wait(duration=0.5):
            scene.wait(min(max(float(duration), 0.0), 5.0))

        def add(*mobjects):
            from box import layers
            scene.add(*layers(list(mobjects)))

        def remove(*mobjects):
            from box import layers
            scene.remove(*layers(list(mobjects)))

        self.play, self.wait, self.add, self.remove = play, wait, add, remove
        self.bring_to_front = lambda *m: (scene.bring_to_front(*m), None)[1]
        self.bring_to_back = lambda *m: (scene.bring_to_back(*m), None)[1]


# --- Limits ------------------------------------------------------------------------------------

MEMORY_ALLOWANCE = 1_500_000_000
GRACE = 6.0


@contextlib.contextmanager
def limits(seconds: float, on_kill=None):
    """Stops a box that runs too long or eats memory.

    A timer raises FenceTimeout in the main thread, which ends any Python loop on every system. Code
    stuck inside one C call cannot be interrupted, so after a grace period the process ends itself:
    through a timer thread (`on_kill` can still send a last message), and on POSIX also through
    SIGALRM with its default action, which needs no cooperation from Python at all.
    """
    main = threading.get_ident()
    state = {"done": False}
    lock = threading.Lock()

    def expire():
        with lock:
            if not state["done"]:
                state["fired"] = True
                ctypes.pythonapi.PyThreadState_SetAsyncExc(ctypes.c_ulong(main), ctypes.py_object(FenceTimeout))

    def kill():
        with lock:
            if state["done"]:
                return
            if on_kill:
                on_kill()
            os._exit(70)

    watcher = threading.Thread(target=_watch_memory, args=(state, on_kill), daemon=True)
    timers = [threading.Timer(seconds, expire), threading.Timer(seconds + GRACE, kill)]
    memory = _limit_memory()
    alarm = _arm_alarm(seconds + 2 * GRACE)
    for timer in timers:
        timer.daemon = True
        timer.start()
    watcher.start()
    try:
        yield
    finally:
        with lock:
            state["done"] = True
        for timer in timers:
            timer.cancel()
        if state.get("fired"):
            # Fired but perhaps not delivered yet: withdraw it so it cannot hit innocent code.
            ctypes.pythonapi.PyThreadState_SetAsyncExc(ctypes.c_ulong(main), None)
        alarm()
        memory()


def _watch_memory(state, on_kill):
    """Where the system enforces no limit, a thread looks at the process size five times a second."""
    if sys.platform.startswith("linux"):
        return
    try:
        import psutil
        process = psutil.Process()
        ceiling = process.memory_info().rss + MEMORY_ALLOWANCE
        while not state["done"]:
            if process.memory_info().rss > ceiling:
                if on_kill:
                    on_kill()
                os._exit(70)
            time.sleep(0.2)
    except Exception:  # no psutil or no permission: the other limits stay
        return


def _arm_alarm(seconds):
    if os.name != "posix":
        return lambda: None
    import signal
    previous = signal.signal(signal.SIGALRM, signal.SIG_DFL)
    signal.setitimer(signal.ITIMER_REAL, seconds)

    def disarm():
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)
    return disarm


def _limit_memory():
    """Address space on Linux: allocations beyond the allowance raise MemoryError. macOS ignores this limit
    and Windows has none: there _watch_memory does what it can."""
    if not sys.platform.startswith("linux"):
        return lambda: None
    import resource
    try:
        with open("/proc/self/statm") as f:
            used = int(f.read().split()[0]) * resource.getpagesize()
        soft, hard = resource.getrlimit(resource.RLIMIT_AS)
        wanted = used + MEMORY_ALLOWANCE
        if hard != resource.RLIM_INFINITY:
            wanted = min(wanted, hard)
        resource.setrlimit(resource.RLIMIT_AS, (wanted, hard))
    except (OSError, ValueError):
        return lambda: None
    return lambda: resource.setrlimit(resource.RLIMIT_AS, (soft, hard))


