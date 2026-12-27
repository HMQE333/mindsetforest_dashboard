import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { PluginCallPurpose, PluginInference, PluginInferenceOptions } from "learnharness-plugin-api";
import type { Bilingual, ModelUse, Problem, ResolvedModel } from "../../shared/types.ts";
import { ProblemError } from "../../shared/problem.ts";
import type { Speaker } from "./i18n.ts";
import { redact } from "./redact.ts";
import { MODEL_USES, type SettingsService } from "./settings.ts";

/** Which of the host's slots serves a use without an own choice. Writing Python needs the strong one, and so does
 * planning: choosing what must be seen is the hard part, and in our exams it decided whether a picture was worth
 * showing. The words are read by the model that planned them: a weak reader passes the faults of a weak planner.
 * Digests and finds are frequent and nobody waits for them. When the preferred slot is empty the other is
 * used: both are models the learner configured, and settings.get shows which one it is. */
const SLOT: Record<Exclude<ModelUse, "planner">, "strong" | "cheap"> = { author: "strong", digest: "cheap", byproduct: "cheap" };

/** The context a model needs for each use, in tokens: our longest prompt, the answer, and what the app holds back. */
const NEEDS: Record<ModelUse, number> = { planner: 16_000, author: 24_000, digest: 12_000, byproduct: 12_000 };
/** For callers that set none: nobody waits for ever. */
const LIMITS = { silent: 120_000, total: 420_000 };

export interface AskOptions {
	use: ModelUse;
	system: string;
	prompt: string;
	/** "user" only when the learner asked for exactly this just now; otherwise "background". */
	purpose: PluginCallPurpose;
	options?: PluginInferenceOptions;
	signal?: AbortSignal;
	/** Ask the app's Strong model, whatever the learner chose for this use. Only when `stronger` says that it is another one. */
	strong?: boolean;
	/** How long to wait, in ms: `silent` without any sign of life (the answer is streamed, each piece is a
	 * sign), `total` in all. Over either: a `model-failed` Problem that says so, never "cancelled". */
	limits?: { silent?: number; total?: number };
	/** Pictures that go with the prompt: JPEG as base64. Only through `look`, which knows who can see. */
	images?: readonly string[];
}
export interface Models {
	/** The model for a use, in the shape workers and inference take. Throws `no-model`. */
	resolve(use: ModelUse, strong?: boolean): Promise<ResolvedModel & { spec: { provider: string; id: string; thinkingLevel?: ResolvedModel["thinkingLevel"] } }>;
	all(): Promise<Record<ModelUse, ResolvedModel | null>>;
	/** The app's Strong model is there and is another one than this use has. */
	stronger(use: ModelUse): Promise<boolean>;
	/** Models that will not work well as they are set up in the app. */
	notes(): Promise<Partial<Record<ModelUse, Problem>>>;
	/** One request, no tools: the text of the answer. Throws `no-model`, `model-failed` or
	 * `cancelled`. Long background work that should survive belongs in ctx.workers. */
	ask(request: AskOptions): Promise<string>;
	/** This model takes pictures, as far as the app and what happened so far tell. */
	sees(use: ModelUse, strong?: boolean): Promise<boolean>;
	/** The same with pictures, when this model takes them. When it does not, when the provider refuses them or none reached the model, it is asked
	 * `without` them, and that model gets no more pictures until the next start. `saw`: which of the two was answered. */
	look(request: AskOptions & { images: readonly string[]; without: { system: string; prompt: string } }): Promise<{ text: string; saw: boolean }>;
}
/** What a model writes that was sent a picture and got none. */
export const NO_IMAGE = "NO IMAGE";
/** A provider that says it cannot take a picture, or takes the request for malformed. */
const TAKES_NONE = /image|vision|multi-?modal|modalit|\b(?:400|404|413|415|422)\b/i;

export function createModels(inference: PluginInference, settings: SettingsService, speaker: Speaker, signal: AbortSignal): Models {
	async function all() {
		const catalog = await inference.catalog();
		const out = {} as Record<ModelUse, ResolvedModel | null>;
		for (const use of MODEL_USES) {
			const own = settings.get().models[use];
			if (own) { out[use] = { ...own, from: "settings" }; continue; }
			const order = (use === "planner" ? (settings.get().board.pictures === "faster" ? "cheap" : "strong") : SLOT[use]) === "strong" ? (["strong", "cheap"] as const) : (["cheap", "strong"] as const);
			const slot = order.find((name) => catalog.slots[name]?.model);
			out[use] = slot ? inSlot(catalog, slot) : null;
		}
		return out;
	}
	const inSlot = (catalog: Awaited<ReturnType<PluginInference["catalog"]>>, slot: "strong" | "cheap"): ResolvedModel | null => {
		const pin = catalog.slots[slot];
		return pin?.model ? { provider: pin.model.provider, id: pin.model.id, ...(pin.thinkingLevel ? { thinkingLevel: pin.thinkingLevel } : {}), from: slot } : null;
	};
	/** Models whose provider refused a picture. Not saved: a provider may learn it, or the learner may switch it on. */
	const blind = new Set<string>();
	async function resolve(use: ModelUse, strong = false) {
		const found = (strong ? inSlot(await inference.catalog(), "strong") : null) ?? (await all())[use];
		if (!found) throw speaker.problem("no-model",
			{ en: "No model is connected.", pl: "Żaden model nie jest podłączony." },
			{ fix: { en: "Choose the Strong and Cheap models in the app's Settings, or a model in this plugin's settings.", pl: "Wybierz modele Strong i Cheap w ustawieniach aplikacji albo model w ustawieniach tej wtyczki." }, goTo: "models" });
		const { from: _from, ...spec } = found;
		return { ...found, spec };
	}
	const LARGER: Bilingual = {
		en: "Set a larger Context (at least {need}) for this model in the app's Settings, and in Ollama too if it runs there, or choose another model.",
		pl: "Ustaw większy Kontekst (Context, co najmniej {need}) dla tego modelu w ustawieniach aplikacji, a jeśli działa w Ollamie, to także tam, albo wybierz inny model.",
	};
	const models: Models = {
		resolve, all,
		async stronger(use) {
			const [now, best] = await Promise.all([all(), inference.catalog().then((catalog) => inSlot(catalog, "strong"))]), mine = now[use];
			return !!best && !!mine && (best.provider !== mine.provider || best.id !== mine.id);
		},
		async notes() {
			const [chosen, { models }] = await Promise.all([all(), inference.catalog()]);
			const out: Partial<Record<ModelUse, Problem>> = {};
			for (const use of MODEL_USES) {
				const model = chosen[use], size = model && models.find((m) => m.provider === model.provider && m.id === model.id)?.contextWindow;
				if (model && size && size < NEEDS[use]) out[use] = speaker.problem("model-failed",
					{ en: "{model} is set to read only {size} tokens at once. This needs about {need}.", pl: "{model} ma ustawione tylko {size} tokenów naraz. Tu potrzeba około {need}." },
					{ fix: LARGER, goTo: "models", values: { model: model.id, size, need: NEEDS[use] } }).problem;
			}
			return out;
		},
		async ask({ use, strong, system, prompt, purpose, options, signal: caller, limits, images }) {
			const { spec } = await resolve(use, strong);
			const late = new AbortController(), outer = caller ? AbortSignal.any([signal, caller]) : signal, both = AbortSignal.any([outer, late.signal]);
			const silent = limits?.silent ?? LIMITS.silent, total = limits?.total ?? LIMITS.total;
			let waited = 0;
			const over = (ms: number) => () => { waited = ms; late.abort(); };
			let quiet = setTimeout(over(silent), silent);
			const end = setTimeout(over(total), total);
			const failed = (raw: string) => {
				const { why, fix, detail } = explain(raw);
				return speaker.problem("model-failed", { en: `The model {model} did not answer: ${why.en}`, pl: `Model {model} nie odpowiedział: ${why.pl}` },
					{ fix: fix === "larger" ? LARGER : fix, goTo: "models", values: { model: spec.id, need: NEEDS[use] }, ...(detail ? { detail } : {}) });
			};
			/** Why the wait ended, when it was not the model's doing. */
			const stopped = () => {
				if (outer.aborted) return speaker.problem("cancelled", { en: "Stopped.", pl: "Zatrzymano." });
				if (waited) return speaker.problem("model-failed", { en: "The model {model} did not answer within {n} s.", pl: "Model {model} nie odpowiedział w ciągu {n} s." },
					{ fix: { en: "Try again, or choose a faster model in this plugin's settings.", pl: "Spróbuj ponownie albo wybierz szybszy model w ustawieniach tej wtyczki." }, goTo: "models", values: { model: spec.id, n: Math.round(waited / 1000) } });
				return undefined;
			};
			let message: AssistantMessage | undefined;
			try {
				if (both.aborted) throw stopped();
				for await (const event of inference.stream({
					model: spec, purpose, signal: both, ...(options ? { options } : {}),
					context: { systemPrompt: system, messages: [{ role: "user", content: images?.length ? [{ type: "text", text: prompt }, ...images.map((data) => ({ type: "image" as const, data, mimeType: "image/jpeg" }))] : prompt, timestamp: Date.now() }] },
				})) {
					clearTimeout(quiet);
					if (event.type === "done") message = event.message; else if (event.type === "error") message = event.error;
					if (message) break;
					if (!both.aborted) quiet = setTimeout(over(silent), silent);
				}
			} catch (error) {
				throw stopped() ?? failed(error instanceof Error ? error.message : String(error));
			} finally { clearTimeout(quiet); clearTimeout(end); }
			const early = stopped();
			if (early) throw early;
			if (!message || message.stopReason === "error" || message.stopReason === "aborted") throw failed(message?.errorMessage ?? "the connection ended early");
			const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("").trim();
			if (message.stopReason === "length") throw failed("cut off: context length");
			if (!text) throw failed("empty answer");
			return text;
		},
		async sees(use, strong) {
			const { spec } = await resolve(use, strong);
			return !blind.has(`${spec.provider}/${spec.id}`) && !!(await inference.catalog()).models.find((m) => m.provider === spec.provider && m.id === spec.id)?.input?.includes("image");
		},
		async look({ images, without, ...request }) {
			const { spec } = await resolve(request.use, request.strong), name = `${spec.provider}/${spec.id}`;
			if (images.length && await models.sees(request.use, request.strong)) try {
				const text = await models.ask({ ...request, images });
				if (!text.includes(NO_IMAGE)) return { text, saw: true };
				blind.add(name);
			} catch (error) {
				// Too slow, or stopped: asking again would not be quicker. Only an answer of the provider has a `detail`.
				const detail = error instanceof ProblemError && error.problem.code === "model-failed" ? error.problem.detail : undefined;
				if (!detail) throw error;
				if (TAKES_NONE.test(detail)) blind.add(name);
			}
			return { text: await models.ask({ ...request, ...without }), saw: false };
		},
	};
	return models;
}

const RETRY: Bilingual = { en: "Try again, or choose another model in this plugin's settings.", pl: "Spróbuj ponownie albo wybierz inny model w ustawieniach tej wtyczki." };
const CONNECT: Bilingual = { en: "Check this connection in the app's Settings, or choose another model in this plugin's settings.", pl: "Sprawdź to połączenie w ustawieniach aplikacji albo wybierz inny model w ustawieniach tej wtyczki." };
/** What providers usually say, in plain words. The first that fits; the raw text goes to `detail`. */
const KNOWN: [RegExp, Bilingual, Bilingual | "larger"][] = [
	[/cut off: context length/, { en: "the answer was cut off, because the model has too little room", pl: "odpowiedź została ucięta, bo model ma za mało miejsca" }, "larger"],
	[/context.{0,20}(?:length|window|size)|too many tokens|prompt is too long|maximum context|input.{0,20}too long/i, { en: "the request does not fit into it", pl: "pytanie się w nim nie mieści" }, "larger"],
	[/^empty answer$/, { en: "the answer was empty", pl: "odpowiedź była pusta" }, RETRY],
	[/managed tasks support|not raw inference|raw inference/i, { en: "this connection works only inside lessons, not for plugins", pl: "to połączenie działa tylko w lekcjach, nie we wtyczkach" }, { en: "Choose a model of another provider in this plugin's settings.", pl: "Wybierz w ustawieniach tej wtyczki model innego dostawcy." }],
	[/insufficient|quota|billing|credit|payment|\b402\b/i, { en: "the account has no credit left", pl: "na koncie skończyły się środki" }, { en: "Top up the account at the provider, or choose another model in this plugin's settings.", pl: "Doładuj konto u dostawcy albo wybierz inny model w ustawieniach tej wtyczki." }],
	[/\b429\b|rate.?limit|too many requests/i, { en: "too many requests in a short time", pl: "za dużo zapytań w krótkim czasie" }, { en: "Wait a minute and try again, or choose another model in this plugin's settings.", pl: "Odczekaj minutę i spróbuj ponownie albo wybierz inny model w ustawieniach tej wtyczki." }],
	[/\b40[13]\b|unauthori[sz]ed|forbidden|api.?key|authenticat|permission/i, { en: "the provider refused the access key", pl: "dostawca odrzucił klucz dostępu" }, CONNECT],
	[/overload|\b5\d\d\b|unavailable at|service unavailable|internal server error|bad gateway/i, { en: "the provider is overloaded or has a fault right now", pl: "dostawca jest teraz przeciążony albo ma awarię" }, RETRY],
	[/\b404\b|not found|does not exist|unavailable in host catalog|unknown model/i, { en: "the provider does not know this model", pl: "dostawca nie zna tego modelu" }, { en: "Choose another model in this plugin's settings.", pl: "Wybierz inny model w ustawieniach tej wtyczki." }],
	[/ECONN|ENOTFOUND|EAI_AGAIN|fetch failed|network|connection|socket|timed? ?out/i, { en: "it could not be reached", pl: "nie ma z nim połączenia" }, { en: "Check the internet connection. If the model runs on this computer, check that its program is running.", pl: "Sprawdź połączenie z internetem. Jeśli model działa na tym komputerze, sprawdź, czy jego program jest uruchomiony." }],
];
/** A provider's error for a person: one plain reason, one thing to do, and the raw text for a folded line. */
export function explain(raw: string): { why: Bilingual; fix: Bilingual | "larger"; detail?: string } {
	const hit = KNOWN.find(([pattern]) => pattern.test(raw)), said = redact(plainly(raw));
	const ours = hit === KNOWN[0] || hit === KNOWN[2];
	return { why: hit?.[1] ?? { en: "it reported an error", pl: "zgłosił błąd" }, fix: hit?.[2] ?? RETRY, ...(ours ? {} : { detail: said }) };
}

/** Providers answer with JSON: '400: {"message":"..."}'. People need the sentence in it. */
export function plainly(why: string): string {
	const said = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(why)?.[1];
	const status = /^\s*(\d{3})\b/.exec(why)?.[1];
	return (said ? `${said.replace(/\\(["\\/])/g, "$1").replace(/\\[nrt]/g, " ")}${status ? ` (${status})` : ""}` : why).slice(0, 300);
}

/** `MAX_WORK` characters looked at in all keep the app responsive (some 30 ms), whatever a looping model writes. */
const MAX_SCAN = 200_000, MAX_TRIES = 50, MAX_WORK = 400_000;
/** A looping model can nest without end; nothing we ask for goes deeper than 8. */
const MAX_DEPTH = 40;
/** Reads one JSON value that starts at `start`, forgiving what models often write: trailing commas, line breaks
 * inside strings, single quotes. Linear. Gives the text as real JSON and where it ends. */
function readFrom(text: string, start: number): { json: string; end: number } | undefined {
	const out: string[] = [], open: string[] = [];
	let comma = -1, last = ""; // where a comma waits for a value; the last character that is not space
	for (let i = start; i < text.length; i++) {
		const c = text[i]!;
		if (c === '"' || (c === "'" && /[[{,:]/.test(last))) {
			out.push('"');
			for (i++; i < text.length && text[i] !== c; i++) {
				const x = text[i]!;
				if (x === "\\") { const next = text[++i] ?? ""; out.push(next === "'" ? "'" : /["\\/bfnrtu]/.test(next) ? `\\${next}` : `\\\\${next === "\n" ? "\\n" : next}`); }
				else if (x === '"') out.push('\\"');
				else out.push(x < " " ? (x === "\n" ? "\\n" : x === "\t" ? "\\t" : "") : x);
			}
			if (i >= text.length) return undefined;
			out.push('"');
			last = '"'; comma = -1;
			continue;
		}
		if (c === "{" || c === "[") { if (open.push(c) > MAX_DEPTH) return undefined; }
		else if (c === "}" || c === "]") {
			if (open.pop() !== (c === "}" ? "{" : "[")) return undefined;
			if (comma !== -1) out[comma] = "";
		}
		out.push(c);
		if (/\S/.test(c)) { comma = c === "," ? out.length - 1 : -1; last = c; }
		if (!open.length) return { json: out.join(""), end: i + 1 };
	}
	return undefined;
}
const isMap = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** The JSON object in a model's answer, with or without a code fence or thoughts around it: the first complete one,
 * or an array when there is no object outside of it. Returns undefined when there is none; validate the shape
 * yourself. With `key`: the last complete object that has it, so that an example or a draft before the answer is
 * not taken for the answer. */
export function jsonIn(answer: string, key?: string): unknown {
	const text = answer.slice(-MAX_SCAN).replace(/<(think|thinking|thought|reasoning)>[\s\S]*?<\/\1>/gi, " ");
	let list: unknown, found: unknown, tries = 0, work = 0;
	const valueAt = (at: number): { value: unknown; end: number } | undefined => {
		const read = readFrom(text, at);
		work += (read?.end ?? text.length) - at;
		try { return read && { value: JSON.parse(read.json), end: read.end }; } catch { return undefined; }
	};
	const has = (value: unknown) => isMap(value) && Object.hasOwn(value, key!);
	// Only what looks like the start of an object or a list counts as a try, so a row of brackets costs nothing.
	const starts = /\{(?=\s*["'}])|\[(?=\s*[[{"'\]\d-])/g;
	for (let at = starts.exec(text); at && tries < MAX_TRIES && work < MAX_WORK; at = starts.exec(text)) {
		const read = valueAt(at.index);
		if (!read) { tries++; continue; }
		const { value } = read;
		starts.lastIndex = read.end;
		// The answer may be wrapped once: {"result": {...}} or [{...}].
		if (key !== undefined) found = has(value) ? value : Object.values(value as object).findLast(has) ?? found;
		else if (isMap(value) || (value as unknown[]).some(isMap)) return value;
		else list ??= value;
	}
	if (key === undefined || found !== undefined) return key === undefined ? list : found;
	// Something before the answer never closed: look back from the key itself.
	for (let at = text.lastIndexOf(`"${key}"`), n = 0; at > 0 && n < 8; n++) {
		at = text.lastIndexOf("{", at - 1);
		const value = at === -1 ? undefined : valueAt(at)?.value;
		if (has(value)) return value;
	}
	return undefined;
}
