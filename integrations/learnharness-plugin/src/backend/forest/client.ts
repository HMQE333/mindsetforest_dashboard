/** MCP over HTTP to supabase/functions/mcp: JSON-RPC in, one JSON answer out, no session. */
import { ProblemError } from "../../shared/problem.ts";
import { isObject } from "../input.ts";
import type { Services } from "../services/index.ts";
import { redact } from "../services/redact.ts";

export const PROTOCOL = "2025-06-18";
const TIMEOUT_MS = 10_000;

export interface Address { endpoint: string; key: string }
export interface CallOptions { signal?: AbortSignal; timeoutMs?: number; /** Ask once more after a network error or 5xx. Only for calls that may run twice. */ again?: boolean }
export type ForestClient = ReturnType<typeof createClient>;

/** What people paste: the full MCP address, or only the Supabase project address. */
export function readEndpoint(text: string): string | undefined {
	let url: URL;
	try { url = new URL(text.trim()); } catch { return undefined; }
	const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
	if ((url.protocol !== "https:" && !(url.protocol === "http:" && local)) || url.username || url.password) return undefined;
	if (url.pathname === "/" && /\.supabase\.co$/.test(url.hostname)) url.pathname = "/functions/v1/mcp";
	url.search = ""; url.hash = "";
	return url.toString().replace(/\/$/, "");
}

export function createClient(s: Pick<Services, "problem" | "signal">) {
	let nextId = 1;
	const unreachable = (why: string) => s.problem("forest-unreachable",
		{ en: "MindsetForest did not answer: {why}", pl: "MindsetForest nie odpowiada: {why}" },
		{ fix: { en: "Check the internet connection and the address in Settings > Agents (MCP) of MindsetForest.", pl: "Sprawdź internet i adres w MindsetForest: Ustawienia > Agents (MCP)." }, goTo: "forest", values: { why: redact(why).slice(0, 200) } });

	async function once(to: Address, method: string, params: unknown, options: CallOptions): Promise<unknown> {
		const ms = options.timeoutMs ?? TIMEOUT_MS;
		const timeout = AbortSignal.timeout(ms);
		const signal = AbortSignal.any([timeout, s.signal, ...(options.signal ? [options.signal] : [])]);
		let status: number, text: string;
		try {
			const res = await fetch(to.endpoint, {
				method: "POST", signal, redirect: "error", // never carry the key to another address
				headers: { authorization: `Bearer ${to.key}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": PROTOCOL },
				body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, ...(params === undefined ? {} : { params }) }),
			});
			status = res.status; text = await res.text();
		} catch (error) {
			if (options.signal?.aborted || s.signal.aborted) throw s.problem("cancelled", { en: "Stopped.", pl: "Zatrzymano." });
			if (timeout.aborted) throw unreachable(`${ms / 1000} s`);
			const cause = (error as { cause?: { code?: string } }).cause?.code;
			throw unreachable(cause ?? (error as Error).message);
		}
		if (status === 401 || status === 403) throw s.problem("key-refused",
			{ en: "MindsetForest refused the key.", pl: "MindsetForest odrzucił klucz." },
			{ fix: { en: "It may have been revoked. Create a new one in MindsetForest: Settings > Agents (MCP), and paste it here.", pl: "Mógł zostać unieważniony. Utwórz nowy w MindsetForest: Ustawienia > Agents (MCP) i wklej go tutaj." }, goTo: "forest" });
		if (status >= 500 || status === 429) throw Object.assign(unreachable(`HTTP ${status}`), { transient: true });
		let body: unknown;
		try { body = JSON.parse(text); } catch { /* below */ }
		if (status === 404 || !isObject(body) || (!("result" in body) && !("error" in body))) throw unreachable(status === 200 ? "not an MCP server" : `HTTP ${status}`);
		if (isObject(body.error)) throw unreachable(String(body.error.message ?? "error"));
		return body.result;
	}
	async function request(to: Address, method: string, params: unknown, options: CallOptions = {}): Promise<unknown> {
		try { return await once(to, method, params, options); }
		catch (error) {
			const again = options.again && error instanceof ProblemError && error.problem.code === "forest-unreachable" && !(error.message.includes(`${TIMEOUT_MS / 1000} s`));
			if (!again) throw error;
			await new Promise((r) => setTimeout(r, 250));
			return once(to, method, params, options);
		}
	}
	return {
		request,
		/** Run a tool and return its structured answer. A tool's own refusal becomes a Problem. */
		async tool(to: Address, name: string, args: Record<string, unknown>, options: CallOptions = {}): Promise<Record<string, unknown>> {
			const result = await request(to, "tools/call", { name, arguments: args }, options);
			const said = isObject(result) && Array.isArray(result.content) ? result.content.map((c: unknown) => (isObject(c) && typeof c.text === "string" ? c.text : "")).join("\n") : "";
			if (isObject(result) && result.isError) {
				const scope = /no "([a-z]+)" permission/.exec(said)?.[1];
				if (scope) throw s.problem("missing-scope",
					{ en: 'This key has no "{scope}" permission.', pl: 'Ten klucz nie ma uprawnienia "{scope}".' },
					{ fix: { en: 'Turn on "{scope}" for this agent in MindsetForest: Settings > Agents (MCP).', pl: 'Włącz "{scope}" dla tego agenta w MindsetForest: Ustawienia > Agents (MCP).' }, goTo: "forest", values: { scope } });
				if (/not found/i.test(said)) throw s.problem("not-found", { en: "There is no such note in the Archive.", pl: "Nie ma takiej notatki w Archiwum." });
				throw s.problem("bad-input", { en: "MindsetForest refused: {why}", pl: "MindsetForest odmówił: {why}" }, { values: { why: redact(said).slice(0, 300) } });
			}
			if (isObject(result) && isObject(result.structuredContent)) return result.structuredContent;
			try { const parsed: unknown = JSON.parse(said); if (isObject(parsed)) return parsed; } catch { /* below */ }
			throw unreachable("unexpected answer");
		},
	};
}
