import type { Lang } from "../../shared/types.ts";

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

/** Letters that are also a word: "a" and "i" in a sentence are not variables. */
const LETTER_WORDS = new Set([..."aiouwz"]);
const SIGNS = "+-*/^=<>≤≥≠√|()";
/** The same formula written in the usual other ways. */
const plainSigns = (text: string) => flat(text.replace(/([⁰¹²³⁴-⁹])/g, (digit) => `^${digit.normalize("NFKC")}`).replace(/[−–—]/g, "-").replace(/\*\*/g, "^").replace(/[×·⋅∙]/g, "*").replace(/÷/g, "/").replace(/<=/g, "≤").replace(/>=/g, "≥").replace(/!=/g, "≠"));
interface Piece { text: string; sign: boolean; from: number; to: number }
/** Words, numbers and the signs that carry meaning. A dash between two words is punctuation; in "x - 2",
 * "Na-" and "= -3" it is the whole difference between two ideas. */
function pieces(text: string): Piece[] {
	const all = [...plainSigns(text).replace(/['’]s\b/g, "").matchAll(/\p{N}+(?:[.,]\p{N}+)?|[\p{L}\p{N}]+|[-+*/^=<>≤≥≠√|()]/gu)]
		.map((m): Piece => ({ text: m[0].replace(",", "."), sign: SIGNS.includes(m[0]) || m[0] === "-", from: m.index, to: m.index + m[0].length }));
	const term = (p: Piece | undefined) => !!p && (/^[\d.]+\p{L}?$/u.test(p.text) || (/^\p{L}$/u.test(p.text) && !LETTER_WORDS.has(p.text)) || "()√".includes(p.text));
	const short = (p: Piece | undefined) => !!p && !p.sign && p.text.length <= 3;
	const counts = all.map((p, i) => {
		if (!p.sign || "()|".includes(p.text)) return false;
		const [left, right] = [all[i - 1], all[i + 1]];
		if ("^=<>≤≥≠√".includes(p.text)) return true;
		if (term(left) || term(right)) return true;
		// A charge or a grade: "Na+", "Ca2+", "B-".
		if (short(left) && left!.to === p.from && right?.from !== p.to) return true;
		return p.text !== "-" && !!left && !!right && (p.text === "+" || !(left.text.length > 1 && right.text.length > 1));
	});
	const formula = counts.includes(true);
	return all.filter((p, i) => !p.sign || counts[i] || (formula && "()|".includes(p.text)));
}

/** The subject words of a text, stemmed, in order, without signs. For likeness, not for identity. */
export function subject(text: string): string[] {
	return tokens(text).filter((word) => !ASKING.has(word)).map(stem);
}
/** The key under which a wording is remembered; "" when nothing of a subject is left. Two texts share a key
 * only if they ask for the same thing: in a formula every sign, number and one-letter name counts. */
export function keyOf(text: string): string {
	const all = pieces(text), formula = all.some((p) => p.sign);
	return all.filter((p, i) => p.sign || !ASKING.has(p.text) || (formula && (p.text.length === 1 || all[i - 1]?.sign || all[i + 1]?.sign)))
		.map((p) => (p.sign ? p.text : stem(p.text))).join(" ");
}
/** True when the request only makes sense next to something else. */
export const pointsElsewhere = (text: string): boolean => {
	const all = tokens(text);
	return all.some((word) => POINTING.has(word)) && all.filter((word) => !ASKING.has(word) && !POINTING.has(word)).length < 2;
};
/** How a sentence begins that goes on from a picture: "bez tarcia", "a gdyby...", "what if...". */
const GOES_ON = /^(?:(?:no|ok|okej|dobra|well|so) )*(?:bez|z|ze|a|i|ale|tylko|oraz|albo|lub|niech|zamiast|gdyby|jakby|jesli|jezeli|jak by|co jesli|co jezeli|co gdyby|co by|co jak|co gdy|teraz|jeszcze|dodaj|usun|zmien|ustaw|zmniejsz|zwieksz|przesun|wiecej|mniej|wiekszy|wieksza|wieksze|mniejszy|mniejsza|mniejsze|what if|what about|without|with|and|but|or|only|now|then|instead|let|make|add|remove|set|change|more|less|bigger|smaller|with no|no) /;
export const goesOn = (text: string): boolean => GOES_ON.test(`${tokens(text).join(" ")} `);

/** Which language a text is in, by its small words and letters; undefined when it does not show. Polish
 * wins a draw: English words stand in Polish sentences far more often than the other way round. */
const EN_SMALL = new Set("the of is are and each how why what when with from that this it its your you which than then does by to for has have not at as after before there into every but if no they their one more less can show me draw please explain see".split(" "));
const PL_SMALL = new Set("i w z na sie jest nie jak co czemu dlaczego ze to do od za po przy dla czy a ale im tym tego ten ta te jego jej ich sa kazdy kazda kazde tylko gdy kiedy przez bez wiecej mniej coraz juz tak oraz lub albo chce pokaz mi u o ktory ktora ktore ile jeden jedna potem zanim narysuj wyjasnij wytlumacz prosze co".split(" "));
export function languageOf(text: string): Lang | undefined {
	const { en, pl } = smallWords(text);
	return pl > 0 && pl >= en ? "pl" : en > 0 ? "en" : undefined;
}
export function smallWords(text: string): { words: number; en: number; pl: number } {
	const all = tokens(text);
	return { words: all.length, en: all.filter((word) => EN_SMALL.has(word) && !PL_SMALL.has(word)).length, pl: all.filter((word) => PL_SMALL.has(word) && word !== "to" && word !== "a" && word !== "i" && word !== "do").length + (/[ąćęłńśźż]/i.test(text) ? 2 : 0) };
}
/** Long enough to show its language, and in the other one. */
export function wrongLanguage(value: string, lang: Lang): boolean {
	const { words, en, pl } = smallWords(value);
	return words >= 5 && (lang === "pl" ? en >= 2 && pl === 0 : pl >= 2 && en === 0);
}
/** 0..1: how much of `wanted` occurs in `given`. */
export function overlap(wanted: readonly string[], given: ReadonlySet<string>): number {
	if (!wanted.length) return 0;
	let hits = 0;
	for (const word of new Set(wanted)) if (given.has(word)) hits++;
	return hits / new Set(wanted).size;
}
const SPOKEN: Record<string, string> = { "+": "plus", "-": "minus", "*": "times", "/": "over", "^": "power", "=": "is", "<": "under", ">": "over", "≤": "at-most", "≥": "at-least", "≠": "not", "√": "root" };
/** For ids: letters, digits and "-", never empty. Signs of a formula are spelled out. */
export function slug(text: string): string {
	const all = pieces(text), said = all.some((p) => p.sign) ? all.map((p) => (p.sign ? SPOKEN[p.text] ?? "" : p.text)).join(" ") : flat(text);
	const plain = said.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
	if (plain) return plain;
	let hash = 5381;
	for (const char of text) hash = ((hash * 33) ^ char.codePointAt(0)!) >>> 0;
	return `x${hash.toString(36)}`;
}

/** "Take it apart and show me", "what is inside": only a drawing of the thing answers that. "how": how it works, which words in frames may answer. */
export function asksInside(text: string): "inside" | "how" | undefined {
	const plain = text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
	if (/\brozbierz\w*|\brozloz\w* (?:\w+ ){0,3}na czesci|\bprzekroj\w*|\bprzekroi\w*|\bprzetnij\w*|\bbebech\w*|\bw srodku\b(?! (?:nocy|dnia|tygodnia|zimy|lata|miasta|zdania|lekcji))|\bod srodka\b|\btake (?:it|this|that|one|the \w+) apart\b|\bcut ?away\b|\bcut (?:it )?open\b|\bcross[- ]section\b|\bwhat(?:'s| is) inside\b|\binside (?:it|of|a|an|the)\b/.test(plain)) return "inside";
	return /\bjak (?:to |ten |ta |ona |on )?(?:\w+ ){0,3}dziala\w*|\bjak jest zbudowan\w+|\bjaki mechanizm|\bhow (?:does|do|is|are) (?:\w+ ){1,5}(?:works?|built|made)\b/.test(plain) ? "how" : undefined;
}
