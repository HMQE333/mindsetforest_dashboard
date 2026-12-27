/** The board under a learner who clicks at any moment: ask, slide, undo, redo, stop, compare, open, and a change the
 * engine refuses. Whatever they did, the board comes to rest with a picture and a film or a reason, and one undo is one
 * step (or, while the model thinks, the end of the request). The page is played by its own rule: it reads the board once after each change it hears of, no polling.
 * BOARD_SEEDS=100 for a long run, BOARD_SEED=7 for one. */
import assert from "node:assert/strict";
import test from "node:test";
import { ProblemError } from "../src/shared/problem.ts";
import type { Board } from "../src/shared/types.ts";
import { boardHost, plan } from "./board-kit.ts";

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const busy = (b: Board | null) => !!b && (b.phase === "thinking" || b.phase === "drawing" || b.steps.some((step) => ["none", "queued", "rendering"].includes(step.films.wide.state) || (!step.still && step.params.title !== "refuse")));

async function play(seed: number, clicks: number) {
	let state = seed * 7919 + 1;
	const random = () => { state = (state * 1103515245 + 12345) & 0x7fffffff; return state / 0x7fffffff; };
	const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
	const value = () => Math.round(random() * 480) / 100;
	let asked = 0;
	const host = await boardHost({ sees: seed % 2 === 0, ask: async (r) => {
		const said = JSON.stringify(r.context.messages), title = pick(["", "", "slow", "long", "refuse"]), change = said.includes("ON THE BOARD NOW") && random() < 0.6;
		const answer = random() < 0.08 ? "no idea" : change
			? plan({ mode: "change", steps: [...said.split("ON THE BOARD NOW")[1]!.matchAll(/\d\. (feedback_loop|growth_curve) \{/g)].map(([, box]) => ({ box, params: { ...(box === "feedback_loop" ? { gain: value() } : { rate: value() / 5 }), title }, caption: "" })) })
			: plan({ concept: `idea ${asked}`, title: `Idea ${asked}`, steps: Array.from({ length: pick([1, 1, 2]) }, () => pick([{ box: "feedback_loop", params: { parts: ["a", "b", "c"], gain: value(), title }, caption: "" }, { box: "growth_curve", params: { name: "x", rate: value() / 5, title }, caption: "" }])) });
		await wait(pick([0, 5, 30, 90]));
		return answer;
	}, reader: async () => {
		await wait(pick([0, 5, 60]));
		return pick(['{"wrong":""}', '{"wrong":""}', "no idea", `{"wrong":"the number","fix":{"say":"Better words.","steps":[{"params":{"title":"${pick(["", "refuse"])}"}}]}}`, '{"wrong":"another thing was asked","other":"show it another way"}']);
	} });
	const scope = "home", log: string[] = [], tell = (what: string) => `seed ${seed}: ${what}\n${log.slice(-14).join("\n")}`;
	const id = (b: Board) => `${b.id.slice(0, 4)} v${b.version}`;
	/** Which picture stands behind which, as the learner saw them come: a version behind each version, a board behind
	 * each board, and how each board looked last. */
	const versions = new Map<string, string>(), boards = new Map<string, string>(), last = new Map<string, string>();
	const behind = (b: Board) => versions.get(id(b)) ?? last.get(boards.get(b.id) ?? "");
	const known = new Set<string>();
	/** Pictures that were finished, or that the learner has moved. One that was still being drawn at the next click may be ended by
	 * it, or refused by the engine and made anew, before the page hears of it: then the step back leads to what stood before. */
	const finished = new Set<string>();
	const before = (one: string | undefined) => (one === undefined ? undefined : versions.get(one) ?? last.get(boards.get([...last.keys()].find((b) => one.startsWith(b.slice(0, 4))) ?? "") ?? ""));
	let page: Board | null = null, base: Board | undefined, read = 0;
	const see = (b: Board | null) => {
		if (b?.steps.length) {
			assert.ok(b.say.trim() || b.steps.every((step) => step.caption.trim()), tell("a picture without a word"));
			if (!last.has(b.id)) {
				// What came between and was refused by the engine is gone: the way back leads to what stood there at the ask.
				if (base) { boards.set(b.id, base.id); last.set(base.id, id(base)); }
			} else if (base?.id === b.id && !known.has(id(b))) versions.set(id(b), id(base));
			known.add(id(b));
			last.set(b.id, id(b));
		}
		if (b?.phase === "ready") finished.add(id(b));
		page = b;
		return b;
	};
	const look = async () => { for (; read < host.events.length; read = host.events.length) if (host.events.slice(read).some((e) => e.topic === "board.changed")) see(await host.call("board.get", { scope, view: "wide" })); return page; };
	const click = async (name: string, run: () => Promise<Board | null>) => {
		try {
			const b = see(await run());
			if (b && name === "slide") finished.add(id(b));
			log.push(`${name} -> ${b ? `${id(b)} ${b.phase}` : "empty"}`);
			base = b?.steps.length ? b : undefined;
			return b;
		} catch (error) { if (!(error instanceof ProblemError)) throw error; log.push(`${name} -> ${error.problem.code}`); return undefined; }
	};
	const listening = setInterval(() => void look(), 4);
	try {
		for (let i = 0; i < clicks; i++) {
			await look();
			const b = see(await host.call("board.get", { scope, view: "wide" })), step = b?.steps.length ? pick(b.steps) : undefined, at = { boardId: b?.id ?? "", stepId: step?.id ?? "", view: "wide" as const };
			const what: string = !b || !step ? "ask" : pick(["ask", "ask", "ask", "slide", "slide", "undo", "undo", "undo", "redo", "stop", "stop", "compare", "open"]);
			if (what === "ask") await click("ask", () => host.call("board.ask", { scope, text: `idea number ${++asked} please`, source: "typed", view: "wide" }));
			else if (what === "slide") {
				base = b!;
				await click("slide", () => host.call("board.set", { ...at, params: step!.box === "feedback_loop" ? { gain: value() } : { rate: value() / 5 } }));
			} else if (what === "undo") {
				// While the model thinks nothing has changed yet: that step only stops the request.
				const expected = b!.phase === "thinking" ? id(b!) : behind(b!), now = await click(`undo ${id(b!)}`, () => host.call("board.back", at));
				const got = now ? id(now) : undefined;
				let right = expected;
				while (got !== right && right !== undefined && !finished.has(right)) right = before(right);
				assert.equal(got, right === got ? right : expected, tell("one undo is one step"));
				if (now) last.set(now.id, id(now));
			} else if (what === "redo") await click("redo", () => host.call("board.forward", at));
			else if (what === "stop") await click("stop", () => host.call("board.cancel", { scope }));
			else if (what === "compare") await click("compare", () => host.call("board.compare", { ...at, with: pick(["before", "nothing"] as const) }));
			else if (b!.phase !== "drawing") {
				const one = pick((await host.call("board.history", { limit: 50 })).boards);
				let circle = false;
				for (let on: string | undefined = b!.id; on; on = boards.get(on)) circle ||= on === one.id;
				if (!circle) boards.set(one.id, b!.id);
				await click(`open ${one.id.slice(0, 4)}`, () => host.call("board.open", { boardId: one.id, scope, view: "wide" }));
			}
			await wait(pick([0, 0, 2, 10, 40, 200]));
			if (random() < 0.12) await rest();
		}
		await rest();
	} finally { clearInterval(listening); await host.close(); }

	async function rest() {
		for (const end = Date.now() + 9000; ;) {
			const b = await look();
			if (!busy(b)) break;
			assert.ok(Date.now() < end, tell(`the board never comes to rest: ${b!.phase}, ${JSON.stringify(b!.steps.map(({ still, films }) => ({ still, ...films.wide })))}`));
			await wait(10);
		}
		const b = page;
		if (!b) return;
		if (!b.steps.length) return assert.ok(b.phase === "failed" && b.problem, tell("an empty board says why"));
		for (const step of b.steps) {
			const film = step.films.wide, refused = step.params.title === "refuse";
			if (refused) { assert.ok(film.error || b.problem, tell("a picture that cannot be drawn says why")); continue; }
			assert.ok(step.still, tell("a picture"));
			assert.ok((await host.call("board.still", { boardId: b.id, stepId: step.id, view: "wide" })).jpeg);
			assert.equal(film.state, "ready", tell(`a film, or why not: ${JSON.stringify(film)}`));
			assert.deepEqual(film.params, step.params, tell("the film of these values"));
			assert.ok(await host.call("board.video", { boardId: b.id, stepId: step.id, view: "wide" }), tell("the film can be read"));
		}
	}
}

const one = Number(process.env.BOARD_SEED), many = Number(process.env.BOARD_SEEDS) || 12;
test("clicks at any moment: a picture, and a film or a reason; one undo is one step", async () => {
	if (one) return play(one, 25);
	for (let from = 1; from <= many; from += 4) await Promise.all(Array.from({ length: Math.min(4, many - from + 1) }, (_, i) => play(from + i, 25)));
});
