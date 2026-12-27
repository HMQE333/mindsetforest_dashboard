import { amounts, pieces } from "../byproduct/amounts.ts";
import { languageOf } from "./words.ts";

/** The numbers of a request, also when dictation wrote them as words: "trzy tysiące sześćset", "siedem i pół". And whether a
 * coefficient that a picture was built with, such as a price times an amount, still follows from them after one of them changed. */

const HUNDREDS: [RegExp, number][] = [[/^(?:dwieście|dwustu)$/, 200], [/^(?:trzysta|trzystu)$/, 300], [/^(?:czterysta|czterystu)$/, 400], [/^(?:pięćset|pięciuset)$/, 500], [/^(?:sześćset|sześciuset)$/, 600], [/^(?:siedemset|siedmiuset)$/, 700], [/^(?:osiemset|ośmiuset)$/, 800], [/^(?:dziewięćset|dziewięciuset)$/, 900]];
const SCALES: [RegExp, number][] = [[/^(?:tysiąc\p{L}*|tysięc\p{L}*|tys|thousand)$/u, 1000], [/^(?:milion\p{L}*|mln|million)$/u, 1e6]];
export function numbersSaid(text: string): number[] {
	const all = pieces(text), polish = languageOf(text) !== "en", out: number[] = [];
	const scaleOf = (word: string | undefined) => SCALES.find(([form]) => form.test(word ?? ""))?.[1];
	const valueOf = (word: string | undefined) => (word === undefined ? undefined : HUNDREDS.find(([form]) => form.test(word))?.[1] ?? amounts([word], polish)[0]?.value);
	for (let i = 0; i < all.length; i++) {
		if (valueOf(all[i]) === undefined && !scaleOf(all[i])) continue;
		let whole = 0, group = 0, last = Infinity, any = false;
		for (; i < all.length; i++) {
			const word = all[i]!, scale = scaleOf(word), value = valueOf(word) ?? (last >= 20 && last < 100 && /^(?:one|jeden|jedna|jedno|jednego|jednej)$/.test(word) ? 1 : undefined);
			if (scale) { whole += (any ? group : 1) * scale; group = 0; last = scale; any = false; continue; }
			// "sixty, two": the smaller one goes on only below the place of the last digit said. Digits stand for themselves.
			const room = last === Infinity || last >= 1000 ? Infinity : last >= 100 && last % 100 === 0 ? 100 : last >= 20 && last % 10 === 0 ? 10 : 0;
			if (value === undefined || value >= room || (/^\d/.test(word) && any) || (whole && value >= 1000)) break;
			if (!any && whole && value === 0) break;
			// "two hundred": the only hundreds that English says in two words.
			if (value === 100 && any && group < 10 && !polish) { group *= 100; last = 100; continue; }
			group += value; last = /^\d/.test(word) ? 0 : value; any = true;
			if (!polish && value < 10 && all[i + 1] === "hundred") { group *= 100; last = 100; i++; }
			if (/^(?:i|and)$/.test(all[i + 1] ?? "") && /^(?:pół|half)$/.test(all[i + 2] ?? "")) { group += 0.5; i += 3; break; }
			if (all[i + 1] === "and" && all[i + 2] === "a" && all[i + 3] === "half") { group += 0.5; i += 4; break; }
		}
		const scale = scaleOf(all[i]);
		out.push(scale && group % 1 ? group * scale : whole + group);
		if (!(scale && group % 1)) i--;
	}
	return [...new Set(out)];
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b), 1e-9);
/** 270 and 2.7 are the same digits: litres per 100 or per 1000 km. */
const likeDigits = (a: number, b: number) => a > 0 && b > 0 && near(Math.log10(a / b), Math.round(Math.log10(a / b)));
const isPower = (n: number) => likeDigits(n, 1);
const numbersOf = (formula: string) => [...formula.matchAll(/(?<![\p{L}\d.])\d+(?:\.\d+)?/gu)].map(([n]) => Number(n));
/** A formula whose number was a product of two numbers they gave (a price and an amount) and which, now that they named another
 * price, holds one that no longer comes out of any: what is wrong, with the products that would be right. */
export function brokenProduct(before: string, after: string, earlier: readonly number[], now: readonly number[]): string | undefined {
	const [was, is] = [numbersOf(before), numbersOf(after)];
	if (!now.length || was.length !== is.length) return undefined;
	for (const [i, old] of was.entries()) {
		const next = is[i]!;
		if (near(old, next) || earlier.some((n) => likeDigits(n, old))) continue;
		const parts = earlier.flatMap((a, k) => earlier.slice(k).map((b) => [a, b] as const)).filter(([a, b]) => !isPower(a) && !isPower(b) && a > 0 && b > 0 && likeDigits(a * b, old));
		if (!parts.length) continue;
		const scale = (a: number, b: number) => old / (a * b);
		const made = parts.flatMap(([a, b]) => now.flatMap((n) => [n * b * scale(a, b), a * n * scale(a, b)]));
		const relative = now.flatMap((n) => [old * n, old / n, old * (1 + n / 100), old * (1 - n / 100), old + n, old - n, ...parts.flatMap(([a, b]) => [(a + n) * b * scale(a, b), (a - n) * b * scale(a, b), a * (b + n) * scale(a, b), a * (b - n) * scale(a, b)])]);
		if ([...made, ...relative].some((value) => Math.abs(value - next) <= Math.abs(value) * 0.005)) continue;
		const say = (n: number) => String(Number(n.toPrecision(6))), shift = ([a, b]: readonly [number, number]) => Math.abs(Math.log10(scale(a, b))), alone = parts.filter((pair) => !pair.some((n) => was.includes(n))), plain = alone.length ? alone : parts, least = Math.min(...plain.map(shift));
		// Of several pairs the one that gives the number most directly: 9 x 3 for 27 or 270, not 3600 x 7.5, and least of all one that stands in the formula by itself.
		const likely = plain.filter((pair) => shift(pair) < least + 0.5), [a, b] = likely[0]!, products = likely.flatMap(([a, b]) => now.flatMap((n) => [[n, b, n * b * scale(a, b)], [a, n, a * n * scale(a, b)]] as const));
		return `${say(old)} came out of their own numbers, ${say(a)} x ${say(b)}. Now they say ${now.map(say).join(", ")}, and ${say(next)} is no such product: ${[...new Set(products.map(([x, y, value]) => `${say(x)} x ${say(y)} gives ${say(value)}`))].slice(0, 4).join("; ")}. Which one is it?`;
	}
	return undefined;
}
