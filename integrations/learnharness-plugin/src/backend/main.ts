import type { PluginBackendContext, PluginCleanup } from "learnharness-plugin-api";
import { OP_NAMES } from "./op-names.ts";
import type { OpName } from "../shared/types.ts";
import { board } from "./board/index.ts";
import { byproduct } from "./byproduct/index.ts";
import { context } from "./context/index.ts";
import { forest } from "./forest/index.ts";
import { isObject } from "./input.ts";
import type { BackendModule, Handler, OpsOf, Peers } from "./module.ts";
import { createServices } from "./services/index.ts";
import { MODEL_USES } from "./services/settings.ts";
import { serve } from "./wire.ts";

/** Called once per server when the plugin is enabled. */
export async function activate(ctx: PluginBackendContext): Promise<PluginCleanup> {
	const peers: Partial<Peers> = {};
	const s = await createServices(ctx, peers);
	const disposers: (() => void | Promise<void>)[] = [];

	const core: OpsOf<"settings"> = {
		"settings.get": async ({ browserLang }) => {
			if (typeof browserLang === "string" && browserLang) await s.settings.sawBrowser(browserLang);
			return s.settingsView();
		},
		"settings.save": async ({ patch, clearModels }) => {
			await s.settings.save(isObject(patch) ? patch : {}, Array.isArray(clearModels) ? clearModels.filter((use) => MODEL_USES.includes(use)) : []);
			return s.settingsView();
		},
	};
	serve(ctx, core, s);

	/** One broken part must not take the others down (O14): its ops then say what happened. */
	async function start<P extends string, N extends keyof Peers>(name: N, prefixes: P[], module: BackendModule<P, Peers[N]>) {
		try {
			const running = await module.activate(s);
			if (running.dispose) disposers.unshift(running.dispose);
			peers[name] = running.api;
			serve(ctx, running.ops as Partial<{ [K in OpName]: Handler<K> }>, s);
		} catch (error) {
			if (ctx.signal.aborted) throw error;
			s.log.warn(`${name} could not start`, error);
			const why = error instanceof Error ? error.message : String(error);
			const refuse = () => { throw s.problem("internal", { en: "This part could not start: {why}", pl: "Ta część nie wystartowała: {why}" }, { values: { why: why.slice(0, 300) } }); };
			serve(ctx, Object.fromEntries(OP_NAMES.filter((op) => prefixes.some((p) => op.startsWith(`${p}.`))).map((op) => [op, refuse])), s);
		}
	}
	// Each may use the ones before it while starting, and all of them afterwards.
	await start("forest", ["forest"], forest);
	await start("context", ["context"], context);
	await start("byproduct", ["byproduct"], byproduct);
	await start("board", ["board", "setup"], board);

	return async () => {
		for (const dispose of disposers.splice(0)) {
			try { await dispose(); } catch (error) { s.log.warn("cleanup failed", error); }
		}
	};
}
