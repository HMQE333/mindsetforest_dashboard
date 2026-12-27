/** A small stand-in for the app, for unit tests of backend modules:
 *
 *   const host = await createHost({ ask: (request) => '{"title": ...}' });
 *   const s = await createServices(host.ctx, {});            // or: await host.activate() for the whole plugin
 *   await host.call("board.get", { scope: "home" });
 *   host.events, host.instructions(), host.tools("teacher"), host.turnSettled("chat_1"); await host.close();
 *
 * It follows the real host where our code depends on it: real files in a temporary data folder,
 * one storage scope at a time, refused names, JSON-only traffic, and with `release: true` no
 * "free" agent, as in the released 0.9.3. It is not a proof that something works in the app. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ChatRecord, PluginAgentKind, PluginBackendContext, PluginInferenceRequest, PluginTaskOutcome, PluginWorkerDefinition, PluginWorkerStartOptions } from "learnharness-plugin-api";
import { activate } from "../src/backend/main.ts";
import { ProblemError } from "../src/shared/problem.ts";
import type { Envelope, OpIn, OpName, OpOut } from "../src/shared/types.ts";

export interface HostOptions {
	/** Answers ctx.inference. Throw to fail. */
	ask?: (request: PluginInferenceRequest) => Answer | Promise<Answer>;
	/** Context size of the model in the host's catalog; null = the app does not know it. */
	window?: number | null;
	/** Answers ctx.workers: the value given to submit_result. Throw to fail the task. */
	work?: (definition: PluginWorkerDefinition, options: PluginWorkerStartOptions) => unknown;
	/** The models take pictures, as the app's catalog says. */
	sees?: boolean;
	/** Another model in the app's Cheap slot than in Strong, which is "fake-model". */
	cheap?: string;
	/** false = no model configured. */
	model?: boolean;
	sessions?: Record<string, Partial<ChatRecord>>;
	release?: boolean;
	/** Keep using an existing data folder, to test a restart. */
	dataDirectory?: string;
}
/** Text, or pieces that arrive one after another, or an answer that was cut off at a length limit. */
export type Answer = string | AsyncIterable<string> | { cut: string };
const json = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

export async function createHost(options: HostOptions = {}) {
	const dataDirectory = options.dataDirectory ?? fs.mkdtempSync(path.join(os.tmpdir(), "mfc-test-"));
	const controller = new AbortController();
	const handlers = new Map<string, (input: unknown) => unknown>();
	const listeners = new Set<(event: any) => void>();
	const instructions = new Set<{ agents: PluginAgentKind[]; text: string }>();
	const tools = new Set<{ agents: PluginAgentKind[]; create: (context: any) => AgentTool<any>[] }>();
	const events: { topic: string; data: any }[] = [];
	const requests: PluginInferenceRequest[] = [];
	const definitions = new Map<string, PluginWorkerDefinition>();
	const tasks: { id: string; definitionId: string; options: PluginWorkerStartOptions; outcome: Promise<PluginTaskOutcome> }[] = [];
	const cleanups: (() => void | Promise<void>)[] = [];
	const off = <T>(set: Set<T>, item: T) => { set.add(item); return () => { set.delete(item); }; };
	const agentsOk = (agents: PluginAgentKind[]) => { if (!agents.length || (options.release && agents.includes("free"))) throw new Error("Plugin contributions require explicit nonempty targets"); };

	const locate = (relative: string) => {
		if (!/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(relative) || /(?:^|\/)\.\.?(?:\/|$)/.test(relative)
			|| /^(?:agents|tasks)\/|^usage\.jsonl$|^credentials\.json$/.test(relative)) throw new Error(`Refused plugin storage path: ${relative}`);
		return path.join(dataDirectory, relative);
	};
	const read = (relative: string) => { const file = locate(relative); return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined; };
	const replace = (relative: string, text: string) => { const file = locate(relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
	const rows = (list: readonly unknown[]) => list.map((row) => `${JSON.stringify(row)}\n`).join("");
	let queue: Promise<unknown> = Promise.resolve();

	const slot = options.model === false ? null : { model: { provider: "fake", id: "fake-model" } };
	const ctx = {
		manifest: JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8")),
		directory: path.join(import.meta.dirname, "..", "dist"), dataDirectory, signal: controller.signal,
		cleanup: (fn: () => void) => { cleanups.push(fn); },
		storage: {
			withWriteScope<T>(write: (scope: any) => T): Promise<T> {
				const turn = queue.then(() => {
					controller.signal.throwIfAborted();
					const value = write({
						readText: read, replaceText: replace,
						readJsonl: (f: string) => (read(f) ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line)),
						appendJsonl: (f: string, list: unknown[]) => replace(f, (read(f) ?? "") + rows(list)),
						replaceJsonl: (f: string, list: unknown[]) => replace(f, rows(list)),
					});
					if (value instanceof Promise) throw new Error("A storage callback must be synchronous");
					return value;
				});
				queue = turn.catch(() => {});
				return turn;
			},
		},
		handle(name: string, handler: (input: unknown) => unknown) { if (handlers.has(name)) throw new Error(`Duplicate plugin operation: ${name}`); handlers.set(name, handler); return () => handlers.delete(name); },
		events: { on: (fn: (event: any) => void) => off(listeners, fn), emit: (topic: string, data: unknown) => { events.push({ topic, data: json(data) }); } },
		registerInstructions: (c: { agents: PluginAgentKind[]; text: string }) => { agentsOk(c.agents); return off(instructions, c); },
		registerTools: (c: { agents: PluginAgentKind[]; create: (context: any) => AgentTool<any>[] }) => { agentsOk(c.agents); return off(tools, c); },
		learning: {
			directory: dataDirectory,
			listSessions: () => Object.entries(options.sessions ?? {}).map(([id, chat]) => ({ ...chat, id })),
			getSession: (id: string) => (options.sessions?.[id] ? json({ id, ...options.sessions[id] }) : null),
		},
		inference: {
			catalog: async () => ({ models: slot ? [{ ...slot.model, contextWindow: options.window === undefined ? 200_000 : options.window, maxTokens: 32_000, input: options.sees ? ["text", "image"] : ["text"] }, ...(options.cheap ? [{ provider: "fake", id: options.cheap, contextWindow: 200_000, maxTokens: 32_000, input: ["text"] }] : [])] : [], defaults: null, providers: [], rolePins: {}, slots: { strong: slot, cheap: slot && options.cheap ? { model: { provider: "fake", id: options.cheap } } : slot, vision: null } }),
			/** Like the app: ends the wait at once when the signal aborts, whatever `ask` is doing. */
			async *stream(request: PluginInferenceRequest) {
				requests.push(request);
				let text = "";
				const message = (stopReason: string, more = {}) => ({ role: "assistant", usage: {}, timestamp: Date.now(), content: text ? [{ type: "text", text }] : [], stopReason, ...more });
				const aborted = new Promise<never>((_ok, no) => { const stop = () => no(new DOMException("aborted", "AbortError")); if (request.signal?.aborted) stop(); else request.signal?.addEventListener("abort", stop, { once: true }); });
				aborted.catch(() => {});
				const wait = <T>(value: T | Promise<T>) => Promise.race([value, aborted]);
				try {
					yield { type: "start", partial: message("stop") };
					const answer = await wait((options.ask ?? (() => { throw new Error("this test has no `ask`"); }))(request));
					if (typeof answer === "string") text = answer;
					else if ("cut" in answer) { text = answer.cut; yield { type: "done", reason: "length", message: message("length") }; return; }
					else for (const pieces = answer[Symbol.asyncIterator](); ;) { const next = await wait(pieces.next()); if (next.done) break; text += next.value; yield { type: "text_delta", delta: next.value, partial: message("stop") }; }
					yield request.signal?.aborted ? { type: "error", reason: "aborted", error: message("aborted") } : { type: "done", reason: "stop", message: message("stop") };
				} catch (error) { yield { type: "error", reason: "error", error: message(request.signal?.aborted ? "aborted" : "error", { errorMessage: (error as Error).message }) }; }
			},
			async complete(request: PluginInferenceRequest) {
				for await (const event of this.stream(request) as AsyncIterable<any>) if (event.type === "done" || event.type === "error") return event.message ?? event.error;
				throw new Error("ended without a message");
			},
		},
		workers: {
			register(d: PluginWorkerDefinition) { if (definitions.has(d.id)) throw new Error(`Duplicate worker: ${d.id}`); definitions.set(d.id, d); return () => definitions.delete(d.id); },
			start(definitionId: string, start: PluginWorkerStartOptions) {
				const known = tasks.find((t) => t.options.requestId === start.requestId);
				if (known) return { id: known.id, status: "running" };
				const definition = definitions.get(definitionId);
				if (!definition) throw new Error(`Unknown worker: ${definitionId}`);
				const id = `task_${tasks.length + 1}`;
				const outcome = (async (): Promise<PluginTaskOutcome> => {
					try {
						if (!options.work) throw new Error("this test has no `work`");
						const result = json(await options.work(definition, start));
						await definition.validateResult?.(result, { taskId: id, input: start.input, signal: controller.signal });
						return { id, status: "succeeded", result };
					} catch (error) { return { id, status: "failed", error: { code: "run_error", message: (error as Error).message } }; }
				})();
				tasks.push({ id, definitionId, options: json(start), outcome });
				return { id, status: "queued" };
			},
			wait: (id: string) => tasks.find((t) => t.id === id)!.outcome,
			cancel() {}, list: () => [], async dispose() {},
		},
	};
	let release: undefined | void | (() => void | Promise<void>);
	return {
		ctx: ctx as unknown as PluginBackendContext, dataDirectory, events, requests, tasks,
		/** Start the whole backend, as the app does. */
		async activate() { release = await activate(ctx as unknown as PluginBackendContext); },
		async call<K extends OpName>(name: K, input?: OpIn<K>): Promise<OpOut<K>> {
			const handler = handlers.get(name);
			if (!handler) throw new Error(`Unknown plugin operation: ${name}`);
			const reply = json(await handler(json(input))) as Envelope<OpOut<K>>;
			if (!reply.ok) throw new ProblemError(reply.problem);
			return reply.value;
		},
		operations: () => [...handlers.keys()],
		/** Everything we add to the prompt of this agent right now. */
		instructions: (agent: PluginAgentKind) => [...instructions].filter((i) => i.agents.includes(agent)).map((i) => i.text),
		tools: (agent: PluginAgentKind, chatId = "chat_1") => [...tools].filter((t) => t.agents.includes(agent)).flatMap((t) => t.create({ chatId, agent, sessionKindId: "teach" })),
		turnSettled(chatId: string) { for (const listener of [...listeners]) listener({ type: "turn-settled", chatId }); },
		/** Disable. The data folder stays when it was given, so that a second host can open it. */
		async close() {
			controller.abort();
			await release?.();
			for (const fn of cleanups) await fn();
			if (!options.dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
		},
	};
}
