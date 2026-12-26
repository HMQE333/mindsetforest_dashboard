/** Turning what people say into comparable keys, without a model. Polish and English. */

const flat = (text: string) => text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
const list = (text: string) => new Set(flat(text).split(/\s+/).filter(Boolean));

/** Words of asking, not of the subject. Words that are also a subject somewhere ("work", "mean",
 * a "put" option) are left out: a needless model call is better than the wrong picture. */
const ASKING = list(`
a an the of in on at to for from with by and or is are be was do does did can could would will please me my i we you your us it its let lets
show draw display visualize visualise visualization visualisation animate animation picture image plot sketch illustrate explain tell see want need like
how what why when where which who works happens happen looks look means about give make create board some
i w we z ze na do od dla o oraz lub czy jest sa byc to ten ta te tego tej tym mi mnie ja ty my nam sie po za przez przy jako
pokaz pokazac pokazesz narysuj rysuj zobrazuj wizualizuj wizualizacja wizualizacje animacja animacje obraz obrazek wykres wyjasnij wytlumacz opowiedz
chce chcialbym chcialabym zobaczyc widziec prosze poprosze daj zrob stworz jak co dlaczego czemu kiedy gdzie ktory ktora dziala dzialaja dzialanie wyglada wygladaja
czym jakis jakas mozesz moze tablicy tablice tablica tablicę`);
/** Words that point at something outside the sentence: such a request means nothing next time. */
const POINTING = list(`this that these those it its same other another again instead differently previous last above here now more less slower faster
to ten ta te tego tej tym tamto tamten inaczej inny inna inne drugi druga jeszcze znowu ponownie zamiast poprzedni poprzednia powyzej tutaj teraz wolniej szybciej wiecej mniej takie taki taka`);

const PL_ENDINGS = ["owaniem", "owania", "owanie", "aniem", "eniem", "ania", "anie", "enia", "enie", "ami", "ach", "ego", "emu", "ymi", "imi", "ych", "ich", "owi", "iem", "iej", "ej", "em", "om", "ow", "ym", "im", "ia", "ie", "io", "iu", "a", "e", "i", "o", "u", "y"];
const EN_ENDINGS = ["ations", "ation", "ings", "ing", "ies", "ied", "es", "ed", "s", "y"];
/** Cuts an inflected ending. Rough on purpose, and the same for both sides of a comparison. */
export function stem(word: string): string {
	for (const ending of EN_ENDINGS) if (word.length - ending.length >= 4 && word.endsWith(ending)) { word = word.slice(0, -ending.length); break; }
	for (const ending of PL_ENDINGS) if (word.length - ending.length >= 4 && word.endsWith(ending)) return word.slice(0, -ending.length);
	return word;
}
const tokens = (text: string) => flat(text).replace(/['’]s\b/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];

/** The subject words of a text, stemmed, in order. */
export function subject(text: string): string[] {
	return tokens(text).filter((word) => !ASKING.has(word)).map(stem);
}
/** The key under which a wording is remembered; "" when nothing of a subject is left. */
export const keyOf = (text: string): string => subject(text).join(" ");
/** True when the request only makes sense next to something else. */
export const pointsElsewhere = (text: string): boolean => {
	const all = tokens(text);
	return all.some((word) => POINTING.has(word)) && all.filter((word) => !ASKING.has(word) && !POINTING.has(word)).length < 2;
};
/** 0..1: how much of `wanted` occurs in `given`. */
export function overlap(wanted: readonly string[], given: ReadonlySet<string>): number {
	if (!wanted.length) return 0;
	let hits = 0;
	for (const word of new Set(wanted)) if (given.has(word)) hits++;
	return hits / new Set(wanted).size;
}
/** For ids: letters, digits and "-", never empty. */
export function slug(text: string): string {
	const plain = flat(text).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
	if (plain) return plain;
	let hash = 5381;
	for (const char of text) hash = ((hash * 33) ^ char.codePointAt(0)!) >>> 0;
	return `x${hash.toString(36)}`;
}
