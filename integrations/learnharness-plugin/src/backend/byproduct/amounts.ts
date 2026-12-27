/** Amounts in a text, written as digits or as words, in Polish and English: "9", "dziewięciu", "twenty-one",
 * "trzy i pół". "One" alone is no amount: it stands in any sentence. */
const PL: Record<number, string> = {
	0: "zero", 2: "dwa dwie dwóch dwu dwaj dwom dwóm dwoma dwiema dwoje", 3: "trzy trzech trzem trzema trzej troje", 4: "cztery czterech czterem czterema czterej czworo",
	5: "pięć pięciu pięcioma pięcioro", 6: "sześć sześciu sześcioma sześcioro", 7: "siedem siedmiu siedmioma siedmioro", 8: "osiem ośmiu ośmioma ośmioro", 9: "dziewięć dziewięciu dziewięcioma", 10: "dziesięć dziesięciu dziesięcioma",
	11: "jedenaście jedenastu", 12: "dwanaście dwunastu", 13: "trzynaście trzynastu", 14: "czternaście czternastu", 15: "piętnaście piętnastu", 16: "szesnaście szesnastu", 17: "siedemnaście siedemnastu", 18: "osiemnaście osiemnastu", 19: "dziewiętnaście dziewiętnastu",
	20: "dwadzieścia dwudziestu", 30: "trzydzieści trzydziestu", 40: "czterdzieści czterdziestu", 50: "pięćdziesiąt pięćdziesięciu", 60: "sześćdziesiąt sześćdziesięciu", 70: "siedemdziesiąt siedemdziesięciu", 80: "osiemdziesiąt osiemdziesięciu", 90: "dziewięćdziesiąt dziewięćdziesięciu", 100: "sto stu",
};
const EN: Record<number, string> = {
	0: "zero", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine", 10: "ten", 11: "eleven", 12: "twelve", 13: "thirteen", 14: "fourteen", 15: "fifteen", 16: "sixteen", 17: "seventeen", 18: "eighteen", 19: "nineteen",
	20: "twenty", 30: "thirty", 40: "forty", 50: "fifty", 60: "sixty", 70: "seventy", 80: "eighty", 90: "ninety", 100: "hundred",
};
const table = (words: Record<number, string>) => new Map(Object.entries(words).flatMap(([n, forms]) => forms.split(" ").map((form) => [form, Number(n)] as const)));
/** "Ten" is a number in one of the two languages and "this" in the other. */
const POLISH = table(PL), ENGLISH = table(EN);
export const isPolish = (text: string): boolean => /[ąćęłńóśźż]/i.test(text);
const ONE = /^(?:jed(?:en|na|no|nego|nej|ną|nym)|one|1)$/;
const SCALE: [RegExp, number][] = [[/^(?:tysi\p{L}+|thousand)$/u, 1000], [/^(?:milion\p{L}*|million)$/u, 1e6]];

export const pieces = (text: string): string[] => text.normalize("NFC").toLowerCase().replace(/(?<=\b\d{1,3})[ \u00a0\u202f](?=\d{3}\b)/g, "").match(/\d+(?:[.,]\d+)?|\p{L}+/gu) ?? [];
export interface Amount { value: number; /** Places among the pieces. */ from: number; to: number }
export function amounts(all: string[], polish: boolean): Amount[] {
	const of = polish ? POLISH : ENGLISH, out: Amount[] = [];
	const half = (i: number) => (/^(?:i|and)$/.test(all[i] ?? "") ? (/^(?:pół|half)$/.test(all[i + 1] ?? "") ? 2 : all[i + 1] === "a" && all[i + 2] === "half" ? 3 : 0) : 0);
	for (let i = 0; i < all.length; i++) {
		const from = i, word = all[i]!;
		let value = /^\d/.test(word) && word !== "1" ? Number(word.replace(",", ".")) : of.get(word);
		if (/^półtor(?:a|ej)$/.test(word)) value = 1.5;
		if (value === undefined && ONE.test(word) && half(i + 1)) value = 1;
		if (value === undefined && word === "1") value = 1;
		if (value === undefined) continue;
		if (!/^\d/.test(word)) for (let next: number | undefined; value >= 20 && value % 10 === 0 && (next = of.get(all[i + 1] ?? "") ?? (ONE.test(all[i + 1] ?? "") ? 1 : undefined)) && next < (value % 100 ? 10 : value); i++) value += next;
		const more = half(i + 1);
		if (more) { value += 0.5; i += more; }
		const scale = SCALE.find(([word]) => word.test(all[i + 1] ?? ""));
		if (scale) { value *= scale[1]; i++; }
		out.push({ value, from, to: i });
	}
	return out;
}
/** "The thumb, the index, the middle and half of the ring finger" are three and a half, although no number says so. */
export function countedHalves(text: string): number[] {
	const list = /([^.;:!?]+?),? (?:i|oraz|and) (?:poł[oó]w\p{L}*|pół|half) /iu.exec(` ${text} `);
	// "The arc is pale, but you see red, yellow and half of the green": the list begins after the last clause.
	const n = list ? list[1]!.split(/, (?:a|ale|bo|więc|że|gdy|but|so|because|when) /u).at(-1)!.split(",").length : 0;
	return n >= 2 ? [n + 0.5] : [];
}
