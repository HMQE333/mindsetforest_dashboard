import os
import sys

import pytest

ENGINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ENGINE)

import studio  # noqa: E402

SHELF = studio.Shelf()
if os.environ.get("BOARD_PACKS"):
    # The boxes of extra packs go through every test that runs over the whole shelf:
    #   BOARD_PACKS=1 python -m pytest tests          (one box: -k its_name)
    SHELF.builtin.update({i: pack.boxes[i] for i, pack in SHELF.packs.items()})


def pytest_configure(config):
    config.addinivalue_line("markers", "slow: renders films; skip with -m 'not slow'")


@pytest.fixture(scope="session")
def shelf():
    return SHELF


def clipping_faults(monkeypatch, width, view):
    """Every box drawn as always, each pass only in the region it touches, and once more whole. Where they differ: how many pixels, by how much, and where.
    On a machine that nobody can look at, the pictures go into MFC_PICTURES."""
    import headless
    import numpy as np
    draw = lambda c: studio.picture(c, c.manifest["example"], width, view=view)[0]      # noqa: E731
    clipped = {i: draw(c) for i, c in SHELF.builtin.items()}
    monkeypatch.setattr(headless.BoardCamera, "_scissor", lambda self, box, w, h: (0, 0, w, h))
    faults = {}
    for i, c in SHELF.builtin.items():
        whole = draw(c)
        off = np.abs(np.asarray(clipped[i]).astype(int) - np.asarray(whole)).max(2)
        if (off > 90).sum() > 60:
            ys, xs = np.nonzero(off > 90)
            faults[i] = f"{len(xs)} pixels, by {off.max()} at most, in {xs.min()},{ys.min()},{xs.max()},{ys.max()}"
            if folder := os.environ.get("MFC_PICTURES"):
                os.makedirs(folder, exist_ok=True)
                clipped[i].save(os.path.join(folder, f"{i}-{view}-clipped.png"))
                whole.save(os.path.join(folder, f"{i}-{view}-whole.png"))
    return faults


def source(build="return dot((0, 0), 1)", animate="", params="", head="", extra="", name="test_box", facts="", spec="", more=""):
    """A minimal valid generated box with a piece of code in it."""
    def block(text, tabs):
        return "\n".join(" " * tabs + row for row in text.split("\n"))

    return f'''{head}
class Test(Box):
    manifest = {{"id": "{name}", "title": {{"en": "t", "pl": "t"}}, "says": {{"en": "s", "pl": "s"}},
                "good_for": ["x"], "shape": ["y"], "params": {{{params}}}, "example": {{}}, "always": {{"en": "a", "pl": "a"}}, "main": [],
                "facts": {{{spec or '"size": {"label": {"en": "size", "pl": "rozmiar"}}'}}}{more}}}

    def facts(self, p):
{block(facts or 'return {"size": 1}', 8)}

    def build(self, p):
{block(build, 8)}
{('    def animate(self, scene, p):' + chr(10) + block(animate, 8)) if animate else ""}
{block(extra, 4)}
'''
