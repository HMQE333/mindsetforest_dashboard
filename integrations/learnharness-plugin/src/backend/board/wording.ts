import type { Lang } from "../../shared/types.ts";
import { subject } from "./words.ts";

/** What can be seen in a sentence without a model: slips of Polish that have one right form, words that claim a
 * proportion or "this is a sketch". */

export const flat = (text: string): string => text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "").replace(/[’]/g, "'").trim();

const CONSONANT = "[bcćdfghjklłmnńprsśtwzźż]";
/** "z sprzedaży" -> "ze sprzedaży", "w wtorek" -> "we wtorek". An abbreviation ("z SMS-a") is read out by its letters. */
const HARD_Z = new RegExp(`(^|[\\s(„"])([zZ]) (?=(?:[sS]z|[sSśŚzZźŹżŻ])(?!z)${CONSONANT}|[wW][szżź]${CONSONANT})`, "gu");
const HARD_W = new RegExp(`(^|[\\s(„"])([wW]) (?=[wWfF]${CONSONANT})`, "gu");
/** After "po" and "przy" the thing counted stands in the same case as the number. */
const COUNTED: Record<string, string> = { lat: "latach", dni: "dniach", minut: "minutach", sekund: "sekundach", godzin: "godzinach", tygodni: "tygodniach", "miesięcy": "miesiącach", "kroków": "krokach", rund: "rundach", sztuk: "sztukach" };
const AFTER = new RegExp(`(?<![\\p{L}])((?:po|przy)(?: (?:około|ok\\.|mniej więcej|prawie|niemal|niespełna|ponad))? (?:dwóch|trzech|czterech|pięciu|sześciu|siedmiu|ośmiu|dziewięciu|dziesięciu|\\p{L}+nastu|\\p{L}+dziesięciu|\\p{L}+dziestu|kilku|paru)) (${Object.keys(COUNTED).join("|")})(?![\\p{L}])`, "giu");
export const mendPolish = (text: string): string => text.replace(HARD_Z, "$1$2e ").replace(HARD_W, "$1$2e ").replace(AFTER, (_, head: string, counted: string) => `${head} ${COUNTED[counted.toLowerCase()] ?? counted}`);

// ---------------------------------------------------------------- sentences
/** A dot after these ends no sentence. */
const SHORTENED = /(?:^|[\s(„"])(?:ok|np|tzn|tj|tzw|m\.in|prof|św|ul|godz|ang|łac|por|dr|st|e\.g|i\.e|approx|ca|vs|no|\p{Lu})\.$/iu;
export function sentences(text: string): string[] {
	const out: string[] = [];
	for (const part of text.trim().split(/(?<=[.!?…]["”')]?)\s+/).filter(Boolean)) {
		const last = out.at(-1);
		if (last?.endsWith(".") && (/^[\p{Ll}\d]/u.test(part) || SHORTENED.test(last))) out[out.length - 1] = `${last} ${part}`; else out.push(part);
	}
	return out;
}
/** As many whole sentences as fit; the first may be half as long again. "" when not even that one fits: half a sentence says something else. */
export function wholeSentences(text: string, max: number): string {
	let out = "";
	for (const part of sentences(text)) {
		const next = out ? `${out} ${part}` : part;
		if (next.length > (out ? max : max * 1.5)) break;
		out = next;
	}
	return out;
}
/** "This is not shown here" in place of an answer. Only about the picture: "for long nothing is seen" is about the thing. */
const DISCLAIMER = [
	/\bnie (?:jest|sa|zostal\w*) (?:(?:tu|tutaj|na (?:tym )?(?:obrazie|rysunku|wykresie)) )?(?:pokazan|narysowan|widoczn|przedstawion)/, /\b(?:obraz|obrazek|rysunek|wykres|animacja) (?:tego )?nie (?:pokazuje|mowi|tlumaczy|wyjasnia)\b/,
	/^nie (?:pokazuje|widac)\b.*\b(?:tu|tutaj|na (?:tym )?(?:obrazie|rysunku|wykresie)|dlaczego|czemu|skad)\b/, /\bpokazuje (?:tu |tutaj )?(?:tylko|jedynie)\b/, /\b(?:ktor\w+|tego|go|jej|ich) (?:tu|tutaj) nie (?:ma|widac)\b/, /\b(?:tu|tutaj) tego nie (?:ma|widac)\b/, /\bnie (?:ma|widac) (?:\w+ )?na (?:tym )?(?:obrazie|rysunku|wykresie)\b/,
	/\b(?:is|are) not (?:shown|drawn|pictured)\b/, /\b(?:isn't|aren't) (?:shown|drawn|pictured)\b/, /\b(?:picture|drawing|chart|graph|animation) (?:does not|doesn't|cannot|can't) (?:show|draw|say|tell|explain)\b/, /\b(?:only shows|shows only)\b/, /\bnot (?:in|on) (?:this|the) (?:picture|chart|graph)\b/,
];
export const disclaims = (text: string): boolean => DISCLAIMER.some((said) => said.test(flat(text)));
/** Written in place of a text: "unchanged", "bez zmian", "...", "<new sentence>", or one word where a sentence stood. */
const AS_IT_WAS = /^(?:(?:the )?same(?: as (?:before|above|now))?|unchanged|no changes?(?: needed)?|(?:keep|stays?|leave)(?: (?:it|as is|as it is|the same))?|as (?:is|before|above)|bez zmian\w*|nie zmienia\w*|(?:tak )?jak (?:bylo|wyzej|teraz|poprzednio|przedtem)|to samo|(?:zostaje|zostaw)(?: jak (?:jest|bylo))?)$/, NO_WORD = /^(?:ok|okay|null|none|nothing|undefined|n\/?a|todo|brak|nic)$/;
const IN_BRACKETS = /^\s*(?:<[^>]*>|\[[^\]]*\]|\{[^}]*\})\s*$/;
/** The same for a name in a picture, where "none", "-" and "%" are words. */
export const leavesIt = (text: string): boolean => AS_IT_WAS.test(flat(text).replace(/[.!…]+$/, "")) || /^\s*[.…]+\s*$/.test(text) || IN_BRACKETS.test(text);
export function saysNothing(text: string, old = ""): boolean {
	const count = (value: string) => value.match(/[\p{L}\d]+/gu)?.length ?? 0, bare = flat(text).replace(/^[\W_]+|[\W_]+$/g, "");
	return !bare || AS_IT_WAS.test(bare) || NO_WORD.test(bare) || IN_BRACKETS.test(text) || (count(old) > 2 && count(text) < 2);
}
/** Sends the eye to the picture: a word for looking, a place, a part of a drawing. */
const POINTS = /\b(?:patrz\w*|popatrz\w*|spojrz\w*|zobacz\w*|zauwaz\w*|widac|widzisz|widzimy|porownaj\w*|(?:prze)?sledz\w*|obraz(?:ek|ku|ie|u)?|rysun\w+|wykres\w*|animacj\w+|slup(?:ek|k\w+)|krzyw(?:a|ej|e|ych)|strzalk\w+|po (?:lewej|prawej)|na (?:gorze|dole)|look|watch|see|notice|follow|compare|picture|drawing|chart|graph|animation|bars?|curves?|arrows?|on the (?:left|right)|at the (?:top|bottom))\b/;
/** A colour is a thing of the world (a leaf, a light, a wine) unless it stands at something drawn. */
const COLOUR = "(?:czerwon|zielon|niebiesk|zolt|szar|pomaranczow|fioletow)\\w+|red|green|blue|yellow|orange|purple|gr[ae]y", DRAWN = "lini\\w+|kresk\\w+|pol(?:e|a|u|em)|krop(?:k\\w+|ek)|punk\\w+|kol(?:ko|ka|ku|kiem|ek)|kul(?:a|e|i|ka|ki|ke)|obszar\\w*|kwadra\\w+|pierscie\\w+|ramk\\w+|lines?|dots?|areas?|fields?|circles?|balls?|squares?|rings?|frames?|half|halves";
const DRAWN_COLOUR = new RegExp(`\\b(?:(?:${COLOUR}) (?:${DRAWN})|(?:${DRAWN}) (?:${COLOUR}))\\b`);
export const pointsAtPicture = (text: string): boolean => { const plain = flat(text); return POINTS.test(plain) || DRAWN_COLOUR.test(plain); };
/** Tells the learner to look, in so many words. Such a sentence is about one picture and leaves with it, whoever says that it holds: "Compare the two bars" is never untrue,
 * and nobody can do it once the bars are gone. Only a verb of looking in the command form counts, outside of quotation marks: "the load runs down the curve", "the phone
 * does not notice it" and "on the sketch the fish hardly recover" are parts of an answer, or may be, and that is for a reader to say (`pointsAtPicture`). "See that X" states X. */
const LOOK = /\b(?:zobacz|porownaj|popatrz|patrz|spojrz|przesledz|zauwaz)(?:cie|my)?\b(?!(?: tez| takze| rowniez)?, ze\b)|\bzwroc(?:cie)? uwage\b(?! ?, ze\b)|(?:^|[.,;:]\s+)(?:(?:and|then|now|first)\s+)*(?:look|watch|see|compare|notice|follow)\b(?!-| (?:also )?that\b)/;
const QUOTED = /„[^”"]*[”"]|"[^"]*"|«[^»]*»|“[^”]*”/g;
const IN_DRAWING = /\b(?:na|w|we|z|przy|po) (?:\w+ ){0,2}?(?:wykres(?:ie|ach|u)|schema(?:cie|tach)|szkic(?:u|ach)|rysunk(?:u|ach)|obraz(?:ku|kach)|animacji|przekroj(?:u|ach)|slup(?:ku|kach)|krzyw(?:ej|ych)|strzal(?:ce|kach))\b|\bco (?:\w+ ){0,3}widac\b[^.]*\b(?:slup\w+|krzyw(?:a|ej|ych|e)|wykres\w*|strzal\w+)\b|\b(?:in|on|from) (?:the|this|both|these) (?:\w+ )?(?:pictures?|drawings?|charts?|graphs?|diagrams?|curves?|bars?)\b/;
export const sendsTheEye = (text: string): boolean => LOOK.test(flat(text.replace(QUOTED, " ")));
const inDrawing = (text: string): boolean => { const plain = flat(text); return sendsTheEye(text) || IN_DRAWING.test(plain) || DRAWN_COLOUR.test(plain); };
/** What is left of a sentence that goes: what stood before its looking as a clause of its own. "" when the looking is all, or comes first: what follows then leans on it. */
export function withoutLook(sentence: string): string {
	const clauses = sentence.trim().split(/(?<=[;:])\s+|(?=,\s+co (?:\p{L}+ ){0,3}widać(?!\p{L}))/u), at = clauses.findIndex(inDrawing), head = clauses.slice(0, Math.max(at, 0)).join(" ").replace(/[\s,;:]+$/, "");
	return at === -1 ? sentence : (head.match(/\p{L}{2,}/gu)?.length ?? 0) >= 3 ? `${head}.` : "";
}

// ---------------------------------------------------------------- names of the two sides
const SIDES: readonly { en: string[]; pl: string[] }[] = [
	{ en: ["before", "earlier", "previously"], pl: ["przed", "przedtem", "wcześniej"] }, { en: ["now"], pl: ["teraz"] }, { en: ["after", "later"], pl: ["po", "potem", "później"] },
	{ en: ["today"], pl: ["dziś", "dzisiaj"] }, { en: ["old", "the old one"], pl: ["stare"] }, { en: ["new", "the new one"], pl: ["nowe"] },
	{ en: ["other", "the other", "the other side"], pl: ["drugie", "druga strona"] }, { en: ["normal", "usual"], pl: ["zwykle", "normalnie"] },
	{ en: ["with"], pl: ["z"] }, { en: ["without"], pl: ["bez"] }, { en: ["half"], pl: ["połowa"] }, { en: ["double", "twice"], pl: ["dwa razy więcej"] },
];
/** "before" over a Polish picture: such names fit every subject, so the program says them in its language. */
export function sideName(name: string, lang: Lang | undefined): string {
	const from = lang === "pl" ? "en" : "pl", plain = name.trim().toLowerCase();
	return (lang && plain.length > 2 && SIDES.find((side) => side[from].includes(plain) && !side[lang].includes(plain))?.[lang][0]) || name;
}

/** The same word in another case: "kawę" and "kawa" are too short for the stem to say so, and "pączek" drops its "e" in "pączka". */
export function alike(a: string, b: string): boolean {
	[a, b] = [a, b].map((word) => word.replace(/(?<=\p{L}{3})e(?=[bcdfghjklmnprstwz]$)/u, "")) as [string, string];
	let n = 0;
	while (n < a.length && a[n] === b[n]) n++;
	return a === b || (n >= 3 && n >= Math.max(a.length, b.length) - 1);
}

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

// ---------------------------------------------------------------- colors
/** What a color word stands for in a drawing: the names that the engine gives to colors (studio.py color_word). */
const HUES: readonly [RegExp, readonly string[]][] = [
	[/^(?:czerwon\w*|red)$/, ["red", "pink", "orange"]], [/^(?:zielon\w*|green)$/, ["green"]], [/^(?:niebiesk\w*|blekitn\w*|granatow\w*|blue)$/, ["blue"]], [/^(?:zolt\w*|yellow)$/, ["yellow", "orange"]],
	[/^(?:pomaranczow\w*|orange)$/, ["orange", "yellow", "brown", "red"]], [/^(?:fioletow\w*|purple|violet)$/, ["purple", "pink", "blue"]], [/^(?:rozow\w*|pink)$/, ["pink", "red", "purple"]], [/^(?:brazow\w*|brown)$/, ["brown", "orange"]],
	[/^(?:czarn(?:y|a|e|ego|ej)|ciemnosc|black|dark|darkness)$/, ["black", "grey"]], [/^(?:bial(?:y|a|e|ego|ej)|white)$/, ["white", "grey"]], [/^(?:szar(?:y|a|e|ego|ej)|gr[ae]y)$/, ["grey", "white", "black"]],
];
const PAINT = /^(?:swiatl\w*|lamp\w*|farb\w*|kolor\w*|barw\w*|pigment\w*|lights?|lamps?|paints?|colou?rs?)$/, DARK = /^(?:brak swiatla|bez swiatla|ciemnosc|no light|darkness)$/, PLAIN = ["white", "grey", "black"];
/** A name that is a color ("czerwone", "red light") and stands at something that has another one. Not "white bread", nor a row that is only grey: a name of which the
 * color is but one word says more than the color. */
export function wrongColour(text: string, beside: string | undefined): boolean {
	const bare = flat(text).replace(/:.*$/, "").trim(), words = bare.match(/[\p{L}]+/gu) ?? [];
	if (!beside || !words.length) return false;
	if (DARK.test(bare)) return !["black", "grey"].includes(beside);
	const hues = words.flatMap((word) => HUES.filter(([as]) => as.test(word)).map(([, are]) => are));
	return hues.length === 1 && words.length <= 2 && words.every((word) => PAINT.test(word) || HUES.some(([as]) => as.test(word))) && !PLAIN.includes(beside) && !hues[0]!.includes(beside);
}
/** Names something that is not there. */
export const namesGone = (text: string): boolean => /^(?:brak(?:uje)?|ubyl\w*|zniknel\w*|znikl\w*|nie ma|pust\w+|dziura|gone|missing|lost|empty|hole)\b/.test(flat(text));
