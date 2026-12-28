"""The way of a ship from one place to another: over water only, round the capes. No box lives here."""

import heapq
import math
from functools import lru_cache

import numpy as np

STEP = 0.5                      # degrees of one cell
SOUTH, NORTH = -58.0, 73.0      # beyond lies ice
ROWS, COLUMNS = int((NORTH - SOUTH) / STEP), int(360 / STEP)
# Narrow waters that a map this coarse has closed, as lines of (east, north); and necks of land that it must not open: no ship went through before the canals.
STRAITS = [[(-7, 35.9), (-5.6, 35.95), (-4, 36)], [(25, 39.9), (26.2, 40.1), (27.5, 40.7), (28.9, 40.9), (29.1, 41.2), (30, 41.6)], [(-1, 50.2), (1.4, 51), (2.6, 51.9)], [(7, 57.6), (10.6, 57.9), (11.3, 57.2), (12.6, 56.1), (12.7, 55.6), (13, 55.1), (14.5, 55)],
           [(41.5, 15), (42.6, 13.8), (43.3, 12.6), (44.5, 12)], [(54.5, 25.8), (56.4, 26.6), (57, 25.6), (59, 24.7)], [(95, 6.2), (98.5, 5), (101, 2.8), (103.3, 1.2), (104.6, 1.4), (105.5, 3)], [(104, -6.6), (105.8, -6), (107, -5.4)],
           [(22.8, 59.6), (25, 59.8), (28, 60)], [(129, 34), (130.5, 35.2)], [(-61, 47.6), (-59.5, 47.4)], [(-85, 22), (-80.5, 24), (-79.7, 26.5), (-79, 29)]]
NECKS = [[(31.2, 30.9), (32.35, 30.8), (32.4, 30.3), (32.6, 30), (34.4, 30.8)], [(-83, 9), (-81, 8.3), (-80, 8.8), (-79, 9.2), (-77.6, 8.2)]]
CANALS = [[(32.4, 32), (32.4, 30.6), (32.6, 29.6), (33.2, 28.4), (34.2, 27.2)], [(-80, 10), (-79.9, 9.3), (-79.5, 8.7), (-79.4, 8)]]


@lru_cache(maxsize=2)
def _water(coast, canals) -> np.ndarray:
    """[row from the south, column from 180 west]: whether a ship can be there."""
    land = np.zeros((ROWS, COLUMNS), bool)
    x = -180 + STEP * (np.arange(COLUMNS) + 0.5)
    for path in coast():
        a, b = path[:-1], path[1:]
        for row in range(max(int((path[:, 1].min() - SOUTH) / STEP), 0), min(int((path[:, 1].max() - SOUTH) / STEP) + 1, ROWS)):
            y = SOUTH + STEP * (row + 0.5)
            cross = (a[:, 1] > y) != (b[:, 1] > y)
            at = np.sort(a[cross, 0] + (y - a[cross, 1]) * (b[cross, 0] - a[cross, 0]) / (b[cross, 1] - a[cross, 1]))
            for left, right in zip(at[::2], at[1::2]):
                land[row] ^= (x > left) & (x < right)
    for lines, value in ((STRAITS, False), (NECKS, True), (CANALS if canals else [], False)):
        for line in lines:
            for (x0, y0), (x1, y1) in zip(line, line[1:]):
                last = None
                for s in np.linspace(0, 1, 2 + int(4 * math.hypot(x1 - x0, y1 - y0) / STEP)):
                    cell = _cell(x0 + (x1 - x0) * s, y0 + (y1 - y0) * s)
                    land[cell] = value
                    if last and last != cell:       # no ship passes between two corners
                        land[last[0], cell[1]] = value
                    last = cell
    return ~land


def _cell(east, north) -> tuple:
    return min(max(int((north - SOUTH) / STEP), 0), ROWS - 1), int(((east + 180) % 360) / STEP) % COLUMNS


def _open_near(ocean, cell) -> tuple:
    """The nearest water that belongs to the oceans, not to a lake."""
    row, column = cell
    rows, columns = np.nonzero(ocean)
    apart = np.abs(columns - column)
    far = ((rows - row) ** 2 + (np.minimum(apart, COLUMNS - apart) * math.cos(math.radians(SOUTH + STEP * row))) ** 2)
    best = int(np.argmin(far))
    return int(rows[best]), int(columns[best])


@lru_cache(maxsize=2)
def _ocean(coast, canals) -> np.ndarray:
    """What can be reached by ship from the middle of the Atlantic."""
    water = _water(coast, canals)
    seen = np.zeros_like(water)
    seen[_cell(-30, 0)] = True
    count = 0
    while seen.sum() != count:
        count = seen.sum()
        for _ in range(12):
            near = seen.copy()
            near[1:] |= seen[:-1]
            near[:-1] |= seen[1:]
            near |= np.roll(seen, 1, 1) | np.roll(seen, -1, 1)
            seen = near & water
    return seen


def _free(ocean, a, b) -> bool:
    """Whether the straight line between two cells stays on the water. Columns may run on past the edge of the map."""
    n = max(abs(b[0] - a[0]), abs(b[1] - a[1])) * 3 + 1
    rows = np.rint(np.linspace(a[0], b[0], n)).astype(int)
    columns = np.rint(np.linspace(a[1], b[1], n)).astype(int) % COLUMNS
    return bool(ocean[rows, columns].all())


@lru_cache(maxsize=256)
def by_sea(coast, start: tuple, end: tuple, canals: bool = False, cut: int = -170) -> tuple:
    """((east, north), ...) from place to place over the sea, the longitudes running on without a leap; the first and the last are the places themselves.
    Without a way by water, only these two. `coast` gives the outlines of the lands; `canals`: Suez and Panama are open;
    `cut`: the longitude where the map ends, which no way crosses."""
    ocean = _ocean(coast, canals).copy()
    ocean[:, _cell(cut, 0)[1]] = False
    first, last = (_open_near(ocean, _cell(*spot)) for spot in (start, end))
    wide = np.cos(np.radians(SOUTH + STEP * (np.arange(ROWS) + 0.5)))
    # On or beside the coast is a little dearer, so that the line is seen on the water.
    coastal = ~(np.roll(ocean, 1, 0) & np.roll(ocean, -1, 0) & np.roll(ocean, 1, 1) & np.roll(ocean, -1, 1))
    ways = [(r, c) for r in (-1, 0, 1) for c in (-1, 0, 1) if r or c]
    lat2 = math.radians(SOUTH + STEP * (last[0] + 0.5))

    def left(cell):             # never more than the way that is left
        lat = math.radians(SOUTH + STEP * (cell[0] + 0.5))
        turn = math.radians(STEP * (cell[1] - last[1]))
        h = math.sin((lat2 - lat) / 2) ** 2 + math.cos(lat) * math.cos(lat2) * math.sin(turn / 2) ** 2
        return math.degrees(2 * math.asin(min(math.sqrt(h), 1))) / STEP

    cost, before, queue, done = {first: 0.0}, {}, [(left(first), first)], set()
    while queue:
        _, here = heapq.heappop(queue)
        if here == last:
            break
        if here in done:
            continue
        done.add(here)
        row, column = here
        for r, c in ways:
            to = (row + r, (column + c) % COLUMNS)
            if not 0 <= to[0] < ROWS or not ocean[to] or r and c and not (ocean[row, to[1]] and ocean[to[0], column]):
                continue
            way = cost[here] + math.hypot(r, c * wide[row]) * (1.25 if coastal[to] else 1)
            if way < cost.get(to, math.inf) - 1e-9:
                cost[to], before[to] = way, here
                heapq.heappush(queue, (way + left(to), to))
    if last != first and last not in before:
        return start, end
    cells, here = [last], last
    while here != first:
        here = before[here]
        cells.append(here)
    cells.reverse()
    run = [cells[0]]            # columns that run on over the edge of the map
    for row, column in cells[1:]:
        turn = (column - run[-1][1] + COLUMNS // 2) % COLUMNS - COLUMNS // 2
        run.append((row, run[-1][1] + turn))
    kept, k = [run[0]], 0       # pulled tight: only the capes stay as corners
    while k < len(run) - 1:
        far = next((j for j in range(len(run) - 1, k + 1, -1) if (j - k < 40 or j % 4 == 0 or j == len(run) - 1) and _free(ocean, run[k], run[j])), k + 1)
        kept.append(run[far])
        k = far
    out = [(-180 + STEP * (column + 0.5), SOUTH + STEP * (row + 0.5)) for row, column in kept]
    turn = 360 * round((start[0] - out[0][0]) / 360)
    out = [(x + turn, y) for x, y in out]
    x, y = end
    x += 360 * round((out[-1][0] - x) / 360)
    return ((float(start[0]), float(start[1])), *out, (float(x), float(y)))
