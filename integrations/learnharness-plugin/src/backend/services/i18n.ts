import type { Bilingual, Lang, Problem, ProblemCode } from "../../shared/types.ts";
import { ProblemError } from "../../shared/problem.ts";

/** Fill {name} places. Backend texts live next to the code that uses them, always in both languages. */
export function fill(text: string, values: Record<string, string | number> = {}): string {
	return text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}
export interface Speaker {
	lang(): Lang;
	/** `say({en: "Read {n} notes", pl: "Przeczytano notatek: {n}"}, {n})` */
	say(text: Bilingual, values?: Record<string, string | number>): string;
	/** Build an expected failure in the reader's language: `throw problem("no-key", {...}, {...})`. */
	problem(code: ProblemCode, message: Bilingual, more?: { fix?: Bilingual; goTo?: Problem["goTo"]; /** Raw technical text, secrets removed by the caller. */ detail?: string; values?: Record<string, string | number> }): ProblemError;
}
export function createSpeaker(lang: () => Lang): Speaker {
	const say: Speaker["say"] = (text, values) => fill(text[lang()], values);
	return {
		lang, say,
		problem: (code, message, more = {}) => new ProblemError({
			code, message: say(message, more.values),
			...(more.fix ? { fix: say(more.fix, more.values) } : {}),
			...(more.detail ? { detail: more.detail } : {}),
			...(more.goTo ? { goTo: more.goTo } : {}),
		}),
	};
}
export const langOf = (tag: string | undefined): Lang => (tag?.toLowerCase().startsWith("pl") ? "pl" : "en");
