import fs from "node:fs";
import path from "node:path";
import { MAX_STEPS, type AskSource, type Quality, type Theme, type View } from "../../shared/types.ts";
import { count, isObject, needId, needText, oneOf, optionalText } from "../input.ts";
import type { BackendModule, BoardApi } from "../module.ts";
import type { Services } from "../services/index.ts";
import { openBoards } from "./boards.ts";
import { createCatalog } from "./catalog.ts";
import { Engine } from "./engine.ts";
import { openMemory } from "./graph.ts";
import { createSetup } from "./setup.ts";
import { boardTool, INSTRUCTIONS } from "./tool.ts";
import { EngineGone } from "./worker-process.ts";

const SOURCES: readonly AskSource[] = ["typed", "dictated", "selection", "example", "analogy", "teacher"];

/** Planner, box library, graph, engine workers, setup and author. */
export const board: BackendModule<"board" | "setup", BoardApi> = {
	async activate(s: Services) {
		const boxFolder = path.join(s.dataDirectory, "board", "boxes");
		const engine = new Engine(() => { s.signal.throwIfAborted(); return setup.launch(); }, undefined, () => setup.started());
		engine.fallback = () => s.lang();
		engine.onLeftOut = (problems) => { for (const [place, why] of Object.entries(problems)) s.log.warn(`boxes left out: ${place}: ${why}`); };
		const memory = await openMemory(s);
		const setup = await createSetup(s, () => engine, () => changed());
		const catalog = createCatalog(s, engine, boxFolder);
		const boards = await openBoards(s, engine, catalog, setup, memory, boxFolder);

		/** The tutor gets the tool only while it would work: a tool that always fails wastes its attention. */
		let withdraw: (() => void) | undefined;
		function offer() {
			const wanted = setup.ready() && s.settings.get().board.tutorDraws && !s.signal.aborted;
			if (!wanted) { withdraw?.(); withdraw = undefined; }
			else withdraw ??= s.contribute({ agents: ["teacher", "free"], text: INSTRUCTIONS, tools: ({ chatId }) => [boardTool(s, boards, chatId)] });
		}
		function changed() { offer(); if (setup.ready() && !s.signal.aborted) boards.resume(); }
		offer();
		const unlisten = s.settings.onChange(offer);
		/** Somebody is looking at the board: have the engine warm before they speak. */
		const warm = () => { if (setup.ready()) engine.warm(); };
		const boxes = async () => {
			if (!setup.ready()) setup.launch(); // throws the reason
			return catalog().catch((error) => { if (error instanceof EngineGone && error.why === "start") throw setup.failedToStart(error); throw error; });
		};

		const look = (view: unknown): View | undefined => (view === undefined || view === null ? undefined : oneOf<View>(view, "view", ["wide", "compact"]));

		return {
			api: { ask: async (request) => boards.ask(request) && boards.get(request.scope)!, authored: boards.authored },
			ops: {
				"setup.status": async ({ recheck }) => (recheck === true ? setup.recheck() : setup.status()),
				"setup.install": () => setup.install(),
				"setup.cancel": () => setup.cancel(),
				"setup.remove": () => setup.remove(),
				"setup.softwareGl": () => setup.softwareGl(),

				"board.get": ({ scope, view, theme }) => { warm(); return boards.look(needId(scope, "scope"), look(view), theme === undefined || theme === null ? undefined : oneOf<Theme>(theme, "theme", ["dark", "light"])) ?? null; },
				"board.ask"({ scope, text, source, about, fresh, view }) {
					const place = needId(scope, "scope");
					boards.ask({ scope: place, text: needText(text, "text", 2000), source: oneOf(source, "source", SOURCES), about: optionalText(about, "about", 20_000), fresh: fresh === true, view: look(view) });
					return boards.get(place)!;
				},
				"board.cancel": ({ scope }) => boards.cancel(needId(scope, "scope")) ?? null,
				"board.back": ({ boardId, view }) => boards.back(boardId, look(view)),
				"board.forward": ({ boardId, view }) => boards.forward(boardId, look(view)),
				"board.compare": ({ boardId, stepId, with: what, view }) => boards.compare(boardId, stepId, oneOf<"before" | "nothing">(what, "with", ["before", "nothing"]) === "before", look(view)),
				"board.show"({ scope, steps, title, source, view }) {
					const list = Array.isArray(steps) ? steps.slice(0, MAX_STEPS) : [];
					if (!list.length) throw s.problem("bad-input", { en: "Choose at least one box.", pl: "Wybierz przynajmniej jedną wizualizację." });
					return boards.show(needId(scope, "scope"), list.map((step) => ({ box: needId(step?.box, "box"), ...(isObject(step.params) ? { params: step.params } : {}), caption: optionalText(step.caption, "caption", 300) })), optionalText(title, "title", 200), source === undefined ? "typed" : oneOf(source, "source", SOURCES), look(view));
				},
				"board.still": ({ boardId, stepId, view }) => boards.readStill(boardId, stepId, look(view)),
				"board.frame": ({ boardId, stepId, params, width, view }) => boards.frame(boardId, stepId, isObject(params) ? params : {}, count(width, 854, 160, 1280), look(view)),
				"board.set": ({ boardId, stepId, params, view }) => boards.set(boardId, stepId, isObject(params) ? params : {}, look(view)),
				"board.render": ({ boardId, stepId, quality, view }) => boards.render(boardId, stepId, quality === undefined ? s.settings.get().board.quality : oneOf<Quality>(quality, "quality", ["draft", "good"]), look(view)),
				"board.video": ({ boardId, stepId, view }) => boards.readFilm(boardId, stepId, look(view)),
				"board.judge": ({ boardId, verdict }) => boards.judge(boardId, verdict === null ? null : oneOf<"kept" | "rejected">(verdict, "verdict", ["kept", "rejected"])),
				"board.author": ({ boardId, action }) => boards.authorAction(boardId, oneOf(action, "action", ["accept", "cancel", "start"])),
				"board.history": ({ scope, limit, offset, query }) => boards.history({ scope: scope === undefined ? undefined : needId(scope, "scope"), limit: count(limit, 30, 1, 200), offset: count(offset, 0, 0, 100_000), query: optionalText(query, "query", 200) }),
				"board.open": ({ boardId, scope, view }) => boards.open(boardId, needId(scope, "scope"), look(view)),
				"board.delete"({ boardId }) { boards.delete(boardId); return { ok: true }; },
				"board.boxes": async () => ({ boxes: memory.info(await boxes()) }),
				"board.thumb": async ({ box }) => { setup.launch(); return { jpeg: await boards.thumb(needId(box, "box")) }; },
				async "board.removeBox"({ box }) {
					const id = needId(box, "box");
					const known = (await boxes()).find((m) => m.id === id);
					if (known?.origin !== "user") throw s.problem("not-found", { en: "Only boxes written for you can be removed.", pl: "Usunąć można tylko wizualizacje napisane dla Ciebie." });
					fs.rmSync(path.join(boxFolder, `${id}.py`), { force: true });
					await engine.reload();
					await memory.forgetBox(id);
					s.emit("board.library", { reason: "box-removed" });
					return { ok: true };
				},
				"board.graph": async () => memory.export(setup.ready() ? await catalog().catch(() => []) : []),
				async "board.prune"({ nodes, edges }) {
					const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string").slice(0, 2000) : []);
					await memory.prune(ids(nodes), ids(edges));
					return memory.export(setup.ready() ? await catalog().catch(() => []) : []);
				},
			},
			async dispose() {
				unlisten();
				withdraw?.();
				// The engine first: a request that hangs would hold up all the rest.
				await engine.stop();
				await Promise.all([setup.dispose(), boards.dispose()]);
				await engine.stop(); // whatever began to start meanwhile
			},
		};
	},
};
