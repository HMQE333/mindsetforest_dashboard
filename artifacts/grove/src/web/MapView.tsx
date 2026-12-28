import { useEffect, useMemo, useRef, useState } from "react";
import { cardOf } from "../core/card";
import { tagsFor, type Filters, type Index } from "../core/find";
import { arrange, byColour, byGroup, type Block, type Spot } from "../core/layout";
import type { LinkPreview, Note, Vec } from "../core/types";
import { faceText } from "./Card";
import { mapVectors, pictureSrc } from "./client";

type By = "spaces" | "meaning" | "colour";
const CELL = 100, GAP = 8, MOST = 3000, SMALL = 200;

/** Every card on one field you can zoom: by space, by meaning, or by colour. Pointing at a card shows what is like it. */
export default function MapView({ notes, ix, previews, from, onOpen }: { notes: Note[]; ix: Index; previews: Record<string, LinkPreview | null>; from: Filters["tagsFrom"]; onOpen: (id: string) => void }) {
  const [by, setBy] = useState<By>("spaces"), [vecs, setVecs] = useState<Map<string, number[]> | null>(null), [problem, setProblem] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null), view = useRef({ x: 0, y: 0, k: 1 }), images = useRef(new Map<string, ImageBitmap | "asked" | "gone">()), sharp = useRef(new Map<string, HTMLImageElement | "asked">()), hover = useRef(-1), fitted = useRef("");
  const list = useMemo(() => notes.slice(0, MOST), [notes]);

  useEffect(() => {
    if (by !== "meaning" || vecs) return;
    let on = true;
    mapVectors().then((all: Vec[]) => {
      const m = new Map<string, number[]>();
      // A picture is placed by what it shows, anything else by its words.
      for (const v of all) if (v.url ? !m.has(`p${v.id}`) : true) m.set(v.url ? `p${v.id}` : v.id, v.v);
      if (on) setVecs(m);
    }).catch((e: Error) => on && setProblem(e.message));
    return () => { on = false; };
  }, [by, vecs]);

  const { shown, spots, blocks, like } = useMemo(() => {
    let shown = list, spots: Spot[] = [], blocks: Block[] = [], like: ((i: number) => number[]) | null = null;
    if (by === "colour") {
      const hex = (n: Note) => { const c = cardOf(n); return c.colours[0] ?? ix.metaByUrl.get(c.pictures[0])?.colors[0]?.hex ?? null; };
      shown = list.filter(hex);
      spots = byColour(shown.map(hex));
    } else if (by === "meaning" && vecs) {
      const vec = (n: Note) => (cardOf(n).kind === "picture" ? vecs.get(`p${n.id}`) ?? vecs.get(n.id) : vecs.get(n.id));
      shown = list.filter(vec);
      const v = shown.map((n) => { const a = vec(n)!, l = Math.hypot(...a) || 1; return Float32Array.from(a, (x) => x / l); });
      spots = arrange(v, shown.length > 1200 ? 25 : 60);
      like = (i) => v.map((o, j) => { let s = 0; for (let d = 0; d < o.length; d++) s += o[d] * v[i][d]; return [s, j]; }).filter(([, j]) => j !== i).sort((a, b) => b[0] - a[0]).slice(0, 6).map(([, j]) => j);
    } else if (by === "spaces") {
      const groups = new Map<string, number[]>();
      list.forEach((n, i) => { const t = tagsFor(ix, n.id, from)[0]?.split("/")[0] ?? "without a tag"; groups.set(t, [...(groups.get(t) ?? []), i]); });
      const sorted = [...groups].sort((a, b) => Number(a[0] === "without a tag") - Number(b[0] === "without a tag") || b[1].length - a[1].length).map(([name, items]) => ({ name, items }));
      const r = byGroup(sorted);
      spots = list.map((_, i) => r.spots.get(i)!); blocks = r.blocks;
    }
    return { shown, spots, blocks, like };
  }, [by, list, ix, from, vecs]);

  const draw = useRef(() => undefined as void);
  useEffect(() => {
    const el = canvas.current!, g = el.getContext("2d")!;
    const size = () => ({ w: el.clientWidth, h: el.clientHeight });
    const css = getComputedStyle(document.documentElement);
    const [paper, ink, soft, accent] = ["--paper", "--ink", "--soft", "--accent"].map((v) => css.getPropertyValue(v).trim());
    let frame = 0;
    const paint = () => {
      frame = 0;
      const { w, h } = size(), dpr = devicePixelRatio || 1, { x, y, k } = view.current;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const px = CELL * k, side = px - GAP * k;
      shown.forEach((n, i) => {
        const s = spots[i]; if (!s) return;
        const X = x + s.x * px, Y = y + s.y * px;
        if (X > w || Y > h || X + px < 0 || Y + px < 0) return;
        const c = cardOf(n), url = c.pictures[0] ?? c.thumb ?? (c.link ? previews[c.link]?.image : null);
        g.save();
        g.beginPath(); g.roundRect(X, Y, side, side, Math.min(6, 6 * k)); g.clip();
        g.fillStyle = paper; g.fillRect(X, Y, side, side);
        const small = url ? images.current.get(url) : undefined;
        if (small instanceof ImageBitmap) {
          const near = side * dpr > SMALL * 1.3 ? sharp.current.get(url!) ?? (loadSharp(url!), null) : null;
          const img = near instanceof HTMLImageElement ? near : small, iw0 = near instanceof HTMLImageElement ? near.naturalWidth : small.width, ih0 = near instanceof HTMLImageElement ? near.naturalHeight : small.height;
          const r = Math.max(side / iw0, side / ih0), iw = side / r, ih = side / r;
          g.drawImage(img, (iw0 - iw) / 2, (ih0 - ih) / 2, iw, ih, X, Y, side, side);
        } else if (c.colours.length) c.colours.forEach((q, j) => { g.fillStyle = q; g.fillRect(X + (side / c.colours.length) * j, Y, side / c.colours.length + 1, side); });
        else {
          if (url && !small) load(url);
          const tone = ix.metaByUrl.get(url ?? "")?.colors[0]?.hex;
          if (tone) { g.fillStyle = tone; g.fillRect(X, Y, side, side); }
          else if (side > 34) {
            const f = Math.max(5, side / 11); g.fillStyle = ink; g.font = `${f}px "Space Mono", monospace`;
            const words = faceText(n, c).replace(/\s+/g, " ").slice(0, 140); let line = "", ly = Y + f * 1.6;
            for (const word of words.split(" ")) { if (g.measureText(line + word).width > side - f * 1.6) { g.fillText(line, X + f * 0.8, ly); line = ""; ly += f * 1.4; if (ly > Y + side - f) break; } line += `${word} `; }
            if (ly <= Y + side - f) g.fillText(line, X + f * 0.8, ly);
          } else { g.fillStyle = soft; g.globalAlpha = 0.35; for (let l = 0; l < 3; l++) g.fillRect(X + side * 0.18, Y + side * (0.3 + l * 0.17), side * (0.6 - l * 0.12), Math.max(1, side * 0.05)); }
        }
        g.restore();
      });
      const at = hover.current;
      if (at >= 0 && spots[at]) {
        const mid = (i: number) => [x + spots[i].x * px + side / 2, y + spots[i].y * px + side / 2];
        g.strokeStyle = accent; g.lineWidth = 1.5;
        for (const j of like?.(at) ?? []) { g.beginPath(); g.moveTo(...(mid(at) as [number, number])); g.lineTo(...(mid(j) as [number, number])); g.stroke(); g.strokeRect(x + spots[j].x * px, y + spots[j].y * px, side, side); }
        g.lineWidth = 2.5; g.strokeRect(x + spots[at].x * px, y + spots[at].y * px, side, side);
      }
      g.font = '700 12px "Nunito Sans", sans-serif'; g.textBaseline = "alphabetic";
      for (const b of blocks) {
        const X = x + b.x * px, Y = y + b.y * px, room = b.w * px; if (room < 22 || X > w || Y > h + 20) continue;
        g.fillStyle = soft; let label = `${b.name}  ${b.items.length}`; while (label.length > 2 && g.measureText(label).width > room) label = `${label.slice(0, -2)}…`; g.fillText(label, X, Y - 6);
      }
    };
    const again = () => { if (!frame) frame = requestAnimationFrame(paint); };
    let busy = 0; const queue: string[] = [];
    const load = (url: string) => { images.current.set(url, "asked"); queue.push(url); pump(); };
    const pump = () => {
      while (busy < 8 && queue.length) {
        const url = queue.pop()!; busy++;
        Promise.resolve(pictureSrc(url)).then((src) => new Promise<void>((ok) => { const i = new Image(); i.onload = () => { createImageBitmap(i, { resizeWidth: Math.min(SMALL, i.naturalWidth), resizeQuality: "medium" }).then((b) => { images.current.set(url, b); }, () => { images.current.set(url, "gone"); }).finally(ok); }; i.onerror = () => { images.current.set(url, "gone"); ok(); }; i.src = src; })).catch(() => images.current.set(url, "gone")).finally(() => { busy--; draw.current(); pump(); });
      }
    };
    /** Full pictures only for the few cards seen close up. */
    const loadSharp = (url: string) => {
      const m = sharp.current;
      for (const old of m.keys()) { if (m.size < 24) break; m.delete(old); }
      m.set(url, "asked");
      void Promise.resolve(pictureSrc(url)).then((src) => { const i = new Image(); i.onload = () => { m.set(url, i); draw.current(); }; i.src = src; }, () => undefined);
    };
    draw.current = again;
    const wide = Math.max(1, ...spots.map((s) => s.x + 1)), tall = Math.max(1, ...spots.map((s) => s.y + 1)), { w, h } = size();
    // Fitted to the window only when the arrangement or the cards are others; a note changed elsewhere leaves you where you are.
    const same = `${by}|${shown.map((n) => n.id).join()}`;
    const k = Math.min(1.6, (w - 60) / (wide * CELL), (h - 110) / (tall * CELL));
    if (fitted.current !== same) view.current = { k, x: (w - wide * CELL * k) / 2, y: 70 + Math.max(0, (h - 110 - tall * CELL * k) / 2) };
    fitted.current = same;
    again();
    const zoom = (f: number, cx: number, cy: number) => { const v = view.current, nk = Math.min(4, Math.max(0.03, v.k * f)); v.x = cx - ((cx - v.x) * nk) / v.k; v.y = cy - ((cy - v.y) * nk) / v.k; v.k = nk; again(); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.offsetX, e.offsetY); };
    const hit = (cx: number, cy: number) => { const v = view.current, px = CELL * v.k; return spots.findIndex((s) => s && cx >= v.x + s.x * px && cx < v.x + s.x * px + px - GAP * v.k && cy >= v.y + s.y * px && cy < v.y + s.y * px + px - GAP * v.k); };
    const down = new Map<number, { x: number; y: number }>(); let moved = 0;
    const pd = (e: PointerEvent) => { el.setPointerCapture(e.pointerId); down.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); if (down.size === 1) moved = 0; };
    const pm = (e: PointerEvent) => {
      const was = down.get(e.pointerId);
      if (!was) { const i = hit(e.offsetX, e.offsetY); el.style.cursor = i >= 0 ? "pointer" : "grab"; if (i !== hover.current) { hover.current = i; again(); } return; }
      const other = [...down].find(([id]) => id !== e.pointerId)?.[1];
      if (other) zoom(Math.hypot(e.offsetX - other.x, e.offsetY - other.y) / (Math.hypot(was.x - other.x, was.y - other.y) || 1), other.x, other.y);
      else { view.current.x += e.offsetX - was.x; view.current.y += e.offsetY - was.y; }
      moved += Math.abs(e.offsetX - was.x) + Math.abs(e.offsetY - was.y);
      down.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); again();
    };
    const pu = (e: PointerEvent) => { const had = down.delete(e.pointerId); if (had && e.type === "pointerup" && moved < 6 && !down.size) { const i = hit(e.offsetX, e.offsetY); if (i >= 0) onOpen(shown[i].id); } };
    const key = (e: KeyboardEvent) => { const { w, h } = size(), v = view.current; if (e.key === "+" || e.key === "=") zoom(1.3, w / 2, h / 2); else if (e.key === "-") zoom(1 / 1.3, w / 2, h / 2); else if (e.key.startsWith("Arrow")) { v.x += e.key === "ArrowLeft" ? 80 : e.key === "ArrowRight" ? -80 : 0; v.y += e.key === "ArrowUp" ? 80 : e.key === "ArrowDown" ? -80 : 0; again(); } else return; e.preventDefault(); };
    const ro = new ResizeObserver(again); ro.observe(el);
    const evs: [string, EventListener][] = [["wheel", wheel as EventListener], ["pointerdown", pd as EventListener], ["pointermove", pm as EventListener], ["pointerup", pu as EventListener], ["pointercancel", pu as EventListener], ["keydown", key as EventListener]];
    for (const [t, f] of evs) el.addEventListener(t, f, { passive: false });
    return () => { ro.disconnect(); cancelAnimationFrame(frame); for (const [t, f] of evs) el.removeEventListener(t, f); hover.current = -1; };
  }, [by, shown, spots, blocks, like, ix, previews, onOpen]);
  useEffect(() => () => { for (const b of images.current.values()) if (b instanceof ImageBitmap) b.close(); }, []);

  const wait = by === "meaning" && !vecs;
  return (
    <div className="map">
      <div className="whose" role="group" aria-label="Arrange by">{(["spaces", "meaning", "colour"] as By[]).map((b) => <button key={b} aria-pressed={by === b} onClick={() => setBy(b)}>{b === "spaces" ? "Spaces" : b === "meaning" ? "Meaning" : "Colour"}</button>)}</div>
      <canvas ref={canvas} tabIndex={0} aria-label={`Map of ${shown.length} cards. Arrow keys move, plus and minus zoom.`} />
      <p className="mapnote" role="status">{problem || (wait ? "Reading meanings…" : shown.length < notes.length ? `${shown.length} of ${notes.length} cards${by === "colour" ? ": the ones whose colours are known" : by === "meaning" ? ": the ones already read for meaning" : ""}` : "")}</p>
    </div>
  );
}
