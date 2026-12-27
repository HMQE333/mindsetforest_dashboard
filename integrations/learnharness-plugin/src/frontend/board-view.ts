import type { PluginUi } from "learnharness-plugin-api";
import { commandIn } from "../shared/commands.ts";
import { tutorScope, type AskSource, type Board, type Params, type Problem } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem, filmOf, openBoardStore, videoIsOld } from "./board-store.ts";
import { button, fill, h, icon, type Life } from "./dom.ts";
import { mountHistory } from "./history.ts";
import { pick, quoted, t, type WordKey } from "./i18n.ts";
import type { Lesson } from "./lesson.ts";
import { keep as keepLocal, recall } from "./local.ts";
import { mountPlayer } from "./player.ts";
import { mountSetup, openSetup } from "./setup.ts";
import { waited } from "./stage.ts";
import { chip, problemCard, type Shell } from "./ui.ts";
import { mountVoice } from "./voice.ts";

type AuthorAction = "accept" | "cancel" | "start";
/** The large window of one page, which shows the same board. */
export interface BigWindow { open(): void; close(): void; readonly isOpen: boolean; onChange(listener: () => void): () => void }
export interface BoardView {
	focus(): void;
	/** Start or stop talking to the board. */
	talk(): void;
	ask(text: string, source: AskSource, more?: { about?: string; fresh?: boolean }): Promise<void>;
	show(steps: { box: string; params?: Params; caption?: string }[], title: string, source?: AskSource): Promise<void>;
	store: ReturnType<typeof openBoardStore>;
	/** Undefined until the engine's state is known. */
	readonly engineReady: boolean | undefined;
	onChange(listener: () => void): () => void;
}

export function mountBoard(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell; scope: string; /** "window": only picture, controls and the line to speak. */ place: "panel" | "page" | "window"; big?: BigWindow; lesson?(): Lesson | undefined }, life: Life): BoardView {
	const { api, ui, shell, scope, place, big } = deps, small = place === "window";
	const store = openBoardStore(api, scope, life, { view: place === "page" ? "wide" : "compact" }), setup = openSetup(api, life);

	// ---------------------------------------------------------------- say what you want to see
	const composerSlot = h("div", { class: "mfc-composer-shell" }), echo = h("p", { class: "mfc-echo", role: "status", hidden: true });
	let draft = "", sending = false, spoken = false, problem: Problem | undefined, hushed = "", quietEcho = () => {};
	const setDraft = (value: string) => { draft = value; composer.update({ value, canSend: !!value.trim() }); };
	const composer = ui.mountComposer(composerSlot, {
		value: "", canSend: false, placeholder: t("boardAsk"),
		onChange(value) { setDraft(value); if (!value.trim()) spoken = false; },
		onSend: () => send(), onStop: () => cancel(),
	}, { signal: life.signal });
	const voice = mountVoice({ ui, onText(text) {
		// The app hands the words over once, when recording stops. That is the moment to draw.
		setDraft(draft.trim() ? `${draft.trimEnd()} ${text}` : text); spoken = true;
		if (!sending) life.after(0, () => { if (spoken && !sending) void send(); });
	} }, life);
	const dock = h("div", { class: "mfc-dock" }, echo, voice.card, h("div", { class: "mfc-dock-row" }, composerSlot, voice.root), voice.under);
	const say1 = (text: string) => { echo.textContent = text; echo.hidden = !text; quietEcho(); if (text) quietEcho = life.after(4000, () => { echo.hidden = true; }); };
	async function send() {
		if (sending) return;
		sending = true;
		try {
			try { await voice.finish(); } catch { return; } // The card above the line says what is wrong.
			const text = draft.trim();
			if (!text) return;
			const source = spoken ? "dictated" : "typed";
			spoken = false; setDraft("");
			// "wolniej", "cofnij": a button said aloud. "inaczej" goes on, the backend plans afresh.
			const command = commandIn(text);
			if (command && command !== "another") { say1(await player.command(command)); return; }
			await ask(text, source);
			// Refused, not sent: the words must not be lost.
			if (problem && !draft) setDraft(text);
		} finally { sending = false; }
	}
	async function ask(text: string, source: AskSource, more: { about?: string; fresh?: boolean } = {}) {
		problem = undefined; say1(""); hideEarlier(); paint();
		try { await store.ask(text, source, more); } catch (error) { problem = asProblem(error); }
		paint();
	}
	const cancel = async () => { await change(() => api.call("board.cancel", { scope })); };
	async function change(run: () => Promise<Board | null>) {
		problem = undefined;
		try { await store.change(run); } catch (error) { problem = asProblem(error); }
		paint();
	}
	const show = (steps: { box: string; params?: Params; caption?: string }[], title: string, source: AskSource = "example") => { hideEarlier(); return change(() => api.call("board.show", { scope, steps, title, source, view: store.view })); };

	// ---------------------------------------------------------------- the picture, its sliders, its words
	const setupSlot = h("div"), trouble = h("div"), tutorLine = h("div"), empty = h("div", { class: "mfc-empty" }), away = h("div", { class: "mfc-away" }), nearby = h("div");
	const title = h("h2", { class: "mfc-title mfc-title-small" }), say = h("p", { class: "mfc-say" }), asked = h("div"), author = h("div"), facts = h("span", { class: "mfc-facts" });
	const before = h("p", { class: "mfc-before", hidden: true }, t("pictureBefore"));
	let long = place === "page";
	const moreWords = h("button", { type: "button", class: "mfc-link", on: { click: () => { long = !long; paint(); } } });
	const words = h("div", { class: "mfc-words" }, title, say, facts, moreWords);
	const keep = button({ label: t("good"), icon: "good", kind: "plain", id: "keep", title: t("goodMore"), run: () => judge("kept") });
	const again = button({ label: t("anotherWay"), icon: "refresh", kind: "plain", id: "again", title: t("anotherWayMore"), run: otherWay });
	const earlier = button({ label: t("earlier"), icon: "history", iconOnly: true, kind: "quiet", id: "history", run: () => { if (sheet.hidden) showEarlier(); else hideEarlier(); } });
	const menu = button({ label: t("moreActions"), icon: "more", iconOnly: true, kind: "quiet", id: "more", run: openMenu });
	const actions = h("div", { class: "mfc-row mfc-actions" }, keep, again, earlier, menu);
	const picture = h("div", { class: "mfc-picture" });
	const side = h("div", { class: "mfc-side" }, author, words, asked, actions);
	const body = h("div", { class: "mfc-board-body" }, h("div", { class: "mfc-main" }, before, picture, nearby), side);
	const sheetList = h("div"), sheet = h("div", { class: "mfc-sheet", hidden: true, role: "region", aria: { label: t("earlier") } }, h("div", { class: "mfc-section-title" }, h("h3", {}, t("earlier")), button({ label: t("close"), icon: "close", iconOnly: true, kind: "quiet", id: "close-earlier", run: () => { hideEarlier(); earlier.focus(); } })), sheetList);
	const scroll = h("div", { class: "mfc-board-scroll" }, setupSlot, trouble, tutorLine, away, empty, body);
	root.append(h("div", { class: `mfc-board mfc-board-${place}` }, scroll, sheet, dock));

	mountSetup(setupSlot, setup, shell, life);
	/** The same picture runs in the lesson card already: one film at a time. */
	const inLesson = () => store.board?.source === "teacher" && [...document.querySelectorAll<HTMLElement>("[data-shows-board]")].some((card) => card.dataset.showsBoard === store.board?.id && card.getClientRects().length > 0);
	const player = mountPlayer(picture, { api, ui, store, fills: small, quiet: inLesson, ...(small ? { eager: () => true } : {}), companion: () => dock, problem: (next) => { problem = next; paint(); }, onStep: () => paint(), ...(big ? { bigger: () => big.open() } : {}) }, life);

	async function judge(verdict: "kept" | "rejected") {
		const board = store.board;
		if (board) await change(() => api.call("board.judge", { boardId: board.id, verdict: board.verdict === verdict ? null : verdict }));
	}
	async function otherWay() {
		const board = store.board;
		if (!board) return;
		if (board.verdict !== "rejected") await judge("rejected");
		if (!problem) await ask(board.asked || board.title, board.source === "dictated" || board.source === "teacher" ? "typed" : board.source, { fresh: true });
	}
	function openMenu() {
		const board = store.board, step = player.step;
		ui.openMenu(menu, { label: t("moreActions"), items: [
			{ key: "sharper", label: t("sharper"), disabled: !step || filmOf(step, store.view).state !== "ready" || videoIsOld(step, store.view), onSelect: () => { if (board && step) return change(() => api.call("board.render", { boardId: board.id, stepId: step.id, quality: "good", view: store.view })); } },
			...(board?.asked ? [{ key: "words", label: t("wordsBack"), onSelect: () => wordsBack(board.asked) }] : []),
		] }, { signal: life.signal });
	}
	function wordsBack(text: string) { setDraft(text); focus(); }

	const history = mountHistory(sheetList, { api, shell, scope, view: () => store.view, current: () => store.board?.id, open(id) { hideEarlier(); void change(() => api.call("board.open", { boardId: id, scope, view: store.view })); } }, life);
	function showEarlier() { sheet.hidden = false; scroll.hidden = true; earlier.set({ pressed: true }); history.open(); history.focus(); }
	function hideEarlier() { if (sheet.hidden) return; sheet.hidden = true; scroll.hidden = false; earlier.set({ pressed: false }); }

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

	// ---------------------------------------------------------------- nothing asked yet: offer what the lesson is about
	let offered = "";
	function paintEmpty() {
		const lesson = deps.lesson?.(), topics = lesson?.topics.slice(0, 2) ?? [], shape = JSON.stringify([lesson?.title, !!lesson?.now, topics]);
		if (shape === offered) return;
		offered = shape;
		const example = (text: string, run: () => void) => h("button", { type: "button", class: "mfc-example", on: { click: run } }, text);
		const generic = lesson && (lesson.now || topics.length) ? ["example1"] as const : ["example1", "example2", "example3"] as const;
		fill(empty, h("h2", { class: "mfc-title" }, t("boardEmpty")), !small && h("p", { class: "mfc-hint" }, t("boardEmptyMore")),
			lesson?.now && button({ label: t("showLessonNow"), icon: "board", kind: "primary", id: "show-lesson", run: () => { const fresh = deps.lesson?.() ?? lesson; return ask(t("showLessonNow"), "selection", { about: fresh.now }); } }),
			h("div", { class: "mfc-examples" }, ...topics.map((topic) => example(topic, () => void ask(topic, "example", { about: `${lesson!.title}: ${topic}`.slice(0, 150) }))), ...generic.map((key) => example(t(key), () => void ask(t(key), "example")))));
	}

	// ---------------------------------------------------------------- the tutor draws beside the learner's own picture
	if (place === "panel") {
		const theirs = tutorScope(scope);
		let drew: Board | null = null, passed = recall(`tutor-seen:${scope}`) ?? "";
		const pass = (id: string) => { passed = id; keepLocal(`tutor-seen:${scope}`, id); };
		const look = async () => { try { drew = await api.call("board.get", { scope: theirs, view: "wide" }); } catch { drew = null; } if (!life.over) paintTutor(); };
		const paintTutor = () => {
			const b = drew, mine = store.board;
			fill(tutorLine, !!b?.steps.length && b.id !== passed && b.id !== mine?.id && b.updatedAt > (mine?.updatedAt ?? "") && h("div", { class: "mfc-tutor", role: "status" }, h("span", {}, t("tutorDrew", { title: b.title })),
				button({ label: t("showHere"), kind: "quiet", id: "tutor-here", async run() { pass(b.id); await change(() => api.call("board.open", { boardId: b.id, scope, view: store.view })); paintTutor(); } }),
				button({ label: t("close"), icon: "close", iconOnly: true, kind: "quiet", run() { pass(b.id); paintTutor(); } })));
		};
		life.own(api.on("board.changed", (hint) => { if (hint.scope === theirs && (hint.boardId !== drew?.id || hint.phase !== drew?.phase)) void look(); }));
		// Once the learner works on their own picture again, the line has done its work.
		let shown = ""; life.own(store.onChange(() => { const now = `${store.board?.id}/${store.board?.updatedAt}`; if (now !== shown) { shown = now; paintTutor(); } }));
		void look();
	}
	if (big) {
		const paintAway = () => { fill(away, big.isOpen && h("p", {}, t("inWindow")), big.isOpen && h("div", { class: "mfc-row" }, button({ label: t("windowBack"), kind: "plain", icon: "board", id: "window-back", run: () => big.close() }), button({ label: t("windowShow"), kind: "quiet", run: () => big.open() }))); paint(); };
		life.own(big.onChange(paintAway)); life.after(0, paintAway);
	}

	let authorShape = "", troubleShape = "", nearShape = "", askedShape = "", ticking = () => {};
	function paint() {
		const board = store.board, ready = !setup.status || setup.status.state === "ready" || setup.status.state === "unknown", elsewhere = !!big?.isOpen;
		const thinking = board?.phase === "thinking", working = thinking || board?.phase === "drawing", has = !!board && (board.steps.length > 0 || working);
		root.classList.toggle("mfc-has-board", has);
		away.hidden = !elsewhere;
		empty.hidden = has || !store.loaded || !ready || !!store.trouble || elsewhere;
		if (!empty.hidden) paintEmpty();
		body.hidden = !has || elsewhere; dock.hidden = !ready || elsewhere; if (elsewhere) hideEarlier();
		composer.update({ busy: working });

		const wrong = problem ?? store.trouble ?? (working ? undefined : board?.problem), shape = JSON.stringify([wrong, board?.asked, board?.phase]), failedAsk = !!board?.problem && !working && !problem && !store.trouble;
		if (shape !== troubleShape) {
			troubleShape = shape;
			const close = failedAsk && !!board?.steps.length || !!problem;
			fill(trouble, wrong && shape !== hushed && !elsewhere && h("div", { class: "mfc-failed-ask" }, failedAsk && board!.asked && h("p", { class: "mfc-asked" }, quoted(board!.asked)),
				problemCard(shell, wrong, store.trouble && !problem ? store.reload : failedAsk && board!.asked ? () => ask(board!.asked, "typed") : undefined, close ? () => { hushed = shape; problem = undefined; troubleShape = ""; fill(trouble); paint(); } : undefined)));
		}
		if (shape === hushed) fill(trouble);
		before.hidden = !(failedAsk && board?.steps.length);

		// The words of the picture shown. They stay while a change is thought about.
		title.textContent = board?.steps.length ? board.title : ""; title.hidden = !title.textContent;
		const only = board?.steps.length === 1 ? board.steps[0]!.caption : "", text = board?.steps.length ? board.say || only : "";
		say.replaceChildren(...(text ? [board?.moved ? h("span", { class: "mfc-hint" }, `${t("firstSetting")} `) : "", text, long && only && only !== text ? h("span", { class: "mfc-only" }, only) : ""].filter(Boolean) : [])); say.hidden = !text;
		words.classList.toggle("mfc-words-short", !long); words.hidden = title.hidden && say.hidden;
		moreWords.textContent = t(long ? "less" : "moreWords"); moreWords.hidden = place === "page"; moreWords.setAttribute("aria-expanded", String(long));
		facts.hidden = !long; if (long) facts.replaceChildren(...(board && !working ? [board.planBy === "graph" ? chip(t("fromMemory"), t("fromMemoryMore")) : "", ...board.steps.map((s) => chip(pick(s.manifest.title), pick(s.manifest.says)))].filter(Boolean) : []));
		// The question itself: while it is worked on, and after dictation, where a word can be misheard.
		const line = board?.asked && !failedAsk && (thinking || board.source === "dictated") ? board.asked : "";
		if (line !== askedShape) { askedShape = line; fill(asked, !!line && h("button", { type: "button", class: "mfc-asked", title: t("wordsBack"), data: { id: "asked" }, on: { click: () => wordsBack(line) } }, h("span", {}, quoted(line)), icon("edit"))); }

		const done = !!board?.steps.length;
		words.inert = false; actions.hidden = !board || small; for (const node of [keep, again, menu]) node.hidden = !done; for (const node of [keep, again]) node.set({ disabled: working });
		keep.set({ pressed: board?.verdict === "kept", label: t(board?.verdict === "kept" ? "kept" : "good") });
		side.hidden = small && !author.childElementCount;
		const seconds = thinking ? waited(board?.since) : 0, near = seconds >= 15 ? board?.nearby ?? [] : [], nearNow = JSON.stringify([near, thinking && !done]);
		ticking(); if (thinking) ticking = life.after(1000, paint);
		if (nearNow !== nearShape) {
			nearShape = nearNow;
			fill(nearby, near.length > 0 && h("div", { class: "mfc-notice" }, h("p", {}, t("slowPlan")), h("div", { class: "mfc-row" }, ...near.map((n) => button({ label: pick(n.title), kind: "plain", icon: "board", run: () => show([{ box: n.box }], pick(n.title)) })))));
		}
		const jobShape = JSON.stringify([board?.id, board?.author, board?.fit, board?.phase]);
		if (jobShape !== authorShape && !working) { authorShape = jobShape; paintAuthor(board); }
		for (const listener of [...listeners]) listener();
	}
	const listeners = new Set<() => void>();
	life.own(store.onChange(paint));
	life.own(setup.onChange(paint));
	paint();
	function focus() { composerSlot.querySelector<HTMLElement>('[contenteditable], textarea')?.focus(); }

	return {
		store, ask, show, focus,
		get engineReady() { const s = setup.status?.state; return s === undefined || s === "unknown" ? undefined : s === "ready"; },
		onChange(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
		talk() { voice.toggle(); },
	};
}
