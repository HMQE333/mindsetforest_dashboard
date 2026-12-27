import type { Lang, ModelChoice, ModelUse, Settings, SettingsPatch } from "../../shared/types.ts";
import { langOf } from "./i18n.ts";
import type { JsonStore, JsonStoreOptions } from "./store.ts";

export const MODEL_USES: readonly ModelUse[] = ["planner", "author", "digest", "byproduct"];
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export const defaults = (): Settings => ({
	language: "auto", models: {},
	board: { quality: "draft", pictures: "better", tutorDraws: true, growLibrary: true },
	obsidian: { vault: "", folder: "LearnHarness" },
	python: "",
});
const object = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown, or: string) => (typeof v === "string" ? v.trim().slice(0, 1000) : or);
const flag = (v: unknown, or: boolean) => (typeof v === "boolean" ? v : or);

function model(v: unknown): ModelChoice | undefined {
	const m = object(v);
	if (typeof m.provider !== "string" || !m.provider.trim() || typeof m.id !== "string" || !m.id.trim()) return undefined;
	return { provider: m.provider, id: m.id, ...(LEVELS.includes(m.thinkingLevel as string) ? { thinkingLevel: m.thinkingLevel as ModelChoice["thinkingLevel"] } : {}) } as ModelChoice;
}
/** Merge over `base`, ignoring unknown fields and wrong types. */
export function mergeSettings(base: Settings, value: unknown): Settings {
	const v = object(value), board = object(v.board), obsidian = object(v.obsidian), models = object(v.models);
	const chosen: Settings["models"] = { ...base.models };
	for (const use of MODEL_USES) { const m = model(models[use]); if (m) chosen[use] = m; }
	return {
		language: v.language === "pl" || v.language === "en" || v.language === "auto" ? v.language : base.language,
		models: chosen,
		board: {
			quality: board.quality === "good" || board.quality === "draft" ? board.quality : base.board.quality,
			pictures: board.pictures === "better" || board.pictures === "faster" ? board.pictures : base.board.pictures,
			tutorDraws: flag(board.tutorDraws, base.board.tutorDraws),
			growLibrary: flag(board.growLibrary, base.board.growLibrary),
		},
		obsidian: { vault: text(obsidian.vault, base.obsidian.vault), folder: text(obsidian.folder, base.obsidian.folder) },
		python: text(v.python, base.python),
	};
}

interface Saved { settings: Settings; /** Last seen browser language: what "auto" means. */ browserLang?: string }
export const settingsFile: JsonStoreOptions<Saved> = {
	file: "settings.json", version: 1,
	empty: () => ({ settings: defaults() }),
	migrate(data) {
		const d = object(data);
		return { settings: mergeSettings(defaults(), d.settings), ...(typeof d.browserLang === "string" ? { browserLang: d.browserLang.slice(0, 40) } : {}) };
	},
};
export interface SettingsService {
	/** The current values, always available without waiting. Do not change the object. */
	get(): Settings;
	lang(): Lang;
	save(patch: SettingsPatch, clearModels?: ModelUse[]): Promise<Settings>;
	sawBrowser(lang: string): Promise<void>;
	/** Runs after every accepted change. Returns unsubscribe. */
	onChange(listener: (now: Settings, before: Settings) => void): () => void;
}
export async function openSettings(store: JsonStore<Saved>, onLang: () => void): Promise<SettingsService> {
	let saved = await store.read();
	const listeners = new Set<(now: Settings, before: Settings) => void>();
	const lang = (): Lang => (saved.settings.language === "auto" ? langOf(saved.browserLang) : saved.settings.language);
	const write = async (change: (draft: Saved) => Saved) => {
		const before = saved.settings, spoke = lang();
		saved = await store.update(change);
		if (lang() !== spoke) onLang();
		return before;
	};
	return {
		get: () => saved.settings, lang,
		async save(patch, clearModels = []) {
			const before = await write((draft) => {
				const settings = mergeSettings(draft.settings, patch);
				for (const use of clearModels) delete settings.models[use];
				return { ...draft, settings };
			});
			for (const listener of [...listeners]) listener(saved.settings, before);
			return saved.settings;
		},
		async sawBrowser(browserLang) {
			if (langOf(browserLang) !== langOf(saved.browserLang) || saved.browserLang === undefined) await write((draft) => ({ ...draft, browserLang: browserLang.slice(0, 40) }));
		},
		onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
	};
}
