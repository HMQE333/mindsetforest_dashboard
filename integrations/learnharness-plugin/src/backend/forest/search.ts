/** Finding notes for a question. The server's search_notes compares ONE literal phrase with the
 * title and the text (ILIKE %phrase%) and returns the newest hits, text cut at 600 characters.
 * So a question is taken apart: every distinctive word by its beginning, neighbours as a pair,
 * quoted text as it stands. The answers are merged and ranked by how much of the question a note
 * covers, rare words first. Words nobody wrote that way get a second, looser try. */
import type { ForestNote } from "../../shared/types.ts";
import { flat, fold, holds, passage, wordsOf, type Word } from "./words.ts";

/** The server returns this much of a note's text. */
export const SERVER_EXCERPT = 600;
export const PAGE = 50; // the server's largest limit
const MAX_WORDS = 7, MAX_PAIRS = 3, PARALLEL = 4;

export interface RawNote { id: string; title: string; content: string; tags: string[]; created_at: string }
export interface SearchIo {
	/** One search_notes call. */
	find(query: string, limit: number): Promise<RawNote[]>;
	/** The full note; for a passage beyond the first 600 characters. */
	read(id: string): Promise<RawNote>;
	hidden(note: { name?: string; text: string }): boolean;
}
export interface Found { notes: ForestNote[]; /** Notes left out because they look like credentials. */ hidden: number }

async function each<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
	const out: PromiseSettledResult<R>[] = new Array(items.length);
	let next = 0;
	await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
		while (next < items.length) {
			const i = next++;
			try { out[i] = { status: "fulfilled", value: await run(items[i]!) }; } catch (reason) { out[i] = { status: "rejected", reason }; }
		}
	}));
	return out;
}
/** A shorter beginning with "_" (any one character in ILIKE) where Polish may have an accent:
 * finds "pamięć" for "pamiec" and "homeostaza" for "homeostatyczny". */
export function looser(word: Word): { pattern: string; plain: string } | undefined {
	const stem = word.text.slice(0, Math.min(word.stem.length, Math.max(5, Math.ceil(word.text.length / 2))));
	const pattern = [...stem].map((c) => ("acelnosz".includes(fold(c)) ? "_" : c)).join("");
	return pattern.replace(/_/g, "").length >= 3 ? { pattern, plain: fold(stem) } : undefined;
}

export async function searchNotes(io: SearchIo, question: string, limit: number): Promise<Found> {
	const phrases = [...question.matchAll(/["„”“«]([^"„”“«»]{3,80})["”“»]/g)].map((m) => m[1]!.trim());
	const all = wordsOf(question);
	const words = all.length <= MAX_WORDS ? all : [...all].sort((a, b) => b.text.length - a.text.length).slice(0, MAX_WORDS);
	const note = (raw: RawNote, coverage?: number): ForestNote => ({ id: raw.id, title: raw.title, excerpt: raw.content.trim(), tags: raw.tags, createdAt: raw.created_at, ...(coverage === undefined ? {} : { coverage }) });
	const safe = (raw: RawNote) => !io.hidden({ name: raw.title, text: raw.content });

	// "What did I save lately?", or a tag alone: the newest notes are the answer.
	if (!words.length && !phrases.length) {
		const newest = await io.find("", Math.min(PAGE, limit + 5));
		const shown = newest.filter(safe);
		return { notes: shown.slice(0, limit).map((n) => note({ ...n, content: passage(n.content, [], 500) })), hidden: newest.length - shown.length };
	}

	// Pairs are taken from the question as typed, so that only real neighbours are joined.
	const typed = [...question.normalize("NFC").toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)].map((m) => m[0]);
	const pairs: string[] = [];
	for (let i = 0; i + 1 < typed.length && pairs.length < MAX_PAIRS; i++) {
		const [a, b] = [words.find((w) => w.text === typed[i]), words.find((w) => w.text === typed[i + 1])];
		if (a && b) pairs.push(`${a.text} ${b.stem}`);
	}
	type Query = { text: string; word?: Word; plain?: string; bonus: number };
	const first: Query[] = [
		...words.map((word) => ({ text: word.stem, word, plain: word.plain, bonus: 0 })),
		...pairs.map((text) => ({ text, bonus: 0.6 })), ...phrases.slice(0, 2).map((text) => ({ text, bonus: 2 })),
	];
	interface Row { raw: RawNote; found: Map<string, number>; bonus: number }
	const rows = new Map<string, Row>(), hits = new Map<string, number>();
	const failures: unknown[] = [];
	const run = async (queries: Query[], sure: boolean) => {
		const answers = await each(queries, (q) => io.find(q.text, PAGE));
		answers.forEach((answer, i) => {
			const q = queries[i]!;
			if (answer.status === "rejected") { failures.push(answer.reason); return; }
			let kept = 0;
			for (const raw of answer.value) {
				const row = rows.get(raw.id) ?? { raw, found: new Map(), bonus: 0 };
				if (q.word) {
					const text = `${flat(raw.title)}|${flat(raw.content)}`, cut = raw.content.length >= SERVER_EXCERPT;
					// A word beginning counts whole. Inside a word ("samokontrola") or beyond the
					// 600 characters we get, it counts half, and short stems only if we can see them.
					const here = holds(text, { plain: q.plain! });
					const inside = q.plain!.length >= 5 && fold(raw.title + raw.content).includes(q.plain!);
					const share = here ? 1 : inside || (cut && sure && q.plain!.length >= 4) ? 0.5 : 0;
					if (!share) continue;
					row.found.set(q.word.text, Math.max(share, row.found.get(q.word.text) ?? 0));
				} else row.bonus += q.bonus;
				kept++;
				rows.set(raw.id, row);
			}
			if (q.word) hits.set(q.word.text, Math.max(kept, hits.get(q.word.text) ?? 0));
		});
	};
	await run(first, true);
	if (failures.length === first.length) throw failures[0];
	const missed = words.filter((w) => hits.get(w.text) === 0).flatMap((word): Query[] => { const l = looser(word); return l ? [{ text: l.pattern, word, plain: l.plain, bonus: 0 }] : []; });
	if (missed.length) await run(missed.slice(0, 4), false);

	// A note found by one word may hold others that fell off that word's page of newest hits.
	const ranked = [...rows.values()].map((row) => {
		const title = flat(row.raw.title), text = flat(row.raw.content);
		let score = row.bonus, found = 0;
		for (const word of words) {
			const share = Math.max(row.found.get(word.text) ?? 0, holds(title, word) || holds(text, word) ? 1 : 0);
			if (!share) continue;
			found++;
			score += (share + (holds(title, word) ? 0.5 : 0)) / Math.log2(2 + (hits.get(word.text) ?? 1));
		}
		return { row, coverage: words.length ? Math.round((found / words.length) * 100) / 100 : 1, score };
	}).sort((a, b) => b.score - a.score || b.row.raw.created_at.localeCompare(a.row.raw.created_at));
	const shown = ranked.filter((r) => safe(r.row.raw));
	let hidden = ranked.length - shown.length;
	// One shared word out of five is noise once there is a note with four of them.
	const best = Math.max(0, ...shown.map((r) => r.coverage));
	const good = shown.filter((r) => r.coverage >= best / 2);

	const top = good.slice(0, limit);
	const full = await each(top.slice(0, 5).filter((r) => r.row.raw.content.length >= SERVER_EXCERPT), (r) => io.read(r.row.raw.id));
	const texts = new Map(full.flatMap((r) => (r.status === "fulfilled" ? [[r.value.id, r.value] as const] : [])));
	const notes: ForestNote[] = [];
	for (const r of top) {
		const raw = texts.get(r.row.raw.id) ?? r.row.raw;
		if (!safe(raw)) { hidden++; continue; }
		notes.push(note({ ...raw, content: passage(raw.content, words, 500) }, r.coverage));
	}
	return { notes, hidden };
}
