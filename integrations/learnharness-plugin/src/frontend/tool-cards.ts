import type { PluginFrontendContext, PluginToolRenderProps } from "learnharness-plugin-api";
import { TOOL, type ToolDetails, type ToolName } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem, openBoardStore } from "./board-store.ts";
import { creditLines } from "./credit.ts";
import { button, fill, h, icon, Life } from "./dom.ts";
import type { IconName } from "./icons.ts";
import { t, type WordKey } from "./i18n.ts";
import { mountPlayer } from "./player.ts";
import { problemCard, type Shell } from "./ui.ts";
import { mountWords } from "./words.ts";

/** How our tools look inside the lesson. `openBoard` shows the board beside it. */
export function registerToolCards(ctx: PluginFrontendContext, api: Api, shell: Shell, openBoard: () => void): void {
	const register = <K extends ToolName>(toolName: K, sign: IconName, name: WordKey, draw: (body: HTMLElement, out: ToolDetails[K], life: Life, headline: (text: string) => void) => void) => {
		ctx.registerToolRenderer({ toolName, mount(container, tool) {
			const life = new Life(tool.signal), input = (tool.input ?? {}) as Record<string, unknown>;
			const text = h("span", { class: "mfc-tool-text" }), body = h("div", { class: "mfc-tool-body" });
			const root = h("div", { class: "mfc mfc-tool", data: { tool: toolName } }, h("div", { class: "mfc-tool-head" }, icon(sign), text), body);
			const asked = [input.request, input.question, input.query, input.title].find((v): v is string => typeof v === "string") ?? "";
			const headline = (value: string) => { text.textContent = value; };
			headline(asked ? `${t(name)}: ${asked}` : t(name));
			container.append(root);
			if (tool.state === "input-streaming" || tool.state === "input-available") root.classList.add("mfc-working");
			else if (tool.state === "output-error") fill(body, h("p", { class: "mfc-hint" }, tool.errorText || t("toolFailed")));
			else if (isDetails(tool)) {
				const out = tool.output as ToolDetails[K];
				if (out.problem) fill(body, problemCard(shell, out.problem)); else draw(body, out, life, headline);
			}
			return () => { life.end(); root.remove(); };
		} });
	};
	/** Results that need a look only now and then: one line that opens. */
	const folded = (body: HTMLElement, label: string, rows: { title: string; text: string; more?: string }[]) => {
		if (!rows.length) { fill(body, h("p", { class: "mfc-hint" }, t("nothingFound"))); return; }
		fill(body, h("details", { class: "mfc-details" }, h("summary", {}, label), h("ul", { class: "mfc-hits" }, ...rows.map((r) => h("li", {}, h("strong", {}, r.title), r.more && h("span", { class: "mfc-hint mfc-path" }, r.more), h("p", {}, r.text))))));
	};

	register(TOOL.show, "board", "toolShow", (body, out, life, headline) => {
		headline(out.title);
		const stageSlot = h("div", { class: "mfc-picture" }), wrong = h("div"), credit = h("div"), row = h("div", { class: "mfc-row" });
		if (out.boardId) stageSlot.dataset.showsBoard = out.boardId;
		// The tool's answer keeps the first words; once they are corrected, the board has the right ones.
		const words = mountWords(life, headline); words.paint({ id: out.boardId ?? "", title: out.title, say: out.say, steps: out.boxes });
		fill(body, stageSlot, wrong, words.root, credit, row);
		const store = openBoardStore(api, out.scope, life);
		let stage: Life | undefined;
		const paint = () => {
			// The board has moved on since: this card keeps its words and offers the picture back.
			const mine = !!store.board && store.board.id === out.boardId;
			if (mine && !stage) { stage = life.child(); mountPlayer(stageSlot, { api, ui: ctx.ui, store, oneBoard: true, eager: (board) => Date.now() - Date.parse(board.updatedAt) < 60_000, problem: (problem) => fill(wrong, problem && problemCard(shell, problem)) }, stage); }
			if (!mine && stage) { stage.end(); stage = undefined; fill(stageSlot); }
			stageSlot.hidden = !mine;
			// Drawn beside the learner's own picture: taking it over is their choice, and theirs stays in history.
			const own = out.scope.replace(/\.tutor$/, ""), beside = own !== out.scope;
			fill(row, button({ label: t(!mine ? "bringBack" : beside ? "takeBoard" : "openBoard"), icon: "board", kind: "plain", async run() {
				if (out.boardId && beside) { try { await api.call("board.open", { boardId: out.boardId, scope: own, view: "compact" }); } catch (error) { fill(wrong, problemCard(shell, asProblem(error))); return; } }
				else if (!mine && out.boardId) await store.change(() => api.call("board.open", { boardId: out.boardId!, scope: out.scope, view: store.view }));
				openBoard();
			} }));
		};
		let was: boolean | undefined;
		const check = () => { const mine = store.board?.id === out.boardId; if (mine) { words.paint(store.board); fill(credit, ...creditLines(store.board!.steps.map((s) => s.manifest))); } if (store.loaded && mine !== was) { was = mine; paint(); } };
		life.own(store.onChange(check)); check();
	});
	register(TOOL.lookup, "search", "toolLookup", (body, out) => folded(body, t("foundN", { n: out.hits.length }), out.hits.map((x) => ({ title: x.title, text: x.excerpt, more: x.from }))));
	register(TOOL.search, "search", "toolSearch", (body, out) => folded(body, t("foundN", { n: out.notes.length }), out.notes.map((n) => ({ title: n.title, text: n.excerpt, more: n.tags.map((tag) => `#${tag}`).join(" ") }))));
	register(TOOL.read, "search", "toolRead", (body, out, _life, headline) => { headline(`${t("toolRead")}: ${out.title}`); if (out.tags.length) fill(body, h("p", { class: "mfc-hint" }, out.tags.map((tag) => `#${tag}`).join(" "))); });
	register(TOOL.save, "save", "toolSave", (body, out, _life, headline) => { headline(`${t(out.duplicate ? "toolSavedAlready" : "toolSaved")}: ${out.title}`); fill(body); });
}
/** An older transcript, or a host error, can carry anything here. */
const isDetails = (tool: PluginToolRenderProps): boolean => !!tool.output && typeof tool.output === "object" && !Array.isArray(tool.output);
