import { subject } from "./words.ts";

/** What can be seen in a sentence without a model: slips of Polish that have one right form, words that claim a
 * proportion, words that say "usually" or "this is a sketch". */

export const flat = (text: string): string => text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "").replace(/[’]/g, "'").trim();

const CONSONANT = "[bcćdfghjklłmnńprsśtwzźż]";
/** "z sprzedaży" -> "ze sprzedaży", "w wtorek" -> "we wtorek". An abbreviation ("z SMS-a") is read out by its letters. */
const HARD_Z = new RegExp(`(^|[\\s(„"])([zZ]) (?=(?:[sS]z|[sSśŚzZźŹżŻ])(?!z)${CONSONANT}|[wW][szżź]${CONSONANT})`, "gu");
const HARD_W = new RegExp(`(^|[\\s(„"])([wW]) (?=[wWfF]${CONSONANT})`, "gu");
/** After "po" and "przy" the thing counted stands in the same case as the number. */
const COUNTED: Record<string, string> = { lat: "latach", dni: "dniach", minut: "minutach", sekund: "sekundach", godzin: "godzinach", tygodni: "tygodniach", "miesięcy": "miesiącach", "kroków": "krokach", rund: "rundach", sztuk: "sztukach" };
const AFTER = new RegExp(`(?<![\\p{L}])((?:po|przy)(?: (?:około|ok\\.|mniej więcej|prawie|niemal|niespełna|ponad))? (?:dwóch|trzech|czterech|pięciu|sześciu|siedmiu|ośmiu|dziewięciu|dziesięciu|\\p{L}+nastu|\\p{L}+dziesięciu|\\p{L}+dziestu|kilku|paru)) (${Object.keys(COUNTED).join("|")})(?![\\p{L}])`, "giu");
export const mendPolish = (text: string): string => text.replace(HARD_Z, "$1$2e ").replace(HARD_W, "$1$2e ").replace(AFTER, (_, head: string, counted: string) => `${head} ${COUNTED[counted.toLowerCase()] ?? counted}`);

/** The same word in another case: "kawę" and "kawa" are too short for the stem to say so, and "pączek" drops its "e" in "pączka". */
export function alike(a: string, b: string): boolean {
	[a, b] = [a, b].map((word) => word.replace(/(?<=\p{L}{3})e(?=[bcdfghjklmnprstwz]$)/u, "")) as [string, string];
	let n = 0;
	while (n < a.length && a[n] === b[n]) n++;
	return a === b || (n >= 3 && n >= Math.max(a.length, b.length) - 1);
}

/** A chance picture shows one try: words that say so are not to be taken away. */
export const hedged = (text: string): boolean => /\b(?:zwykle|zazwyczaj|przewaznie|przecietnie|srednio|najczesciej|czesto|usually|mostly|typically|often|on average)\b/.test(flat(text));
/** The words themselves call it a sketch. */
export const isSketch = (text: string): boolean => /\b(?:schemat\w*|szkic\w*|pogladow\w*|sketch\w*|schematic\w*)\b/.test(flat(text));

const WORD_NUMBERS: Record<string, number> = { dwa: 2, dwie: 2, dwukrotnie: 2, twice: 2, double: 2, two: 2, trzy: 3, trzykrotnie: 3, three: 3, cztery: 4, czterokrotnie: 4, four: 4, piec: 5, five: 5, szesc: 6, six: 6, siedem: 7, seven: 7, osiem: 8, eight: 8, dziewiec: 9, nine: 9, dziesiec: 10, ten: 10 };
const PARTS: [RegExp, number][] = [[/\bpolow\w*|(?<!na )\bpol\b(?! na pol)|\bhalf\b/, 1 / 2], [/\bjedn\w+ trzeci\w*|\btrzeci\w+ czes\w+|\b(?:a|one)[ -]third\b/, 1 / 3], [/\bcwier\w*|\bjedn\w+ czwart\w+|\bczwart\w+ czes\w+|\bquarter\b/, 1 / 4], [/\bjedn\w+ piat\w+|\b(?:a|one)[ -]fifth\b/, 1 / 5], [/\bjedn\w+ dziesiat\w+|\b(?:a|one)[ -]tenth\b/, 1 / 10]];
/** Sentences that claim a proportion between two or more of these things, with the proportions as they are. */
export function proportions(sentences: readonly string[], names: readonly string[], values: readonly number[]): { sentence: string; pairs: string[] }[] {
	const stems = names.map(subject), out: { sentence: string; pairs: string[] }[] = [];
	for (const sentence of sentences) {
		const plain = flat(sentence), words = subject(sentence);
		const said = names.map((_, i) => i).filter((i) => values[i] && stems[i]!.some((stem) => /\p{L}{3}/u.test(stem) && words.some((word) => alike(word, stem))));
		if (said.length < 2 || said.length > 4) continue;
		const claims: { x: number; than: "" | "under" | "over" }[] = [];
		const claim = (x: number, at: number) => { const lead = plain.slice(Math.max(0, at - 18), at); claims.push({ x, than: /(?:mniej niz|niecal\w+|niespelna|less than|under)\s*$/.test(lead) ? "under" : /(?:ponad|wiecej niz|more than|over)\s*$/.test(lead) ? "over" : "" }); };
		for (const [part, x] of PARTS) { const hit = part.exec(plain); if (hit) claim(x, hit.index); }
		for (const hit of plain.matchAll(/\b([a-z]+|\d+(?:[.,]\d+)?)(?= (?:razy|times|x)\b| ([a-z]+))|\b(?:twice|double|dwukrotnie|trzykrotnie|czterokrotnie)\b/g)) {
			const x = WORD_NUMBERS[hit[0]] ?? Number(hit[0].replace(",", ".")), next = hit[2];
			// "two doughnuts" is a multiple of the doughnut, "two hours" of nothing here.
			if (Number.isFinite(x) && x > 1 && x <= 100 && (!next || next === "razy" || next === "times" || stems.some((all) => all.some((stem) => alike(subject(next)[0] ?? next, stem))))) claim(x, hit.index);
		}
		if (!claims.length) continue;
		const pairs = said.flatMap((a, i) => said.slice(i + 1).map((b) => [a, b] as const)), is = pairs.map(([a, b]) => values[a]! / values[b]!);
		const holds = ({ x, than }: { x: number; than: string }) => is.flatMap((q) => [q, 1 / q]).some((q) => (than === "under" ? q <= x * 1.01 && q >= x * 0.5 : than === "over" ? q >= x * 0.99 && q <= x * 1.6 : Math.abs(q / x - 1) <= 0.1));
		if (claims.every(holds)) continue;
		out.push({ sentence, pairs: pairs.map(([a, b], i) => `${names[a]} = ${Number(is[i]!.toPrecision(2))} x ${names[b]}`) });
	}
	return out;
}
