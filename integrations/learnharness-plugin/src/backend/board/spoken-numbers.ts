import { amounts, pieces } from "../byproduct/amounts.ts";
import { languageOf } from "./words.ts";

/** The numbers of a request, also when dictation wrote them as words: "trzy tysiące sześćset", "siedem i pół". And whether a
 * coefficient that a picture was built with, such as a price times an amount, still follows from them after one of them changed. */

const HUNDREDS: [RegExp, number][] = [[/^(?:dwieście|dwustu)$/, 200], [/^(?:trzysta|trzystu)$/, 300], [/^(?:czterysta|czterystu)$/, 400], [/^(?:pięćset|pięciuset)$/, 500], [/^(?:sześćset|sześciuset)$/, 600], [/^(?:siedemset|siedmiuset)$/, 700], [/^(?:osiemset|ośmiuset)$/, 800], [/^(?:dziewięćset|dziewięciuset)$/, 900]];
const SCALES: [RegExp, number][] = [[/^(?:tysiąc\p{L}*|tysięc\p{L}*|tys|thousand)$/u, 1000], [/^(?:milion\p{L}*|mln|million)$/u, 1e6]];
/** Polish prices as they are spoken: "złoty osiemdziesiąt" is 1.80, "dwa pięćdziesiąt" 2.50, "pięćdziesiąt groszy" 0.50. Written with digits before anything
 * else is read; `doubtful` when the same words may also be two numbers ("pięć złotych dwadzieścia minut"): then both readings are given. */
function prices(text: string): { text: string; also: number[]; doubtful: boolean } {
	const tokens = [...text.matchAll(/\d+(?:[.,]\d+)?|\p{L}+/gu)].map((m) => ({ word: m[0].normalize("NFC").toLowerCase(), from: m.index, to: m.index + m[0].length })), joined = (i: number) => i > 0 && i < tokens.length && /^\s+$/.test(text.slice(tokens[i - 1]!.to, tokens[i]!.from));
	const ZL = /^(?:zł|złot(?:y|e|ych|ego|ym))$/, GR = /^(?:gr|grosz(?:e|y|a|ach|ami)?)$/, ENDS = /^(?:za|od|do|na|po|w|a|i|ale|plus|i|to|więc|czy|taniej|drożej|razem|teraz|kosztuj\p{L}*|sztuka|kilo|litr)$/u;
	/** One to ninety-nine at this place, and where it ends. */
	const small = (i: number): { value: number; next: number } | undefined => {
		const word = tokens[i]?.word;
		if (!word) return undefined;
		const one = /^\d+$/.test(word) ? Number(word) : amounts([word], true)[0]?.value;
		if (!one || one > 99 || one % 1) return undefined;
		const unit = one >= 20 && one % 10 === 0 && !/^\d/.test(word) && joined(i + 1) ? /^jed(?:en|na|no)$/.test(tokens[i + 1]!.word) ? 1 : amounts([tokens[i + 1]!.word], true)[0]?.value : undefined;
		return unit && unit < 10 && unit % 1 === 0 ? { value: one + unit, next: i + 2 } : { value: one, next: i + 1 };
	};
	const inZloty = /(?<!\p{L})(?:zł|złot\p{L}+)(?!\p{L})/iu.test(text), priced = /(?<!\p{L})(?:zł|złot\p{L}+|grosz\p{L}*|cen\p{L}+|kosztuj\p{L}*|płac\p{L}+|kaucj\p{L}+)(?!\p{L})/iu.test(text), out: string[] = [], also: number[] = [];
	let at = 0, doubtful = false;
	const write = (from: number, to: number, value: number) => { out.push(text.slice(at, tokens[from]!.from), String(Number(value.toFixed(2)))); at = tokens[to]!.to; };
	for (let i = 0; i < tokens.length; i++) {
		// The end of "three hundred" is no price of its own.
		const whole = i && joined(i) && amounts([tokens[i - 1]!.word], true).length ? undefined : small(i), coin = whole ? whole.next : i, named = (!whole || joined(coin)) && ZL.test(tokens[coin]?.word ?? "");
		if (!whole && /^złotówk(?:a|ę|i)$|^złotówce$/.test(tokens[i]!.word)) { write(i, i, 1); continue; }
		// Where everything is told in grosze they are the unit, and five of them are five.
		if (whole && joined(coin) && GR.test(tokens[coin]!.word)) { if (inZloty) write(i, coin, whole.value / 100); i = coin; continue; }
		if (named && (whole || tokens[i]!.word === "złoty")) {
			let k = coin + 1;
			if (joined(k) && tokens[k]!.word === "i") k++;
			const rest = joined(k) ? small(k) : undefined, said = rest && joined(rest.next) && GR.test(tokens[rest.next]!.word);
			if (rest && (said || rest.value >= 10)) {
				const value = (whole?.value ?? 1) + rest.value / 100, last = said ? rest.next : rest.next - 1, after = joined(last + 1) ? tokens[last + 1]!.word : "";
				if (!said && after && !ENDS.test(after)) { doubtful = true; also.push(value); i = last; continue; }
				write(i, last, value); i = last; continue;
			}
		}
		// "Two fifty", without the coin.
		const cents = whole && whole.value < 10 && joined(coin) && !/^\d/.test(tokens[coin]!.word) ? small(coin) : undefined;
		if (cents && cents.value >= 10) {
			const value = whole!.value + cents.value / 100, after = joined(cents.next) ? tokens[cents.next]!.word : "";
			if (priced && (!after || ENDS.test(after) || ZL.test(after))) write(i, cents.next - 1, value); else { doubtful = true; also.push(value); }
			i = cents.next - 1;
		}
	}
	return { text: out.join("") + text.slice(at), also, doubtful };
}
/** Whether the amounts in it can be read in more than one way. Nothing is refused for a reading of ours. */
export const doubtfulNumbers = (text: string): boolean => languageOf(text) !== "en" && prices(text).doubtful;
export function numbersSaid(asked: string): number[] {
	const { text, also } = languageOf(asked) === "en" ? { text: asked, also: [] } : prices(asked);
	return [...new Set([...readNumbers(text, languageOf(asked) !== "en"), ...also])];
}
function readNumbers(text: string, polish: boolean): number[] {
	const all = pieces(text), out: number[] = [];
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
