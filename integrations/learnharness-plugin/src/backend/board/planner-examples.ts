import type { Compare, Control, Expect } from "../../shared/types.ts";

/** Worked answers for the planner's prompt. Each teaches one decision. tests/board-engine.test.ts
 * checks every answer against the real boxes and their numbers, so they cannot go stale unnoticed. */
interface Step { box: string; params: Record<string, unknown>; caption: string; controls?: Control[]; compare?: Compare; expect?: Expect }
export interface Example { teaches: string; says: string; board?: string; onBoard?: { box: string; params: Record<string, unknown> }[]; answer: Record<string, unknown> & { steps: Step[] } }

export const EXAMPLES: Example[] = [
	{
		teaches: "One box, dressed. The subject is a shower, the shape a regulated loop with a delay.",
		says: "why does the shower go from freezing to boiling when I turn the tap",
		answer: {
			see: "You react to water that left the tap seconds ago, so each correction comes too late and overshoots.",
			mode: "new", fit: "exact", missing: "",
			steps: [{ box: "feedback_loop", params: { steps: ["water on your skin", "your hand", "tap"], kind: "balancing", gain: 0.6, delay: 2, level_name: "water temperature", target_name: "just right", x_label: "seconds" }, caption: "Each correction arrives late and swings past the target", controls: [{ param: "delay", label: "way from tap to skin", unit: "s" }, { param: "gain", label: "how hard you turn" }] }],
			concept: "shower temperature overshoot from delay", title: "Why the shower swings",
			say: "You correct what you felt, not what is coming. Shorten the way from tap to skin and the swinging is gone.",
			also: ["shower temperature swings", "delayed feedback in a shower"],
		},
	},
	{
		teaches: "A contrast is one box with both sides on the board, in the language of the request.",
		says: "czemu huśtawka w końcu staje i co by było bez tarcia",
		answer: {
			see: "Friction takes a bit of every swing; without it nothing would stop the swing.",
			mode: "new", fit: "exact", missing: "",
			steps: [{ box: "oscillator", params: { damping: 0.1, frequency: 0.4, height: 1, x_label: "sekundy", y_label: "wychylenie huśtawki" }, caption: "Z tarciem każde wychylenie jest niższe, bez tarcia wciąż takie samo", controls: [{ param: "damping", label: "tarcie i opór powietrza" }], compare: { params: { damping: 0 }, name: "z tarciem", other: "bez tarcia" } }],
			concept: "swing damped by friction", title: "Tarcie zatrzymuje huśtawkę",
			say: "Tarcie zabiera część każdego wychylenia, aż nic nie zostanie. Bez niego huśtawka nigdy by nie stanęła.",
			also: ["dlaczego huśtawka staje", "huśtawka bez tarcia"],
		},
	},
	{
		teaches: "Two moments that no single box holds: first something piles up, then it tips over.",
		says: "jak dochodzi do wypalenia",
		answer: {
			see: "Strain builds up quietly because recovery removes less than each day adds, then the state changes at once.",
			mode: "new", fit: "exact", missing: "",
			steps: [
				{ box: "stock_and_flow", params: { stock_name: "zmęczenie", in_name: "obciążenie dnia", out_name: "odpoczynek", inflow: 9, drain: 10, start: 5, steps: 40, x_label: "dni" }, caption: "Odpoczynek zabiera mniej, niż dokłada dzień", controls: [{ param: "drain", label: "odpoczynek", unit: "% dziennie" }] },
				{ box: "tipping_point", params: { push: 0.75, push_name: "zmęczenie", before_name: "daję radę", after_name: "wypalenie", threshold_name: "próg" }, caption: "Długo prawie nic, a za progiem nagła zmiana", controls: [{ param: "push", label: "zmęczenie" }] },
			],
			concept: "burnout as accumulated strain", title: "Wypalenie: zbiera się, potem przechyla",
			say: "Poziom rośnie powoli i długo nic nie widać. Sprawdź, ile odpoczynku trzeba, żeby nie dojść do progu.",
			also: ["skąd się bierze wypalenie", "wypalenie zawodowe"],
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
		teaches: "No box draws rays. What is shown instead is true of light, and the missing box can be built from its description.",
		says: "show me how a glass lens brings light together",
		answer: {
			see: "Light slows in glass, so a slanted surface turns it; a curved one turns every ray towards one point.",
			mode: "new", fit: "stretch",
			missing: "Parallel rays enter a convex lens from the left and meet in one point. The lens is two arcs, 5 to 9 rays are polylines, the focus a labelled dot. To drag: curvature, refractive index 1.0 to 2.0, number of rays. Rule: thin lens, 1/f = (n - 1) * 2 / R; a ray at height h leaves towards the focus, slope -h / f. The rays run from left to right.",
			steps: [{ box: "process_steps", params: { stages: ["front surface", "inside the glass", "back surface"], changes: ["turns the ray inwards", "light is slower here", "turns it once more"], start_name: "parallel light", end_name: "light aimed at one point" }, caption: "The ray turns only at the surfaces, twice the same way" }],
			concept: "refraction in a convex lens", title: "Why a lens gathers light",
			say: "Light turns where it enters and leaves the glass. The lens is curved, so rays further out turn more and all meet in one point.",
			also: ["how a lens focuses light", "why a magnifying glass burns paper"],
		},
	},
];
