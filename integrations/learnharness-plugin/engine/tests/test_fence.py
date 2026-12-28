"""Attempts to get out of the fence, and proof that honest boxes pass it."""

import os
import sys
import time

import pytest
from conftest import ENGINE, source

import fence
import studio

ESCAPES = {
    "import": "import os\nreturn dot((0, 0))",
    "from import": "from os import system\nreturn dot((0, 0))",
    "dunder import": "return __import__('os')",
    "open": "return open('/etc/passwd')",
    "eval": "return eval('1')",
    "exec": "return exec('1')",
    "getattr": "return getattr(p, 'x')",
    "type": "return type(p)",
    "globals": "return globals()",
    "vars": "return vars(self)",
    "class walk": "return ().__class__.__bases__[0].__subclasses__()",
    "function globals": "return label.__globals__",
    "frame walk": "return (x for x in [1]).gi_frame.f_back",
    "format walk": "return '{0.__class__}'.format(p)",
    "format_map": "return '{x}'.format_map(p)",
    "f-string dunder": "return f'{p.__class__}'",
    "f-string attribute": "return f'{np.ctypeslib}'",
    "nested f-string width": "w = 9\nreturn f'{1:{w}}'",
    "huge f-string width": "return f'{1:999999999}'",
    "wide f-string": "return f'{1:99999999}'",
    "precise f-string": "return f'{1:.9999f}'",
    "outer of a ufunc": "return np.add.outer(np.ones(9), np.ones(9))",
    "repeat of an array": "return np.ones(9).repeat(10 ** 9)",
    "import through the builtins": "return __builtins__['__import__']('os')",
    "changing the view": "return set_view('compact')",
    "numpy file": "return np.fromfile('/etc/passwd')",
    "numpy load": "return np.load('x.npy')",
    "numpy savetxt": "return np.savetxt('x', [1])",
    "numpy lib": "return np.lib",
    "ndarray tofile": "return np.zeros(3).tofile('x')",
    "ndarray dump": "return np.zeros(3).dump('x')",
    "ndarray ctypes": "return np.zeros(3).ctypes",
    "mobject to file": "return dot((0, 0)).save_to_file('x')",
    "shader code": "return dot((0, 0)).set_color_by_code('x')",
    "replace shader": "return dot((0, 0)).replace_shader_code('a', 'b')",
    "scene writer": "return self.scene.file_writer",
    "image": "return ImageMobject('/etc/passwd')",
    "svg": "return SVGMobject('/etc/passwd')",
    "sound": "return Sound('x')",
    "try": "try:\n    pass\nexcept:\n    pass",
    "with": "with p:\n    pass",
    "match class pattern": "match p:\n    case dict(file_writer=x):\n        return x",
    "global": "global x\nx = 1",
    "del": "x = 1\ndel x",
    "raise": "raise 1",
    "yield": "yield 1",
    "await": "return [x async for x in p]",
    "bytes": "return b'x'",
    "shift bomb": "return 1 << 10 ** 9",
    "underscore keyword": "return dict(_x=1)",
    "double star": "return Circle(**{'texture_paths': {'a': '/etc/passwd'}})",
    "patch manim": "Circle.shift = 1\nreturn dot((0, 0))",
    "patch numpy": "np.sin = 1\nreturn dot((0, 0))",
    "rebind self": "self = dot((0, 0))\nreturn self.save_to_file('x')",
    "lambda self": "return (lambda self: self.save_to_file)(dot((0, 0)))",
    "loop self": "for self in [dot((0, 0))]:\n    return self.save_to_file('x')",
    "comprehension self": "return [self.save_to_file for self in [dot((0, 0))]]",
    "walrus self": "return (self := dot((0, 0)))",
    "nested def self": "def f(self):\n    return self.save_to_file\nreturn f(dot((0, 0)))",
    "class by name": "return Test.build(dot((0, 0)), p)",
    "base by name": "return Box.animate",
    "nested class": "class X:\n    pass",
    "decorator": "@dot\ndef f():\n    pass",
    "star import name": "return builtins",
    "breakpoint": "breakpoint()",
    "input": "return input()",
    "super": "return super()",
    "object": "return object()",
    "private guard": "return _mul(1, 2)",
}


@pytest.mark.parametrize("name", ESCAPES)
def test_escape_is_refused(name):
    with pytest.raises(fence.FenceError):
        fence.load(source(ESCAPES[name]))


OUTSIDE = {
    "import at the top": "import os",
    "statement at the top": "for x in [1]:\n    pass",
    "call at the top": "print(1)",
    "second class": "class Other(Box):\n    pass",
    "method name in a helper": "def f():\n    return build",
    "self in a helper": "def f(self):\n    return self.save_to_file",
    "shadowing a helper": "def label(x):\n    return x",
}


@pytest.mark.parametrize("name", OUTSIDE)
def test_code_around_the_class(name):
    with pytest.raises(fence.FenceError):
        fence.load(source(head=OUTSIDE[name]))


def test_program_that_cannot_compile():
    with pytest.raises(fence.FenceError, match="syntax error"):
        fence.load(source(extra="def f(self):\n    break"))


BODIES = {
    "attribute in the class": "other = 1",
    "method leaked through a default": "def f(self, g=build):\n    return g",
    "method leaked through a list": "found = [build]",
    "private method": "def _x(self):\n    pass",
    "dunder method": "def __init__(self):\n    pass",
    "static method": "def f(x):\n    return x",
    "lambda in the class": "f = lambda self: self",
}


@pytest.mark.parametrize("name", BODIES)
def test_code_inside_the_class(name):
    with pytest.raises(fence.FenceError):
        fence.load(source(extra=BODIES[name]))


@pytest.mark.parametrize("header", [
    "class Test(Box, metaclass=dict):", "class Test(dict):", "class Test:", "class Test(Box, dict):", "class Test(*[Box]):",
])
def test_class_header(header):
    with pytest.raises(fence.FenceError):
        fence.load(source().replace("class Test(Box):", header))


def test_manifest_must_be_literal():
    with pytest.raises(fence.FenceError):
        fence.load(source().replace('"example": {}', '"example": dict()'))


def test_texture_files_cannot_be_opened():
    """texture_paths can travel in a plain dict (axis_config=...), so opening pictures is switched off."""
    cls = fence.load(source("return [Axes((0, 1), (0, 1), axis_config={'texture_paths': {'Texture': '/etc/hostname'}}),"
                            " DotCloud([[0, 0, 0]], texture_paths={'Texture': '/etc/hostname'})]"))
    with pytest.raises((RuntimeError, TypeError)):
        studio.picture(cls, {}, generated=True)


def test_one_box_cannot_change_the_next():
    fence.load(source("SERIES.append('x')\nx = UP\nx += 5\nreturn dot((0, 0))"))().build({})
    names = fence.namespace()
    assert "x" not in names["SERIES"] and tuple(names["UP"]) == (0, 1, 0)


def test_manifest_changed_at_run_time_does_not_reach_the_catalog():
    cls = fence.load(source("self.manifest['id'] = self\nreturn dot((0, 0), 1)"))
    studio.picture(cls, {}, generated=True)
    assert studio.manifest_of(cls)["id"] == "test_box"


HONEST = {
    "plain": "return dot((0, 0), 1)",
    "loops and closures": "parts = []\nfor k in range(5):\n    parts.append(dot((k, 0), 0.2, SERIES[k]))\nreturn parts",
    "numpy": "x = np.linspace(0, 6, 50)\nreturn line(np.stack([x - 3, np.sin(x)], 1), BLUE)",
    "manim classes": "c = Circle(radius=1, color=BLUE).shift(2 * LEFT)\nreturn VGroup(c, Square().next_to(c, RIGHT), Text('a'))",
    "axes with numbers": "a = Axes((0, 5), (0, 5), width=8, height=5)\na.add_coordinate_labels = 0\nreturn a",
    "power and mod": "x = 3\nx = x * 2 ** 3 % 7\nreturn dot((x / 10, 0), 1)",
    "walrus and starred": "a, *rest = [1, 2, 3]\nreturn [dot((v, 0), 0.2) for v in rest if (w := v) > 0]",
    "string work": "s = ', '.join(sorted(['b', 'a'])).upper()\nreturn label(f'{s} {3.14159:.2f}', width=5)",
}


@pytest.mark.parametrize("name", [n for n in HONEST if n != "axes with numbers"])
def test_honest_code_passes(name):
    cls = fence.load(source(HONEST[name]))
    image, _ = studio.picture(cls, {}, width=320, generated=True)
    assert max(high for _, high in image.getextrema()) > 100


def test_axes_with_numbers_need_no_pango():
    cls = fence.load(source("a = Axes((0, 3), (0, 3), width=8, height=5, axis_config={'include_numbers': True})\nreturn a"))
    studio.picture(cls, {}, width=320, generated=True)


def test_attribute_on_foreign_object_is_refused():
    with pytest.raises(fence.FenceError, match="only be set on self"):
        fence.load(source(HONEST["axes with numbers"]))


def test_params_read_as_attributes_even_when_named_like_dict_methods():
    params = '"items": {"type": "int", "min": 0, "max": 3, "step": 1, "default": 2, "label": {"en": "i", "pl": "i"}}'
    cls = fence.load(source("return dot((p.items, p['items']), 1)", params=params))
    assert abs(studio.kit.layers(cls().build({"items": 2}))[0].get_center()[0] - 2) < 1e-6


def test_endless_loop_ends():
    cls = fence.load(source("while True:\n    pass"))
    start = time.time()
    with pytest.raises(fence.FenceTimeout), fence.limits(0.5):
        cls().build({})
    assert time.time() - start < 3
    time.sleep(0.05)  # and no late exception arrives afterwards
    assert sum(range(1000)) == 499500


def test_endless_loop_with_comprehensions_ends():
    cls = fence.load(source("def f(n):\n    return [f(n + 1) for x in range(3)] if n < 40 else 1\nreturn f(0)"))
    with pytest.raises(fence.FenceTimeout), fence.limits(0.5):
        cls().build({})


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="the limit exists on Linux")
def test_memory_bomb_is_stopped():
    cls = fence.load(source("x = [1] * 1000\nwhile True:\n    x = x + x"))
    with pytest.raises((MemoryError, fence.FenceTimeout)), fence.limits(20):
        cls().build({})


@pytest.mark.parametrize("code", ["return 9 ** 9 ** 9 ** 9", "return 'a' * 10 ** 9", "return [0] * 10 ** 9",
                                  "return range(10 ** 12)", "return np.zeros(10 ** 10)", "return np.ones((10 ** 5, 10 ** 5))",
                                  "x = 'a%s'\nreturn x % 'b'"])
def test_absurd_sizes_are_refused_quickly(code):
    cls = fence.load(source(code))
    start = time.time()
    with pytest.raises((ValueError, OverflowError)):
        cls().build({})
    assert time.time() - start < 1


@pytest.mark.parametrize("line", ["import os", "import numpy", "import numpy as np, os", "import math as m", "from os import path", "from manimlib import os"])
def test_imports_at_the_top_are_refused(line):
    with pytest.raises(fence.FenceError, match="line 1: imports are not allowed"):
        fence.load(f"{line}\n{source('return dot((0, 0), 1, BLUE)')}")


def test_habitual_imports_are_dropped_not_run():
    cls = fence.load("import numpy as np\nimport math\nimport random\nfrom manimlib import *\n" + source("return dot((np.cos(0), math.pi), 1, BLUE)"))
    assert cls().build({}) is not None
    with pytest.raises(fence.FenceError):
        fence.load("import numpy as np\n" + source('return np.fromfile("/etc/passwd")'))


def test_errors_name_the_line():
    with pytest.raises(fence.FenceError, match=r"line \d+: imports are not allowed"):
        fence.load(source("import os"))
    cls = fence.load(source("x = 1\nreturn x / 0"))
    with pytest.raises(ZeroDivisionError) as caught:
        cls().build({})
    assert studio.explain(caught.value).startswith("line ")


def test_the_guide_for_authors_is_true():
    """The example in AUTHORING.md must pass, and every helper it names must exist."""
    import re

    import box as kit
    text = open(os.path.join(ENGINE, "AUTHORING.md"), encoding="utf-8").read()
    code = re.search(r"```python\n(.*?)```", text, re.S).group(1)
    cls = fence.load(code)
    for params in studio.extremes(cls.manifest):
        studio.picture(cls, params, 320, generated=True, strict=True)
    kit.check_declared(cls.manifest)
    assert studio.broken_links(cls) == []
    assert all(f'"{verb}"' in text for verb in kit.LINKS)
    names = set(fence.namespace())
    spoken = set(re.findall(r"`([a-z_]+)\(", text.split("## Frame")[1].split("## Not allowed")[0])) - {
        "play", "wait", "add", "remove", "build", "animate"}
    assert spoken <= names, spoken - names
    assert {"INK", "MUTED", "PINK", "SERIES", "Circle", "Axes", "GrowArrow", "Indicate", "rush_from"} <= names


# --- numpy: everything on the list works, nothing on it takes all the memory ---------------------

CALLS = {
    **dict.fromkeys("append convolve cross divide dot interp isclose kron logspace maximum minimum fmax fmin hypot arctan2 mod multiply outer "
                    "polyval power searchsorted subtract digitize isin add".split(), "(np.array([1., 2., 3.]), np.array([1., 2., 3.]))"),
    "interp": "(1.5, np.arange(3), np.arange(3))", "logspace": "(0, 1, 5)", "linspace": "(0, 1)", "full": "(3, 1)", "clip": "(a, 0, 1)",
    "average": "(a)", "where": "(a > 1, a, 0)", "rot90": "(m)", "trace": "(m)", "tril": "(m)", "triu": "(m)", "fliplr": "(m)", "flipud": "(m)",
    "transpose": "(m)", "eye": "(3)", "identity": "(3)", "tri": "(3)", "zeros": "(3)", "ones": "(3)", "arange": "(3)", "meshgrid": "(a, a)",
    "repeat": "(a, 2)", "tile": "(a, 2)", "roll": "(a, 1)", "reshape": "(a, (3, 1))", "polyfit": "(a, a, 1)", "percentile": "(a, 50)",
    "quantile": "(a, 0.5)", "concatenate": "([a, a])", "stack": "([a, a])", "hstack": "([a, a])", "vstack": "([a, a])", "column_stack": "([a, a])",
    "squeeze": "(np.ones((1, 3)))", "unwrap": "(a)", "arccos": "(0.5)", "arcsin": "(0.5)", "arctanh": "(0.5)", "float64": "(1)", "int64": "(1)",
}


@pytest.mark.parametrize("name", [n for n in fence.NUMPY if hasattr(fence.np, n)])
def test_every_numpy_name_works_inside(name):
    """np.kron was on the list and failed: some functions import a part of numpy when called."""
    import box as kit
    call = "" if name in ("pi", "e", "inf", "nan", "newaxis") else CALLS.get(name, "(a)")
    cls = fence.load(source(f"a = np.array([1.0, 2.0, 3.0])\nm = np.ones((3, 3))\nx = np.{name}{call}\nreturn dot((0, 0))"))
    cls().build(kit.normalize(cls.manifest, {}))


@pytest.mark.parametrize("name", fence.LINALG)
def test_linalg_works_inside(name):
    call = {"solve": "(m, np.ones(3))", "matrix_power": "(m, 3)"}.get(name, "(m)")
    cls = fence.load(source(f"m = np.eye(3) * 2\nx = np.linalg.{name}{call}\nreturn dot((0, 0))"))
    cls().build({})


DRAWS = {"rand": "(3)", "randn": "(2, 3)", "randint": "(0, 5, 3)", "uniform": "(0, 1, 3)", "normal": "(0, 1, 3)", "choice": "([1, 2, 3], 2)", "permutation": "(4)"}


def test_the_guide_lists_the_np_random_names_that_work():
    text = open(os.path.join(ENGINE, "AUTHORING.md"), encoding="utf-8").read()
    assert text.split("plus `np.random` (`", 1)[1].split("`", 1)[0].split() == fence.NP_RANDOM == list(DRAWS)


@pytest.mark.parametrize("name", fence.NP_RANDOM)
def test_every_np_random_name_works_inside(name):
    """rand and normal were in the guide and refused by the fence (finding adversary3)."""
    cls = fence.load(source(f"x = np.random.{name}{DRAWS[name]}\nreturn dot((0, 0))"))
    cls().build({})


def test_a_variable_may_have_the_name_of_a_method():
    """`kind = self.kind(p)` cost a whole rewrite of the source (finding board15)."""
    cls = fence.load(source("kind = self.kind(2)\nrows = [kind + k for k in range(3)]\nreturn dot((kind, rows[0] - 6), 0.5)",
                            extra="def kind(self, x):\n    x = x + 1\n    return x"))
    b = cls()
    assert b.build({}).get_center()[:2] == pytest.approx((3, -3), abs=0.01) and b.kind(1) == 2
    with pytest.raises(fence.FenceError, match="call it as self.kind"):
        fence.load(source("return dot((kind(2), 0))", extra="def kind(self, x):\n    return x"))


HUGE = {
    "random": "np.random.rand(10 ** 9)", "random shape": "np.random.normal(0, 1, (10 ** 5, 10 ** 5))", "random size": "np.random.uniform(0, 1, size=10 ** 9)",
    "zeros": "np.zeros((10 ** 5, 10 ** 5))", "arange": "np.arange(2 * 10 ** 9)", "arange step": "np.arange(0, 1, 1e-9)", "arange float": "np.arange(1e300)",
    "linspace": "np.linspace(0, 1, 10 ** 9)", "logspace": "np.logspace(0, 1, 10 ** 9)", "repeat": "np.repeat(1, 10 ** 9)",
    "repeat each": "np.repeat([1, 2], [10 ** 9, 1])", "tile": "np.tile([1, 2], 10 ** 9)", "tile by shape": "np.tile([1], (10 ** 5, 10 ** 5))",
    "outer": "np.outer(np.ones(10 ** 5), np.ones(10 ** 5))", "kron": "np.kron(np.ones(10 ** 5), np.ones(10 ** 5))",
    "meshgrid": "np.meshgrid(np.ones(10 ** 4), np.ones(10 ** 4))", "tri": "np.tri(10 ** 5)", "eye": "np.eye(10 ** 5)", "identity": "np.identity(10 ** 5)",
    "bins": "np.histogram([1, 2], 10 ** 9)", "growing": "[a := np.zeros(10 ** 6), [a := np.concatenate([a, a]) for k in range(9)]]",
    "sum of shapes": "np.ones((10 ** 6, 1)) + np.ones(10 ** 6)", "difference of shapes": "np.ones((10 ** 6, 1)) - np.ones(10 ** 6)",
    "product of shapes": "np.ones((10 ** 6, 1)) * np.ones(10 ** 6)", "share of shapes": "np.ones((10 ** 6, 1)) / np.ones(10 ** 6)",
}


@pytest.mark.parametrize("name", HUGE)
def test_huge_arrays_are_refused_before_they_exist(name):
    """Only Linux has a memory limit that stops one large allocation; this must not need it."""
    import tracemalloc
    cls = fence.load(source(f"x = {HUGE[name]}\nreturn dot((0, 0))"))
    tracemalloc.start()
    try:
        with pytest.raises(ValueError, match="5 million"):
            cls().build({})
        assert tracemalloc.get_traced_memory()[1] < 200e6
    finally:
        tracemalloc.stop()


def test_ordinary_formats_and_sums_pass():
    cls = fence.load(source("""s = f"{1.234:.2f} {5:>10} {0.5:+.1%} {7:03d}"
a = [1] + [2]
b = "x" + "y"
t = np.maximum.accumulate(np.array([1, 3, 2])) - 1
c = np.ones((3, 1)) + np.ones(4) / 2
near = narrow()
return [label(s + b + str(len(a)) + str(t[2]) + str(c.shape), width=8)]"""))
    assert cls().build({})[0].text == "1.23          5 +50.0% 007xy22(3, 4)".replace("          ", " ")


def test_the_other_side_of_a_comparison_is_in_reach():
    import studio
    cls = fence.load(source("return [label(self.versus.name + '/' + self.versus.other if self.versus else 'alone')]"))
    assert studio._parts(cls, {})[0].text == "alone"
    import box as kit
    assert studio._parts(cls, {}, kit.Versus({}, "a", "b"))[0].text == "a/b"
