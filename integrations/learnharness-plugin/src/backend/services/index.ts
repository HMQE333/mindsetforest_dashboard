import path from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { PluginAgentKind, PluginBackendContext, PluginToolContext } from "learnharness-plugin-api";
import type { SettingsView, TopicName, Topics } from "../../shared/types.ts";
import type { Peers } from "../module.ts";
import { createSpeaker, type Speaker } from "./i18n.ts";
import { createLogger, type Logger } from "./log.ts";
import { createModels, type Models } from "./models.ts";
import { openSettings, settingsFile, type SettingsService } from "./settings.ts";
import { openSecrets, openStore, type JsonStore, type JsonStoreOptions, type Secrets } from "./store.ts";

/** Everything a module gets. One object per activation; nothing here is global. */
export interface Services extends Speaker {
	/** The host context, for ctx.workers, ctx.learning, ctx.events.on and other host services.
	 * Use `s.emit`, `s.contribute` and `ops` instead of ctx.events.emit, register* and handle. */
	readonly ctx: PluginBackendContext;
	/** Ends with the activation. Check it after every await that precedes a write. */
	readonly signal: AbortSignal;
	readonly dataDirectory: string;
	/** The packaged Python engine (dist/assets/engine). Read only. */
	readonly engineDirectory: string;
	readonly log: Logger;
	readonly settings: SettingsService;
	readonly models: Models;
	readonly secrets: Secrets;
	/** The other modules. Missing while activation runs, or when that module failed to start:
	 * read it at the moment of use and handle `undefined`. */
	readonly peers: Readonly<Partial<Peers>>;
	store<T>(options: JsonStoreOptions<T>): JsonStore<T>;
	emit<K extends TopicName>(topic: K, payload: Topics[K]): void;
	/** Add instructions and/or tools for agents until the returned function is called; turns that
	 * already run keep theirs. "free" is registered apart, because the released 0.9.3 does not
	 * know that agent and refuses a whole registration that names it. */
	contribute(contribution: { agents: PluginAgentKind[]; text?: string; tools?: (context: PluginToolContext) => AgentTool<any>[] }): () => void;
	settingsView(): Promise<SettingsView>;
}

export async function createServices(ctx: PluginBackendContext, peers: Partial<Peers>): Promise<Services> {
	const log = createLogger(ctx.manifest.id);
	const emit: Services["emit"] = (topic, payload) => { if (!ctx.signal.aborted) ctx.events.emit(topic, payload); };
	let settings: SettingsService;
	const speaker = createSpeaker(() => settings?.lang() ?? "en");
	const store: Services["store"] = (options) => openStore(ctx.storage, options, { log, speaker });
	settings = await openSettings(store(settingsFile), () => emit("settings.changed", { lang: settings.lang() }));
	settings.onChange(() => emit("settings.changed", { lang: settings.lang() }));
	const models = createModels(ctx.inference, settings, speaker, ctx.signal);

	const contribute: Services["contribute"] = ({ agents, text, tools }) => {
		const release: (() => void)[] = [];
		const groups = [agents.filter((a) => a !== "free"), agents.filter((a) => a === "free")].filter((g) => g.length);
		for (const group of groups) {
			try {
				if (text) release.push(ctx.registerInstructions({ agents: group, text }));
				if (tools) release.push(ctx.registerTools({ agents: group, create: tools }));
			} catch (error) {
				if (group[0] !== "free") { for (const off of release) off(); throw error; }
				log.info("this app version has no free sessions; tools for them are left out");
			}
		}
		return () => { for (const off of release.splice(0)) off(); };
	};
	return {
		...speaker, ctx, signal: ctx.signal, log, settings, models, peers, store, emit, contribute,
		dataDirectory: ctx.dataDirectory,
		engineDirectory: path.join(ctx.directory, "assets", "engine"),
		secrets: openSecrets(ctx.dataDirectory),
		async settingsView() {
			// A note is a help, not a condition: without it the page still works.
			const [all, modelNotes] = await Promise.all([models.all(), models.notes().catch(() => ({}))]), authored = peers.board?.authored();
			return { settings: settings.get(), lang: settings.lang(), models: all, ...(Object.keys(modelNotes).length ? { modelNotes } : {}), ...(authored ? { authored } : {}), version: ctx.manifest.version };
		},
	};
}
