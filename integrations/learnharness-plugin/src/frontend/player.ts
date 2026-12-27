import type { PluginUi } from "learnharness-plugin-api";
import type { Command } from "../shared/commands.ts";
import { isStopgap } from "../shared/picture.ts";
import type { Board, Params, Problem } from "../shared/types.ts";
import { mediaUrl, type Api } from "./api.ts";
import { asProblem, type BoardStore } from "./board-store.ts";
import { button, fill, h, type Life } from "./dom.ts";
import { t } from "./i18n.ts";
import { mountParams } from "./params.ts";
import { createPump } from "./pump.ts";
import { mountStage, speedText } from "./stage.ts";
import type { WidePanel } from "./wide-panel.ts";

/** The picture and everything that plays with it: transport, the sliders of the plan, back and forward,
 * compare. The same piece stands in the panel, on the board's page and in a lesson card,
 * and it is what fills the screen, so no large view ever loses the sliders. */
export function mountPlayer(root: HTMLElement, deps: {
	api: Api; ui: PluginUi; store: BoardStore;
	/** A lesson card is about one picture: it goes back through its versions, not to another board. */
	oneBoard?: boolean;
	/** Beside a lesson: the panel this stands in, which can be made wider. */
	wide?: WidePanel;
	quiet?(): boolean;
	/** Shown for the first time and finished already: play it all the same? */
	eager?(board: Board): boolean;
	/** Goes along into the full screen, for example the line to speak or type. */
	companion?(): HTMLElement | undefined;
	problem?(problem: Problem | undefined): void;
	/** The step on show changed. */
	onStep?(): void;
}, life: Life) {
	const { api, ui, store } = deps;
	const stageSlot = h("div", { class: "mfc-stage" }), controls = h("div", { class: "mfc-controls" });
	const back = button({ label: t("undoPicture"), icon: "undo", kind: "quiet", id: "back", title: t("undoPictureMore"), run: () => { const b = store.board; if (b) return change(() => api.call("board.back", { boardId: b.id, view: store.view })); } });
	const forward = button({ label: t("redoPicture"), icon: "redo", iconOnly: true, kind: "quiet", id: "forward", run: () => { const b = store.board; if (b) return change(() => api.call("board.forward", { boardId: b.id, view: store.view })); } });
	const compare = button({ label: t("compareBefore"), icon: "compare", kind: "quiet", id: "compare", run: toggleCompare });
	const changes = h("div", { class: "mfc-row mfc-changes" }, back, forward, compare);
	/** Right under the picture: that this is only a description so far. In a lesson card also that the picture has come; elsewhere the board says so itself. */
	const mark = h("p", { class: "mfc-hint mfc-stopgap", role: "status", hidden: true });
	let wasStopgap = "";
	const under = h("div", { class: "mfc-under" }, mark, controls, changes);
	const frame = h("div", { class: "mfc-player" }, stageSlot, under);
	root.append(frame); life.own(() => frame.remove());

	const tell = (problem: Problem | undefined) => deps.problem?.(problem);
	async function change(run: () => Promise<Board | null>): Promise<void> {
		tell(undefined);
		try { await store.change(run); } catch (error) { tell(asProblem(error)); }
	}
	/** The comparison is the picture that was asked for; there is no picture without it. */
	const comparedByPlan = () => stage.step?.comparedBy === "plan" || !!stage.step?.compare && !stage.step.comparedBy;
	async function toggleCompare() {
		const board = store.board, step = stage.step;
		if (board && step) await change(() => api.call("board.compare", { boardId: board.id, stepId: step.id, with: step.compare ? "nothing" : "before", view: store.view }));
	}

	const pump = createPump(
		(input: { boardId: string; stepId: string; params: Params; at: number }) => api.call("board.frame", { boardId: input.boardId, stepId: input.stepId, params: input.params, width: stage.width(), view: store.view }),
		(answer, input) => {
			if ("overtaken" in answer || stage.step?.id !== input.stepId) return;
			stage.showLive(mediaUrl(answer.jpeg, "image/jpeg"));
			root.dataset.frameMs = String(Math.round(performance.now() - input.at)); // Read by the latency check (O8).
			tell(undefined);
		},
		(error) => tell(asProblem(error)),
	);
	life.own(() => pump.stop());

	const { wide } = deps;
	/** Beside the lesson where there is room for both, else over the whole screen. */
	const resize = async () => { if (!await wide?.toggle() && !document.fullscreenElement) await fullScreen().catch(() => {}); };
	const bigger = wide && button({ label: t("bigger"), icon: "bigger", kind: "plain", id: "bigger", run: resize });
	if (wide && bigger) {
		const paintSize = () => bigger.set(wide.on ? { label: t("smaller"), icon: "smaller", title: t("smallerMore") } : { label: t("bigger"), icon: "bigger", title: t("biggerMore") });
		life.own(wide.onChange(paintSize)); paintSize();
	}
	let sliders: { life: Life; key: string; params: ReturnType<typeof mountParams>; stepId: string; still: number } | undefined;
	let made = false; // The stage reports its first step while it is still being made.
	const stage = mountStage(stageSlot, store, life, {
		onStep: () => { if (made) { paint(); deps.onStep?.(); } }, bigger, quiet: deps.quiet, eager: deps.eager, onFullScreen: fullScreen,
		fills: () => document.fullscreenElement === frame,
	});
	made = true;

	function paint() {
		const board = store.board, step = stage.step;
		// Sliders stay through a change; only another box or other words for them make new ones.
		const key = board && step ? JSON.stringify([board.id, step.id, step.box, step.controls ?? null]) : "";
		if (sliders?.key !== key) {
			sliders?.life.end(); sliders = undefined; fill(controls);
			if (board && step) {
				const own = life.child();
				const params = mountParams(controls, ui, own, step.manifest, step.params, step.controls, {
					drag: (values) => pump.push({ boardId: board.id, stepId: step.id, params: values, at: performance.now() }),
					async settle(values) {
						const now = store.board?.steps.find((s) => s.id === step.id);
						if (sliders) sliders.still = now?.still ?? 0;
						await change(() => api.call("board.set", { boardId: board.id, stepId: step.id, params: values, view: store.view }));
					},
				});
				sliders = { life: own, key, params, stepId: step.id, still: step.still };
			}
		} else if (sliders && step) {
			sliders.params.set(step.params);
			// The saved still has caught up with the values: the live frame can go.
			if (!sliders.params.touched && step.still > sliders.still && store.media(step.id).still?.n === step.still && !pump.busy) { sliders.still = step.still; stage.settleLive(); }
		}
		const stopgap = isStopgap(board), came = !!deps.oneBoard && !!board?.author?.shown && wasStopgap === board.id;
		if (stopgap) wasStopgap = board!.id;
		const said = stopgap ? t("onlyWords") : came ? t("onlyWordsGone") : "";
		if (mark.textContent !== said) mark.textContent = said;
		mark.hidden = !said; mark.classList.toggle("mfc-working", stopgap);
		back.hidden = !board?.back || !!deps.oneBoard && (board.version ?? 1) < 2; forward.hidden = !board?.forward;
		const byPlan = comparedByPlan();
		compare.hidden = byPlan || !step?.compare && !step?.comparable;
		forward.set({ iconOnly: !compare.hidden && !back.hidden });
		compare.set({ pressed: !!step?.compare, label: t(step?.compare ? "compareOff" : "compareBefore") });
		changes.hidden = back.hidden && forward.hidden && compare.hidden;
		under.hidden = !step;
	}
	life.own(store.onChange(paint));
	life.own(() => sliders?.life.end());
	paint();

	// ---------------------------------------------------------------- full screen
	async function fullScreen() {
		if (document.fullscreenElement) await document.exitFullscreen(); else await frame.requestFullscreen?.();
	}
	/** The line to speak and type moves into the full screen and back to its own place. */
	let home: Comment | undefined, idle = () => {};
	document.addEventListener("fullscreenchange", () => {
		const on = document.fullscreenElement === frame, line = deps.companion?.();
		frame.classList.toggle("mfc-full", on);
		if (on && line && !home) { home = document.createComment(""); line.replaceWith(home); frame.append(line); }
		else if (!on && home) { if (line) home.replaceWith(line); else home.remove(); home = undefined; }
		if (!on) { idle(); frame.classList.remove("mfc-idle"); }
		stage.look();
	}, { signal: life.signal });
	/** While a film runs and nothing is touched, only the picture stays. */
	const awake = () => {
		idle(); frame.classList.remove("mfc-idle");
		if (document.fullscreenElement === frame) idle = life.after(3000, () => { const film = frame.querySelector("video"); if (film && !film.paused && !frame.querySelector(":is(input:not([type=range]), textarea, [contenteditable]):focus, [data-testid=dictation-bar]")) frame.classList.add("mfc-idle"); });
	};
	for (const name of ["pointermove", "pointerdown", "keydown"] as const) frame.addEventListener(name, awake, { signal: life.signal });

	return {
		frame, stage, change,
		get step() { return stage.step; },
		/** What a sentence such as "cofnij" does. The words tell the learner what happened. */
		async command(what: Command): Promise<string> {
			const board = store.board;
			if (!board?.steps.length && what !== "stop") return t("noPictureYet");
			switch (what) {
				case "back": if (!board?.back) return t("nothingBefore"); await change(() => api.call("board.back", { boardId: board.id, view: store.view })); return "";
				case "forward": if (!board?.forward) return t("nothingAfter"); await change(() => api.call("board.forward", { boardId: board.id, view: store.view })); return "";
				case "compare": if (stage.step?.compare) return ""; if (!stage.step?.comparable) return t("nothingToCompare"); await toggleCompare(); return "";
				case "uncompare": if (comparedByPlan()) return t("comparisonStays"); if (stage.step?.compare) await toggleCompare(); return "";
				case "smaller": if (document.fullscreenElement) await document.exitFullscreen(); else if (wide?.on) await wide.toggle(); return "";
				case "fullscreen": if (!document.fullscreenElement) await fullScreen().catch(() => {}); return "";
				case "bigger": if (wide && !wide.on) await resize(); else if (!document.fullscreenElement) await fullScreen().catch(() => {}); return "";
				case "another": case "keep": return ""; // the board does these
				case "stop": if (board?.phase === "thinking" || board?.phase === "drawing") { await change(() => api.call("board.cancel", { scope: store.scope })); return ""; }
			}
			const did = stage.command(what);
			return did ? what === "slower" || what === "faster" || what === "normal" ? t("speedIs", { x: speedText(stage.speed) }) : "" : t("filmNotYet");
		},
	};
}
export type Player = ReturnType<typeof mountPlayer>;
