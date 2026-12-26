import type { PluginDictationHandle, PluginUi } from "learnharness-plugin-api";
import type { AskSource, Board, BoardSummary, Params, Problem } from "../shared/types.ts";
import { mediaUrl, type Api } from "./api.ts";
import { asProblem, openBoardStore, videoIsOld } from "./board-store.ts";
import { button, fill, h, type Life } from "./dom.ts";
import { pick, quoted, t, type WordKey } from "./i18n.ts";
import { mountParams } from "./params.ts";
import { createPump } from "./pump.ts";
import { mountSetup, openSetup } from "./setup.ts";
import { mountStage } from "./stage.ts";
import { chip, problemCard, type Shell } from "./ui.ts";

type AuthorAction = "accept" | "cancel" | "start";
export interface BoardView {
	focus(): void;
	/** Start or stop talking to the board. */
	talk(): void;
	ask(text: string, source: AskSource, more?: { about?: string; fresh?: boolean }): Promise<void>;
	show(steps: { box: string; params?: Params; caption?: string }[], title: string, source?: AskSource): Promise<void>;
	store: ReturnType<typeof openBoardStore>;
}

export function mountBoard(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell; scope: string }, life: Life): BoardView {
	const { api, ui, shell, scope } = deps;
	const store = openBoardStore(api, scope, life), setup = openSetup(api, life);

	// ---------------------------------------------------------------- say what you want to see
	const composerSlot = h("div", { class: "mfc-composer-shell" }), micSlot = h("div", { class: "mfc-mic" });
	const sayHint = h("span", { class: "mfc-hint" }, t("talkHint"));
	const dock = h("div", { class: "mfc-dock" }, composerSlot, h("div", { class: "mfc-dock-row" }, micSlot, sayHint));
	let draft = "", sending = false, spoken = false, problem: Problem | undefined;
	const setDraft = (value: string) => { draft = value; composer.update({ value, canSend: !!value.trim() }); };
	const composer = ui.mountComposer(composerSlot, {
		value: "", canSend: false, placeholder: t("boardAsk"),
		onChange(value) { setDraft(value); if (!value.trim()) spoken = false; },
		onSend: () => send(),
	}, { signal: life.signal });
	const mic: PluginDictationHandle = ui.mountDictation(micSlot, {
		// The app hands the words over once, when recording stops. That is the moment to draw.
		onTranscript(text) {
			setDraft(draft.trim() ? `${draft.trimEnd()} ${text}` : text); spoken = true;
			if (!sending) life.after(0, () => { if (spoken && !sending) void send(); });
		},
	}, { signal: life.signal });
	async function send() {
		if (sending) return;
		sending = true;
		try {
			try { await mic.finish(); } catch { return; } // The microphone control shows its own error.
			const text = draft.trim();
			if (!text) return;
			const source = spoken ? "dictated" : "typed";
			spoken = false; setDraft("");
			await ask(text, source);
			// Refused, not sent: the words must not be lost.
			if (problem && !draft) setDraft(text);
		} finally { sending = false; }
	}
	async function ask(text: string, source: AskSource, more: { about?: string; fresh?: boolean } = {}) {
		problem = undefined; pump.clear(); paint();
		try { await store.ask(text, source, more); } catch (error) { problem = asProblem(error); }
		paint();
	}
	async function change(run: () => Promise<Board>) {
		problem = undefined;
		try { await store.change(run); } catch (error) { problem = asProblem(error); }
		paint();
	}
	const show = (steps: { box: string; params?: Params; caption?: string }[], title: string, source: AskSource = "example") =>
		change(() => api.call("board.show", { scope, steps, title, source }));

	// ---------------------------------------------------------------- the picture and its sliders
	const setupSlot = h("div"), trouble = h("div"), empty = h("div", { class: "mfc-empty" });
	const title = h("h2", { class: "mfc-title" }), say = h("p", { class: "mfc-say" }), asked = h("p", { class: "mfc-asked" });
	const stageSlot = h("div", { class: "mfc-stage" }), author = h("div"), controls = h("div", { class: "mfc-controls" });
	const keep = button({ label: t("keep"), icon: "keep", kind: "plain", id: "keep", run: () => judge("kept") });
	const reject = button({ label: t("reject"), icon: "close", kind: "quiet", id: "reject", run: () => judge("rejected") });
	const sharper = button({ label: t("sharper"), icon: "sharper", iconOnly: true, kind: "quiet", id: "sharper", run: () => {
		const board = store.board, step = stage.step;
		if (board && step) return change(() => api.call("board.render", { boardId: board.id, stepId: step.id, quality: "good" }));
	} });
	const earlier = button({ label: t("earlier"), icon: "history", iconOnly: true, kind: "quiet", id: "history", run: openHistory });
	const again = button({ label: t("anotherWay"), icon: "refresh", kind: "plain", id: "again", run: () => { const b = store.board; if (b) return ask(b.asked || b.title, b.source === "dictated" ? "typed" : b.source, { fresh: true }); } });
	const facts = h("span", { class: "mfc-facts" });
	const actions = h("div", { class: "mfc-row mfc-actions" }, keep, reject, again, h("span", { class: "mfc-grow" }), sharper, earlier);
	const picture = h("div", { class: "mfc-picture" }, stageSlot);
	const side = h("div", { class: "mfc-side" }, title, say, author, controls, actions, facts);
	const body = h("div", { class: "mfc-board-body" }, picture, side);
	root.append(h("div", { class: "mfc-board" }, h("div", { class: "mfc-board-scroll" }, setupSlot, asked, trouble, empty, body), dock));

	mountSetup(setupSlot, setup, shell, life);
	const pump = createPump(
		(input: { boardId: string; stepId: string; params: Params; at: number }) => api.call("board.frame", { boardId: input.boardId, stepId: input.stepId, params: input.params, width: stage.width() }),
		(frame, input) => {
			if ("overtaken" in frame || stage.step?.id !== input.stepId) return;
			stage.showLive(mediaUrl(frame.jpeg, "image/jpeg"));
			root.dataset.frameMs = String(Math.round(performance.now() - input.at)); // Read by the latency check (O8).
			problem = undefined;
		},
		(error) => { problem = asProblem(error); paint(); },
	);
	life.own(() => pump.stop());

	let sliders: { life: Life; key: string; params: ReturnType<typeof mountParams>; stepId: string; still: number } | undefined;
	let stageReady = false; // The stage reports its first step while it is still being made.
	const stage = mountStage(stageSlot, store, life, { onStep: () => { if (stageReady) paintSliders(); } });
	stageReady = true;
	function paintSliders() {
		const board = store.board, step = stage.step;
		const key = board && step ? `${board.id}/${step.id}/${step.box}` : "";
		if (sliders?.key !== key) {
			sliders?.life.end(); sliders = undefined; fill(controls);
			if (!board || !step) return;
			const own = life.child();
			const params = mountParams(controls, ui, own, step.manifest, step.params, {
				drag: (values) => pump.push({ boardId: board.id, stepId: step.id, params: values, at: performance.now() }),
				async settle(values) {
					const now = store.board?.steps.find((s) => s.id === step.id);
					if (sliders) sliders.still = now?.still ?? 0;
					await change(() => api.call("board.set", { boardId: board.id, stepId: step.id, params: values }));
				},
			});
			sliders = { life: own, key, params, stepId: step.id, still: step.still };
		} else if (sliders && step) {
			sliders.params.set(step.params);
			// The saved still has caught up with the values: the live frame can go.
			if (!sliders.params.touched && step.still > sliders.still && store.media(step.id).still?.n === step.still && !pump.busy) { sliders.still = step.still; stage.settleLive(); }
		}
	}

	async function judge(verdict: "kept" | "rejected") {
		const board = store.board;
		if (!board) return;
		await change(() => api.call("board.judge", { boardId: board.id, verdict: board.verdict === verdict ? null : verdict }));
	}
	async function openHistory() {
		let boards: BoardSummary[] = [];
		try { boards = (await api.call("board.history", { scope, limit: 12 })).boards; } catch (error) { problem = asProblem(error); paint(); return; }
		if (life.over) return;
		boards = boards.filter((b) => b.id !== store.board?.id);
		ui.openMenu(earlier, { label: t("earlier"), items: boards.length ? boards.map((b) => ({ key: b.id, label: b.title || b.asked, onSelect: () => change(() => api.call("board.open", { boardId: b.id, scope })) }))
			: [{ key: "none", label: t("noEarlier"), disabled: true, onSelect() {} }] }, { signal: life.signal });
	}

	/** The order to the model that writes the box: English and long, so it waits behind one line. */
	const spec = (missing: string) => h("details", { class: "mfc-details" }, h("summary", {}, t("missingIs")), h("p", { class: "mfc-hint" }, missing));
	function paintAuthor(board: Board | null) {
		const job = board?.author;
		if (!board || !job || job.state === "cancelled") {
			// "cancelled" also means: what is missing is known, and nobody has started on it.
			fill(author, board && board.fit !== "exact" && board.phase === "ready" && board.steps.length > 0 && h("div", { class: "mfc-notice" }, h("p", {}, t(board.fit === "none" ? "fitNone" : "fitStretch")),
				job && spec(job.missing), job && h("div", { class: "mfc-row" }, button({ label: t("makeBox"), kind: "quiet", icon: "box", id: "make-box", run: () => act("start") }))));
			return;
		}
		const offer = (label: WordKey, action: AuthorAction, kind: "primary" | "quiet") => button({ label: t(label), kind, id: `author-${action}`, run: () => act(action) });
		if (job.state === "ready" && job.box) fill(author, h("div", { class: "mfc-notice mfc-notice-ready" }, h("p", {}, h("strong", {}, t("boxReady", { box: pick(job.box.title) })), ` ${pick(job.box.says)}`), h("div", { class: "mfc-row" }, offer("showBox", "accept", "primary"), offer("notNow", "cancel", "quiet"))));
		else if (job.state === "failed") fill(author, h("div", { class: "mfc-notice" }, h("p", {}, t("boxFailed")), job.error && h("p", { class: "mfc-hint" }, job.error), h("div", { class: "mfc-row" }, offer("tryAgain", "start", "quiet"))));
		else if (job.state === "ready") fill(author);
		else fill(author, h("div", { class: "mfc-notice mfc-working", role: "status" }, h("p", {}, t("boxMaking")), h("p", { class: "mfc-hint" }, t(`box-${job.state}`, { n: job.attempt })), spec(job.missing), h("div", { class: "mfc-row" }, offer("cancel", "cancel", "quiet"))));
	}
	function act(action: AuthorAction) { const board = store.board; if (board) return change(() => api.call("board.author", { boardId: board.id, action })); }

	const examples = h("div", { class: "mfc-examples" });
	fill(empty, h("h2", { class: "mfc-title" }, t("boardEmpty")), h("p", { class: "mfc-hint" }, t("boardEmptyMore")), examples);
	for (const key of ["example1", "example2", "example3"] as const) examples.append(h("button", { type: "button", class: "mfc-example", on: { click: () => void ask(t(key), "example") } }, t(key)));

	let authorShape = "", troubleShape = "";
	function paint() {
		const board = store.board, ready = !setup.status || setup.status.state === "ready" || setup.status.state === "unknown";
		const has = !!board && (board.steps.length > 0 || board.phase === "thinking" || board.phase === "drawing");
		root.classList.toggle("mfc-has-board", has);
		empty.hidden = has || !store.loaded || !ready || !!store.trouble;
		body.hidden = !has; dock.hidden = !ready;
		const wrong = problem ?? store.trouble ?? (board?.phase === "failed" ? board.problem : undefined), shape = JSON.stringify([wrong, board?.asked]);
		if (shape !== troubleShape) {
			troubleShape = shape;
			fill(trouble, wrong && problemCard(shell, wrong, store.trouble && !problem ? store.reload : board?.phase === "failed" && board.asked && !problem ? () => ask(board.asked, "typed") : undefined));
		}
		const busy = board?.phase === "thinking";
		asked.textContent = board?.asked && board.source !== "example" && (busy || board.asked.toLowerCase() !== board.title.toLowerCase()) ? quoted(board.asked) : ""; asked.hidden = !asked.textContent;
		title.textContent = busy ? "" : board?.title ?? ""; title.hidden = !title.textContent;
		say.textContent = busy ? "" : board?.say ?? ""; say.hidden = !say.textContent;
		const done = !!board && !busy && board.steps.length > 0;
		actions.hidden = !board; for (const node of [keep, reject]) node.hidden = !done;
		again.hidden = !done || board?.verdict !== "rejected";
		keep.set({ pressed: board?.verdict === "kept", label: t(board?.verdict === "kept" ? "kept" : "keep") });
		reject.set({ pressed: board?.verdict === "rejected" });
		sharper.hidden = !done || !stage.step || stage.step.films.wide.state !== "ready" || videoIsOld(stage.step);
		facts.replaceChildren(...(done ? [board.planBy === "graph" ? chip(t("fromMemory"), t("fromMemoryMore")) : "", ...board.steps.map((s) => chip(pick(s.manifest.title), pick(s.manifest.says)))].filter(Boolean) : []));
		const jobShape = JSON.stringify([board?.id, board?.author, board?.fit, board?.phase]);
		if (jobShape !== authorShape) { authorShape = jobShape; paintAuthor(board); }
		controls.hidden = !done; controls.inert = busy;
		paintSliders();
	}
	life.own(store.onChange(paint));
	life.own(setup.onChange(paint));
	life.own(() => sliders?.life.end());
	paint();

	return {
		store, ask, show,
		focus() { composerSlot.querySelector<HTMLElement>('[contenteditable], textarea')?.focus(); },
		talk() { mic.toggle(); },
	};
}
