import type { Manifest, Param, ParamValue, Params } from "../../shared/types.ts";

/** Checking parameters on this side, before anything is drawn. The engine normalizes again and has
 * the last word; this exists to tell the planner what it did wrong and to keep saved data clean. */

const number = (value: unknown): number | undefined => {
	const n = typeof value === "string" ? Number(value.trim().replace(",", ".").replace("−", "-").replace(/%$/, "")) : value;
	return typeof n === "number" && Number.isFinite(n) && value !== "" ? n : undefined;
};
const words = (value: unknown): string | undefined => (typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : undefined);
/** The longest beginning that a box takes, whole words where that leaves most of it: `_held` in engine/box.py. */
function held(text: string, most: number): string {
	if (text.length <= most) return text;
	const end = text[most] === " " ? most : text.slice(0, most).lastIndexOf(" ");
	return text.slice(0, end > 0.6 * most ? end : most).trim();
}
export const defaultOf = (spec: Param): ParamValue => (Array.isArray(spec.default) ? [...spec.default] as ParamValue : spec.default);

/** The value the box will use, or a sentence that says why it cannot be used. */
export function readParam(spec: Param, value: unknown): { value: ParamValue } | { wrong: string } {
	switch (spec.type) {
		case "number": case "int": {
			const n = number(value);
			if (n === undefined) return { wrong: `must be a number from ${spec.min} to ${spec.max}` };
			const held = Math.min(spec.max, Math.max(spec.min, n));
			return { value: spec.type === "int" ? Math.round(held) : held };
		}
		case "bool": return typeof value === "boolean" ? { value } : { wrong: "must be true or false" };
		case "choice": {
			const hit = spec.options.find((option) => option.toLowerCase() === String(value).trim().toLowerCase());
			return hit === undefined ? { wrong: `must be one of: ${spec.options.join(", ")}` } : { value: hit };
		}
		case "text": {
			const text = words(value);
			return text === undefined ? { wrong: `must be text of at most ${spec.max} characters` } : { value: held(text.trim(), spec.max) };
		}
		case "list": {
			if (!Array.isArray(value)) return { wrong: `must be a list of ${spec.minItems} to ${spec.maxItems} ${spec.item === "number" ? "numbers" : "short texts"}` };
			const items = value.map((item): number | string | undefined => (spec.item === "number" ? number(item) : held(words(item)?.trim() ?? "", spec.max ?? 80))).filter((item) => item !== undefined && item !== "");
			if (items.length < spec.minItems) return { wrong: `needs at least ${spec.minItems} ${spec.item === "number" ? "numbers" : "short texts"}, got ${items.length}` };
			return { value: items.slice(0, spec.maxItems) as ParamValue };
		}
	}
}

/** Every parameter with a usable value: `given` where it can be read, then `base`, then the default. */
export function complete(manifest: Manifest, given: unknown, base: Params = {}): Params {
	const from = (given && typeof given === "object" && !Array.isArray(given) ? given : {}) as Record<string, unknown>;
	return Object.fromEntries(Object.entries(manifest.params).map(([name, spec]) => {
		for (const source of [from, base]) {
			if (!Object.hasOwn(source, name)) continue;
			const read = readParam(spec, source[name]);
			if ("value" in read) return [name, read.value];
		}
		return [name, defaultOf(spec)];
	}));
}
/** Holds words the box came with ("sensor", "time"). Formulas and one-letter names are not words. */
export const carriesWords = (spec: Param): boolean =>
	(spec.type === "text" && /\p{L}{3}/u.test(spec.default) && !/[*^()/]/.test(spec.default)) || (spec.type === "list" && spec.item === "text");

export const sameParams = (a: Params | undefined, b: Params | undefined): boolean => {
	if (!a || !b) return a === b;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));
};
