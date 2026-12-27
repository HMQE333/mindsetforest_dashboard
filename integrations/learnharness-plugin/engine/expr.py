"""Expressions in x for plots: "x^2 - 3x", "sin(2x)/x", "where(x<0, 0, x)".

The text comes from a model or a person, so it is parsed into a tree and only the kinds of nodes
listed here are evaluated, over numpy. Nothing is ever handed to eval.
"""

from __future__ import annotations

import ast
import re

import numpy as np

FUNCTIONS = {
    "sin": np.sin, "cos": np.cos, "tan": np.tan, "asin": np.arcsin, "acos": np.arccos, "atan": np.arctan,
    "arcsin": np.arcsin, "arccos": np.arccos, "arctan": np.arctan, "tg": np.tan,
    "sinh": np.sinh, "cosh": np.cosh, "tanh": np.tanh, "exp": np.exp,
    "ln": np.log, "log": np.log, "log2": np.log2, "log10": np.log10,
    "sqrt": np.sqrt, "cbrt": np.cbrt, "abs": np.abs, "sign": np.sign, "floor": np.floor, "ceil": np.ceil,
    "step": lambda v: np.where(v < 0, 0.0, 1.0), "relu": lambda v: np.maximum(v, 0.0),
    "sigmoid": lambda v: 1 / (1 + np.exp(-v)), "gauss": lambda v: np.exp(-v * v / 2),
    "min": np.minimum, "max": np.maximum, "where": np.where, "mod": np.mod, "pow": np.power,
}
ARITY = {"min": 2, "max": 2, "mod": 2, "pow": 2, "where": 3}
CONSTANTS = {"pi": np.pi, "e": np.e, "tau": 2 * np.pi, "phi": (1 + 5 ** 0.5) / 2}
_BINARY = {ast.Add: np.add, ast.Sub: np.subtract, ast.Mult: np.multiply, ast.Div: np.divide,
           ast.Pow: np.power, ast.Mod: np.mod}
_COMPARE = {ast.Lt: np.less, ast.LtE: np.less_equal, ast.Gt: np.greater, ast.GtE: np.greater_equal}
MAX_LENGTH, MAX_NODES = 200, 120


class ExpressionError(ValueError):
    pass


def _tidy(source: str, names) -> str:
    """Accepts what people write: y = 2x^2, |x|, 3 sin x is refused but 3sin(x) is fine."""
    s = str(source).strip()
    if len(s) > MAX_LENGTH:
        raise ExpressionError("the expression is too long")
    s = re.sub(r"^\s*(?:y|f\s*\(\s*\w+\s*\))\s*=(?!=)", "", s)
    for old, new in (("−", "-"), ("–", "-"), ("·", "*"), ("×", "*"), ("÷", "/"), ("π", " pi "), ("²", "**2"),
                     ("³", "**3"), ("√", "sqrt"), ("^", "**"), ("≤", "<="), ("≥", ">=")):
        s = s.replace(old, new)
    if s.count("|") == 2:
        s = re.sub(r"\|([^|]*)\|", r"abs(\1)", s)
    if not re.search(r"\b(min|max|where|mod|pow)\b", s):
        s = re.sub(r"(\d),(\d)", r"\1.\2", s)  # Polish decimal comma
    # Implied multiplication: 2x, 2(x+1), )(, x(x+1). 1e-3 stays a number.
    s = re.sub(r"(?<![\w.])(\d+\.?\d*|\.\d+)(?=\s*(?:[A-Za-df-zA-DF-Z_(]|e(?![+-]?\d)))", r"\1*", s)
    s = re.sub(r"\)\s*(?=[\w(])", ")*", s)
    variables = "|".join(sorted(map(re.escape, [*names, *CONSTANTS]), key=len, reverse=True))
    return re.sub(rf"\b({variables})(?:\s*(?=\()|\s+(?=\w))", r"\1*", s).strip()


def compile_expression(source: str, names=("x",)):
    """Returns f(**names) over numpy arrays. Raises ExpressionError with a message a person can use."""
    text = _tidy(source, names)
    if not text:
        raise ExpressionError("the expression is empty")
    try:
        tree = ast.parse(text, mode="eval")
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        raise ExpressionError(f'cannot read the expression "{str(source)[:60]}"') from None
    if sum(1 for _ in ast.walk(tree)) > MAX_NODES:
        raise ExpressionError("the expression is too long")
    code = _build(tree.body, frozenset(names))

    def function(**values):
        with np.errstate(all="ignore"):
            out = np.asarray(code(values))
            if np.iscomplexobj(out):
                out = np.where(np.abs(out.imag) < 1e-12, out.real, np.nan)
            return out.astype(float)
    return function


def _build(node, names):
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        try:
            value = np.float64(node.value)
        except OverflowError:
            raise ExpressionError("a number in the expression is too large") from None
        return lambda v: value
    if isinstance(node, ast.Name):
        name = node.id
        if name in names:
            return lambda v: v[name]
        if name in CONSTANTS:
            constant = np.float64(CONSTANTS[name])
            return lambda v: constant
        raise ExpressionError(f'unknown name "{name}" (known: {", ".join(sorted(names))}, pi, e and functions)')
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        inner = _build(node.operand, names)
        return (lambda v: np.negative(inner(v))) if isinstance(node.op, ast.USub) else inner
    if isinstance(node, ast.BinOp) and type(node.op) in _BINARY:
        op, a, b = _BINARY[type(node.op)], _build(node.left, names), _build(node.right, names)
        return lambda v: op(a(v), b(v))
    if isinstance(node, ast.Compare) and len(node.ops) == 1 and type(node.ops[0]) in _COMPARE:
        op, a, b = _COMPARE[type(node.ops[0])], _build(node.left, names), _build(node.comparators[0], names)
        return lambda v: op(a(v), b(v))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and not node.keywords:
        name = node.func.id
        if name not in FUNCTIONS:
            raise ExpressionError(f'unknown function "{name}"')
        if len(node.args) != ARITY.get(name, 1):
            raise ExpressionError(f'"{name}" takes {ARITY.get(name, 1)} argument(s)')
        function, args = FUNCTIONS[name], [_build(a, names) for a in node.args]
        return lambda v: function(*(a(v) for a in args))
    raise ExpressionError(f"{type(node).__name__} is not allowed in an expression")


def curve(source: str, name="x"):
    """A one-variable expression as f(array) -> array."""
    function = compile_expression(source, (name,))
    return lambda values: np.broadcast_to(function(**{name: np.asarray(values, dtype=float)}),
                                          np.shape(values)).astype(float)


def known_digits(source: str, name="x") -> "int | None":
    """How many digits a value of this curve is worth, or None where the formula is exact. A bent curve with a coefficient such as
    0.0135 was fitted or measured, so its values are known to two or three digits; a straight line (a tariff), a growth rate and
    simple fractions (0.5 x²) are given and exact."""
    try:
        tree = ast.parse(_tidy(source, (name,)), mode="eval").body
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return None
    has = lambda node: any(isinstance(n, ast.Name) and n.id == name for n in ast.walk(node))      # noqa: E731
    bent = any(isinstance(n, ast.BinOp) and (isinstance(n.op, ast.Pow) and has(n.left) and not has(n.right) or isinstance(n.op, ast.Mult) and has(n.left) and has(n.right)
                                            or isinstance(n.op, ast.Div) and has(n.right)) for n in ast.walk(tree))
    digits = [len(repr(float(n.value)).split("e")[0].replace(".", "").strip("0")) for n in ast.walk(tree)
              if isinstance(n, ast.Constant) and type(n.value) is float and not float(n.value * 4).is_integer()]
    return min(max(min(digits), 2), 3) if bent and digits else None


_TEX_NAMES = {"pi": r"\pi", "tau": r"\tau", "phi": r"\varphi", "e": "e"}
_TEX_FUNCTIONS = {"sin", "cos", "tan", "sinh", "cosh", "tanh", "exp", "ln", "log", "min", "max"}


def to_tex(source: str, names=("x",)) -> str:
    """The expression as it would be written by hand: a*sin(b*x) + c -> a \\sin(b x) + c."""
    return _tex(ast.parse(_tidy(source, names), mode="eval").body)[0]


def _tex(node):
    """(tex, how tightly it holds together: 1 sum, 2 product, 3 power, 4 atom)"""
    if isinstance(node, ast.Constant):
        return f"{node.value:g}", 4
    if isinstance(node, ast.Name):
        return _TEX_NAMES.get(node.id, node.id), 4
    if isinstance(node, ast.UnaryOp):
        inner, tight = _tex(node.operand)
        inner = inner if tight > 1 else f"({inner})"
        return ("-" + inner if isinstance(node.op, ast.USub) else inner), 1
    if isinstance(node, ast.BinOp):
        a, ta = _tex(node.left)
        b, tb = _tex(node.right)
        if isinstance(node.op, ast.Div):
            return rf"\frac{{{a}}}{{{b}}}", 3
        if isinstance(node.op, ast.Pow):
            return rf"{a if ta > 3 else f'({a})'}^{{{b}}}", 3
        if isinstance(node.op, ast.Mult):
            a, b = a if ta > 1 or isinstance(node.left, ast.UnaryOp) else f"({a})", b if tb > 1 else f"({b})"
            return a + (r" \cdot " if b[:1].isdigit() or b.startswith(r"\frac{1") else r"\,") + b, 2
        if isinstance(node.op, ast.Mod):
            return rf"{a} \,\mathrm{{mod}}\, {b}", 2
        sign = "+" if isinstance(node.op, ast.Add) else "-"
        return f"{a} {sign} {b if tb > 1 or sign == '+' else f'({b})'}", 1
    if isinstance(node, ast.Compare):
        sign = {ast.Lt: "<", ast.LtE: r"\leq", ast.Gt: ">", ast.GtE: r"\geq"}[type(node.ops[0])]
        return f"{_tex(node.left)[0]} {sign} {_tex(node.comparators[0])[0]}", 1
    name, args = node.func.id, [_tex(a)[0] for a in node.args]
    if name == "sqrt":
        return rf"\sqrt{{{args[0]}}}", 4
    if name == "abs":
        return f"|{args[0]}|", 4
    if name == "exp":
        return f"e^{{{args[0]}}}", 3
    shown = "\\" + name if name in _TEX_FUNCTIONS else rf"\mathrm{{{name}}}"
    return f"{shown}({', '.join(args)})", 4
