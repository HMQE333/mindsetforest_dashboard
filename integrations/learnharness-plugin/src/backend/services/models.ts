import type { PluginCallPurpose, PluginInference, PluginInferenceOptions } from "learnharness-plugin-api";
import type { ModelUse, ResolvedModel } from "../../shared/types.ts";
import type { Speaker } from "./i18n.ts";
import { MODEL_USES, type SettingsService } from "./settings.ts";

/** Which of the host's slots serves a use without an own choice. Writing Python needs the strong
 * one; the rest are short, frequent calls. When the preferred slot is empty the other is used:
 * both are models the learner configured, and settings.get shows which one it is. */
const SLOT: Record<ModelUse, "strong" | "cheap"> = { planner: "cheap", author: "strong", digest: "cheap", byproduct: "cheap" };

export interface AskOptions {
	use: ModelUse;
	system: string;
	prompt: string;
	/** "user" only when the learner asked for exactly this just now; otherwise "background". */
	purpose: PluginCallPurpose;
	options?: PluginInferenceOptions;
	signal?: AbortSignal;
	/** How long to wait, in ms: `silent` without any sign of life (the answer is streamed, each piece is a
	 * sign), `total` in all. Over either: a `model-failed` Problem that says so, never "cancelled". */
	limits?: { silent?: number; total?: number };
}
export interface Models {
	/** The model for a use, in the shape workers and inference take. Throws `no-model`. */
	resolve(use: ModelUse): Promise<ResolvedModel & { spec: { provider: string; id: string; thinkingLevel?: ResolvedModel["thinkingLevel"] } }>;
	all(): Promise<Record<ModelUse, ResolvedModel | null>>;
	/** One request, no tools: the text of the answer. Throws `no-model`, `model-failed` or
	 * `cancelled`. Long background work that should survive belongs in ctx.workers. */
	ask(request: AskOptions): Promise<string>;
}

export function createModels(inference: PluginInference, settings: SettingsService, speaker: Speaker, signal: AbortSignal): Models {
	async function all() {
		const catalog = await inference.catalog();
		const out = {} as Record<ModelUse, ResolvedModel | null>;
		for (const use of MODEL_USES) {
			const own = settings.get().models[use];
			if (own) { out[use] = { ...own, from: "settings" }; continue; }
			const order = SLOT[use] === "strong" ? (["strong", "cheap"] as const) : (["cheap", "strong"] as const);
			const slot = order.find((name) => catalog.slots[name]?.model);
			const pin = slot && catalog.slots[slot];
			out[use] = pin && slot ? { provider: pin.model.provider, id: pin.model.id, ...(pin.thinkingLevel ? { thinkingLevel: pin.thinkingLevel } : {}), from: slot } : null;
		}
		return out;
	}
	async function resolve(use: ModelUse) {
		const found = (await all())[use];
		if (!found) throw speaker.problem("no-model",
			{ en: "No model is connected.", pl: "Żaden model nie jest podłączony." },
			{ fix: { en: "Choose the Strong and Cheap models in the app's Settings, or a model in this plugin's settings.", pl: "Wybierz modele Strong i Cheap w ustawieniach aplikacji albo model w ustawieniach tej wtyczki." }, goTo: "models" });
		const { from: _from, ...spec } = found;
		return { ...found, spec };
	}
	return {
		resolve, all,
		async ask({ use, system, prompt, purpose, options, signal: caller }) {
			const { spec } = await resolve(use);
			const both = caller ? AbortSignal.any([signal, caller]) : signal;
			const cancelled = () => speaker.problem("cancelled", { en: "Stopped.", pl: "Zatrzymano." });
			const failed = (why: string) => speaker.problem("model-failed",
				{ en: "The model {model} did not answer: {why}", pl: "Model {model} nie odpowiedział: {why}" },
				{ fix: { en: "Try again, or choose another model in this plugin's settings.", pl: "Spróbuj ponownie albo wybierz inny model w ustawieniach tej wtyczki." }, goTo: "models", values: { model: spec.id, why: plainly(why) } });
			let message;
			try {
				message = await inference.complete({
					model: spec, purpose, signal: both, ...(options ? { options } : {}),
					context: { systemPrompt: system, messages: [{ role: "user", content: prompt, timestamp: Date.now() }] },
				});
			} catch (error) {
				if (both.aborted) throw cancelled();
				throw failed(error instanceof Error ? error.message : String(error));
			}
			if (message.stopReason === "aborted") throw cancelled();
			if (message.stopReason === "error") throw failed(message.errorMessage ?? "error");
			const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("").trim();
			if (message.stopReason === "length") throw failed(speaker.say({ en: "the answer was cut off", pl: "odpowiedź została ucięta" }));
			if (!text) throw failed(speaker.say({ en: "the answer was empty", pl: "odpowiedź była pusta" }));
			return text;
		},
	};
}

/** Providers answer with JSON: '400: {"message":"..."}'. People need the sentence in it. */
export function plainly(why: string): string {
	const said = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(why)?.[1];
	const status = /^\s*(\d{3})\b/.exec(why)?.[1];
	return (said ? `${said.replace(/\\(["\\/])/g, "$1").replace(/\\[nrt]/g, " ")}${status ? ` (${status})` : ""}` : why).slice(0, 300);
}

/** The first complete JSON object or array in a model's answer, with or without a code fence.
 * Returns undefined when there is none; validate the shape yourself. With `key`: the last complete object
 * that has it, so that an example or a draft before the answer is not taken for the answer. */
export function jsonIn(text: string, _key?: string): unknown {
	for (let start = text.search(/[{[]/); start !== -1 && start < text.length; ) {
		let depth = 0, quoted = false;
		for (let i = start; i < text.length; i++) {
			const c = text[i];
			if (quoted) { if (c === "\\") i++; else if (c === '"') quoted = false; continue; }
			if (c === '"') quoted = true;
			else if (c === "{" || c === "[") depth++;
			else if ((c === "}" || c === "]") && --depth === 0) {
				try { return JSON.parse(text.slice(start, i + 1)); } catch { break; }
			}
		}
		const next = text.slice(start + 1).search(/[{[]/);
		if (next === -1) return undefined;
		start += next + 1;
	}
	return undefined;
}
