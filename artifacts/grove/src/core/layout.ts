/**
 * The map: every card on one field, neighbours alike. Points are projected to two axes, laid on a
 * grid in that order, then swapped while a swap brings alike cards closer. Same input, same map.
 */
export interface Spot { x: number; y: number }

function random(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}
const dist = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return s; };

/** The first k principal directions by power iteration, as coordinates of each row. */
export function project(rows: readonly ArrayLike<number>[], k: number): Float64Array[] {
  const n = rows.length, d = rows[0]?.length ?? 0, rnd = random(7);
  const mean = new Float64Array(d);
  for (const r of rows) for (let i = 0; i < d; i++) mean[i] += r[i] / n;
  const x = rows.map((r) => Float64Array.from({ length: d }, (_, i) => r[i] - mean[i]));
  const out = rows.map(() => new Float64Array(k));
  for (let c = 0; c < k; c++) {
    let v = Float64Array.from({ length: d }, () => rnd() - 0.5);
    for (let it = 0; it < 12; it++) {
      const w = new Float64Array(d);
      for (const r of x) { let s = 0; for (let i = 0; i < d; i++) s += r[i] * v[i]; for (let i = 0; i < d; i++) w[i] += s * r[i]; }
      const len = Math.hypot(...w) || 1;
      v = w.map((q) => q / len);
    }
    x.forEach((r, j) => { let s = 0; for (let i = 0; i < d; i++) s += r[i] * v[i]; out[j][c] = s; for (let i = 0; i < d; i++) r[i] -= s * v[i]; });
  }
  return out;
}

export function arrange(rows: readonly ArrayLike<number>[], swaps = 60): Spot[] {
  const n = rows.length;
  if (n < 2) return rows.map(() => ({ x: 0, y: 0 }));
  const f = project(rows, Math.min(12, rows[0].length));
  const cols = Math.ceil(Math.sqrt(n * 1.5)), lines = Math.ceil(n / cols);
  // Columns by the first axis, then down each column by the second.
  const order = f.map((_, i) => i).sort((a, b) => f[a][0] - f[b][0] || a - b);
  const grid = new Int32Array(cols * lines).fill(-1);
  let at = 0;
  for (let c = 0; c < cols; c++) {
    const size = Math.floor(n / cols) + (c < n % cols ? 1 : 0);
    order.slice(at, at + size).sort((a, b) => (f[a][1] ?? 0) - (f[b][1] ?? 0) || a - b).forEach((id, r) => { grid[r * cols + c] = id; });
    at += size;
  }
  const near = (cell: number, id: number, skip: number) => {
    const cx = cell % cols, cy = (cell / cols) | 0;
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = cx + dx, Y = cy + dy;
      if ((!dx && !dy) || X < 0 || Y < 0 || X >= cols || Y >= lines) continue;
      const other = grid[Y * cols + X];
      if (other >= 0 && other !== skip) s += dist(f[id], f[other]);
    }
    return s;
  };
  const rnd = random(11);
  for (let t = 0; t < n * swaps; t++) {
    const a = (rnd() * grid.length) | 0;
    const reach = t < n * swaps / 2 ? cols : 3;
    const bx = Math.min(cols - 1, Math.max(0, (a % cols) + (((rnd() - 0.5) * 2 * reach) | 0)));
    const by = Math.min(lines - 1, Math.max(0, ((a / cols) | 0) + (((rnd() - 0.5) * 2 * reach) | 0)));
    const b = by * cols + bx;
    if (a === b || grid[a] < 0 || grid[b] < 0) continue;
    const before = near(a, grid[a], grid[b]) + near(b, grid[b], grid[a]);
    const after = near(a, grid[b], grid[a]) + near(b, grid[a], grid[b]);
    if (after < before) [grid[a], grid[b]] = [grid[b], grid[a]];
  }
  const out: Spot[] = new Array(n);
  grid.forEach((id, cell) => { if (id >= 0) out[id] = { x: cell % cols, y: (cell / cols) | 0 }; });
  return out;
}

/** Light at the top, dark at the bottom, hue left to right, greys on their own at the left. */
export function byColour(colours: readonly (string | null)[]): Spot[] {
  const hsl = colours.map((c) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt((c ?? "#dddddd").slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { key: s < 0.12 || d < 0.06 ? -1 : (h / 6 + 0.04) % 1, l };
  });
  const n = colours.length, cols = Math.max(1, Math.ceil(Math.sqrt(n * 1.5)));
  const out: Spot[] = new Array(n);
  const order = hsl.map((_, i) => i).sort((a, b) => hsl[a].key - hsl[b].key || a - b);
  let at = 0;
  for (let c = 0; c < cols; c++) {
    const size = Math.floor(n / cols) + (c < n % cols ? 1 : 0);
    order.slice(at, at + size).sort((a, b) => hsl[b].l - hsl[a].l || a - b).forEach((id, r) => { out[id] = { x: c, y: r }; });
    at += size;
  }
  return out;
}

export interface Block { name: string; x: number; y: number; w: number; h: number; items: number[] }

/** Groups as blocks of cards, packed on shelves about 1.6 times wider than tall. */
export function byGroup(groups: readonly { name: string; items: number[] }[]): { spots: Map<number, Spot>; blocks: Block[] } {
  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const width = Math.max(8, Math.ceil(Math.sqrt(total * 1.6) * 1.25));
  const spots = new Map<number, Spot>(), blocks: Block[] = [];
  let x = 0, y = 0, shelf = 0;
  for (const g of groups) {
    const w = Math.min(width, Math.max(2, Math.ceil(Math.sqrt(g.items.length * 1.3)))), h = Math.ceil(g.items.length / w);
    if (x > 0 && x + w > width) { x = 0; y += shelf + 1.4; shelf = 0; }
    blocks.push({ name: g.name, x, y, w, h, items: g.items });
    g.items.forEach((id, i) => spots.set(id, { x: x + (i % w), y: y + Math.floor(i / w) }));
    x += w + 0.8;
    shelf = Math.max(shelf, h);
  }
  return { spots, blocks };
}
