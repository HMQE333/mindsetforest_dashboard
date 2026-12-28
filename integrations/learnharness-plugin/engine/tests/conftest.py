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
