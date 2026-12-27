import type { Compare, Control } from "../../shared/types.ts";

/** Worked answers for the planner's prompt. Each teaches one decision. tests/board-engine.test.ts
 * checks every answer against the real boxes and their numbers, so they cannot go stale unnoticed. */
interface Step { box: string; params: Record<string, unknown>; caption: string; controls?: Control[]; compare?: Compare }
export interface Example { teaches: string; says: string; board?: string; onBoard?: { box: string; params: Record<string, unknown> }[]; answer: Record<string, unknown> & { steps: Step[] } }

export const EXAMPLES: Example[] = [
	{
		teaches: "One box, dressed, with both sides of the contrast on the board.",
		says: "czemu huśtawka w końcu staje i co by było bez tarcia",
		answer: {
			see: "Friction takes a bit of every swing; without it nothing would stop it.",
			mode: "new", fit: "exact", missing: "",
			steps: [{ box: "oscillator", params: { damping: 0.1, frequency: 0.4, height: 1, x_label: "sekundy", y_label: "wychylenie huśtawki" }, caption: "Z tarciem każde wychylenie jest niższe, bez tarcia wciąż takie samo", controls: [{ param: "damping", label: "tarcie i opór powietrza" }], compare: { params: { damping: 0 }, name: "z tarciem", other: "bez tarcia" } }],
			concept: "swing damped by friction", title: "Tarcie zatrzymuje huśtawkę",
			say: "Tarcie zabiera część każdego wychylenia, aż nic nie zostanie. Bez niego huśtawka nigdy by nie stanęła.",
			also: ["dlaczego huśtawka staje", "huśtawka bez tarcia"],
		},
	},
	{
		teaches: "Two moments no single box holds: something piles up, then it tips over.",
		says: "jak dochodzi do wypalenia",
		answer: {
			see: "Strain builds up quietly because rest removes less than each day adds, then the state changes at once.",
			mode: "new", fit: "exact", missing: "",
			steps: [
				{ box: "stock_and_flow", params: { stock_name: "zmęczenie", in_name: "obciążenie dnia", out_name: "odpoczynek", inflow: 9, drain: 10, start: 5, steps: 40, x_label: "dni" }, caption: "Odpoczynek zabiera mniej, niż dokłada dzień", controls: [{ param: "drain", label: "odpoczynek", unit: "% dziennie" }] },
				{ box: "tipping_point", params: { push: 0.75, push_name: "zmęczenie", before_name: "daję radę", after_name: "wypalenie", threshold_name: "próg" }, caption: "Długo prawie nic, a za progiem nagła zmiana", controls: [{ param: "push", label: "zmęczenie" }] },
			],
			concept: "burnout as accumulated strain", title: "Wypalenie: zbiera się, potem przechyla",
			say: "Poziom rośnie i długo nic nie widać. Sprawdź, ile odpoczynku trzeba, żeby nie dojść do progu.",
			also: ["skąd się bierze wypalenie"],
		},
	},
	{
		teaches: "The board has the right box: only the number asked about moves, next to what it was.",
		says: "what if I drink half as much",
		board: "Caffeine through the day", onBoard: [{ box: "stock_and_flow", params: { stock_name: "caffeine in the blood", in_name: "coffee", out_name: "liver", inflow: 10, drain: 15, start: 0, x_label: "hours" } }],
		answer: {
			see: "With half the inflow the level settles at half the height, equally fast.",
			mode: "change", fit: "exact", missing: "",
			steps: [{ box: "stock_and_flow", params: { inflow: 5 }, caption: "Half the coffee, half the final level", compare: { params: { inflow: 10 }, name: "half", other: "before" } }],
			concept: "caffeine level in the blood", title: "Caffeine with half the coffee",
			say: "The level stops at half the height, but it takes just as long to get there.",
			also: [],
		},
	},
	{
		teaches: "No box shows a mechanism with parts that lock. What is shown is true of it, and the missing box can be built from its description.",
		says: "show me why only the right key opens a lock",
		answer: {
			see: "Each notch lifts its pin so that every cut stands on one line; one pin off the line blocks the turn.",
			mode: "new", fit: "stretch",
			missing: "5 spring pins side by side, each cut in two at its own height; a key with 5 notch heights slides in from the left and lifts them. When every cut lies on the dashed turning line the cylinder turns, else the wrong pins stay red and it does not. To drag: height of each notch 0 to 9, how far the key is in, number of pins. Rule: pin i is right when |notch i - cut i| < 0.5; it opens when all are.",
			steps: [{ box: "process_steps", params: { stages: ["key slides in", "notches lift pins", "cylinder turns"], changes: ["pins still block", "all cuts on one line", "nothing blocks it"], start_name: "closed lock", end_name: "open lock" }, caption: "It turns only after every pin stands at its line" }],
			concept: "pin tumbler lock", title: "Why the right key opens",
			say: "The notches lift each pin to its own height. Only when all stand right can the lock turn.",
			also: ["how a key lock works inside"],
		},
	},
];
