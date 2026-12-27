r"""Formulas without LaTeX: matplotlib's mathtext gives glyph outlines, manimgl draws them.

Mathtext knows the everyday part of TeX: \frac, \sqrt, ^, _, Greek, \sum, \int, \vec, \hat, \mathbf.
It does not know environments (matrix, cases, align). What it cannot read is shown as plain text,
because a formula in the wrong font is better than an error in place of a picture.
"""

from __future__ import annotations

import re
from functools import lru_cache

import numpy as np

from text import Glyphs, Label, label, language, outline_points, sized

_SWAPS = [
    (r"\\[dtc]frac\b", r"\\frac"), (r"\\(display|text)style\b", ""), (r"\\(text|mbox|textrm)\b", r"\\mathrm"),
    (r"\\operatorname\b", r"\\mathrm"), (r"\\(big|Big|bigg|Bigg)[lr]?\b", ""),
    (r"\\boldsymbol\b", r"\\mathbf"), (r"\\le\b", r"\\leq"), (r"\\ge\b", r"\\geq"), (r"\\ne\b", r"\\neq"),
    (r"\\implies\b", r"\\Rightarrow"), (r"\\iff\b", r"\\Leftrightarrow"), (r"\\to\b", r"\\rightarrow"),
]


def tidy(tex: str) -> str:
    tex = str(tex).strip()[:300]
    for mark in ("$$", "$", r"\[", r"\]", r"\(", r"\)"):
        tex = tex.replace(mark, "")
    for old, new in _SWAPS:
        tex = re.sub(old, new, tex)
    return tex.strip()


@lru_cache(maxsize=256)
def _outline(tex: str):
    """(contours in ems, width) or None when mathtext cannot read it."""
    from matplotlib import rc_context
    from matplotlib.font_manager import FontProperties
    from matplotlib.path import Path
    from matplotlib.textpath import TextToPath
    try:
        with rc_context({"mathtext.fontset": "cm", "mathtext.fallback": "stix"}):
            verts, codes = TextToPath().get_text_path(FontProperties(size=100), f"${tex}$", ismath=True)
    except Exception:  # mathtext raises ValueError with a parser dump, sometimes others
        return None
    contours, now = [], None
    verts, i = np.asarray(verts, dtype=float) / 100, 0
    while i < len(codes):
        code = codes[i]
        if code == Path.MOVETO:
            now = [verts[i]]
            contours.append(now)
            i += 1
        elif code == Path.LINETO:
            _line(now, verts[i])
            i += 1
        elif code == Path.CURVE3:
            handle = verts[i] if not np.allclose(verts[i], now[-1]) else (now[-1] + verts[i + 1]) / 2
            now += [handle, verts[i + 1]]
            i += 2
        elif code == Path.CURVE4:  # close enough at glyph size: one quadratic per half
            p0, (a, b, p3) = now[-1], verts[i:i + 3]
            mid = (p0 + 3 * a + 3 * b + p3) / 8
            now += [(p0 + 3 * a) / 4, mid, (3 * b + p3) / 4, p3]
            i += 3
        else:  # CLOSEPOLY
            _line(now, now[0])
            i += 1
    done = []
    for c in contours:
        _line(c, c[0])
        if len(c) >= 5:
            done.append(np.array(c))
    return done


def _line(contour, point):
    if not np.allclose(contour[-1], point):
        contour += [(contour[-1] + point) / 2, np.array(point)]


def plain(tex: str) -> str:
    r"""Readable text for what mathtext refuses: drops the braces and backslashes."""
    tex = re.sub(r"\\begin\{[^}]*\}|\\end\{[^}]*\}", " ", tex)
    tex = re.sub(r"\\frac\{([^{}]*)\}\{([^{}]*)\}", r"(\1)/(\2)", tex)
    tex = re.sub(r"\\(mathrm|mathbf|mathit|left|right)\b", "", tex)
    tex = tex.replace("\\\\", " ; ").replace("&", " ")
    return re.sub(r"[\\{}]", "", tex)


def formula(tex, size=0.5, color="#E8ECF2", at=(0, 0), width=None, height=None, align="center"):
    """A formula around `at`, scaled down (never up) to fit `width` and `height`."""
    source = tidy(tex)
    spoken = re.sub(r"(\d)\.(\d)", r"\1{,}\2", source) if language() == "pl" else source
    contours = _outline(spoken) if source else None
    if not contours:
        return label(plain(source), size=size * 0.8, color=color, at=at, width=width, lines=2, align=align)
    points, starts = outline_points(contours)
    lo, hi = points.min(0), points.max(0)
    w, h = (hi - lo)[:2]
    scale = sized(size)
    if width:
        scale = min(scale, width / max(w, 1e-6))
    if height:
        scale = min(scale, height / max(h, 1e-6))
    group = Label([], scale, color, "Regular", "center", at)
    group.text = str(tex)
    aside = {"left": w * scale / 2, "center": 0.0, "right": -w * scale / 2}[align]
    group.add(Glyphs((points - (lo + hi) / 2) * scale + np.array([at[0] + aside, at[1], 0.0]), starts, color))
    group.born = group.reach()
    return group
