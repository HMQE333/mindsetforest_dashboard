import type { PluginSettingsRow, PluginUi, PluginWidgetHandle } from "learnharness-plugin-api";
import type { ForestStatus, ModelChoice, ModelUse, Problem, SettingsPatch, SettingsView } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { mountWishes } from "./byproduct-tab.ts";
import { folderField } from "./context-tab.ts";
import { button, fill, h, icon, put, sureButton, walkWithKeys, type Life } from "./dom.ts";
import { t } from "./i18n.ts";
import { mountSetup, openSetup } from "./setup.ts";
import { chip, loadingLine, problemCard, type Shell } from "./ui.ts";
import { mountVoiceSettings } from "./voice.ts";

const USES: ModelUse[] = ["planner", "author", "digest", "byproduct"];
type Place = NonNullable<Problem["goTo"]>;

export function mountSettings(root: HTMLElement, deps: { api: Api; ui: PluginUi; /** Section to show first, once. */ place?: Place }, life: Life) {
	const { api, ui } = deps;
	const sections = {} as Record<Place, HTMLElement>;
	const page = h("div", { class: "mfc mfc-settings" });
	root.append(page); life.own(() => page.remove());
	walkWithKeys(page, ui, life);
	const shell: Shell = { goTo: (place) => { const s = sections[place]; s?.scrollIntoView({ block: "start", behavior: "smooth" }); s?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true }); } };
	const section = (title: string, hint: string, ...children: HTMLElement[]) => {
		const s = h("section", { class: "mfc-section" }, h("h2", {}, title), hint && h("p", { class: "mfc-hint" }, hint), ...children);
		page.append(s); return s;
	};

	let view: SettingsView | undefined;
	const wrong = h("div"); page.append(wrong);
	async function save(patch: SettingsPatch, clearModels?: ModelUse[]) {
		view = await api.call("settings.save", { patch, ...(clearModels ? { clearModels } : {}) });
		paint();
	}

	const setupSlot = h("div");
	sections.setup = section(t("engine"), t("engineWhat"), setupSlot);
	mountSetup(setupSlot, openSetup(api, life), shell, life, true);
	const boardRows = h("div"); sections.setup.append(boardRows);

	const voiceSlot = h("div");
	section(t("voice"), t("voiceWhat"), voiceSlot);
	mountVoiceSettings(voiceSlot, ui, life);

	const forestSlot = h("div");
	sections.forest = section("MindsetForest", t("forestWhat"), forestSlot);
	mountForest(forestSlot, api, shell, life);

	const vaultSlot = h("div");
	sections.obsidian = section("Obsidian", t("vaultWhat"), vaultSlot);

	const wishSlot = h("div");
	sections.byproduct = section(t("byproduct"), t("byproductWhat"), wishSlot);
	void mountWishes(wishSlot, { api, shell }, life).read();

	const pictureWhat = h("div", { class: "mfc-hint" }), pictureBad = h("div"), modelSlot = h("div", { class: "mfc-models" });
	sections.models = section(t("models"), t("modelsWhat"), modelSlot);
	const choice = (["better", "faster"] as const).map((pictures) => ({ pictures, node: button({ label: t(pictures === "better" ? "picturesBetter" : "picturesFaster"), kind: "plain", id: `pictures-${pictures}`, async run() { try { await save({ board: { pictures } }); fill(pictureBad); } catch (error) { fill(pictureBad, problemCard(shell, asProblem(error))); } } }) }));
	modelSlot.append(h("div", { class: "mfc-model" }, h("div", {}, h("span", { class: "mfc-model-name" }, t("pictures")), pictureWhat), h("div", { class: "mfc-row", role: "group", aria: { label: t("pictures") } }, ...choice.map(({ node }) => node)), pictureBad));

	const languageRows = h("div");
	section(t("language"), "", languageRows);

	const rowsOf = (slot: HTMLElement) => { let handle: PluginWidgetHandle<{ rows: PluginSettingsRow[] }> | undefined; return (rows: PluginSettingsRow[]) => { if (handle) handle.update({ rows }); else handle = ui.mountSettingsRows(slot, { rows }, { signal: life.signal }); }; };
	const showBoard = rowsOf(boardRows), showLanguage = rowsOf(languageRows);
	const models = new Map<ModelUse, { paint(): void }>();
	let vaultFor: string | undefined;

	function paint() {
		if (!view || life.over) return;
		const s = view.settings;
		showBoard([
			{ key: "tutorDraws", type: "toggle", label: t("tutorDraws"), description: t("tutorDrawsWhat"), value: s.board.tutorDraws, onChange: (tutorDraws) => save({ board: { tutorDraws } }) },
			{ key: "growLibrary", type: "toggle", label: t("growLibrary"), description: `${t("growLibraryWhat")}${view.authored ? ` ${t("authoredToday", { n: view.authored.today, limit: view.authored.limit })}` : ""}`, value: s.board.growLibrary, onChange: (growLibrary) => save({ board: { growLibrary } }) },
			{ key: "quality", type: "toggle", label: t("quality"), description: t("qualityWhat"), value: s.board.quality === "good", onChange: (high) => save({ board: { quality: high ? "good" : "draft" } }) },
			{ key: "python", type: "text", label: t("python"), description: t("pythonWhat"), value: s.python, onChange: (python) => save({ python }) },
		]);
		pictureWhat.textContent = t(s.models.planner ? "picturesOwnWhat" : s.board.pictures === "faster" ? "picturesFasterWhat" : "picturesBetterWhat");
		for (const { pictures, node } of choice) node.set({ pressed: s.board.pictures === pictures });
		showLanguage([{ key: "language", type: "dropdown", label: t("languageOurs"), value: s.language, options: [{ value: "auto", label: t("auto") }, { value: "pl", label: "Polski" }, { value: "en", label: "English" }], onChange: (language) => save({ language: language as "auto" | "pl" | "en" }) }]);
		if (vaultFor === undefined) { vaultFor = s.obsidian.vault; void paintVault(); }
		for (const use of USES) { let row = models.get(use); if (!row) models.set(use, row = modelRow(use)); row.paint(); }
	}
	async function paintVault() {
		const s = view!.settings;
		let draft = s.obsidian.vault, vaults: { name: string; folder: string }[] = [];
		try { vaults = (await api.call("context.vaults")).vaults; } catch { /* The path can still be typed. */ }
		if (life.over) return;
		const inner = h("input", { type: "text", class: "mfc-input", value: s.obsidian.folder, aria: { label: t("vaultFolder") } }), note = h("div", { role: "status" });
		fill(vaultSlot, folderField(api, shell, draft, vaults, (folder) => { draft = folder; }), h("label", { class: "mfc-field" }, h("span", {}, t("vaultFolder")), inner),
			h("div", { class: "mfc-row" }, button({ label: t("save"), kind: "plain", id: "save-vault", async run() { try { await save({ obsidian: { vault: draft, folder: inner.value.trim() } }); fill(note, h("p", { class: "mfc-ok" }, icon("keep"), h("span", {}, t("saved")))); life.after(2000, () => fill(note)); } catch (error) { fill(note, problemCard(shell, asProblem(error))); } } }), note));
	}
	function modelRow(use: ModelUse) {
		const picker = h("div"), thinking = h("div"), from = h("div", { class: "mfc-hint" }), bad = h("div"), note = h("div");
		const reset = button({ label: t("modelReset"), icon: "close", iconOnly: true, kind: "quiet", run: () => attempt({}, [use]) });
		modelSlot.append(h("div", { class: "mfc-model", data: { use } }, h("div", {}, h("span", { class: "mfc-model-name" }, t(`use-${use}`)), from), h("div", { class: "mfc-row" }, picker, thinking, reset), h("div", {}, note, bad)));
		async function attempt(patch: SettingsPatch, clear?: ModelUse[]) { try { await save(patch, clear); fill(bad); } catch (error) { fill(bad, problemCard(shell, asProblem(error))); } }
		const set = (choice: ModelChoice) => attempt({ models: { [use]: choice } });
		const now = () => view?.models[use] ?? undefined;
		const value = () => { const m = now(); return m ? { provider: m.provider, id: m.id } : undefined; };
		const pickModel = ui.mountModelPicker(picker, { value: value(), onChange: (m) => set({ provider: m.provider, id: m.id }) }, { signal: life.signal });
		const pickThinking = ui.mountThinkingPicker(thinking, { model: value(), value: now()?.thinkingLevel, onChange: (thinkingLevel) => { const m = value(); if (m) return set({ ...m, thinkingLevel }); } }, { signal: life.signal });
		return { paint() {
			const m = now();
			pickModel.update({ value: value() }); pickThinking.update({ model: value(), value: m?.thinkingLevel });
			from.textContent = !m ? t("modelNone") : m.from === "settings" ? t(`useWhat-${use}`) : `${t(`useWhat-${use}`)} ${t(m.from === "strong" ? "modelStrong" : "modelCheap")}`;
			const unfit = view?.modelNotes?.[use]; fill(note, unfit && problemCard(shell, { ...unfit, goTo: undefined }));
			reset.hidden = m?.from !== "settings"; thinking.hidden = !m;
		} };
	}

	const load = async () => {
		try { view = await api.call("settings.get", { browserLang: navigator.language }); fill(wrong); paint(); }
		catch (error) { fill(wrong, problemCard(shell, asProblem(error), load)); }
	};
	life.own(api.onResync(() => void load()));
	void load().then(() => { if (deps.place && !life.over) life.after(80, () => shell.goTo(deps.place!)); });
}

function mountForest(root: HTMLElement, api: Api, shell: Shell, life: Life) {
	let status: ForestStatus | undefined, replacing = false;
	const read = async () => { try { status = await api.call("forest.status"); paint(); } catch (error) { fill(root, problemCard(shell, asProblem(error), read)); } };
	life.own(api.on("forest.changed", () => { if (!replacing) void read(); }));
	life.own(api.onResync(() => { if (!replacing) void read(); }));
	fill(root, loadingLine()); void read();
	function paint() {
		if (!status || life.over) return;
		const s = status, wrong = h("div");
		const test = async () => { try { status = await api.call("forest.test"); } catch (error) { status = { ...s, problem: asProblem(error) }; } paint(); };
		if (s.hasKey && !replacing) {
			fill(root, s.problem ? problemCard(shell, { ...s.problem, goTo: undefined }) : h("p", { class: "mfc-ok" }, icon("keep"), h("span", {}, s.checkedAt ? t("forestWorks", { agent: s.agent ?? "" }) : t("forestSaved"))),
				!!s.scopes?.length && h("div", { class: "mfc-row" }, ...rights(s.scopes).map((right) => chip(right))), s.checkedAt && s.canSave === false && h("p", { class: "mfc-hint" }, t("forestReadOnly")),
				h("div", { class: "mfc-row" }, button({ label: t("test"), icon: "refresh", kind: "plain", id: "test-key", run: test }), button({ label: t("replaceKey"), icon: "edit", kind: "quiet", run() { replacing = true; paint(); } }),
					sureButton(life, { label: t("removeKey"), sure: t("deleteSure"), icon: "trash", kind: "quiet", async run() { try { status = await api.call("forest.clearKey"); } catch (error) { status = { ...s, problem: asProblem(error) }; } paint(); } })));
			return;
		}
		// The key goes to the backend and is never shown again, not even to this page.
		const first = !s.endpoint, enter = { keydown: (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); connect.click(); } } };
		const key = h("input", { type: "password", class: "mfc-input", placeholder: "mfa_...", autocomplete: "off", spellcheck: false, aria: { label: t("forestKey") }, data: { field: "key" }, on: { ...enter, paste: (e: ClipboardEvent) => takeBoth(e) } });
		const endpoint = h("input", { type: "text", class: "mfc-input", value: s.endpoint, placeholder: "https://....supabase.co/functions/v1/mcp", spellcheck: false, aria: { label: t("forestEndpoint") }, data: { field: "endpoint" }, on: { ...enter, paste: (e: ClipboardEvent) => takeBoth(e) } });
		/** Copied together, as one text: both fields fill. */
		const takeBoth = (event: ClipboardEvent) => {
			const both = keyAndAddress(event.clipboardData?.getData("text") ?? "");
			if (!both.key || !both.endpoint) return;
			event.preventDefault(); key.value = both.key; endpoint.value = both.endpoint; fill(wrong, h("p", { class: "mfc-hint" }, t("forestBoth")));
		};
		const connect = button({ label: t("connect"), kind: "primary", id: "connect", async run() {
			const where = endpoint.value.trim(), typed = key.value.trim();
			if (!where) { fold.open = true; endpoint.focus(); fill(wrong, h("p", { class: "mfc-hint", role: "status" }, t("forestNeedsAddress"))); return; }
			if (!typed) { key.focus(); fill(wrong, h("p", { class: "mfc-hint", role: "status" }, t("forestNeedsKey"))); return; }
			fill(wrong, loadingLine(t("checking")));
			try {
				status = await api.call("forest.saveKey", { key: typed, ...(where !== s.endpoint ? { endpoint: where } : {}) }); key.value = ""; replacing = false;
				try { status = await api.call("forest.test"); } catch (error) { status = { ...status, problem: asProblem(error) }; }
				paint();
			} catch (error) { fill(wrong, problemCard(shell, { ...asProblem(error), goTo: undefined })); }
		} });
		const address = h("label", { class: "mfc-field" }, h("span", {}, t("forestEndpoint")), endpoint), fold = h("details", { class: "mfc-details" }, h("summary", {}, t("forestEndpoint")));
		if (!first) put(fold, endpoint);
		fill(root, h("ol", { class: "mfc-numbered" }, h("li", {}, t("forestHow1")), h("li", {}, t("forestHow2")), h("li", {}, t("forestHow3"))), wrong, first && address, h("label", { class: "mfc-field" }, h("span", {}, t("forestKey")), h("div", { class: "mfc-joined" }, key, connect, replacing && button({ label: t("cancel"), kind: "quiet", run() { replacing = false; paint(); } }))),
			!first && fold, h("p", { class: "mfc-hint" }, t("forestSafe")));
	}
}

/** What a key may do here, in words. A key can have more rights; this plugin has no use for them. */
export function rights(scopes: readonly string[]): string[] {
	return [...new Set(scopes.map((scope) => /^(archive:)?read$/.test(scope) ? t("forestReads") : /^(notes|archive:write)$/.test(scope) ? t("forestWrites") : "").filter(Boolean))];
}

/** A pasted text that holds the key and the server's address, in any order and with words around them. */
export function keyAndAddress(text: string): { key?: string; endpoint?: string } {
	const key = /mfa_[A-Za-z0-9_-]{16,}/.exec(text)?.[0], endpoint = /https?:\/\/[^\s"'<>,;]+/.exec(text)?.[0]?.replace(/[.)\]]+$/, "");
	return { ...(key ? { key } : {}), ...(endpoint ? { endpoint } : {}) };
}
