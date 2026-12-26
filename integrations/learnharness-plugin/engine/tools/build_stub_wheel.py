"""Builds wheels/manimpango-0.7.1.post990-py3-none-any.whl, a stand-in for ManimPango.

manimgl imports manimpango at start, but this engine draws text by itself (text.py). The real
package has no Linux wheels at all, so pip would try to compile it against Pango headers there.
A local version such as "0.7.1+board" would say this better, but LearnHarness refuses "+" in a
package file name, so the number is a post-release no real ManimPango is likely to use.
The stand-in makes `pip install -r requirements.txt` wheels-only on every system.
"""

import base64
import hashlib
import os
import zipfile

VERSION = "0.7.1.post990"
NAME = f"manimpango-{VERSION}"
FILES = {
    "manimpango/__init__.py": '''"""Stand-in for ManimPango: the board engine has its own text (engine/text.py)."""

__version__ = "0.7.1.post990"


def __getattr__(name):
    if name.startswith("__"):
        raise AttributeError(name)
    raise RuntimeError("manimgl's Text needs Pango, which is not installed here: use label() from box.py")
''',
    f"{NAME}.dist-info/METADATA": f"Metadata-Version: 2.1\nName: ManimPango\nVersion: {VERSION}\n"
                                  "Summary: Stand-in without Pango, for the MindsetForest Companion board engine\n",
    f"{NAME}.dist-info/WHEEL": "Wheel-Version: 1.0\nGenerator: board\nRoot-Is-Purelib: true\nTag: py3-none-any\n",
}


def main():
    folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "wheels")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{NAME}-py3-none-any.whl")
    record = f"{NAME}.dist-info/RECORD"
    lines = []
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as wheel:
        def put(name, text):
            wheel.writestr(zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0)), text)

        for name, text in FILES.items():
            digest = base64.urlsafe_b64encode(hashlib.sha256(text.encode()).digest()).rstrip(b"=").decode()
            lines.append(f"{name},sha256={digest},{len(text.encode())}")
            put(name, text)
        put(record, "\n".join([*lines, f"{record},,"]) + "\n")
    print(os.path.normpath(path))


if __name__ == "__main__":
    main()
