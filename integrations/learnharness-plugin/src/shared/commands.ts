/** Sentences that are a button, not a question about the subject. They cost no model call.
 * Only a whole sentence counts: "wolniej" is the film, "niech cząsteczki poruszają się wolniej" is physics.
 *
 * Who acts: the page handles the player ones (slower, faster, replay, play, stop, bigger) before it
 * sends anything, and calls board.back / board.forward / board.compare for theirs. "another" goes to
 * board.ask, which reads it here again and plans afresh, so that it also works by any other way in. */
export type Command = "slower" | "faster" | "replay" | "play" | "stop" | "back" | "forward" | "compare" | "another" | "bigger";

const SAID: Record<Command, string> = {
	slower: "wolniej|zwolnij|jeszcze wolniej|pusc wolniej|pokaz wolniej|zwolnij film|slower|even slower|slow down|slow it down|play it slower",
	faster: "szybciej|przyspiesz|jeszcze szybciej|pusc szybciej|pokaz szybciej|przyspiesz film|faster|even faster|speed up|speed it up|play it faster",
	replay: "jeszcze raz|pokaz jeszcze raz|pusc jeszcze raz|pokaz to jeszcze raz|powtorz|od nowa|od poczatku|again|once more|one more time|replay|play it again|play again|show it again|from the start",
	play: "graj|odtworz|pusc|pusc film|wznow|play|resume",
	stop: "stop|stoj|zatrzymaj|zatrzymaj film|pauza|przerwij|pause|cancel|anuluj",
	back: "cofnij|cofnij to|wroc|wroc do poprzedniego|wstecz|poprzedni|poprzedni obraz|undo|undo that|back|go back|previous|previous picture",
	forward: "ponow|przywroc|do przodu|redo|forward",
	compare: "porownaj|porownaj z poprzednim|porownaj z tym co bylo|porownaj z tym co bylo wczesniej|przed i po|compare|compare with before|compare it with before|before and after",
	another: "inaczej|pokaz inaczej|pokaz to inaczej|sprobuj inaczej|narysuj to inaczej|w inny sposob|pokaz to w inny sposob|nie rozumiem|nie rozumiem tego|nie rozumiem tego obrazu|nie rozumiem tego obrazka"
		+ "|another way|show it another way|show me another way|differently|show it differently|show this differently|i do not understand|i dont understand|i dont understand this picture",
	bigger: "powieksz|powieksz obraz|wiekszy obraz|bigger|enlarge|make it bigger",
};
const BY_PHRASE = new Map(Object.entries(SAID).flatMap(([command, said]) => said.split("|").map((phrase) => [phrase, command as Command] as const)));
/** Politeness and speech that change nothing. */
const FILLER = /\b(?:prosze|poprosze|please|teraz|now|troche|troszke|nieco|a bit|a little|bardzo|ok|okej|okay|dobra|no|hej|hey|mi|me)\b/g;

const flat = (text: string) => text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export function commandIn(text: string): Command | undefined {
	if (text.length > 80) return undefined;
	const said = flat(text);
	return BY_PHRASE.get(said) ?? BY_PHRASE.get(said.replace(FILLER, " ").replace(/\s+/g, " ").trim());
}

/** Player speeds, slowest first. A film keeps its physics at any of them. */
export const SPEEDS = [0.5, 1, 2] as const;
export type Speed = (typeof SPEEDS)[number];
export const nextSpeed = (now: Speed, command: "slower" | "faster"): Speed =>
	SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.indexOf(now) + (command === "slower" ? -1 : 1)))]!;
