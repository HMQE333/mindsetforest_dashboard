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


def lost_pixels(one, two):
    """Where one picture has something that the other has nowhere within a pixel of it. An edge exactly between two pixels may fall to either side
    (a Mac drew the left edge of a white field half as bright in one of the two), a piece that is missing is missing around it too."""
    import numpy as np
    one, two = (np.asarray(v).astype(int) for v in (one, two))
    far = np.zeros(one.shape[:2], int)
    for a, b in ((one, two), (two, one)):
        room = np.pad(b, ((1, 1), (1, 1), (0, 0)), mode="edge")
        near = np.stack([room[y:y + a.shape[0], x:x + a.shape[1]] for y in range(3) for x in range(3)])
        far = np.maximum(far, np.maximum(near.min(0) - a, a - near.max(0)).max(2))
    return far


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
        off = lost_pixels(clipped[i], whole)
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
                "facts": {{{spec or '"size": {"label": {"en": "size", "pl": "rozmiar"}}'}}}, {more or '"links": "nothing here touches anything"'}}}

    def facts(self, p):
{block(facts or 'return {"size": 1}', 8)}

    def build(self, p):
{block(build, 8)}
{('    def animate(self, scene, p):' + chr(10) + block(animate, 8)) if animate else ""}
{block(extra, 4)}
'''
