import type { Bilingual, Lang } from "../shared/types.ts";

/** Every string of the interface, in both languages. Owned by FRONT. */
const words = {
	open: { en: "Companion", pl: "Towarzysz" },
	board: { en: "Board", pl: "Tablica" },
	starting: { en: "Connecting to the plugin...", pl: "Łączenie z wtyczką..." },
	started: { en: "The plugin is running. The interface is not built yet.", pl: "Wtyczka działa. Interfejs nie jest jeszcze gotowy." },
} satisfies Record<string, Bilingual>;
export type WordKey = keyof typeof words;

/** Settings decide once they are read ("settings.get"); until then the browser does. */
let lang: Lang = typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("pl") ? "pl" : "en";
export const setLang = (next: Lang): void => { lang = next; };
export const getLang = (): Lang => lang;
/** Text that came from the backend or a box in both languages. */
export const pick = (text: Bilingual): string => text[lang];
export const t = (key: WordKey, values: Record<string, string | number> = {}): string =>
	words[key][lang].replace(/\{(\w+)\}/g, (all, name: string) => (name in values ? String(values[name]) : all));
