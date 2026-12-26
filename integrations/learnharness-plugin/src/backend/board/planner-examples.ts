/** Worked answers for the planner's prompt. Each teaches one decision. tests/board-engine.test.ts
 * checks every answer against the real boxes, so they cannot go stale unnoticed. */
export interface Example { teaches: string; says: string; board?: string; onBoard?: { box: string; params: Record<string, unknown> }[]; answer: Record<string, unknown> & { steps: { box: string; params: Record<string, unknown>; caption: string }[] } }

export const EXAMPLES: Example[] = [
	{
		teaches: "The subject is a shower, the shape is a regulated loop with a delay. One box, dressed.",
		says: "why does the shower go from freezing to boiling when I turn the tap",
		answer: {
			see: "You react to water that left the tap seconds ago, so each correction comes too late and overshoots.",
			mode: "new", fit: "exact", missing: "",
			steps: [{ box: "feedback_loop", params: { title: "", steps: ["water on your skin", "your hand", "tap"], kind: "balancing", gain: 1.2, delay: 3, level_name: "water temperature", target_name: "just right", x_label: "seconds" }, caption: "Each correction arrives late and swings past the target" }],
			concept: "shower temperature overshoot from delay", title: "Why the shower swings",
			say: "You correct what you felt, not what is coming. Set the delay to zero and the swinging is gone.",
			also: ["shower temperature swings", "delayed feedback in a shower", "why do I overshoot the tap"],
		},
	},
	{
		teaches: "Two moments that no single box holds: first something piles up, then it tips over. The words are in the language of the request.",
		says: "jak dochodzi do wypalenia",
		answer: {
			see: "Strain builds up quietly because recovery removes less than each day adds, and then the state changes at once.",
			mode: "new", fit: "exact", missing: "",
			steps: [
				{ box: "stock_and_flow", params: { title: "", stock_name: "zmęczenie", in_name: "obciążenie dnia", out_name: "odpoczynek", inflow: 9, drain: 10, start: 5, steps: 40, x_label: "dni" }, caption: "Odpoczynek zabiera mniej, niż dokłada każdy dzień" },
				{ box: "tipping_point", params: { title: "", push: 0.75, push_name: "zmęczenie", before_name: "daję radę", after_name: "wypalenie", threshold_name: "próg" }, caption: "Długo prawie nic, a za progiem nagła zmiana" },
			],
			concept: "burnout as accumulated strain", title: "Wypalenie: najpierw się zbiera, potem przechyla",
			say: "Poziom rośnie powoli i długo nic nie widać. Sprawdź, jak mocno musi wzrosnąć odpoczynek, żeby nie dojść do progu.",
			also: ["skąd się bierze wypalenie", "wypalenie zawodowe", "kiedy zmęczenie zmienia się w wypalenie"],
		},
	},
	{
		teaches: "The board already has the right box: only the number that was asked about changes, and the sentence that would be untrue.",
		says: "what if I drink half as much",
		board: "Caffeine through the day", onBoard: [{ box: "stock_and_flow", params: { stock_name: "caffeine in the blood", in_name: "coffee", out_name: "liver", inflow: 10, drain: 15, start: 0, x_label: "hours" } }],
		answer: {
			see: "With half the inflow the level settles at half the height, equally fast.",
			mode: "change", fit: "exact", missing: "",
			steps: [{ box: "stock_and_flow", params: { inflow: 5 }, caption: "Half the coffee, half the final level" }],
			concept: "caffeine level in the blood", title: "Caffeine with half the coffee",
			say: "The level stops at half the height, but it takes just as long to get there.",
			also: [],
		},
	},
	{
		teaches: "No box draws rays. A known scene with the same structure is an honest second best, and the missing box is described so that it can be built.",
		says: "show me how a glass lens brings light together",
		answer: {
			see: "Light slows in glass, the edge that enters first lags, so the front turns; a curved surface turns every ray towards one point.",
			mode: "new", fit: "stretch",
			missing: "Parallel horizontal rays enter a convex lens from the left and bend to one point on the right. Draw the lens as two arcs, 5 to 9 rays as polylines and the focal point as a dot with a label. Parameters to drag: curvature of the lens, refractive index 1.0 to 2.0, number of rays, distance of a screen that shows how wide the spot is. Rule: thin lens, 1/f = (n - 1) * 2 / R; a ray at height h leaves the lens towards the focal point, slope -h / f. Animation: the rays run from left to right and gather at the focus.",
			steps: [{ box: "analogy_bridge", params: { title: "", known: "a row of soldiers marching into mud", new: "light entering glass", known_parts: ["the row", "mud", "the end that gets there first"], new_parts: ["the light front", "glass", "the edge that enters first"], links: ["moves as one line", "slows whoever is inside", "lags and turns the line"], break_at: 0, breaks: "Soldiers could keep straight on purpose; light has no choice." }, caption: "The side that slows first turns the whole front" }],
			concept: "refraction in a convex lens", title: "Why light turns in glass",
			say: "The front turns because one end slows before the other. A curved lens does this to every ray, so they meet in one point.",
			also: ["how a lens focuses light", "refraction in glass", "why a magnifying glass burns paper"],
		},
	},
];
