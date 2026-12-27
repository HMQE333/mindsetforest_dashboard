import type { Compare, FactRow, Manifest, Params, PlanStep } from "../../shared/types.ts";
import { subject } from "./words.ts";
import { alike, flat } from "./wording.ts";

const brief = (value: unknown) => JSON.stringify(value);
/** Faults of a plan that the program can be certain of before anything is drawn, and pictures of chance. */

/** Parameters that only point at something or arrange it: another value of these is no other case. */
export const isAside = (name: string): boolean => /^(?:title|highlight|sort|sorted|marks|against|sketch|show_\w+)$/.test(name);

/** Numbers written with the thing they count: "800 pieces". */
const COUNTS = /(?<![\p{L}\d.,])(\d{1,3}(?:[  ]\d{3})+|\d+(?:[.,]\d+)?)[  ](\p{L}{3,})/gu;
/** A place on the horizontal axis that is marked or spoken of and lies outside of it. Of what is `given` now: the learner may have moved the rest. */
export function whereItEnds(manifest: Manifest, params: Params, words: readonly string[], given: Record<string, unknown>, at: string): string[] {
	const number = (name: string) => (typeof params[name] === "number" ? params[name] as number : undefined), low = number("x_min"), high = number("x_max");
	if (low === undefined || high === undefined || high <= low || !["x_min", "x_max", "mark_x", "at"].some((name) => given[name] !== undefined)) return [];
	const out: string[] = [], outside = (x: number) => x < low - 1e-9 || x > high + 1e-9, axis = `the axis runs from ${low} to ${high}`;
	const marks = Array.isArray(params.mark_x) ? (params.mark_x as unknown[]).filter((x): x is number => typeof x === "number") : [];
	if (given.at !== undefined && manifest.params.at?.type === "number" && typeof params.at === "number") marks.push(params.at);
	for (const x of marks) if (outside(x)) out.push(`${at}: ${x} is to be marked, but ${axis}, so it is not in the picture. Move x_min or x_max so that it lies well inside.`);
	const label = typeof params.x_label === "string" ? params.x_label : "", stems = subject(label);
	// "thousands of pieces" on the axis: 800 pieces is 0.8 there.
	if (!out.length && stems.length && !/\d|%|tys|mln|mld|thousand|million|hundred|setk/i.test(label)) for (const text of words) for (const [, digits, counted] of text.matchAll(COUNTS)) {
		const x = Number(digits!.replace(/[  ]/g, "").replace(",", "."));
		if (outside(x) && subject(counted!).some((word) => stems.some((stem) => alike(stem, word)))) out.push(`${at}: the words speak of ${x} ${counted}, but ${axis} (${label}), so nobody can see it there. Move x_min or x_max, or speak of what is in the picture.`);
	}
	return [...new Set(out)];
}

// ---------------------------------------------------------------- a change that hides what it was asked about
/** The parameter that says how far a picture goes, in the boxes that have one. */
const REACH = ["x_max", "span", "periods"] as const;
/** Facts that name a place on that axis, or a time from its start. The rest are amounts. */
const PLACE = /^(?:first_crossing|highest_at|lowest_at|steepest_at|back_at|doubles_every)$/, EXTREME = /^(?:highest|lowest|steepest)/;
const roundUp = (n: number): number => { const unit = 10 ** (Math.floor(Math.log10(Math.abs(n))) - 1); return Number((Math.ceil(n / unit - 1e-9) * unit).toPrecision(3)); };
export interface Reach { param: string; from: number; to: number; /** Where the thing is, and what it is. */ place: number; label: string }
/** What stood inside the picture before a change (a crossing, a peak, the end of a swing) and is now beyond its end or in its last tenth: how far
 * the axis has to go so that it stands at about two thirds. `factsAt` computes the box with other lengths; nothing is drawn. */
export async function reachFor(manifest: Manifest, before: FactRow, after: FactRow, params: Params, factsAt: (all: Params[]) => Promise<FactRow[]>): Promise<Reach | undefined> {
	const param = REACH.find((name) => { const spec = manifest.params[name]; return (spec?.type === "number" || spec?.type === "int") && typeof params[name] === "number"; });
	if (!param) return undefined;
	const spec = manifest.params[param] as { type: string; max: number }, to = params[param] as number, lowOf = (all: Params) => (typeof all.x_min === "number" ? all.x_min : 0), low = lowOf(params), long = to - low;
	// The highest point of a line that only rises is wherever the picture ends: no place at all.
	const at = (row: FactRow, name: string, end: number): number | undefined => { const value = row.facts[name], start = lowOf(row.params); return typeof value === "number" && value >= start && !(EXTREME.test(name) && (value >= end - 0.01 * (end - start) || value <= start + 0.01 * (end - start))) ? value : undefined; };
	const wasTo = Number(before.params[param] ?? to), wasLow = lowOf(before.params);
	// What already stood at the edge was no fault of this change.
	const names = Object.keys(before.facts).filter((name) => { const x = PLACE.test(name) ? at(before, name, wasTo) : undefined; return x !== undefined && x < wasLow + 0.9 * (wasTo - wasLow); });
	if (!(long > 0) || !names.length) return undefined;
	const places = names.map((name) => ({ name, x: at(after, name, to) })), far = low + 0.9 * long;
	let found = places.filter((one): one is { name: string; x: number } => one.x !== undefined && one.x > far).sort((a, b) => b.x - a.x)[0];
	const lost = places.filter(({ x }) => x === undefined);
	if (lost.length) {
		const ends = [...new Set([2, 4, 8, 16].map((times) => Math.min(spec.max, low + long * times)))].filter((end) => end > to), rows = ends.length ? await factsAt(ends.map((end) => ({ ...params, [param]: end }))) : [];
		for (const [i, row] of rows.entries()) {
			const back = lost.map(({ name }) => ({ name, x: at(row, name, ends[i]!) })).find((one): one is { name: string; x: number } => one.x !== undefined && one.x > far);
			if (back) { found = back; break; }
		}
	}
	if (!found) return undefined;
	const end = low + (found.x - low) * 1.5, end2 = low === 0 ? roundUp(end) : end, next = Math.min(spec.max, spec.type === "int" ? Math.ceil(end2) : end2);
	return next > to ? { param, from: to, to: next, place: found.x, label: manifest.facts?.[found.name]?.label.en ?? found.name } : undefined;
}

const CHARTS = /^(?:bars|compare_curves|function_plot|bell_curve)$/;
const CHART_WORDS = /^\W*(?:(?:a|an|the|two|three|four|five|some|simple|\d+)\s+)*(?:bars?|bar charts?|curves?|lines? charts?|(?:line )?graphs?|charts?|columns(?! of (?!numbers|figures|amounts|data))|table)\b/i;
/** What a thing does, or where it sits. */
const HAPPENS = /\b(?:mov(?:es?|ing)|ris(?:es?|ing)|falls?|falling|sinks?|sinking|spread(?:s|ing)?|swells?|swelling|expand(?:s|ing)?|flow(?:s|ing)?|spin(?:s|ning)?|turn(?:s|ing)?|rotat(?:es?|ing)|bend(?:s|ing)?|bounc(?:es?|ing)|slid(?:es?|ing)|roll(?:s|ing)?|swing(?:s|ing)?|push(?:es|ing)?|pull(?:s|ing)?|collid(?:es?|ing)|drift(?:s|ing)?|float(?:s|ing)?|climb(?:s|ing)?|travels?|travelling|drives?|enters?|leaves?|leaking|leaks?|meet(?:s|ing)?|thinned|open(?:s|ing)?|clos(?:es?|ing)|folds?|folding|locks?|squeez(?:es?|ing)|stretch(?:es|ing)?|(?<!\bfrom |\bfrom the )inside|within|cross[- ]section|cut (?:open|in half|away)|cutaway|magnified|enlarged|zoomed in)\b/i;
/** A part of a chart, or only a word for one: that a curve rises is an amount again. */
const OF_CHART = /\b(?:bars?|curves?|lines?|graphs?|charts?|axis|axes|plots?|points?|markers?|dots?|table|rows?|columns?(?! of (?!numbers|figures|amounts|data))|values?|numbers?|counts?|amounts?|levels?|rates?|heights?|shares?|prices?|costs?|totals?|drag(?:s|ged|ging)?|sliders?)\b/i, ONLY_WORD = /^\W*(?:and |then |both |each |all )*(?:it|they|both|one|each|which|that|the (?:one|first|second|other|former|latter))\b/i;
/** Something of the thing itself moves, rises, spreads or sits inside something: no chart draws that. What can be dragged and the formula say nothing about it. */
export const wantsScene = (missing: string): boolean => missing.replace(/\b(?:to drag|drag|sliders?|rule|formula|readout)\s*:[^.]*(?:\.(?=\s|$)|$)/gi, " ").split(/[,;:.!?()]\s*|\s(?:and|while|as|then|when|so that|until)\s/i).some((part) => HAPPENS.test(part) && !OF_CHART.test(part) && !ONLY_WORD.test(part));
/** The planner wishes for what already stands there: bars again, or something that it says itself stays in words. A thing that does something is another wish. */
export const needsNoBox = (missing: string, steps: readonly PlanStep[]): boolean => steps.length > 0 && !wantsScene(missing) && steps.every((step) => CHARTS.test(step.box)) && (CHART_WORDS.test(missing) || /\b(?:stays?|left|kept) in (?:the )?words\b/i.test(missing));

// ---------------------------------------------------------------- where the learner stands
const STILL = /\b(?:nadal|wciaz|ciagle|dalej|jeszcze|na razie|still|for now|not yet|yet)\b/;
const wordsOf = (text: unknown): string[] => (flat(String(text ?? "")).match(/\p{L}{4,}/gu) ?? []);
const begins = (a: string, b: string): number => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
/** A caption that says how things still are after an earlier stage ("after emptying the bin they are still there"): the film ends on that stage and not on
 * one that they have not come to. The number of the stage, or undefined when the words do not say it plainly or speak of a later one too. */
export function heldAt(manifest: Manifest, params: Params, caption: string): number | undefined {
	const { stages, changes, end_name: end } = params;
	if (manifest.params.moment?.type !== "int" || !Array.isArray(stages) || stages.length < 2 || !STILL.test(flat(caption))) return undefined;
	const said = wordsOf(caption), near = (word: string) => said.some((one) => begins(one, word) >= Math.max(4, 0.6 * Math.min(one.length, word.length)));
	const at = stages.findLastIndex((stage) => { const words = wordsOf(stage); return words.length > 0 && words.every(near); });
	if (at === -1 || at === stages.length - 1) return undefined;
	// A thing may lie in the same place later on; a later stage is spoken of when most of its words are.
	const later = [...stages.slice(at + 1), ...(Array.isArray(changes) ? changes.slice(at + 1) : []), end].map(wordsOf);
	return later.some((words) => words.filter((word) => said.some((one) => begins(one, word) >= 4)).length * 2 > words.length) ? undefined : at + 1;
}

// ---------------------------------------------------------------- analogies
const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
/** An analogy between two parts of one thing (this tooth, that pin): the same few words down the side, told apart by a number only, or
 * the same thing said of every pair. It compares nothing; what happens between them has to be drawn. */
export function oneMechanism(params: Params, at: string): string[] {
	const same = (all: string[]) => all.length > 1 && new Set(all.map((item) => item.toLowerCase().replace(/[\d.,#]+|\b[a-z]$/g, "").trim())).size === 1;
	const [known, fresh, links] = [listOf(params.known_parts), listOf(params.new_parts), listOf(params.links)];
	if (!(same(known) && same(fresh)) && !(links.length > 2 && same(links))) return [];
	return [`${at}: analogy_bridge sets something they know well beside something new, pair by pair, and each pair has something else in common. ${brief(known)} and ${brief(fresh)} are parts of one thing that act on each other. Take a box that draws how they act on each other; if there is none, the nearest one that is true, "fit": "none" and "missing".`];
}
/** The pair of which the text of the break speaks, when it plainly speaks of another than the one marked. What does not hold is said first
 * ("a balloon has a middle, space has none"), so the beginning counts. Undefined: it cannot be told by the words. */
export function brokenPair(params: Params): number | undefined {
	const [known, fresh, links] = [listOf(params.known_parts), listOf(params.new_parts), listOf(params.links)], marked = Number(params.break_at ?? 0);
	if (!marked || typeof params.breaks !== "string" || !params.breaks.trim()) return undefined;
	const heads = subject(`${params.known ?? ""} ${params.new ?? ""}`), first = params.breaks.split(/[,;:.]\s|\s(?:a|ale|but|while)\s/)[0]!;
	// The name of the whole stands in every pair and tells none of them.
	const speaks = (text: string) => { const words = subject(text).filter((word) => /\p{L}{3}/u.test(word) && !heads.some((head) => alike(head, word))); return known.map((part, k) => { const own = subject(`${part} ${fresh[k] ?? ""} ${links[k] ?? ""}`); return words.some((word) => own.some((one) => alike(one, word))); }); };
	const hit = speaks(first);
	if (hit[marked - 1] || speaks(params.breaks).every((one) => !one)) return undefined;
	const others = hit.flatMap((one, k) => (one ? [k + 1] : []));
	return others.length === 1 ? others[0] : undefined;
}

// ---------------------------------------------------------------- chance
const numeric = (rows: readonly FactRow[], name: string): number[] => rows.map((row) => row.facts[name]).filter((value): value is number => typeof value === "number");
const middle = (values: readonly number[]): number => { const sorted = [...values].sort((a, b) => a - b); return sorted[(sorted.length - 1) >> 1]!; };
/** Which try to show: one in which something happens, on every side nearest to the middle of all of them. */
export function typicalTry(sides: readonly (readonly FactRow[])[]): number {
	const far = sides[0]!.map(() => 0), dead = sides[0]!.map(() => false);
	for (const rows of sides) for (const name of Object.keys(rows[0]?.facts ?? {})) {
		const values = numeric(rows, name);
		if (values.length !== rows.length) continue;
		const usual = middle(values), span = Math.max(...values) - Math.min(...values) || 1, some = values.some((value) => value !== 0);
		values.forEach((value, i) => { far[i]! += Math.abs(value - usual) / span; if (some && value === 0) dead[i] = true; });
	}
	const live = far.map((_, i) => i).filter((i) => !dead[i]), among = live.length ? live : far.map((_, i) => i);
	return among.reduce((best, i) => (far[i]! < far[best]! - 1e-9 ? i : best), among[0]!);
}
const AS_USUAL = 'The words say what usually happens ("zwykle", "usually"), never what this one try did as if it were a rule.';
/** For a box whose facts tell what is usual. */
export const ONE_TRY = `THIS IS ONE TRY OF MANY; chance decides, and another try comes out differently. ${AS_USUAL}`;
/** For the reader: this is one try, and so the others come out. */
export function tryWords(manifest: Manifest, sides: readonly (readonly FactRow[])[], compare?: Compare): string {
	const lines = sides.map((rows, k) => {
		const said = Object.keys(rows[0]?.facts ?? {}).flatMap((name) => {
			const label = manifest.facts?.[name]?.label.en ?? name, values = numeric(rows, name), yes = rows.filter((row) => row.facts[name] === true).length;
			if (values.length === rows.length) return [`${label}: in the middle ${middle(values)}, from ${Math.min(...values)} to ${Math.max(...values)}`];
			return typeof rows[0]!.facts[name] === "boolean" ? [`${label}: in ${yes} of ${rows.length}`] : [];
		});
		return `- ${compare && sides.length > 1 ? `"${k ? compare.other : compare.name}": ` : ""}${said.join("; ")}`;
	});
	return `THIS IS ONE TRY OF MANY; chance decides, and another try comes out differently. ${sides[0]!.length} tries with the same numbers:\n${lines.join("\n")}\n${AS_USUAL}`;
}
