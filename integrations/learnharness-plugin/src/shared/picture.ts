import type { Board, Compare, Control, Lang, Manifest, Params, PlanStep, ShortWords, View } from "./types.ts";

/** Rules about a picture that the page, the backend and the tests must agree on. Pure functions.
 * The engine has the same numbers in engine/box.py (FRAMES); tests compare them. */

/** Units of the drawing: `h` is 8 in both, so a unit is the same height and compact is narrower. */
export const FRAMES: Record<View, { w: number; h: number }> = { wide: { w: 128 / 9, h: 8 }, compact: { w: 9.6, h: 8 } };
/** Two halves are two compact frames, each with a strip for its name above it. */
export const NAME_STRIP = 0.8;
/** CSS pixels from which the wide picture has words of at least 11 px; two halves side by side need more. */
export const WIDE_FROM = 520, WIDE_FROM_HALVES = 680;

export const viewFor = (cssWidth: number, halves = false): View => (cssWidth >= (halves ? WIDE_FROM_HALVES : WIDE_FROM) ? "wide" : "compact");

/** Ghost: the other curve faint in the same picture. Halves: both pictures whole, side by side when
 * wide, one under the other when compact. */
export function compareMode(manifest: Pick<Manifest, "ghost">, compare: Pick<Compare, "params"> | undefined): "ghost" | "halves" | undefined {
	if (!compare) return undefined;
	const names = Object.keys(compare.params);
	return names.length > 0 && names.every((name) => manifest.ghost?.includes(name)) ? "ghost" : "halves";
}
/** The short words that still stand for what the step says: once a text was changed, its short one is out of date. */
export const shortNow = ({ params, short }: { params: Params; short?: ShortWords | undefined }): Params =>
	Object.fromEntries(Object.entries(short ?? {}).filter(([name, pair]) => pair && JSON.stringify(pair.of) === JSON.stringify(params[name])).map(([name, { as }]) => [name, as]));
/** What is drawn in a view: the step's parameters, with shorter words where the narrow picture would cut them. */
export const paramsFor = (step: { params: Params; short?: ShortWords | undefined }, view: View): Params => (view === "compact" && step.short ? { ...step.params, ...shortNow(step) } : step.params);

/** Width over height, for the place kept free before the picture is there. */
export function aspectOf(view: View, halves = false): number {
	const { w, h } = FRAMES[halves ? "compact" : view];
	if (!halves) return w / h;
	return view === "wide" ? 2 * w / (h + NAME_STRIP) : w / (2 * (h + NAME_STRIP));
}

/** Boxes that put words into frames and draw nothing of the thing itself. */
const WORD_BOXES = new Set(["analogy_bridge", "cycle", "tree", "timeline", "process_steps", "exchange", "sets_overlap", "quadrants", "layers", "memory_palace"]);
/** All that is to be seen are words in frames. Where the picture only comes close, that is a stopgap: a box made for the question
 * is begun at once and takes its place. Something that shrinks from stage to stage is drawn. */
export const wordsOnly = (steps: readonly Pick<PlanStep, "box" | "params">[]): boolean =>
	steps.length > 0 && steps.every(({ box, params }) => WORD_BOXES.has(box) && !(Array.isArray(params.left) && typeof params.left[0] === "number"));

/** What stands there is a description, and the picture itself is being drawn: said right at the picture, wherever it is looked at. */
export const isStopgap = (board: Pick<Board, "steps" | "author"> | null | undefined): boolean =>
	!!board && wordsOnly(board.steps) && ["waiting", "writing", "checking", "repairing"].includes(board.author?.state ?? "");

const plain = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
/** The name of a control: the plan's own words, else the box's label with {text_param} filled in. */
export function labelOf(manifest: Manifest, name: string, params: Params, lang: Lang, controls?: readonly Control[]): { label: string; unit: string } {
	const own = controls?.find((control) => control.param === name);
	if (own?.label.trim()) return { label: own.label.trim(), unit: own.unit?.trim() ?? "" };
	const label = (manifest.params[name]?.label[lang] ?? name).replace(/\{([a-z][a-z0-9_]*)\}/g, (_all, key: string) =>
		plain(params[key]) || plain(manifest.params[key]?.default) || (manifest.params[key]?.label[lang] ?? key).toLowerCase());
	return { label: label.charAt(0).toUpperCase() + label.slice(1), unit: "" };
}
/** The one to three controls that stay in front, in order: the plan's, else the box's, else the first numbers. */
export function frontControls(manifest: Manifest, controls: readonly Control[] | undefined, max = 3): string[] {
	const movable = (name: string) => { const type = manifest.params[name]?.type; return type === "number" || type === "int" || type === "bool" || type === "choice"; };
	for (const list of [controls?.map((control) => control.param), manifest.main]) {
		const names = [...new Set(list ?? [])].filter(movable).slice(0, max);
		if (names.length) return names;
	}
	return Object.keys(manifest.params).filter((name) => { const type = manifest.params[name]!.type; return type === "number" || type === "int"; }).slice(0, max);
}
