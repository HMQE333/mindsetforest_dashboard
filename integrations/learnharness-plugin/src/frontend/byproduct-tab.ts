import type { PluginUi } from "learnharness-plugin-api";
import type { ByproductItem, ByproductState, Problem, SaveTarget, WishKind, Wishes } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { button, fill, h, type Life } from "./dom.ts";
import { t } from "./i18n.ts";
import { createReader } from "./pump.ts";
import { chip, loadingLine, problemCard, sectionTitle, type Shell } from "./ui.ts";

export const KINDS: WishKind[] = ["video-idea", "metaphor", "story", "anecdote", "memory-palace", "mnemonic", "question", "custom"];

/** Pinned first, then by kind in the order of KINDS; newest first inside a group (as they arrive). */
export function grouped(items: readonly ByproductItem[]): { key: "pinned" | WishKind; items: ByproductItem[] }[] {
	const live = items.filter((i) => i.state !== "dismissed"), pinned = live.filter((i) => i.state === "pinned");
	return [{ key: "pinned" as const, items: pinned }, ...KINDS.map((key) => ({ key, items: live.filter((i) => i.kind === key && i.state !== "pinned") }))].filter((g) => g.items.length);
}

const listeners = new Set<(wishes: Wishes) => void>();
/** Saved anywhere on this page. The backend tells only lessons about it. */
export const onWishes = (listener: (wishes: Wishes) => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** What to collect. Used here and on the settings page. */
export function mountWishes(root: HTMLElement, deps: { api: Api; shell: Shell }, life: Life, options: { first?: boolean; onSaved?(wishes: Wishes): void } = {}) {
	const { api, shell } = deps;
	/** A choice made while an answer is on its way wins over that answer. */
	let wishes: Wishes | undefined, edits = 0;
	const wrong = h("div"), saved = h("span", { class: "mfc-hint", role: "status" });
	async function save(change: Partial<Wishes>) {
		try { const edited = edits, next = await api.call("byproduct.wishes", { wishes: change }); if (edited === edits) apply(next); else wishes = next; fill(wrong); options.onSaved?.(wishes!); for (const listener of [...listeners]) listener(wishes!); saved.textContent = t("saved"); life.after(1500, () => { saved.textContent = ""; }); }
		catch (error) { fill(wrong, problemCard(shell, asProblem(error))); }
	}
	const chosen = new Set<WishKind>();
	const chips = h("div", { class: "mfc-choices", role: "group", aria: { label: t("collectWhat") } });
	const text = h("textarea", { class: "mfc-input", rows: 2, placeholder: t("wishesExample"), aria: { label: t("wishesText") } });
	const context = h("input", { type: "checkbox", checked: true });
	const now = (): Partial<Wishes> => ({ kinds: KINDS.filter((k) => chosen.has(k) || (k === "custom" && !!text.value.trim())), text: text.value.trim(), useContext: context.checked });
	const start = button({ label: t("collectStart"), kind: "primary", id: "collect-start", run: () => save({ ...now(), on: true }) });
	const cost = h("p", { class: "mfc-hint", hidden: true });
	const stop = button({ label: t("collectStop"), kind: "quiet", id: "collect-stop", run: () => save({ on: false }) });
	const update = () => { start.set({ disabled: !chosen.size && !text.value.trim() }); };
	const later = { stop: () => {} };
	const changed = () => { edits++; update(); if (!wishes?.on) return; later.stop(); later.stop = life.after(600, () => void save(now())); };
	text.addEventListener("input", changed); context.addEventListener("change", changed);
	for (const kind of KINDS.filter((k) => k !== "custom")) {
		const node = h("button", { type: "button", class: "mfc-choice", aria: { pressed: "false" }, data: { kind }, on: { click: () => { if (!chosen.delete(kind)) chosen.add(kind); node.setAttribute("aria-pressed", String(chosen.has(kind))); changed(); } } }, h("span", {}, t(`kind-${kind}`)));
		chips.append(node);
	}
	root.append(h("div", { class: "mfc-wishes" }, chips, text, h("label", { class: "mfc-check" }, context, h("span", {}, t("wishesContext"))), wrong, cost, h("div", { class: "mfc-row" }, start, stop, saved)));
	const apply = (w: Wishes) => {
		wishes = w; chosen.clear(); for (const k of w.kinds) if (k !== "custom") chosen.add(k);
		for (const node of chips.children) node.setAttribute("aria-pressed", String(chosen.has((node as HTMLElement).dataset.kind as WishKind)));
		if (document.activeElement !== text) text.value = w.text;
		context.checked = w.useContext; start.hidden = w.on; stop.hidden = !w.on; update();
	};
	stop.hidden = true; update();
	const read = async () => { try { apply(await api.call("byproduct.wishes", {})); } catch (error) { fill(wrong, problemCard(shell, asProblem(error), read)); } };
	/** What an hour of lesson costs, said before it is switched on and while it runs. */
	const price = (hourly: ByproductState["hourly"]) => { cost.hidden = !hourly; cost.textContent = hourly ? t("hourly", { n: hourly.passes, tokens: Math.max(1, Math.round(hourly.tokens / 1000)) }) : ""; };
	return { apply, read, price };
}

export function mountByproduct(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell; chatId?: string; /** Is this tab in front of the learner right now? */ looking(): boolean }, life: Life) {
	const { api, ui, shell, chatId } = deps;
	let state: ByproductState | undefined, pinned: ByproductItem[] | undefined, trouble: Problem | undefined;
	/** What was new when the learner came here keeps its mark until they leave. */
	const marked = new Set<string>();
	/** While the list is being read, new finds wait behind one line instead of pushing it down. */
	let held = 0, shown: ByproductState | undefined, wishesOpen = false, undo: ByproductItem | undefined;
	const wishSlot = h("div"), head = h("div"), list = h("div", { class: "mfc-finds" });
	root.append(head, wishSlot, list);
	const wishes = mountWishes(wishSlot, deps, life, { onSaved: () => { wishesOpen = false; void read(); } });
	if (!chatId) void wishes.read();

	const read = createReader(async () => {
		try {
			if (chatId) accept(await api.call("byproduct.get", { chatId }));
			else pinned = (await api.call("byproduct.pinned", { limit: 50 })).items;
			trouble = undefined;
		} catch (error) { trouble = asProblem(error); }
		if (!life.over) paint();
	});
	function accept(next: ByproductState, mine = false) {
		state = next; wishes.apply(next.wishes); wishes.price(next.hourly);
		const known = new Set(shown?.items.map((i) => i.id)), extra = next.items.filter((i) => !known.has(i.id)).length;
		if (!mine && shown?.items.length && extra && deps.looking()) { held = extra; shown = { ...next, items: next.items.filter((i) => known.has(i.id)) }; }
		else { held = 0; shown = next; }
	}
	async function look() {
		if (!chatId || !state) return;
		for (const i of state.items) if (i.state === "new") marked.add(i.id);
		if (state.fresh || state.items.some((i) => i.state === "new")) { try { accept(await api.call("byproduct.seen", { chatId }), true); } catch { /* The count stays; nothing is lost. */ } }
		paint();
	}
	life.own(api.on("byproduct.changed", (hint) => { if (hint.chatId === chatId) void read(); }));
	life.own(api.on("forest.changed", (hint) => { if (hint.hasKey) paint(); })); // "not connected" cards go
	life.own(api.onResync(() => void read()));
	void read();

	async function mark(item: ByproductItem, as: "pinned" | "seen" | "dismissed") {
		try {
			const next = await api.call("byproduct.mark", { chatId: item.chatId, itemId: item.id, as });
			undo = as === "dismissed" ? item : undefined;
			if (chatId) { accept(next, true); void look(); } else await read(); // all is on screen now, so all is seen
			if (undo) life.after(8000, () => { if (undo === item) { undo = undefined; paint(); } });
		} catch (error) { trouble = asProblem(error); }
		paint();
	}
	function find(item: ByproductItem): HTMLElement {
		const wrong = h("div");
		const save = async (to: SaveTarget, vault?: string) => {
			try {
				const next = await api.call("byproduct.save", { chatId: item.chatId, itemId: item.id, to, ...(vault ? { vault } : {}) });
				const swap = (all: ByproductItem[]) => all.map((i) => i.id === next.id ? next : i);
				if (shown) shown = { ...shown, items: swap(shown.items) }; if (pinned) pinned = swap(pinned);
				paint();
			} catch (error) {
				const problem = asProblem(error), vaults = problem.code === "no-vault" && !vault ? state?.vaults ?? [] : [];
				// A vault of a context is known already: one click chooses it and saves.
				fill(wrong, vaults.length ? h("div", { class: "mfc-notice", role: "status" }, h("p", {}, t("saveWhichVault")), h("div", { class: "mfc-row" }, ...vaults.map((v) => button({ label: t("saveToVault", { name: v.name }), title: v.folder, icon: "folder", kind: "plain", id: "save-vault-choice", run: () => save(to, v.folder) }))), h("p", { class: "mfc-hint" }, t("saveVaultLater")))
					: problemCard(shell, problem));
			}
		};
		const copy = button({ label: t("copy"), icon: "copy", iconOnly: true, kind: "quiet", async run() {
			try { await navigator.clipboard.writeText(`${item.title}\n\n${item.body}`); copy.set({ icon: "keep", label: t("copied") }); }
			catch { copy.set({ icon: "alert", label: t("copyFailed") }); }
			life.after(1500, () => copy.set({ icon: "copy", label: t("copy") }));
		} });
		const saveMenu = button({ label: t("saveTo"), icon: "save", iconOnly: true, kind: "quiet", run() {
			const done = new Set(item.saved?.map((s) => s.to));
			ui.openMenu(saveMenu, { label: t("saveTo"), items: [
				{ key: "obsidian", label: t(done.has("obsidian") ? "savedObsidian" : "toObsidian"), disabled: done.has("obsidian"), onSelect: () => save("obsidian") },
				{ key: "archive", label: t(done.has("archive") ? "savedArchive" : "toArchive"), disabled: done.has("archive"), onSelect: () => save("archive") },
			] }, { signal: life.signal });
		} });
		const isPinned = item.state === "pinned";
		return h("article", { class: "mfc-find", data: { item: item.id } },
			h("h4", {}, marked.has(item.id) && h("span", { class: "mfc-new", title: t("new") }), item.title), h("p", { class: "mfc-find-body" }, item.body),
			item.quote && h("blockquote", { title: t("fromLesson") }, item.quote),
			h("div", { class: "mfc-row mfc-find-end" }, item.anchorName && chip(item.anchorName, t("fromContext")), ...(item.saved ?? []).map((s) => chip(t(s.to === "obsidian" ? "inObsidian" : "inArchive"), s.where)), h("span", { class: "mfc-grow" }),
				button({ label: t(isPinned ? "unpin" : "pin"), icon: "pin", iconOnly: true, kind: "quiet", pressed: isPinned, run: () => mark(item, isPinned ? "seen" : "pinned") }), copy, saveMenu,
				button({ label: t("dismiss"), icon: "close", iconOnly: true, kind: "quiet", run: () => mark(item, "dismissed") })), wrong);
	}
	function paint() {
		if (!chatId) {
			wishSlot.hidden = false;
			fill(head, h("p", { class: "mfc-hint" }, t("byproductHome")));
			fill(list, trouble && problemCard(shell, trouble, read), !pinned ? !trouble && loadingLine() : pinned.length ? sectionTitle(t("pinnedAll")) : h("p", { class: "mfc-hint" }, t("pinnedNone")), ...(pinned ?? []).map(find));
			return;
		}
		if (!shown || !state) { wishSlot.hidden = true; fill(head); fill(list, trouble ? problemCard(shell, trouble, read) : loadingLine()); return; }
		const on = state.wishes.on;
		wishSlot.hidden = on && !wishesOpen;
		fill(head, on ? h("div", { class: "mfc-row mfc-collecting" }, h("button", { type: "button", class: "mfc-link", aria: { expanded: String(wishesOpen) }, on: { click: () => { wishesOpen = !wishesOpen; paint(); } } }, t("collecting", { what: [...KINDS.filter((k) => state!.wishes.kinds.includes(k)).map((k) => t(`kinds-${k}`))].join(", ") })), h("span", { class: "mfc-grow" }),
				state.working ? h("span", { class: "mfc-hint mfc-working", role: "status" }, t("lookingNow")) : button({ label: t("lookNow"), icon: "refresh", iconOnly: true, kind: "quiet", id: "look-now", run: async () => { try { accept(await api.call("byproduct.run", { chatId }), true); } catch (error) { trouble = asProblem(error); } paint(); } }))
			: h("div", { class: "mfc-intro" }, h("h2", { class: "mfc-title" }, t("byproductOff")), h("p", { class: "mfc-hint" }, t("byproductWhat"))));
		const wrong = trouble ?? state.problem;
		fill(list, wrong && problemCard(shell, wrong, trouble ? read : undefined),
			undo && h("p", { class: "mfc-undo", role: "status" }, t("dismissed"), " ", h("button", { type: "button", class: "mfc-link", on: { click: () => { const item = undo!; undo = undefined; void mark(item, item.state === "pinned" ? "pinned" : "seen"); } } }, t("undo"))),
			held > 0 && h("button", { type: "button", class: "mfc-held", on: { click: () => { held = 0; shown = state; void look(); } } }, t("showNew", { n: held })),
			...grouped(shown.items).flatMap((group) => [sectionTitle(t(group.key === "pinned" ? "pinned" : `kinds-${group.key}`)), ...group.items.map(find)]),
			on && !shown.items.length && !wrong && h("div", { class: "mfc-empty mfc-empty-small" }, h("p", { class: "mfc-hint" }, t(state.lastPassAt ? "foundNothing" : "collectsQuietly"))));
	}
	return { look, leave() { marked.clear(); if (held) { held = 0; shown = state; } } };
}
