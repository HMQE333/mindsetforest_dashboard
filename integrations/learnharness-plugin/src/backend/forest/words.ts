/** Words of a question or a note, in Polish and English, without a dictionary: stop words, a
 * prefix as the stem, and text folded to plain letters for comparing. Used by the Archive
 * search, context_lookup, and the duplicate check of the byproduct. */

/** Lower case, without accents: "Pamięć" -> "pamiec". */
export const fold = (text: string): string => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l");
/** Folded, everything but letters and digits is one space, padded: `flat(t).includes(" " + stem)` finds word beginnings. */
export const flat = (text: string): string => ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const split = (text: string) => new Set(fold(text).split(/\s+/).filter(Boolean));

const STOP = split(`
a an the and or but if then than so as at by for from in into of off on onto out over to up with without about above after again against all also am any are be because been before being
below between both can cannot could did do does doing done down during each few further get give had has have having he her here hers him his how i im is it its ive just let like lot make
many may me might more most much must my need no nor not now one only other our ours own please same see she should show some still such tell that their them there these they thing things this
those through too under until us use used using very want was we were what when where which while who whom why will would you your yours dont doesnt whats really something anything
explain teach learn help say said says know find using based basis according
i a aby albo ale ani az bardzo bez bo by byc byl byla bylo byly bym byl bylem ci cie co cokolwiek cos czego czemu czy czyli dla dlaczego dlatego do dzieki gdy gdyby gdyz gdzie go ich ile im
inne innych inny ja jeden jedna jedno jednego jednej jednym jedna jedne niczego niczym nikt nikogo nikomu nigdy nigdzie jak jaka jakas jaki jakie jakies jakis jako je jego jej jest jestem jesli jesteś jeszcze juz kazda kazde kazdy kiedy kim kto ktora ktore ktorego ktorej ktory ktorych ktorym
ku lecz lub ma maja mam masz mi mial miala miec miedzy mna mnie moge moga moi moich moim moj moja moje mojego mojej moze mozna my na nad nam nami nas nasz nasza nasze nawet nia nic nich nie niech
nim niz no o od oni ono oraz pan po pod podczas poniewaz powinien prosze przed przez przy raz sa sam sama sie skad soba sobie swoj swoja swoje ta tak taka taki takie takze tam te tego tej ten tez to toba tobie tu
twoj twoja twoje ty tych tylko tym u w we wedlug wiec wszystkich wszystko wtedy wy z za zawsze ze zeby znow czym
powiedz pokaz wyjasnij wytlumacz naucz naucze pomoz znajdz podaj opisz chce chcialbym chcialabym potrzebuje wiem oparciu podstawie bazie bazujac dziala dzialaja jakiej jakich
`);
/** Where the learner asks us to look, not what for. */
const PLACE = /^(?:archiw(?:um|a|ow|alny|alne)?|archives?|notat(?:ka|ki|ek|kach|ce)|notes?|dashboard\w*|mindsetforest\w*|zapisal\w*|zapisane|zapisan|saved|wrote|written|ostatni\w*|recent(?:ly)?|latest|newest|najnowsz\w*)$/;
/** Words that count only when nothing better is left. */
const WEAK = /^(?:wiedz\w*|knowledge|temat\w*|topics?|inform\w*|rzecz\w*|sposob\w*|way|ways|time|good|best|dobr\w*|najleps\w*|now\w{1,2}|new|work|works)$/;

export interface Word {
	/** As written, lower case, with accents: the server compares accents. */
	text: string;
	/** The beginning shared by the word's forms, with accents. */
	stem: string;
	/** The stem folded, to compare with `flat`. */
	plain: string;
}
/** Polish endings are up to three or four letters, so the longer the word the more goes. */
function stemLength(n: number): number {
	return n <= 4 ? n : n <= 6 ? n - 1 : n <= 8 ? n - 2 : n <= 11 ? n - 3 : n - 4;
}
function toWord(text: string): Word {
	const ing = text.length >= 7 && /ing$/.test(text);
	const stem = /^\d/.test(text) ? text : ing ? text.slice(0, -3) : text.slice(0, stemLength(text.length));
	return { text, stem, plain: fold(stem) };
}
/** Letters and digits; an abbreviation ("AI", "TCP") is kept even when it is short. */
export function wordsOf(text: string): Word[] {
	const seen = new Set<string>(), strong: Word[] = [], weak: Word[] = [];
	for (const [raw] of text.normalize("NFC").matchAll(/[\p{L}\p{N}]+/gu)) {
		const plain = fold(raw), short = raw.length < 3;
		if (short && !/^(?:\p{Lu}{2}|\d{2})$/u.test(raw)) continue;
		if (STOP.has(plain) && !short) continue;
		if (PLACE.test(plain)) continue;
		const word = toWord(raw.toLowerCase());
		if (seen.has(word.plain)) continue;
		seen.add(word.plain);
		(WEAK.test(plain) ? weak : strong).push(word);
	}
	return strong.length ? strong : weak;
}
/** Is a form of this word in a text prepared with `flat`? Two-letter words must match whole. */
export const holds = (flatText: string, word: Pick<Word, "plain">): boolean =>
	flatText.includes(word.plain.length <= 2 ? ` ${word.plain} ` : ` ${word.plain}`);

/** The last consonant changes in Polish before some endings: "noga" - "nodze", "ręka" - "ręce". */
const SOFT: Record<string, string> = { k: "(?:k|c|cz)", g: "(?:g|dz|z)", r: "(?:r|rz)", t: "(?:t|c)", d: "dz?", h: "(?:h|z)", c: "(?:c|s)" };
/** As `holds`, and also where only a short word's ending differs: "guma" and "gumie". For words that a text is
 * known to be about, not for searching. */
export function saysWord(flatText: string, word: Pick<Word, "plain" | "text">): boolean {
	if (holds(flatText, word)) return true;
	const base = fold(word.text).replace(/[aeiouy]+$/, "");
	if (!/^[a-z]{3,}$/.test(base)) return false;
	const end = base.at(-1)!;
	return new RegExp(` ${base.slice(0, -1)}${SOFT[end] ?? end}[a-z]{0,4} `).test(flatText);
}
/** What happens or is the case, not a thing that could set a scene: "obciążenie", "tension". */
const ABSTRACT = /(?:[ae]ni[eauo]\w{0,2}|osc\w{0,3}|[ts]ions?|ness|ments?|ity)$/;
/** Does a text really speak of the thing the learner holds? It names it, or a thing out of its description that
 * the lesson does not have. A common verb or "load" stands in any text. */
export function speaksOf(text: string, thing: { name: string; what: string }, lesson: string): boolean {
	const said = flat(text), taught = flat(lesson);
	return wordsOf(thing.name).some((w) => saysWord(said, w)) || wordsOf(thing.what).some((w) => !ABSTRACT.test(fold(w.text)) && !saysWord(taught, w) && saysWord(said, w));
}
/** Words a text takes from the lesson and not from what the learner wrote about the thing: what the lesson adds. */
export const adds = (text: string, thing: { name: string; what: string }, lesson: string): number => {
	const own = flat(`${thing.name} ${thing.what}`), taught = flat(lesson);
	return wordsOf(text).filter((w) => holds(taught, w) && !saysWord(own, w)).length;
};

/** How many different words of `text` occur, in any form, in a text prepared with `flat`. */
export const sharedWords = (text: string, flatText: string): number => wordsOf(text).filter((w) => holds(flatText, w)).length;

/** The part of a text that says most about these words, cut at a paragraph or sentence. */
export function passage(text: string, words: Pick<Word, "plain">[], size = 500): string {
	const clean = text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
	if (clean.length <= size) return clean;
	const parts = clean.split(/(?<=\n)\n|(?<=[.!?])\s+(?=\S)/);
	let best = "", bestScore = -1;
	for (let i = 0; i < parts.length; i++) {
		let piece = parts[i]!;
		for (let j = i + 1; j < parts.length && piece.length + parts[j]!.length + 1 <= size; j++) piece += ` ${parts[j]}`;
		const at = flat(piece), score = words.filter((w) => holds(at, w)).length;
		if (score > bestScore) { bestScore = score; best = piece; }
	}
	best = best.trim();
	return best.length > size ? `${best.slice(0, size - 1).replace(/\s+\S*$/, "")}…` : best;
}
/** 0..1: how much of the smaller text's vocabulary the other one shares. */
export function likeness(a: string, b: string): number {
	const x = new Set(wordsOf(a).map((w) => w.plain)), y = new Set(wordsOf(b).map((w) => w.plain));
	const small = Math.min(x.size, y.size);
	if (!small) return 0;
	let shared = 0;
	for (const w of x) if (y.has(w)) shared++;
	return shared / small;
}
