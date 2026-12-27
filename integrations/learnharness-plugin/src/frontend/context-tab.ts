import type { PluginUi } from "learnharness-plugin-api";
import type { Analogy, Briefing, FolderCheck, ForestStatus, Pack, PackInput, PackSource, Problem } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { button, fill, h, icon, sureButton, type Life } from "./dom.ts";
import { t } from "./i18n.ts";
import { createReader } from "./pump.ts";
import { loadingLine, problemCard, sectionTitle, type Shell } from "./ui.ts";

/** What was typed into a context and not saved yet. It outlives the panel it was typed in: Escape, a closed
 * panel or another page must not cost anybody five minutes of writing. */
let unsaved: { id?: string; draft: PackInput; by: Life } | undefined;
const newId = () => Math.random().toString(36).slice(2, 10);

/** Who you are and what you know: packs that can be switched on, and what they say about this lesson. */
export function mountContext(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell; chatId?: string; showAnalogy?(analogy: Analogy): void }, life: Life) {
	const { api, ui, shell, chatId } = deps;
	let packs: Pack[] | undefined, trouble: Problem | undefined, briefing: Briefing | undefined, briefTrouble: Problem | undefined;
	const packSlot = h("section"), briefSlot = h("section"), editSlot = h("section", { hidden: true });
	root.append(editSlot, h("div", {}, packSlot, briefSlot));
	const listing = packSlot.parentElement!;

	const read = createReader(async () => {
		try { packs = (await api.call("context.list")).packs; trouble = undefined; } catch (error) { trouble = asProblem(error); }
		if (life.over) return;
		paintPacks();
		// Left in the middle of writing: go on there.
		if (unsaved?.by.over && editSlot.hidden && packs && (!unsaved.id || packs.some((p) => p.id === unsaved!.id))) edit(packs.find((p) => p.id === unsaved!.id));
	});
	const readBriefing = createReader(async () => {
		if (!chatId) return;
		try { briefing = await api.call("context.briefing", { chatId }); briefTrouble = undefined; } catch (error) { briefTrouble = asProblem(error); }
		if (!life.over) paintBriefing();
	});
	life.own(api.on("context.changed", () => void read()));
	life.own(api.on("briefing.changed", (hint) => { if (hint.chatId === chatId) void readBriefing(); }));
	life.own(api.on("forest.changed", () => { void read(); void readBriefing(); })); // "not connected" is over
	life.own(api.onResync(() => { void read(); void readBriefing(); }));
	void read(); void readBriefing();

	// ---------------------------------------------------------------- packs
	let toggles: Life | undefined;
	function paintPacks() {
		toggles?.end(); const mine = toggles = life.child();
		if (!packs) { fill(packSlot, trouble ? problemCard(shell, trouble, read) : loadingLine()); return; }
		if (!packs.length && !trouble) {
			fill(packSlot, h("div", { class: "mfc-empty" }, h("h2", { class: "mfc-title" }, t("contextEmpty")), h("p", { class: "mfc-hint" }, t("contextEmptyMore")),
				h("div", { class: "mfc-row" }, button({ label: t("newContext"), kind: "primary", icon: "add", id: "new-pack", run: () => edit() }))));
			paintBriefing(); return;
		}
		fill(packSlot, sectionTitle(t("contexts"), button({ label: t("newContext"), icon: "add", iconOnly: true, kind: "quiet", id: "new-pack", run: () => edit() })), trouble && problemCard(shell, trouble, read),
			h("ul", { class: "mfc-packs" }, ...packs.map((pack) => {
				const slot = h("span"), wrong = h("div");
				const toggle = ui.mountToggle(slot, { label: t(pack.on ? "turnOff" : "turnOn", { name: pack.name }), checked: pack.on, async onChange(on) {
					toggle.update({ checked: on });
					try {
						const next = await api.call("context.toggle", { id: pack.id, on, ...(chatId ? { chatId } : {}) });
						packs = packs?.map((p) => p.id === next.id ? next : p); paintPacks(); void readBriefing();
					} catch (error) { toggle.update({ checked: !on }); fill(wrong, problemCard(shell, asProblem(error))); }
				} }, { signal: mine.signal });
				const about = [pack.becoming, pack.goal].filter((line) => line && plainName(line) !== plainName(pack.name)).join(" · ");
				const state = pack.digestState === "making" ? t("digestMaking") : pack.digestState === "stale" ? t("digestStale") : "";
				return h("li", { class: "mfc-pack", data: { pack: pack.id, on: String(pack.on) } },
					h("div", { class: "mfc-pack-head" }, h("div", { class: "mfc-pack-name" }, h("strong", {}, pack.name || t("unnamed")), about && h("span", { class: "mfc-hint mfc-clamp" }, about)),
						button({ label: t("editNamed", { name: pack.name }), icon: "edit", iconOnly: true, kind: "quiet", run: () => edit(pack) }), slot),
					state && h("p", { class: "mfc-hint mfc-working", role: "status" }, state), pack.problem && problemCard(shell, pack.problem, () => redigest(pack)), wrong,
					pack.on && pack.digest && digestView(pack));
			})));
		paintBriefing();
	}
	async function redigest(pack: Pack) {
		try { const next = await api.call("context.redigest", { id: pack.id }); packs = packs?.map((p) => p.id === next.id ? next : p); } catch (error) { trouble = asProblem(error); }
		paintPacks();
	}
	const openDigests = new Set<string>();
	function digestView(pack: Pack): HTMLElement {
		const d = pack.digest!;
		return h("details", { class: "mfc-details", open: openDigests.has(pack.id), on: { toggle: (e: Event) => { if ((e.currentTarget as HTMLDetailsElement).open) openDigests.add(pack.id); else openDigests.delete(pack.id); } } },
			h("summary", {}, t("tutorSees", { n: d.anchors.length })),
			h("dl", { class: "mfc-digest" }, d.goal && h("dt", {}, t("goal")), d.goal && h("dd", {}, d.goal), d.becoming && h("dt", {}, t("becoming")), d.becoming && h("dd", {}, d.becoming), d.season && h("dt", {}, t("season")), d.season && h("dd", {}, d.season),
				...d.anchors.flatMap((a) => [h("dt", {}, a.name), h("dd", {}, a.what, a.from && a.from !== "typed" && h("span", { class: "mfc-hint mfc-path" }, a.from))])),
			!d.anchors.length && h("p", { class: "mfc-hint" }, t("noAnchors")),
			d.by === "typed" && h("p", { class: "mfc-hint" }, t("digestTyped")),
			!!d.skipped?.length && h("p", { class: "mfc-hint" }, `${t("skipped")} ${d.skipped!.map((s) => `${s.name} (${t(`skip-${s.why}`)})`).join(", ")}`),
			h("div", { class: "mfc-row" }, button({ label: t("readAgain"), icon: "refresh", kind: "quiet", run: () => redigest(pack) })));
	}

	// ---------------------------------------------------------------- briefing
	async function makeBriefing() {
		if (!chatId) return;
		try { briefing = await api.call("context.briefing", { chatId, make: true }); briefTrouble = undefined; } catch (error) { briefTrouble = asProblem(error); }
		paintBriefing();
	}
	function paintBriefing() {
		const b = briefing, anyOn = packs?.some((p) => p.on);
		briefSlot.hidden = !chatId || !packs?.length;
		if (briefSlot.hidden) return;
		if (briefTrouble) { fill(briefSlot, sectionTitle(t("forYou")), problemCard(shell, briefTrouble, readBriefing)); return; }
		if (!b || b.state === "none") {
			fill(briefSlot, sectionTitle(t("forYou")), h("p", { class: "mfc-hint" }, t(anyOn ? "briefingLater" : "briefingOff")),
				anyOn && h("div", { class: "mfc-row" }, button({ label: t("briefingMake"), kind: "plain", id: "make-briefing", run: makeBriefing })));
			return;
		}
		const old = b.state === "making" && b.analogies.length > 0;
		if (b.state === "making" && !old) { fill(briefSlot, sectionTitle(t("forYou")), h("p", { class: "mfc-hint mfc-working", role: "status" }, t("briefingMaking")), h("div", { class: "mfc-skeleton" }), h("div", { class: "mfc-skeleton" })); return; }
		if (b.state === "failed") { fill(briefSlot, sectionTitle(t("forYou")), problemCard(shell, b.problem ?? { code: "internal", message: t("briefingFailed") }, makeBriefing)); return; }
		const nothing = !old && !b.why && !b.analogies.length && !b.tips?.length;
		fill(briefSlot, sectionTitle(t("forYou"), button({ label: t("briefingAgain"), icon: "refresh", iconOnly: true, kind: "quiet", run: makeBriefing })),
			old && h("p", { class: "mfc-hint mfc-working", role: "status" }, t("briefingMaking")),
			nothing && h("p", { class: "mfc-hint", role: "status" }, t("briefingNothing")),
			b.why && h("p", { class: "mfc-why" }, b.why),
			...b.analogies.map((a) => h("article", { class: "mfc-analogy" },
				h("h4", {}, a.anchorName), h("p", {}, a.text),
				a.maps.length > 0 && h("div", { class: "mfc-maps", role: "table", aria: { label: t("whatMatches") } }, ...a.maps.map((m) => h("div", { class: "mfc-map", role: "row" }, h("span", { role: "cell" }, m.known), h("span", { class: "mfc-arrow", aria: { hidden: "true" } }, icon("next")), h("span", { role: "cell" }, m.fresh)))),
				h("p", { class: "mfc-breaks" }, h("strong", {}, t("breaks")), ` ${a.breaks}`),
				deps.showAnalogy && a.maps.length > 1 && h("div", { class: "mfc-row" }, button({ label: t("drawIt"), icon: "board", kind: "quiet", run: () => deps.showAnalogy!(a) })))),
			!!b.tips?.length && h("div", {}, h("h4", {}, t("tips")), h("ul", { class: "mfc-tips" }, ...b.tips.map((tip) => h("li", {}, tip)))),
			!nothing && b.packs.length > 0 && h("p", { class: "mfc-hint" }, t("basedOn", { packs: b.packs.map((p) => p.name).join(", ") })));
	}

	// ---------------------------------------------------------------- editor
	function edit(pack?: Pack) {
		const mine = life.child(), left = unsaved && unsaved.id === pack?.id && unsaved.by.over ? unsaved.draft : undefined;
		const draft: PackInput = left ? left : pack ? structuredClone({ name: pack.name, goal: pack.goal, becoming: pack.becoming, knows: pack.knows, sources: pack.sources }) : { name: "", goal: "", becoming: "", knows: "", sources: [] };
		const wrong = h("div"), sources = h("div", { class: "mfc-sources" });
		let forest: ForestStatus | undefined, vaults: { name: string; folder: string }[] = [];
		const touched = () => { unsaved = { ...(pack ? { id: pack.id } : {}), draft, by: mine }; };
		editSlot.addEventListener("input", touched, { signal: mine.signal });
		if (left) touched();
		const close = () => { if (unsaved?.by === mine) unsaved = undefined; mine.end(); editSlot.hidden = true; editSlot.replaceChildren(); listing.hidden = false; };
		const field = (key: "name" | "goal" | "becoming" | "knows", rows: number) => {
			const props = { class: "mfc-input", value: draft[key], placeholder: t(`${key}Example`), on: { input: (e: Event) => { draft[key] = (e.target as HTMLInputElement).value; } } };
			return h("label", { class: "mfc-field" }, h("span", {}, t(key === "name" ? "packName" : key)), rows === 1 ? h("input", { type: "text", ...props }) : h("textarea", { rows, ...props }));
		};
		async function save(turnOn: boolean) {
			fill(wrong);
			if (!draft.name.trim()) draft.name = shortName(draft.becoming || draft.goal) || t("myContext");
			try {
				let saved = await api.call("context.save", { ...(pack ? { id: pack.id } : {}), pack: draft });
				if (turnOn && !saved.on) saved = await api.call("context.toggle", { id: saved.id, on: true, ...(chatId ? { chatId } : {}) });
				close(); await read(); void readBriefing();
			} catch (error) {
				const problem = asProblem(error), checks = [...sources.querySelectorAll<HTMLElement>('[data-id="check-folder"]')];
				// A folder that cannot be read says so under its own field.
				if ((problem.code === "no-vault" || problem.code === "vault-unreadable") && checks.length) { for (const check of checks) check.click(); checks[0]!.scrollIntoView({ block: "center" }); return; }
				fill(wrong, problemCard(shell, { ...problem, ...(problem.goTo === "context" ? { goTo: undefined } : {}) })); wrong.scrollIntoView({ block: "center" });
			}
		}
		const add = button({ label: t("addSource"), icon: "add", kind: "plain", id: "add-source", run() {
			ui.openMenu(add, { label: t("addSource"), items: [
				{ key: "obsidian", label: t("sourceObsidian"), onSelect: () => push({ id: newId(), kind: "obsidian", folder: vaults[0]?.folder ?? "" }) },
				{ key: "notes", label: t("sourceNotes"), onSelect: () => push({ id: newId(), kind: "mindsetforest", use: "notes", query: "" }) },
				{ key: "profile", label: t("sourceProfile"), disabled: draft.sources.some((s) => s.kind === "mindsetforest" && s.use === "profile"), onSelect: () => push({ id: newId(), kind: "mindsetforest", use: "profile" }) },
				{ key: "text", label: t("sourceText"), onSelect: () => push({ id: newId(), kind: "text", title: "", text: "" }) },
			] }, { signal: mine.signal });
		} });
		const push = (source: PackSource) => { draft.sources.push(source); touched(); paintSources(); sources.lastElementChild?.querySelector<HTMLElement>("input, textarea")?.focus(); };
		function paintSources() {
			fill(sources, ...draft.sources.map((source) => {
				const remove = button({ label: t("removeSource"), icon: "close", iconOnly: true, kind: "quiet", run() { draft.sources = draft.sources.filter((s) => s !== source); touched(); paintSources(); } });
				const head = (name: string) => h("div", { class: "mfc-source-head" }, h("strong", {}, name), remove);
				if (source.kind === "text") return h("div", { class: "mfc-source" }, head(t("sourceText")),
					h("input", { type: "text", class: "mfc-input", placeholder: t("textTitle"), value: source.title, aria: { label: t("textTitle") }, on: { input: (e: Event) => { source.title = (e.target as HTMLInputElement).value; } } }),
					h("textarea", { class: "mfc-input", rows: 5, placeholder: t("textBody"), value: source.text, aria: { label: t("textBody") }, on: { input: (e: Event) => { source.text = (e.target as HTMLTextAreaElement).value; } } }));
				if (source.kind === "obsidian") return h("div", { class: "mfc-source" }, head(t("sourceObsidian")), folderField(api, shell, source.folder, vaults, (folder) => { source.folder = folder; touched(); }));
				const missingKey = forest && !forest.hasKey && problemCard(shell, { code: "no-key", message: t("forestNoKey"), goTo: "forest" });
				if (source.use === "profile") return h("div", { class: "mfc-source" }, head(t("sourceProfile")), h("p", { class: "mfc-hint" }, t("profileWhat")), missingKey);
				return h("div", { class: "mfc-source" }, head(t("sourceNotes")),
					h("input", { type: "text", class: "mfc-input", placeholder: t("notesQuery"), value: source.query ?? "", aria: { label: t("notesQuery") }, on: { input: (e: Event) => { source.query = (e.target as HTMLInputElement).value; } } }),
					h("input", { type: "text", class: "mfc-input", placeholder: t("notesTag"), value: source.tag ?? "", aria: { label: t("notesTag") }, on: { input: (e: Event) => { source.tag = (e.target as HTMLInputElement).value.replace(/^#/, ""); } } }), missingKey);
			}));
		}
		fill(editSlot, h("div", { class: "mfc-editor" }, sectionTitle(t(pack ? "editContext" : "newContext"), button({ label: t("back"), icon: "close", iconOnly: true, kind: "quiet", run: close })),
			field("becoming", 1), field("goal", 2), field("knows", 4), h("p", { class: "mfc-hint" }, t("knowsWhy")), field("name", 1),
			h("h4", {}, t("sources")), h("p", { class: "mfc-hint" }, t("sourcesWhat")), sources, h("div", { class: "mfc-row" }, add), wrong,
			h("div", { class: "mfc-row mfc-editor-end" }, button({ label: t(pack?.on ? "save" : "saveOn"), kind: "primary", id: "save-pack", run: () => save(true) }), !pack?.on && button({ label: t("saveOnly"), kind: "plain", run: () => save(false) }), h("span", { class: "mfc-grow" }),
				pack && sureButton(mine, { label: t("delete"), sure: t("deleteSure"), icon: "trash", kind: "quiet", async run() { try { await api.call("context.delete", { id: pack.id }); close(); await read(); } catch (error) { fill(wrong, problemCard(shell, asProblem(error))); } } }))));
		paintSources();
		listing.hidden = true; editSlot.hidden = false; editSlot.scrollIntoView({ block: "start" });
		editSlot.querySelector<HTMLElement>("input")?.focus();
		api.call("context.vaults").then((r) => { vaults = r.vaults; if (!mine.over && !sources.contains(document.activeElement) && draft.sources.some((s) => s.kind === "obsidian")) paintSources(); }, () => {});
		api.call("forest.status").then((s) => { forest = s; if (!mine.over && !sources.contains(document.activeElement) && draft.sources.some((x) => x.kind === "mindsetforest")) paintSources(); }, () => {});
	}
	return { edit: () => edit(), anyOn: () => !!packs?.some((p) => p.on) };
}

/** A pack named after its own first line does not repeat it. */
const plainName = (text: string) => shortName(text).replace(/…$/, "").trim().toLowerCase();

/** The first words, never cut inside one. */
export function shortName(text: string, max = 40): string {
	const line = text.trim().split("\n")[0]!.trim();
	return line.length <= max ? line : `${line.slice(0, max).replace(/[\s,.:;]+\S*$/, "")}…`;
}

/** A folder path with the vaults this computer knows and a check that shows what is inside. */
export function folderField(api: Api, shell: Shell, value: string, vaults: { name: string; folder: string }[], change: (folder: string) => void): HTMLElement {
	const result = h("div");
	const input = h("input", { type: "text", class: "mfc-input", value, placeholder: t("folderExample"), spellcheck: false, aria: { label: t("folder") }, on: { input: () => { change(input.value.trim()); fill(result); } } });
	const check = button({ label: t("check"), icon: "search", kind: "plain", id: "check-folder", async run() {
		fill(result, loadingLine(t("checking")));
		try {
			const found: FolderCheck = await api.call("context.testFolder", { folder: input.value.trim() });
			fill(result, h("p", { class: "mfc-ok" }, icon("keep"), h("span", {}, t(found.isVault ? "folderVault" : "folderPlain", { n: found.notes }), found.skipped ? ` ${t("folderSkipped", { n: found.skipped })}` : "")),
				found.sample.length > 0 && h("p", { class: "mfc-hint" }, found.sample.join(" · ")));
		} catch (error) { fill(result, problemCard(shell, { ...asProblem(error), goTo: undefined })); } // The place to fix it is this field.
	} });
	return h("div", { class: "mfc-folder" },
		vaults.length > 0 && h("div", { class: "mfc-row" }, ...vaults.map((v) => h("button", { type: "button", class: "mfc-choice", title: v.folder, on: { click: () => { input.value = v.folder; change(v.folder); void check.click(); } } }, icon("folder"), h("span", {}, v.name)))),
		h("div", { class: "mfc-joined" }, input, check), result);
}
