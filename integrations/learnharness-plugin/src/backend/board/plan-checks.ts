import type { Compare, FactRow, Manifest, Params, PlanStep } from "../../shared/types.ts";
import { subject } from "./words.ts";
import { alike } from "./wording.ts";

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

const CHARTS = /^(?:bars|compare_curves|function_plot|bell_curve)$/;
const CHART_WORDS = /^\W*(?:(?:a|an|the|two|three|four|five|some|simple|\d+)\s+)*(?:bars?|bar charts?|curves?|lines? charts?|(?:line )?graphs?|charts?|columns|table)\b/i;
/** The planner wishes for what already stands there: bars again, or something that it says itself stays in words. */
export const needsNoBox = (missing: string, steps: readonly PlanStep[]): boolean => steps.length > 0 && steps.every((step) => CHARTS.test(step.box)) && (CHART_WORDS.test(missing) || /\b(?:stays?|left|kept) in (?:the )?words\b/i.test(missing));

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
