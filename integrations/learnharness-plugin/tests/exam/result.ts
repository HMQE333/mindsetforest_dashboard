import fs from "node:fs";
import path from "node:path";
import type { Board, BoardStep, Lang } from "../../src/shared/types.ts";
import { frontControls, labelOf } from "../../src/shared/picture.ts";
import { jsonIn } from "../../src/backend/services/models.ts";
import { besideBoard, whyOffered } from "../../src/frontend/words.ts";
import { setLang } from "../../src/frontend/i18n.ts";
import type { Finished, Round, Shot } from "./run.ts";
import type { Sent } from "./types.ts";

/** What an exam keeps of a case, for whoever marks it. */

/** All that can be moved, as the page names it: those in front first, the rest stands under "more settings". */
function sliders(step: BoardStep, lang: Lang) {
	const front = frontControls(step.manifest, step.controls), movable = Object.entries(step.manifest.params).filter(([, spec]) => ["number", "int", "bool", "choice"].includes(spec.type)).map(([name]) => name);
	return [...front, ...movable.filter((name) => !front.includes(name))].map((param) => {
		const spec = step.manifest.params[param]!, { label, unit } = labelOf(step.manifest, param, step.params, lang, step.controls);
		return { param, label, ...(unit ? { unit } : {}), value: step.params[param], ...("min" in spec ? { min: spec.min, max: spec.max, step: spec.step } : "options" in spec ? { options: spec.options } : {}), front: front.includes(param) };
	});
}
function words(board: Board): { where: string; text: string }[] {
	const out: { where: string; text: string }[] = [], add = (where: string, text: unknown) => { if (typeof text === "string" && text.trim()) out.push({ where, text }); else if (Array.isArray(text)) text.forEach((one, i) => { add(`${where}[${i}]`, one); }); };
	add("title", board.title); add("say", board.say);
	board.steps.forEach((step, i) => {
		const at = `picture ${i + 1}`;
		add(`${at}: look`, step.look); add(`${at}: caption`, step.caption);
		for (const [name, value] of Object.entries(step.params)) if (["text", "list"].includes(step.manifest.params[name]?.type ?? "")) add(`${at}, ${name}`, value);
		if (step.compare) { add(`${at}: this side`, step.compare.name); add(`${at}: other side`, step.compare.other); for (const [name, value] of Object.entries(step.compare.params)) if (["text", "list"].includes(step.manifest.params[name]?.type ?? "")) add(`${at}: other side, ${name}`, value); }
		for (const [name, pair] of Object.entries(step.short ?? {})) add(`${at}, ${name} in the narrow view`, pair.as);
		for (const control of step.controls ?? []) add(`${at}: slider ${control.param}`, [control.label, control.unit].filter(Boolean).join(", "));
	});
	return out;
}
function boardOf({ board, steps }: Shot, lang: Lang) {
	return {
		title: board.title, say: board.say, concept: board.concept, fit: board.fit, planBy: board.planBy, phase: board.phase, ...(board.problem ? { problem: board.problem } : {}), beside: besideBoard(board), words: words(board),
		steps: board.steps.map((step, i) => ({
			box: step.box, origin: step.manifest.origin, ...(step.manifest.credit ? { credit: step.manifest.credit } : {}), says: step.manifest.says[lang], always: step.manifest.always?.[lang] ?? "",
			caption: step.caption, ...(step.look ? { look: step.look } : {}), params: step.params, ...(step.compare ? { compare: step.compare } : {}), ...(step.short ? { short: step.short } : {}),
			facts: steps[i]?.rows[0]?.facts ?? step.facts ?? {}, warnings: steps[i]?.rows[0]?.warnings ?? [], ...(steps[i]?.rows[1] ? { otherSide: { facts: steps[i]!.rows[1]!.facts, warnings: steps[i]!.rows[1]!.warnings } } : {}),
			sliders: sliders(step, lang), pictures: steps[i]?.pictures ?? {},
		})),
	};
}
const planOf = (board: Board) => ({ title: board.title, say: board.say, concept: board.concept, fit: board.fit, steps: board.steps.map(({ box, params, compare, caption, look, controls, short }) => ({ box, params, compare, caption, look, controls, short })) });
/** Each place where two plans differ. */
export function changes(from: unknown, to: unknown, at = ""): { where: string; from: unknown; to: unknown }[] {
	if (JSON.stringify(from) === JSON.stringify(to)) return [];
	const deep = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";
	if (!deep(from) || !deep(to) || Array.isArray(from) !== Array.isArray(to)) return [{ where: at, from: from ?? null, to: to ?? null }];
	return [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap((key) => changes(from[key], to[key], at ? `${at}.${key}` : key));
}
const answered = (round: Round | undefined) => { const text = round && fs.readFileSync(`${round.base}.answer.md`, "utf8"); return text === undefined ? null : jsonIn(text, "steps") ?? text; };

export function resultOf(one: Sent, done: Finished, folder: string): Record<string, unknown> {
	const { lang } = one, { job, first, settled, final } = done, plans = done.rounds.filter(({ chain, stage }) => chain === "main" && stage.startsWith("plan"));
	setLang(lang);
	const looked = done.rounds.findIndex(({ chain, stage }) => chain === "main" && !stage.startsWith("plan")), before = plans.filter((round) => looked === -1 || done.rounds.indexOf(round) < looked);
	return {
		id: one.id, lang, source: one.source, sent: done.sent, ...(done.tutorHears ? { tutorHears: done.tutorHears } : {}),
		calls: done.rounds.map(({ chain, n, stage, base, images }) => ({ chain, n, stage, images, prompt: `${path.relative(folder, base)}.prompt.md`, answer: `${path.relative(folder, base)}.answer.md` })),
		plan: { first: answered(before[0]), /** After the checks of the program were sent back. */ accepted: answered(before.at(-1)), sentBack: before.length - 1, settled: planOf(settled.board) },
		reader: { looked: looked !== -1, changed: changes(planOf(first.board), planOf(settled.board)) },
		...(done.prior ? { before: boardOf(done.prior, lang) } : {}),
		first: boardOf(first, lang), settled: boardOf(settled, lang), final: boardOf(final, lang),
		newBox: job ? {
			ordered: job.missing, state: done.refused ? "refused by the limit of the exam" : job.state, ...(done.refused ? {} : { attempts: job.attempt }), ...(job.error ? { error: job.error } : {}),
			...(job.box ? { id: job.box.id, origin: job.box.origin, title: job.box.title[lang], says: job.box.says[lang], always: job.box.always?.[lang] ?? "", links: job.box.links } : {}),
			tookThePlace: !!final.board.author?.shown, onlyOffered: !!done.ifTaken,
			...(done.ifTaken ? { why: { line: whyOffered(job), ...(job.differs !== undefined ? { differs: job.differs } : {}), ...(job.doubt !== undefined ? { doubt: job.doubt } : {}), seen: !!job.seen }, ifTaken: boardOf(done.ifTaken, lang) } : {}),
			...(done.source ? { source: "new-box.py" } : {}),
		} : null,
		log: done.log,
	};
}
/** What sheet.py lays out: a header, and a wide and a narrow picture of each step. */
export function sheetOf(one: Sent, done: Finished): object {
	const same = (a: Shot, b: Shot) => JSON.stringify(planOf(a.board)) === JSON.stringify(planOf(b.board));
	const part = (name: string, shot: Shot, more = "") => {
		const { board } = shot;
		return { name: `${name}${more}`, apart: name.startsWith("ONLY OFFERED"), head: [`${board.title}   [fit: ${board.fit}]`, `SAY: ${board.say}`, ...(board.problem ? [`PROBLEM: ${board.problem.message}`] : [])],
			steps: board.steps.map((step, i) => ({ head: [`${i + 1}. ${step.box} (${step.manifest.origin})${step.compare ? `   ${step.compare.name} / ${step.compare.other}` : ""}`, ...(step.look ? [`LOOK: ${step.look}`] : []), `CAPTION: ${step.caption}`], ...shot.steps[i]?.pictures })) };
	};
	const { job } = done, took = !!done.final.board.author?.shown;
	return {
		title: `${one.id}   ${one.lang}, ${one.source}`, asked: String(done.sent.text), about: String(done.sent.about ?? ""),
		boards: [
			...(done.prior ? [part("THE BOARD BEFORE", done.prior)] : []),
			part("FIRST: as planned", done.first),
			part("SETTLED: after the reader looked at it", done.settled, same(done.first, done.settled) ? ", nothing changed" : ""),
			part("FINAL", done.final, took ? ": the new box took the place by itself" : done.refused ? ": a new box was wanted and refused by the limit of the exam" : job && !done.ifTaken ? `: a new box was wanted (${job.state})` : same(done.settled, done.final) ? ", as settled" : ""),
			...(done.ifTaken ? [part("ONLY OFFERED, not on the board: what one click would show", done.ifTaken, `. ${whyOffered(job!)}`)] : []),
		],
	};
}
