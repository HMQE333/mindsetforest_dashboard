/** Sentences that are a button, not a question about the subject. They cost no model call.
 * Only a whole sentence counts: "wolniej" is the film, "niech cząsteczki poruszają się wolniej" is physics.
 *
 * Who acts: the page handles the player ones (slower, faster, normal, replay, play, stop, bigger, smaller, fullscreen) and "keep" before it
 * sends anything, and calls board.back / board.forward / board.compare (also for "uncompare") for theirs. "another" goes to
 * board.ask, which reads it here again and plans afresh, so that it also works by any other way in. */
export type Command = "slower" | "faster" | "replay" | "play" | "stop" | "back" | "forward" | "compare" | "another" | "bigger" | "smaller" | "normal" | "uncompare" | "fullscreen" | "keep";

const SAID: Record<Command, string> = {
	slower: "wolniej|zwolnij|jeszcze wolniej|pusc wolniej|pokaz wolniej|zwolnij film|slower|even slower|slow down|slow it down|play it slower",
	faster: "szybciej|przyspiesz|jeszcze szybciej|pusc szybciej|pokaz szybciej|przyspiesz film|faster|even faster|speed up|speed it up|play it faster",
	replay: "jeszcze raz|odtworz jeszcze raz|pokaz jeszcze raz|pusc jeszcze raz|pokaz to jeszcze raz|powtorz|od nowa|od poczatku|again|once more|one more time|replay|play it again|play again|show it again|from the start",
	play: "graj|odtworz|odtworz film|pusc|pusc film|wznow|dalej|kontynuuj|play|play the film|resume|continue|go on|carry on",
	stop: "stop|stoj|zatrzymaj|zatrzymaj film|pauza|przerwij|pause|cancel|anuluj",
	back: "cofnij|cofnij to|wroc|wroc do poprzedniego|wstecz|poprzedni|poprzedni obraz|undo|undo that|back|go back|previous|previous picture",
	forward: "ponow|przywroc|do przodu|redo|forward",
	compare: "porownaj|porownaj z poprzednim|porownaj z tym co bylo|porownaj z tym co bylo wczesniej|przed i po|compare|compare with before|compare it with before|before and after",
	uncompare: "zakoncz porownanie|zakoncz porownywanie|skoncz porownywac|przestan porownywac|bez porownania|wylacz porownanie|stop comparing|end comparison|end the comparison|without comparison|no comparison",
	another: "nie rozumiem|nie rozumiem tego|nie rozumiem tego obrazu|nie rozumiem tego obrazka|nie rozumiem obrazka|nic nie rozumiem|nie lapie|nie lapie tego|i do not understand|i dont understand|i dont understand this|i dont understand this picture|i dont get it|i do not get it|this makes no sense",
	bigger: "powieksz|powieksz obraz|wiekszy obraz|bigger|bigger picture|enlarge|make it bigger",
	smaller: "zmniejsz|zmniejsz obraz|pomniejsz|pomniejsz obraz|mniejszy obraz|smaller|smaller picture|make it smaller",
	normal: "normalnie|normalne tempo|w normalnym tempie|normalna predkosc|zwykle tempo|normal|normal speed|at normal speed",
	fullscreen: "pelny ekran|na pelny ekran|na caly ekran|caly ekran|full screen|fullscreen|go full screen",
	keep: "dobry obraz|to dobry obraz|zapamietaj ten obraz|good picture|keep this picture",
};
const BY_PHRASE = new Map(Object.entries(SAID).flatMap(([command, said]) => said.split("|").map((phrase) => [phrase, command as Command] as const)));
/** Politeness and speech that change nothing. */
const FILLER = /\b(?:prosze|poprosze|please|teraz|now|troche|troszke|nieco|a bit|a little|bardzo|ok|okej|okay|dobra|no|hmm|yyy|eee|hej|hey|mi|me)\b/g;

/** "Another way" is said in too many ways for a list: a sentence made only of these words, with the one that matters.
 * One more word is a subject ("pokaż insulinę inaczej") and goes to the planner as it is. */
const OTHER = /\b(?:inaczej|inn(?:y|ym) (?:sposob|obraz|obrazek|rysunek)|inna (?:animacje|wersje)|(?:another|different|other) (?:way|picture|view|drawing)|differently)\b/;
const AROUND = new Set(("a i to ten tego czy moze mozesz moglbys moglabys mozna da sie jakos jeszcze calkiem zupelnie sprobuj sprobowac pokaz pokazac pokazesz zrob zrobic narysuj narysowac wytlumacz chce zobaczyc daj w na mi inaczej inny innym inna sposob obraz obrazek rysunek animacje wersje jakis"
	+ " it this that can could you try show me draw do make explain see i want in with completely an another different other way picture view drawing differently").split(" "));
const flat = (text: string) => text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export function commandIn(text: string): Command | undefined {
	if (text.length > 80) return undefined;
	const said = flat(text);
	const bare = said.replace(FILLER, " ").replace(/\s+/g, " ").trim();
	return BY_PHRASE.get(said) ?? BY_PHRASE.get(bare) ?? (OTHER.test(bare) && bare.split(" ").every((word) => AROUND.has(word)) ? "another" : undefined);
}

/** Player speeds, slowest first. A film keeps its physics at any of them. */
export const SPEEDS = [0.5, 1, 2] as const;
export type Speed = (typeof SPEEDS)[number];
export const nextSpeed = (now: Speed, command: "slower" | "faster"): Speed =>
	SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.indexOf(now) + (command === "slower" ? -1 : 1)))]!;
