"""Parameters, expressions, formulas, text and layout helpers."""

import math

import numpy as np
import pytest

import box as kit
from expr import ExpressionError, curve, to_tex
from formula import formula
from text import label, reading, text_width


def spec(**params):
    return {"params": params}


NUMBER = kit.number(0, 10, 5, "n", "n")


@pytest.mark.parametrize("given, got", [
    (3, 3), (-5, 0), (99, 10), ("4,5", 4.5), ("12%", 10), (None, 5), (float("nan"), 5), (float("inf"), 5), ("x", 5), ([1], 5), (True, 5),
])
def test_numbers(given, got):
    assert kit.normalize(spec(n=NUMBER), {"n": given}).n == got


@pytest.mark.parametrize("given, got", [
    (["a", "b"], ["a", "b"]), ("a, b", ["a", "b"]), ("a; b, c", ["a", "b, c"]), (["a"], ["a", "…"]), ([], ["x", "y"]), (7, ["x", "y"]),
    (list("abcdef"), list("abc")), ([" ", "a", None, {"b": 1}, "c"], ["a", "c"]),
])
def test_lists(given, got):
    assert kit.normalize(spec(v=kit.items(["x", "y"], "v", "v", 2, 3)), {"v": given})["v"] == got


def test_other_kinds():
    m = spec(k=kit.choice(["One", "two"], "two", "k", "k"), t=kit.words("d", "t", "t", max=5), b=kit.switch(False, "b", "b"),
             i=kit.integer(0, 9, 3, "i", "i"), v=kit.items([1, 2], "v", "v", 2, 4, item="number"))
    p = kit.normalize(m, {"k": "one", "t": "  a\n b\x00cdefg", "b": "tak", "i": 2.6, "v": ["1,5", "x", 3], "unknown": 1})
    assert p == {"k": "One", "t": "a b c"[:5], "b": True, "i": 3, "v": [1.5, 3.0]}
    assert kit.normalize(m, "nonsense") == {"k": "two", "t": "d", "b": False, "i": 3, "v": [1, 2]}


def test_defaults_are_not_shared():
    m = spec(v=kit.items(["x", "y"], "v", "v", 2, 3))
    kit.normalize(m, {})["v"].append("z")
    assert kit.normalize(m, {})["v"] == ["x", "y"]


@pytest.mark.parametrize("text, x, y", [
    ("y = 2x^2-3x+1", 2, 3), ("sin(2x)/x", 1, math.sin(2)), ("|x|-1", -3, 2), ("0,5x", 4, 2), ("x(x+1)", 2, 6), ("2pi x", 1, 2 * math.pi),
    ("(x+1)(x-1)", 3, 8), ("where(x<0, 0, x)", -2, 0), ("-x^2", 3, -9), ("e^x", 1, math.e), ("2e-1x", 10, 2), ("√(x)", 9, 3), ("max(x, 2)", 1, 2),
])
def test_expressions(text, x, y):
    assert curve(text)(np.array([float(x)]))[0] == pytest.approx(y)


@pytest.mark.parametrize("text", [
    "__import__('os')", "x.real", "lambda: 1", "x[0]", "open('a')", "'a'*9", "x if x else 1", "[x]", "", "2 +", "foo(x)", "zz", "sin(x, x)",
    "x" * 500, "(" * 150 + "x" + ")" * 150, "sin", "x and 1", "f(x=1)", "1<x<2", "x@x", "x<<9", "~x",
])
def test_bad_expressions(text):
    with pytest.raises(ExpressionError):
        curve(text)(np.array([1.0]))


def test_expressions_survive_infinity():
    y = curve("9^9^9^9 + 1/x")(np.array([0.0, 1.0]))
    assert np.isinf(y).all()


def test_tex():
    assert to_tex("a*sin(b*x) + c", ("x", "a", "b", "c")) == r"a\,\sin(b\,x) + c"
    assert to_tex("(x+1)/x^2") == r"\frac{x + 1}{x^{2}}"
    assert to_tex("3-(x-1)") == "3 - (x - 1)"


@pytest.mark.parametrize("tex", [
    r"\frac{a}{b}", r"$E=mc^2$", r"\sum_{i=1}^n x_i", r"\text{prędkość} = \dfrac{s}{t}", r"\sqrt{x^2+1}", r"\begin{matrix}1&2\\3&4\end{matrix}",
    r"\nonsense{x}", "", r"\frac{", "zażółć",
])
def test_formula_always_draws_and_fits(tex):
    mob = formula(tex, 0.8, at=(1, 1), width=2.0)
    if tex:
        assert mob.family_members_with_points()
        assert mob.get_width() <= 2.01
        assert abs(mob.get_center()[0] - 1) < 0.1


@pytest.mark.parametrize("text", ["a", "Zażółć gęślą jaźń " * 8, "Konstantynopolitańczykowianeczka", "a b", "WWWWW WWWWW WWWWW", "你好 العربية 😀"])
@pytest.mark.parametrize("width", [0.6, 1.5, 6])
@pytest.mark.parametrize("lines", [1, 3])
def test_label_stays_in_its_place(text, width, lines):
    mob = label(text, 0.4, width=width, lines=lines)
    if mob.family_members_with_points():
        assert mob.get_width() <= width + 0.03
        assert mob.get_height() <= lines * 0.4 * 1.3 + 0.05


def test_polish_letters_are_drawn_not_skipped():
    for char in "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ":
        assert label(char).family_members_with_points(), char
        assert text_width(char, 1) > 0.2


def test_reading_keeps_the_value():
    assert reading("very long name " * 9, "42.5 kg", width=2.2).text.endswith("42.5 kg")


def test_spread():
    out = kit.spread([1, 1, 1, 5], 0.5, 0, 6)
    assert min(np.diff(sorted(out))) >= 0.5 - 1e-6 and min(out) >= 0 and max(out) <= 6
    assert out[3] == pytest.approx(5, abs=0.6)
    squeezed = sorted(kit.spread([3] * 9, 1, 0, 4))
    assert squeezed[0] >= -1e-6 and squeezed[-1] <= 4 + 1e-6 and min(np.diff(squeezed)) == pytest.approx(0.5)


@pytest.mark.parametrize("value, text", [
    (0, "0"), (1200, "1200"), (12345, "12,345"), (0.02, "0.02"), (-3.5, "−3.5"), (2e6, "2M"), (6.86e9, "6.86×10⁹"), (float("inf"), "∞"), (0.1 + 0.2, "0.3"),
])
def test_fmt(value, text):
    assert kit.fmt(value) == text


def test_ticks_differ():
    for lo, hi in ((99, 101), (0, 6000), (-1, 1), (0, 1e9), (1e-3, 2e-3), (0, 12345678)):
        words = kit.tick_words(kit.nice_ticks(lo, hi, 6))
        assert len(set(words)) == len(words), words


def test_plot_clips_and_breaks():
    plot = kit.Plot(kit.BODY, (-2, 2), (-5, 5))
    x = np.linspace(-2, 2, 401)
    with np.errstate(all="ignore"):
        runs = plot.runs(x, 1 / x)
    assert len(runs) == 2  # the jump through infinity is not drawn as a wall
    a = plot.area
    for run in runs:
        assert run[:, 1].min() >= a.y0 - 1e-6 and run[:, 1].max() <= a.y1 + 1e-6


@pytest.mark.parametrize("change", [
    {"id": "Bad Id"}, {"title": "x"}, {"title": {"en": "x"}}, {"good_for": []}, {"shape": "x"}, {"params": []}, {"example": {"nope": 1}},
    {"params": {"n": {"type": "number", "min": 1, "max": 0, "step": 1, "default": 0, "label": {"en": "n", "pl": "n"}}}},
    {"params": {"n": {"type": "number", "min": 0, "max": 1, "step": 1, "default": 5, "label": {"en": "n", "pl": "n"}}}},
    {"params": {"n": {"type": "color", "default": 5, "label": {"en": "n", "pl": "n"}}}},
    {"params": {"n": {"type": "text", "max": 3, "default": "long", "label": {"en": "n", "pl": "n"}}}},
])
def test_bad_manifests(change, shelf):
    good = shelf.builtin["orbit"].manifest
    kit.check_manifest(good)
    with pytest.raises(ValueError):
        kit.check_manifest({**good, **change})
