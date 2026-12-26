/** A stand-in for supabase/functions/mcp that follows its contract where our client depends on it:
 * the key's shape and 401 body, scopes, JSON-RPC envelopes, tool errors as `isError`, and
 * search_notes as ONE literal phrase compared like ILIKE (case ignored, accents not, "_" is any
 * character, "%,()*" become spaces), newest first, limit 50, text cut at 600 characters.
 *
 *   const forest = await startMockForest({ notes: [...] }); forest.url; forest.key; forest.calls; await forest.close();
 * By hand: node tests/mock-forest.ts 3190     (prints the address and a key) */
import { randomUUID } from "node:crypto";
import http from "node:http";

export interface MockNote { id?: string; title: string; content: string; tags?: string[]; created_at?: string }
export interface MockForestOptions {
	notes?: MockNote[];
	scopes?: string[];
	context?: { notes?: string; lenses?: string; season?: string };
	port?: number;
	/** Change the answer: a status, a body that is not JSON, or a delay. Called for every request. */
	fault?: (method: string, tool: string | undefined) => { status?: number; body?: string; delayMs?: number } | undefined;
}
type Obj = Record<string, any>;
class ToolError extends Error {}
const str = (v: unknown, name: string, max: number, required = true): string | undefined => {
	if (v === undefined || v === null || v === "") { if (required) throw new ToolError(`${name} is required`); return undefined; }
	if (typeof v !== "string") throw new ToolError(`${name} must be a string`);
	const t = v.trim();
	if (t.length > max) throw new ToolError(`${name} is longer than ${max} characters`);
	return t;
};
const uuid = (v: unknown) => { const id = str(v, "id", 40)!; if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ToolError("id is not a valid id"); return id; };
const ilike = (text: string, phrase: string) => new RegExp([...phrase].map((c) => (c === "_" ? "[\\s\\S]" : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join(""), "iu").test(text);

export async function startMockForest(options: MockForestOptions = {}) {
	const key = "mfa_" + "0123456789abcdef".repeat(3);
	let scopes = options.scopes ?? ["read", "notes"];
	const notes = (options.notes ?? []).map((n, i) => ({ source_url: null, updated_at: "", tags: [] as string[], created_at: new Date(Date.UTC(2026, 0, 1) - i * 86_400_000).toISOString(), ...n, id: n.id ?? randomUUID() }));
	const actions: { title: string; id: string; at: number }[] = [];
	const calls: { method: string; tool?: string; args?: Obj }[] = [];
	const TOOLS: Record<string, { scope: string; run: (a: Obj) => Obj }> = {
		get_capabilities: { scope: "read", run: () => ({ agent: "LearnHarness", scopes, tools: Object.keys(TOOLS).filter((t) => scopes.includes(TOOLS[t]!.scope)), note: "" }) },
		get_context: { scope: "read", run: () => ({ notes: "", lenses: "", season: "", updated_at: null, ...options.context }) },
		search_notes: { scope: "read", run: (a) => {
			const q = str(a.query, "query", 200, false), tag = str(a.tag, "tag", 60, false)?.replace(/^#/, "").toLowerCase();
			const limit = Math.min(50, Math.max(1, Math.floor(Number(a.limit) || 10))), safe = q?.replace(/[%,()*]/g, " ");
			return { notes: [...notes].sort((x, y) => y.created_at.localeCompare(x.created_at))
				.filter((n) => (!tag || n.tags.includes(tag)) && (!safe || ilike(n.title, safe) || ilike(n.content, safe)))
				.slice(0, limit).map((n) => ({ ...n, content: n.content.slice(0, 600) })) };
		} },
		get_note: { scope: "read", run: (a) => { const id = uuid(a.id), note = notes.find((n) => n.id === id); if (!note) throw new ToolError("Note not found"); return { note }; } },
		create_note: { scope: "notes", run: (a) => {
			const title = str(a.title, "title", 200)!, content = str(a.content, "content", 50000)!;
			if (a.tags !== undefined && (!Array.isArray(a.tags) || a.tags.some((t: unknown) => typeof t !== "string"))) throw new ToolError("tags must be a list of strings");
			const tags = [...new Set([...(a.tags ?? []).map((t: string) => t.trim().replace(/^#/, "").toLowerCase()), "agent-result"])];
			const dup = actions.find((x) => x.title === title && Date.now() - x.at < 600_000);
			if (dup) return { id: dup.id, duplicate: true };
			const id = randomUUID();
			notes.push({ id, title, content, tags, source_url: null, created_at: new Date().toISOString(), updated_at: "" });
			actions.push({ title, id, at: Date.now() });
			return { id, action_id: randomUUID() };
		} },
	};
	function handle(msg: Obj): Obj | null {
		const { id } = msg, ok = (result: unknown) => ({ jsonrpc: "2.0", id, result }), err = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
		if (msg.method === "initialize") return ok({ protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "mindsetforest", version: "0.3.0" }, instructions: "" });
		if (String(msg.method).startsWith("notifications/")) return null;
		if (msg.method === "ping") return ok({});
		if (msg.method !== "tools/call") return err(-32601, `Method not found: ${msg.method}`);
		const tool = TOOLS[msg.params?.name];
		if (!tool) return err(-32602, `Unknown tool: ${msg.params?.name}`);
		const refuse = (text: string) => ok({ isError: true, content: [{ type: "text", text }] });
		if (!scopes.includes(tool.scope)) return refuse(`This agent has no "${tool.scope}" permission. The user can grant it in Settings → Agents.`);
		try { const out = tool.run(msg.params.arguments ?? {}); return ok({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out }); }
		catch (e) { return refuse(e instanceof ToolError ? e.message : "Something went wrong"); }
	}
	let revoked = false, fault = options.fault, busy = 0, most = 0;
	const server = http.createServer(async (req, res) => {
		most = Math.max(most, ++busy);
		res.on("close", () => { busy--; });
		const send = (status: number, body?: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body)); };
		let text = "";
		for await (const chunk of req) text += chunk;
		if (req.method !== "POST") return send(405, "Method not allowed");
		let msg: Obj | undefined;
		try { msg = JSON.parse(text); } catch { /* 400 below */ }
		const f = fault?.(msg?.method, msg?.params?.name);
		if (f?.delayMs) await new Promise((r) => setTimeout(r, f.delayMs));
		if (f?.status || f?.body !== undefined) return send(f.status ?? 200, f.body ?? {});
		if (!/^Bearer\s+(mfa_[0-9a-f]{48})$/.test(req.headers.authorization ?? "") || !req.headers.authorization!.endsWith(key) || revoked) return send(401, { error: "Unauthorized: send Authorization: Bearer <agent key from Settings → Agents>" });
		if (!msg) return send(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
		calls.push({ method: msg.method, ...(msg.params?.name ? { tool: msg.params.name, args: msg.params.arguments } : {}) });
		const out = handle(msg);
		return out === null ? send(202) : send(200, out);
	});
	await new Promise<void>((r) => server.listen(options.port ?? 0, "127.0.0.1", r));
	return {
		url: `http://127.0.0.1:${(server.address() as { port: number }).port}/functions/v1/mcp`, key, notes, calls,
		/** The most requests that were open at one moment. */
		mostAtOnce: () => most,
		revoke() { revoked = true; }, scopes(next: string[]) { scopes = next; }, fault(next: MockForestOptions["fault"]) { fault = next; },
		close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
	};
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).at(-1)!)) {
	const { DEMO_NOTES } = await import("./fixtures/forest-notes.ts");
	const forest = await startMockForest({ port: Number(process.argv[2] ?? 3190), notes: DEMO_NOTES, context: { notes: "Runs a small web studio. Trades options as a hobby. Used to teach chess to children.", lenses: "Thinks in feedback loops and incentives.", season: "Writing a video series about the body until spring." } });
	console.log(`${forest.url}\n${forest.key}`);
}
