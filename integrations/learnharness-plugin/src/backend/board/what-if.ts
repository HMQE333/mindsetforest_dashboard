import type { FactRow, Manifest, Params, PlanStep } from "../../shared/types.ts";
import { labelOf } from "../../shared/picture.ts";
import { isAside } from "./plan-checks.ts";
import { subject } from "./words.ts";
import { alike, flat } from "./wording.ts";

/** "Twice as many, half as many again": what such a change does to the picture on the board, worked out by the same box before any model
 * is asked. The learner has just been taught this rule; another one may not take its place in silence. */

const TIMES: [RegExp, number][] = [
	[/\bo polowe (?:wiecej|szybciej|dluzej|wieksz\w+|wyzsz\w+)\b|\bpoltora raza (?:tyle|wiecej|szybciej|dluzej|wieksz\w+)\b|\bhalf as (?:many|much|fast|long|big) again\b|\bhalf (?:more|again)\b|\bone and a half times\b/g, 1.5],
	[/\b(?:o polowe|dwa razy|dwukrotnie) (?:mniej\w*|wolniej\w*|krocej|nizsz\w+|krotsz\w+)\b|\bhalf as (?:many|much|fast|long|big)\b(?! again)|\bhalf the\b/g, 0.5],
	[/\b(?:dwa razy|dwukrotnie|dwa razy tyle)\b(?! (?:mniej|wolniej|krocej|nizsz|krotsz))|\b(?:podwoi|podwoj)\w*\b|\btwice\b|\bdoubl\w+\b|\btwo times\b/g, 2],
	[/\b(?:trzy razy|trzykrotnie)\b(?! (?:mniej|wolniej|krocej|nizsz|krotsz))|\bthree times\b|\btripl\w+\b/g, 3],
	[/\b(?:trzy razy|trzykrotnie) (?:mniej|wolniej|krocej|nizsz|krotsz)\w*|\ba third as\b/g, 1 / 3],
	[/\b(?:cztery razy|czterokrotnie)\b(?! (?:mniej|wolniej|krocej|nizsz|krotsz))|\bfour times\b/g, 4],
	[/\b(?:dziesiec razy|dziesieciokrotnie)\b(?! (?:mniej|wolniej|krocej|nizsz|krotsz))|\bten times\b/g, 10],
];
/** The multiples of a request, each once, in the order in which they are said. */
export function multiplesIn(text: string): number[] {
	const plain = flat(text), found = TIMES.flatMap(([as, times]) => [...plain.matchAll(as)].map((m) => ({ times, at: m.index })));
	for (const m of plain.matchAll(/\bo (\d{1,3}) ?(?:%|procent) (wiecej|mniej|szybciej|wolniej|dluzej|krocej)|\b(\d{1,3}) ?(?:%|percent) (more|less|faster|slower|longer|shorter)/g))
		found.push({ times: 1 + (/wiecej|szybciej|dluzej|more|faster|longer/.test(m[2] ?? m[4]!) ? 1 : -1) * Number(m[1] ?? m[3]) / 100, at: m.index });
	return [...new Set(found.filter(({ times }) => times > 0).sort((a, b) => a.at - b.at).map(({ times }) => times))].slice(0, 3);
}
export interface WorkedOut { /** For the planner and for the reader. */ text: string; box: string; /** Words of the picture before. */ words: string[]; /** Every number that the box computes with all the multiples in place. */ ends: number[] }
const say = (value: unknown) => (typeof value === "number" ? String(Number(value.toPrecision(4))) : value === null ? "never" : JSON.stringify(value));
/** The first picture on the board that has a rule: its amounts times what they say, one at a time and together. `factsAt` computes, nothing is drawn. */
export async function workedOut(asked: string, steps: readonly PlanStep[], manifestOf: (box: string) => Manifest | undefined, factsAt: (box: string, all: Params[]) => Promise<FactRow[]>, said = ""): Promise<WorkedOut | undefined> {
	const times = multiplesIn(asked);
	if (!times.length) return undefined;
	for (const step of steps) {
		const manifest = manifestOf(step.box);
		if (!manifest || !Object.keys(manifest.facts ?? {}).length) continue;
		// What can be moved in the front row, and is an amount: not where an axis ends.
		const movable = [...new Set([...(step.controls ?? []).map(({ param }) => param), ...(manifest.main ?? [])])].filter((name) => { const type = manifest.params[name]?.type; return (type === "number" || type === "int") && typeof step.params[name] === "number" && step.params[name] !== 0 && !isAside(name) && !/^[xy]_|^(?:at|span|steps|moment|draw|periods)$/.test(name); }).slice(0, 4);
		const fits = (name: string, value: number) => { const spec = manifest.params[name] as { min: number; max: number }; return value >= spec.min && value <= spec.max; };
		const change = (all: readonly (readonly [string, number])[]): Params => Object.fromEntries(all.map(([name, by]) => [name, Number(((step.params[name] as number) * by).toPrecision(6))]));
		const singles = movable.flatMap((name) => times.map((by) => [[name, by] as const])), pairs = times.length < 2 ? [] : movable.flatMap((a) => movable.filter((b) => b !== a).map((b) => [[a, times[0]!] as const, [b, times[1]!] as const]));
		const cases = [...singles, ...pairs].map((all) => ({ all, params: change(all) })).filter(({ params }) => Object.entries(params).every(([name, value]) => fits(name, value as number)));
		if (!cases.length) continue;
		const rows = await factsAt(step.box, [step.params, ...cases.map(({ params }) => ({ ...step.params, ...params }))]);
		if (rows.length !== cases.length + 1) continue;
		// What none of the changes touches says nothing here.
		const tell = Object.keys(rows[0]!.facts).filter((name) => rows.some((row) => row.facts[name] !== null && JSON.stringify(row.facts[name]) !== JSON.stringify(rows[0]!.facts[name])));
		const facts = (row: FactRow) => Object.entries(row.facts).filter(([name]) => tell.includes(name)).map(([name, value]) => `${manifest.facts?.[name]?.label.en ?? name} ${say(value)}`).join(", "), now = facts(rows[0]!);
		const moved = cases.map((one, i) => ({ ...one, facts: facts(rows[i + 1]!), row: rows[i + 1]! })).filter((one) => one.facts !== now);
		if (!moved.length) continue;
		const full = moved.filter(({ all }) => all.length === Math.min(2, times.length)), label = (name: string) => labelOf(manifest, name, step.params, "en", step.controls).label, order = [...full, ...moved.filter((one) => !full.includes(one))];
		return {
			box: step.box, ends: (full.length ? full : moved).flatMap(({ row }) => Object.values(row.facts).filter((value): value is number => typeof value === "number")),
			words: subject(Object.values(step.params).flat().filter((value) => typeof value === "string").join(" ")),
			text: `THE RULE ON THE BOARD: ${step.box}${manifest.regime ? ` (${manifest.regime})` : ""}, with ${movable.map((name) => `${name} = ${say(step.params[name])} "${label(name)}"`).join(", ")}: ${now}.${said ? ` It was told so: ${JSON.stringify(said)}` : ""}\nWORKED OUT by the program with this rule, for what they say now:\n${order.slice(0, 10).map(({ params, facts }) => `- ${Object.entries(params).map(([name, value]) => `${name} = ${say(value)}`).join(" and ")}: ${facts}`).join("\n")}`,
		};
	}
	return undefined;
}
/** Another picture of the same quantity that comes to another end than the rule on the board: what to tell the planner. `rows`: one per step, with courses. */
export function anotherRule(rule: WorkedOut, steps: readonly PlanStep[], rows: readonly FactRow[]): string | undefined {
	if (steps.some((step) => step.box === rule.box)) return undefined;
	for (const [i, step] of steps.entries()) {
		const words = subject(Object.values(step.params).flat().filter((value) => typeof value === "string").join(" "));
		if (!words.some((word) => /\p{L}{4}/u.test(word) && rule.words.some((one) => alike(one, word)))) continue;
		const last = rows[i]?.course?.map((c) => c.last).filter((value): value is number => typeof value === "number") ?? [];
		if (last.length && !last.some((end) => rule.ends.some((one) => Math.abs(one - end) <= 0.03 * Math.max(Math.abs(one), Math.abs(end), 1e-9)))) return `steps[${i}]: this picture ends at ${last.map(say).join(" and ")}, and the rule that they were just shown does not come there: see WORKED OUT. Keep that rule and its box, mode "change", with the numbers that fit what they say. Only if the rule itself no longer holds, keep your picture, and let "say" tell openly, in one clause, what was different before and why it changes now.`;
	}
	return undefined;
}

// ---------------------------------------------------------------- the lesson
/** The question with which a passage of the lesson leaves the learner, unless they ask something themselves: it is theirs to answer. */
export function questionLeft(asked: string, about: string): string | undefined {
	const plain = (text: string) => text.replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim(), passage = plain(about), own = plain(asked);
	if (!passage || (own.includes("?") && !passage.includes(own.slice(0, 200)))) return undefined;
	const last = passage.split(/(?<=[.!?…]["”')]?)\s+/).filter(Boolean).slice(-3), at = last.findLastIndex((part) => /\?["”')]*$/.test(part));
	// Behind it at most a word of encouragement, and nothing that already answers it.
	return at === -1 || last.slice(at + 1).join(" ").length > 90 ? undefined : last.slice(at).join(" ").slice(0, 400);
}
