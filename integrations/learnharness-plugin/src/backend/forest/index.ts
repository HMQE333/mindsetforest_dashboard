import type { ForestNote, ForestStatus } from "../../shared/types.ts";
import { isProblem } from "../../shared/problem.ts";
import { count, isObject, needText, optionalText } from "../input.ts";
import type { BackendModule, ForestApi } from "../module.ts";
import { looksLikeCredential } from "../services/redact.ts";
import { createClient, PROTOCOL, readEndpoint } from "./client.ts";
import { PAGE, searchNotes, type RawNote } from "./search.ts";
import { forestTools } from "./tools.ts";

const KEY = "forest";
const KEY_SHAPE = /^mfa_[0-9a-f]{48}$/; // what the server accepts; anything else is a paste error
type Saved = Pick<ForestStatus, "endpoint" | "agent" | "scopes" | "checkedAt">;

const text = (v: unknown) => (typeof v === "string" ? v : "");
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const plainTag = (t: string) => t.trim().replace(/^#/, "").toLowerCase();
const rawNote = (v: unknown): RawNote[] => (isObject(v) && typeof v.id === "string" ? [{ id: v.id, title: text(v.title), content: text(v.content), tags: texts(v.tags), created_at: text(v.created_at) }] : []);

/** MCP client for the MindsetForest Archive. */
export const forest: BackendModule<"forest", ForestApi> = {
	async activate(s) {
		const store = s.store<Saved>({
			file: "forest/connection.json", version: 1, empty: () => ({ endpoint: "" }),
			migrate: (d) => {
				const v = isObject(d) ? d : {};
				return { endpoint: readEndpoint(text(v.endpoint)) ?? "", ...(text(v.agent) ? { agent: text(v.agent) } : {}), ...(Array.isArray(v.scopes) ? { scopes: texts(v.scopes) } : {}), ...(text(v.checkedAt) ? { checkedAt: text(v.checkedAt) } : {}) };
			},
		});
		const client = createClient(s);
		let saved = await store.read(), problem: ForestStatus["problem"], hasKey = !!s.secrets.get(KEY) && !!saved.endpoint;

		const address = () => {
			const key = hasKey ? s.secrets.get(KEY) : undefined;
			if (!key) throw s.problem("no-key", { en: "MindsetForest is not connected.", pl: "MindsetForest nie jest podłączony." },
				{ fix: { en: "Create an agent key in MindsetForest: Settings > Agents (MCP), and paste it in this plugin's settings.", pl: "Utwórz klucz agenta w MindsetForest: Ustawienia > Agents (MCP) i wklej go w ustawieniach tej wtyczki." }, goTo: "forest" });
			return { endpoint: saved.endpoint, key };
		};
		const status = (): ForestStatus => ({ ...saved, hasKey, ...(saved.scopes ? { canSave: saved.scopes.includes("notes") } : {}), ...(problem ? { problem } : {}) });
		const secretNote = () => s.problem("looks-secret", { en: "This note seems to hold a password or a key, so it was not read.", pl: "Ta notatka wygląda na hasło lub klucz, więc nie została odczytana." });

		async function check(to: { endpoint: string; key: string }): Promise<Saved> {
			await client.request(to, "initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: s.ctx.manifest.id, version: s.ctx.manifest.version } });
			const can = await client.tool(to, "get_capabilities", {});
			return { endpoint: to.endpoint, agent: text(can.agent), scopes: texts(can.scopes), checkedAt: new Date().toISOString() };
		}
		const readNote = async (id: string, signal?: AbortSignal): Promise<RawNote> => {
			const { note } = await client.tool(address(), "get_note", { id }, { again: true, ...(signal ? { signal } : {}) });
			const [found] = rawNote(note);
			if (!found) throw s.problem("not-found", { en: "There is no such note in the Archive.", pl: "Nie ma takiej notatki w Archiwum." });
			return found;
		};
		async function find(question: string, { tag, limit = 8, signal }: { tag?: string; limit?: number; signal?: AbortSignal } = {}) {
			const to = address();
			// The whole fan-out has one deadline: a tutor waits for it.
			const all = AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]);
			return searchNotes({
				find: async (query, size) => {
					const ask = async (more: object) => { const { notes } = await client.tool(to, "search_notes", { query, limit: size, ...more }, { signal: all, again: true }); return (Array.isArray(notes) ? notes : []).flatMap(rawNote); };
					if (!tag) return ask({});
					const found = await ask({ tag });
					if (found.length >= size) return found;
					// The app keeps tags as typed, the server compares them with the small-letter form only.
					const wanted = plainTag(tag), seen = new Set(found.map((n) => n.id));
					return [...found, ...(await ask({ limit: PAGE })).filter((n) => !seen.has(n.id) && n.tags.some((t) => plainTag(t) === wanted))].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, size);
				},
				read: (id) => readNote(id, all),
				hidden: looksLikeCredential,
			}, question, limit);
		}
		const api: ForestApi & { find: typeof find } = {
			find,
			ready: () => hasKey,
			async search(question, options): Promise<ForestNote[]> { return (await find(question, options)).notes; },
			async read(id, signal) {
				const note = await readNote(needText(id, "id", 60), signal);
				if (looksLikeCredential({ name: note.title, text: note.content })) throw secretNote();
				return { id: note.id, title: note.title, text: note.content, tags: note.tags };
			},
			async profile(signal) {
				const me = await client.tool(address(), "get_context", {}, { again: true, ...(signal ? { signal } : {}) });
				return { notes: text(me.notes), lenses: text(me.lenses), season: text(me.season) };
			},
			async save(note) {
				const body = note.text.trim().slice(0, 50_000), title = note.title.replace(/\s+/g, " ").trim().slice(0, 180);
				const create = (name: string) => client.tool(address(), "create_note", { title: name, content: body, ...(note.tags?.length ? { tags: note.tags.slice(0, 19) } : {}) }, { again: true });
				let made = await create(title);
				if (made.duplicate === true) {
					// For ten minutes the server takes the same title for a retry and drops the text.
					// If that text differs from ours, it was another note: save under a title of its own.
					const before = await readNote(text(made.id)).catch(() => undefined);
					if (before?.content.trim() !== body) made = await create(`${title} (${new Date().toISOString().slice(11, 19)})`);
				}
				return { id: text(made.id), ...(made.duplicate === true ? { duplicate: true } : {}) };
			},
		};

		let release = () => {};
		const contribute = () => {
			release();
			release = () => {};
			if (!hasKey) return;
			const offReaders = s.contribute({ agents: ["teacher", "prober", "practice", "free"], tools: () => forestTools(s, api).read });
			const offWriter = s.contribute({ agents: ["teacher", "practice", "free"], tools: () => forestTools(s, api).write });
			release = () => { offReaders(); offWriter(); };
		};
		contribute();
		const changed = () => { contribute(); s.emit("forest.changed", { hasKey }); return status(); };

		return {
			api,
			ops: {
				"forest.status": status,
				async "forest.saveKey"({ key, endpoint }) {
					const secret = needText(key, "key", 200).replace(/^Bearer\s+/i, "");
					const where = optionalText(endpoint, "endpoint", 500);
					const target = where ? readEndpoint(where) : saved.endpoint;
					if (!target) throw s.problem("bad-input", { en: "This is not an address of MindsetForest.", pl: "To nie jest adres MindsetForest." },
						{ fix: { en: "Copy the MCP address from MindsetForest: Settings > Agents (MCP). It starts with https:// and ends with /functions/v1/mcp.", pl: "Skopiuj adres MCP z MindsetForest: Ustawienia > Agents (MCP). Zaczyna się od https:// i kończy na /functions/v1/mcp." }, goTo: "forest" });
					if (!KEY_SHAPE.test(secret)) throw s.problem("bad-input", { en: "This is not an agent key.", pl: "To nie jest klucz agenta." },
						{ fix: { en: "The key starts with mfa_ and has 52 characters. MindsetForest shows it once, when you create it in Settings > Agents (MCP).", pl: "Klucz zaczyna się od mfa_ i ma 52 znaki. MindsetForest pokazuje go raz, przy tworzeniu w Ustawienia > Agents (MCP)." }, goTo: "forest" });
					let next: Saved = { endpoint: target }, trouble: ForestStatus["problem"];
					try { next = await check({ endpoint: target, key: secret }); }
					catch (error) {
						// A refused key replaces nothing. An unreachable server is no reason to type it again.
						if (!isProblem(error, "forest-unreachable")) throw error;
						trouble = error.problem;
					}
					s.secrets.set(KEY, secret);
					saved = await store.update(() => next);
					problem = trouble; hasKey = true;
					return changed();
				},
				async "forest.clearKey"() {
					s.secrets.set(KEY, undefined);
					saved = await store.update((d) => ({ endpoint: d.endpoint }));
					problem = undefined; hasKey = false;
					return changed();
				},
				async "forest.test"() {
					const to = address();
					try {
						const next = await check(to);
						saved = await store.update(() => next);
						problem = undefined;
					} catch (error) {
						if (!isProblem(error)) throw error;
						problem = error.problem;
					}
					return status();
				},
				async "forest.search"({ question, tag, limit }) {
					const label = optionalText(tag, "tag", 60);
					return { notes: await api.search(optionalText(question, "question", 400), { ...(label ? { tag: label } : {}), limit: count(limit, 10, 1, 30) }) };
				},
			},
			dispose: () => release(),
		};
	},
};
