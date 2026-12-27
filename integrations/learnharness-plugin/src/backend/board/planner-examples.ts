import type { Compare, Control } from "../../shared/types.ts";

/** Worked answers for the planner's prompt. Each teaches one decision. tests/board-engine.test.ts
 * checks every answer against the real boxes and their numbers, so they cannot go stale unnoticed. */
interface Step { box: string; params: Record<string, unknown>; caption: string; controls?: Control[]; compare?: Compare }
export interface Example { teaches: string; says: string; board?: string; onBoard?: { box: string; params: Record<string, unknown> }[]; answer: Record<string, unknown> & { steps: Step[] } }

export const EXAMPLES: Example[] = [
	{
		teaches: "One box, dressed, with both sides of the contrast.",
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
		teaches: "Two moments no single box holds.",
		says: "jak dochodzi do wypalenia",
		answer: {
			see: "Strain builds up quietly, then the state changes at once.",
			mode: "new", fit: "exact", missing: "",
			steps: [
				{ box: "stock_and_flow", params: { stock_name: "zmęczenie", in_name: "obciążenie dnia", out_name: "odpoczynek", inflow: 9, drain: 10, start: 5, steps: 40, x_label: "dni" }, caption: "Odpoczynek zabiera mniej, niż dokłada dzień", controls: [{ param: "drain", label: "odpoczynek", unit: "% dziennie" }] },
				{ box: "tipping_point", params: { push: 0.75, push_name: "zmęczenie", before_name: "daję radę", after_name: "wypalenie", threshold_name: "próg" }, caption: "Długo prawie nic, a za progiem nagła zmiana", controls: [{ param: "push", label: "zmęczenie" }] },
			],
			concept: "burnout as accumulated strain", title: "Wypalenie: zbiera się, potem przechyla",
			say: "Wypalenie przychodzi, gdy odpoczynek długo zabiera mniej, niż dokłada dzień. Sprawdź, ile go trzeba, żeby nie dojść do progu.",
			also: ["skąd się bierze wypalenie"],
		},
	},
	{
		teaches: "Only the number asked about moves, next to what it was.",
		says: "what if I drink half as much",
		board: "Caffeine through the day", onBoard: [{ box: "stock_and_flow", params: { stock_name: "caffeine in the blood", in_name: "coffee", out_name: "liver", inflow: 10, drain: 15, start: 0, x_label: "hours" } }],
		answer: {
			see: "With half the inflow the level settles at half the height.",
			mode: "change", fit: "exact", missing: "",
			steps: [{ box: "stock_and_flow", params: { inflow: 5 }, caption: "Half the coffee, half the final level", compare: { params: { inflow: 10 }, name: "half", other: "before" } }],
			concept: "caffeine level in the blood", title: "Caffeine with half the coffee",
			say: "The level stops at half the height, but it takes just as long to get there.",
			also: [],
		},
	},
	{
		teaches: "moving_source is the box of the topic, but shows pitch. An amount over a distance is a curve, beside the one they expect.",
		says: "czemu syrena karetki tak szybko cichnie jak odjeżdża",
		answer: {
			see: "The strength of sound falls with the square of the distance, far quicker than evenly.",
			mode: "new", fit: "exact", missing: "",
			steps: [{ box: "compare_curves", params: { first: "100/x^2", second: "110 - 10*x", first_name: "syrena", second_name: "gdyby cichła równo", x_min: 1, x_max: 10, x_label: "odległość, x 10 m", y_label: "siła dźwięku, %" }, caption: "Dwa razy dalej zostaje ćwierć siły, nie połowa" }],
			concept: "sound intensity over distance", title: "Dwa razy dalej, cztery razy słabiej",
			say: "Dźwięk rozchodzi się na coraz większą kulę, więc na każdy jej kawałek przypada mniej. Najwięcej ubywa na początku.",
			also: ["dlaczego dźwięk słabnie"],
		},
	},
	{
		teaches: "No box shows it: the nearest true one, and the answer in words all the same.",
		says: "how can a gecko walk on the ceiling",
		answer: {
			see: "Tiny pulls of very many fine tips add up to more than its weight.",
			mode: "new", fit: "none",
			missing: "A toe beside a wall, zoomed in: flat hair tips touch and hold, tilted they peel off. To drag: tips touching 0 to 100 %, angle 0 to 90. Rule: hold = tips x pull of one, 0 above 30 degrees; it falls when hold < weight.",
			steps: [{ box: "tree", params: { paths: ["foot > toe > ridge", "foot > toe > hair > flat tips"] }, caption: "One foot splits into ever finer hairs" }],
			concept: "gecko adhesion", title: "Why a gecko does not fall",
			say: "Millions of hair tips come so close to the ceiling that the weak pull between molecules adds up and holds it. Follow how one foot gets that many.",
			also: ["why geckos stick"],
		},
	},
];
