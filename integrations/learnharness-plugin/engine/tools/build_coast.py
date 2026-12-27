"""Makes ../coast.json, the outlines behind places_on_map, from Natural Earth (public domain) as packed by world-atlas.

    npm pack world-atlas@2.0.2 && tar xzf world-atlas-2.0.2.tgz
    python tools/build_coast.py package/countries-50m.json

Outlines are thinned to 0.1 degrees and lands smaller than about 1,800 square kilometres are left out: a map to place
towns on, not one to sail by. Numbers are hundredths of a degree, each point as the step from the one before."""

import json
import math
import os
import sys

TOLERANCE, SMALLEST, ANTARCTIC = 0.1, 0.15, -60


def thin(points, off=TOLERANCE):
    """Douglas-Peucker, with a degree of longitude as wide as it is at that latitude."""
    keep, todo = {0, len(points) - 1}, [(0, len(points) - 1)]
    while todo:
        i, j = todo.pop()
        (ax, ay), (bx, by) = points[i], points[j]
        k = math.cos(math.radians((ay + by) / 2))
        length, most, at = math.hypot((bx - ax) * k, by - ay), off, None
        for m in range(i + 1, j):
            x, y = (points[m][0] - ax) * k, points[m][1] - ay
            d = abs(x * (by - ay) - y * (bx - ax) * k) / length if length > 1e-9 else math.hypot(x, y)
            if d > most:
                most, at = d, m
        if at is not None:
            keep.add(at)
            todo += [(i, at), (at, j)]
    return [points[i] for i in sorted(keep)]


def packed(points):
    whole = [(round(100 * x), round(100 * y)) for x, y in points]
    steps = [whole[0], *((c - a, d - b) for (a, b), (c, d) in zip(whole, whole[1:]))]
    return [v for step in steps for v in step]


def main(source):
    atlas = json.load(open(source, encoding="utf-8"))
    (sx, sy), (tx, ty) = atlas["transform"]["scale"], atlas["transform"]["translate"]
    arcs = []
    for arc in atlas["arcs"]:
        x = y = 0
        points = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            points.append((x * sx + tx, y * sy + ty))
        arcs.append(points)

    def ring(ids):
        out = []
        for i in ids:
            part = arcs[i] if i >= 0 else arcs[~i][::-1]
            out += part[bool(out):]
        # A land on both sides of 180 degrees is one land, not a line round the whole Earth.
        turn, whole = 0, out[:1]
        for before, (x, y) in zip(out, out[1:]):
            turn += 360 * round((before[0] - x) / 360)
            whole.append((x + turn, y))
        return whole

    land, users = [], {}
    for shape in atlas["objects"]["land"]["geometries"]:
        for polygon in shape["arcs"] if shape["type"] == "MultiPolygon" else [shape["arcs"]]:
            points = ring(polygon[0])
            size = abs(sum(a * d - c * b for (a, b), (c, d) in zip(points, points[1:]))) / 2 * math.cos(math.radians(points[0][1]))
            if size >= SMALLEST and max(y for _, y in points) > ANTARCTIC:
                half = len(points) // 2
                land.append(thin(points[:half + 1])[:-1] + thin(points[half:]))
    for number, country in enumerate(atlas["objects"]["countries"]["geometries"]):
        todo = [country.get("arcs", [])]
        while todo:
            for item in todo.pop():
                if isinstance(item, list):
                    todo.append(item)
                else:
                    users.setdefault(max(item, ~item), set()).add(number)
    borders = [thin(arcs[i]) for i, used in sorted(users.items()) if len(used) > 1]
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "coast.json")
    with open(out, "w", encoding="utf-8", newline="\n") as file:
        rows = lambda paths: "[\n" + ",\n".join(json.dumps(packed(p), separators=(",", ":")) for p in paths if len(p) > 1) + "]"     # noqa: E731
        file.write('{"source":"Natural Earth 1:50m, public domain, naturalearthdata.com; thinned by tools/build_coast.py",\n"land":' + rows(land) + ',\n"borders":' + rows(borders) + "}\n")
    print(len(land), "lands,", len(borders), "borders,", os.path.getsize(out), "bytes")


if __name__ == "__main__":
    main(sys.argv[1])
