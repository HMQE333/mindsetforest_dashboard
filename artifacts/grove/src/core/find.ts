import { inFolder, isTypeTag, tagPaths, TYPE_TAGS, type TypeTag } from "@app/archive-tags";
import { filterByDate, type DateFilter } from "@app/date-filter";
import { HUES } from "@app/image-palette";
import { cardOf, type CardKind } from "./card";
import type { LinkPreview, MeaningResult, Note, PictureMeta, TagSource } from "./types";

/** Lower case without accents, so "ksiazka" finds "Książka". */
export const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l");

const KINDS: Record<string, CardKind[]> = {
  picture: ["picture"], colour: ["colour", "palette"], quote: ["quote"], video: ["video"], link: ["link", "video"], file: ["file"], note: ["note", "quote"],
};
const KIND_WORDS: Record<string, string> = { pictures: "picture", image: "picture", images: "picture", photo: "picture", color: "colour", colours: "colour", colors: "colour", quotes: "quote", videos: "video", links: "link", files: "file", notes: "note" };
export const KIND_NAMES = Object.keys(KINDS);

/** Every filter the Archive's Library has, in one object. Nothing set is the whole Archive. */
export interface Filters {
  /** "mine": tags you gave. "all": also the ones AI gave, and the words it wrote for each picture. */
  tagsFrom: "mine" | "all";
  tags: string[];
  untagged: boolean;
  type: TypeTag | "none" | null;
  pillar: string | null;
  kind: string | null;
  hues: string[];
  when: DateFilter;
  starred: boolean;
  smart: boolean;
  hideLinks: boolean;
  /** Leave out notes that are nothing but a saved link. */
  hideBareLinks: boolean;
  /** Let words match what AI read in the pictures. */
  insidePictures: boolean;
  /** Words only: no search by meaning. */
  exact: boolean;
  sort: "newest" | "oldest" | "az";
}
export const NO_FILTERS: Filters = {
  tagsFrom: "mine", tags: [], untagged: false, type: null, pillar: null, kind: null, hues: [], when: { preset: "all" }, starred: false,
  smart: false, hideLinks: false, hideBareLinks: false, insidePictures: true, exact: false, sort: "newest",
};

/**
 * What is typed, on top of the chosen filters: "chair #home/ideas is:picture colour:red type:insight".
 * Filters come out of the text; the rest are words that must all be there ("quoted words" as one).
 */
export function readQuery(raw: string, base: Filters = NO_FILTERS): { words: string[]; plain: string; filters: Filters } {
  const f: Filters = { ...base, tags: [...base.tags], hues: [...base.hues] };
  const plain: string[] = [], words: string[] = [];
  for (const m of raw.matchAll(/"([^"]+)"|(\S+)/g)) {
    const t = m[2] ?? "";
    const tag = /^#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)$/u.exec(t)?.[1];
    const [, key, value] = /^(is|colou?r|type):([\p{L}]+)$/iu.exec(t.toLowerCase()) ?? [];
    const hue = value === "grey" ? "gray" : value;
    if (tag && !/^[0-9a-f]{6}$/i.test(tag)) f.tags.push(tag.toLowerCase().replace(/\/+$/, ""));
    else if (key === "is" && value === "starred") f.starred = true;
    else if (key === "is" && value === "untagged") f.untagged = true;
    else if (key === "is" && KINDS[KIND_WORDS[value] ?? value]) f.kind = KIND_WORDS[value] ?? value;
    else if (key === "type" && (value === "none" || (TYPE_TAGS as readonly string[]).includes(value))) f.type = value as TypeTag;
    else if (key?.startsWith("col") && (HUES as readonly string[]).includes(hue)) f.hues.push(hue);
    else { const w = m[1] ?? t; plain.push(w); words.push(fold(w)); }
  }
  return { words, plain: plain.join(" "), filters: f };
}

// ---- whose tag is it --------------------------------------------------------------------

export interface NoteTags { mine: string[]; ai: string[]; type: TypeTag | null }

/** A note an agent saved: everything on it is the agent's, not the owner's. */
export const AGENT_TAG = "agent-result";

export interface Index {
  own: Map<string, string>;
  seen: Map<string, string>;
  hues: Map<string, Set<string>>;
  tags: Map<string, NoteTags>;
  metaByUrl: Map<string, PictureMeta>;
}

/**
 * The tags on a note, split by who gave them. A tag is AI's when it came from an AI suggestion
 * (archive_tag_feedback says so; the newest answer wins, so taking it over makes it yours), when an
 * agent saved the note, or when it is a word AI wrote for one of the note's pictures.
 */
export function splitTags(n: Note, sources: ReadonlyMap<string, string> | undefined, metas: readonly PictureMeta[]): NoteTags {
  const mine: string[] = [], ai: string[] = [];
  let type: TypeTag | null = null;
  const byAgent = n.tags.includes(AGENT_TAG);
  for (const raw of n.tags) {
    const t = raw.toLowerCase();
    if (!/\p{L}/u.test(t)) continue;
    if (isTypeTag(t)) { type ??= t; continue; }
    const s = sources?.get(t);
    const list = s ? (s === "manual" ? mine : ai) : byAgent ? ai : mine;
    if (!mine.includes(t) && !ai.includes(t)) list.push(t);
  }
  for (const m of metas) for (const w of m.tags) { const t = w.toLowerCase().trim().replace(/\s+/g, "-"); if (/\p{L}/u.test(t) && !mine.includes(t) && !ai.includes(t)) ai.push(t); }
  return { mine, ai, type };
}

interface Kept { sources: string; metas: PictureMeta[]; preview: LinkPreview | null | undefined; tags: NoteTags; own: string; seen: string; hues: Set<string> }
/** Worked out once per note and again only when the note, its pictures, its tags' sources or its preview change. */
const kept = new WeakMap<Note, Kept>();

export function buildIndex(notes: readonly Note[], pictures: readonly PictureMeta[], sources: readonly TagSource[] = [], previews: Readonly<Record<string, LinkPreview | null>> = {}): Index {
  const metaByUrl = new Map(pictures.map((p) => [p.url, p]));
  const from = new Map<string, Map<string, string>>();
  for (const s of [...sources].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (!s.accepted) continue;
    let m = from.get(s.block_id);
    if (!m) from.set(s.block_id, (m = new Map()));
    m.set(s.tag.toLowerCase(), s.source);
  }
  const ix: Index = { own: new Map(), seen: new Map(), hues: new Map(), tags: new Map(), metaByUrl };
  for (const n of notes) {
    const c = cardOf(n);
    const metas = c.pictures.map((u) => metaByUrl.get(u)).filter((m): m is PictureMeta => !!m);
    const p = c.link ? previews[c.link] : null;
    const sources = JSON.stringify([...(from.get(n.id) ?? [])]), had = kept.get(n);
    if (had && had.sources === sources && had.preview === p && had.metas.length === metas.length && metas.every((m, i) => m === had.metas[i])) {
      ix.tags.set(n.id, had.tags); ix.own.set(n.id, had.own); ix.seen.set(n.id, had.seen); ix.hues.set(n.id, had.hues);
      continue;
    }
    const tags = splitTags(n, from.get(n.id), metas);
    ix.tags.set(n.id, tags);
    ix.own.set(n.id, fold([n.title, n.content, ...tags.mine, tags.type, n.source_url, p?.title, p?.description, p?.site].filter(Boolean).join("\n")));
    ix.seen.set(n.id, fold([...metas.flatMap((m) => [m.kind, m.description, m.text_in_image, ...m.objects, ...m.tags]), ...tags.ai].filter(Boolean).join("\n")));
    ix.hues.set(n.id, new Set(metas.flatMap((m) => m.hues)));
    kept.set(n, { sources, metas, preview: p, tags, own: ix.own.get(n.id)!, seen: ix.seen.get(n.id)!, hues: ix.hues.get(n.id)! });
  }
  return ix;
}

export const tagsFor = (ix: Index, id: string, from: Filters["tagsFrom"]): string[] => {
  const t = ix.tags.get(id);
  return !t ? [] : from === "all" ? [...t.mine, ...t.ai] : t.mine;
};

// ---- the list ---------------------------------------------------------------------------

export function passes(n: Note, f: Filters, ix: Index): boolean {
  const c = cardOf(n);
  if (f.starred && !n.is_starred) return false;
  if (f.smart && !n.smart) return false;
  if (f.pillar && !n.pillars.includes(f.pillar)) return false;
  if (f.kind && !KINDS[f.kind]?.includes(c.kind)) return false;
  if (f.type && (ix.tags.get(n.id)?.type ?? "none") !== f.type) return false;
  if (f.hideBareLinks && !c.video?.read && (c.kind === "link" || c.kind === "video")) return false;
  if (f.hideLinks && c.link) return false;
  const tags = f.tags.length || f.untagged ? tagsFor(ix, n.id, f.tagsFrom) : [];
  if (f.untagged && tags.length) return false;
  if (!f.tags.every((t) => ix.tags.get(n.id)?.type === t || tags.some((have) => inFolder(have, t)))) return false;
  return f.hues.every((h) => ix.hues.get(n.id)?.has(h));
}

const pinnedFirst = (l: Note[]) => [...l.filter((n) => n.is_pinned), ...l.filter((n) => !n.is_pinned)];

export function findWords(notes: readonly Note[], words: readonly string[], f: Filters, ix: Index): Note[] {
  const hit = filterByDate(notes, f.when, (n) => n.created_at).filter((n) => passes(n, f, ix)
    && words.every((w) => ix.own.get(n.id)?.includes(w) || (f.insidePictures && ix.seen.get(n.id)?.includes(w))));
  if (f.sort === "az") hit.sort((a, b) => a.title.localeCompare(b.title));
  else hit.sort((a, b) => (Date.parse(b.created_at) - Date.parse(a.created_at)) * (f.sort === "oldest" ? -1 : 1));
  return words.length ? hit : pinnedFirst(hit);
}

/**
 * Word matches first, then what only meaning found, best first. The picture model's scores live on
 * another scale (0.05-0.2) than the text's, so the lists are merged by rank, never by number.
 */
export function mergeMeaning(words: readonly Note[], found: MeaningResult, notes: readonly Note[], f: Filters, ix: Index, limit = 60): Note[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const score = new Map<string, number>();
  const rank = (hits: { id: string; s: number }[]) => [...new Set(hits.sort((a, b) => b.s - a.s).map((h) => h.id))].forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 / (20 + i)));
  rank(found.notes.map((h) => ({ id: h.id, s: h.similarity })));
  rank(found.pictures.map((h) => ({ id: h.block_id, s: h.similarity })));
  const have = new Set(words.map((n) => n.id));
  const rest = [...score].filter(([id]) => !have.has(id)).sort((a, b) => b[1] - a[1]).map(([id]) => byId.get(id)).filter((n): n is Note => !!n && passes(n, f, ix));
  return [...words, ...filterByDate(rest, f.when, (n) => n.created_at)].slice(0, Math.max(limit, words.length));
}

export interface Space { tag: string; name: string; count: number; covers: Note[]; by: "you" | "ai" }

/** Hashtags as spaces: the top folders (or the ones inside a folder), biggest first, with up to four covers each. */
export function spacesOf(notes: readonly Note[], ix: Index, from: Filters["tagsFrom"], under = ""): Space[] {
  const depth = under ? under.split("/").length + 1 : 1;
  const inside = new Map<string, { notes: Note[]; mine: boolean }>();
  for (const n of notes) {
    const t = ix.tags.get(n.id);
    const own = new Set((t?.mine ?? []).flatMap(tagPaths));
    for (const path of new Set(tagsFor(ix, n.id, from).flatMap(tagPaths))) {
      if (path.split("/").length !== depth || (under && !path.startsWith(`${under}/`))) continue;
      const s = inside.get(path) ?? { notes: [], mine: false };
      s.notes.push(n);
      s.mine ||= own.has(path);
      inside.set(path, s);
    }
  }
  const pictured = (n: Note) => { const c = cardOf(n); return Number(c.pictures.length > 0 || !!c.thumb || c.colours.length > 0); };
  return [...inside].map(([tag, s]): Space => ({
    tag, name: tag.split("/").at(-1)!, count: s.notes.length, by: s.mine ? "you" : "ai",
    covers: [...s.notes].sort((a, b) => pictured(b) - pictured(a)).slice(0, 4),
  })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
