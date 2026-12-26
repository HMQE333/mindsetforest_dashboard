import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { ByproductItem, ByproductState, Problem, Wishes, WishKind } from "../../shared/types.ts";
import { isProblem } from "../../shared/problem.ts";
import { aliases } from "../context/briefing.ts";
import { OWN_NOTE, OWN_TAG } from "../context/digest.ts";
import { readLesson, tail } from "../context/lesson.ts";
import { count, isObject, needId, oneOf, optionalText } from "../input.ts";
import type { BackendModule, ByproductApi } from "../module.ts";
import type { JsonStore } from "../services/store.ts";
import { checkItems } from "./check.ts";
import { byproductPrompt, BYPRODUCT_SYSTEM, KINDS, RESULT_SCHEMA, type Taste } from "./prompt.ts";

/** New tutor text before a pass is worth its cost: three or four paragraphs. */
const ENOUGH = 900;
/** The most lesson text one pass reads; older text is let go. */
const WINDOW = 9000;
/** Nobody reads the list right now: wait instead of piling up. */
const UNREAD = 12;
const MAX_ITEMS = 200, TASTE = 30;
const WORKER = "byproduct";

interface Chat { items: ByproductItem[]; /** Tutor messages already looked through. */ done: string[]; lastPassAt?: string }
interface Input { passage: string; kinds: WishKind[]; known: [string, import("../../shared/types.ts").Anchor][]; earlier: { title: string; body: string }[] }
const LABELS: Record<WishKind, { en: string; pl: string }> = {
	"video-idea": { en: "Video idea", pl: "Pomysł na film" }, metaphor: { en: "Metaphor", pl: "Metafora" }, story: { en: "Story", pl: "Historia" }, anecdote: { en: "Anecdote", pl: "Anegdota" },
	"memory-palace": { en: "Memory palace", pl: "Pałac pamięci" }, mnemonic: { en: "Mnemonic", pl: "Mnemotechnika" }, question: { en: "Question", pl: "Pytanie" }, custom: { en: "Note", pl: "Notatka" },
};

/** The quiet collector: reads along after the tutor and sets things aside. It never speaks up (O5):
 * its only sign is the number in `byproduct.changed`. */
export const byproduct: BackendModule<"byproduct", ByproductApi> = {
	async activate(s) {
		const log = s.log.in("byproduct");
		const readWishes = (v: unknown, base: Wishes): Wishes => {
			const w = isObject(v) ? v : {};
			return {
				on: typeof w.on === "boolean" ? w.on : base.on, useContext: typeof w.useContext === "boolean" ? w.useContext : base.useContext,
				kinds: Array.isArray(w.kinds) ? KINDS.filter((k) => (w.kinds as unknown[]).includes(k)) : base.kinds,
				text: typeof w.text === "string" ? w.text.trim().slice(0, 1500) : base.text,
			};
		};
		const nothing: Wishes = { on: false, kinds: [], text: "", useContext: true };
		const wishStore = s.store<Wishes>({ file: "byproduct/wishes.json", version: 1, empty: () => nothing, migrate: (d) => readWishes(d, nothing) });
		const tasteStore = s.store<{ pinned: Taste[]; dismissed: Taste[] }>({
			file: "byproduct/taste.json", version: 1, empty: () => ({ pinned: [], dismissed: [] }),
			migrate: (d) => ({ pinned: isObject(d) && Array.isArray(d.pinned) ? d.pinned : [], dismissed: isObject(d) && Array.isArray(d.dismissed) ? d.dismissed : [] }),
		});
		let wishes = await wishStore.read();
		/** Free words alone are a wish too. */
		const kindsOf = (w: Wishes): WishKind[] => (w.kinds.length ? w.kinds : w.text ? ["custom"] : []);

		const stores = new Map<string, JsonStore<Chat>>();
		const folder = "byproduct/sessions";
		function storeOf(chatId: string): JsonStore<Chat> {
			let store = stores.get(chatId);
			if (!store) stores.set(chatId, (store = s.store<Chat>({
				file: `${folder}/${chatId}.json`, version: 1, empty: () => ({ items: [], done: [] }),
				migrate: (d) => {
					const v = isObject(d) ? d : {};
					return { items: Array.isArray(v.items) ? v.items : [], done: Array.isArray(v.done) ? v.done : [], ...(typeof v.lastPassAt === "string" ? { lastPassAt: v.lastPassAt } : {}) };
				},
			})));
			return store;
		}
		const chatOf = (value: unknown) => needId(value, "chatId");

		const working = new Map<string, string>(), problems = new Map<string, Problem>(), failures = new Map<string, number>();
		const fresh = (chat: Chat) => chat.items.filter((i) => i.state === "new").length;
		const tell = (chatId: string, chat: Chat) => s.emit("byproduct.changed", { chatId, fresh: fresh(chat), working: working.has(chatId) });
		function view(chatId: string, chat: Chat): ByproductState {
			const problem = problems.get(chatId);
			return { chatId, wishes, items: chat.items.filter((i) => i.state !== "dismissed"), fresh: fresh(chat), working: working.has(chatId), ...(problem ? { problem } : {}), ...(chat.lastPassAt ? { lastPassAt: chat.lastPassAt } : {}) };
		}

		// ---------------------------------------------------------------- one pass
		const off = s.ctx.workers.register({
			id: WORKER, instructions: BYPRODUCT_SYSTEM, resultSchema: RESULT_SCHEMA as never,
			validateResult(result, { input }) {
				const { passage, kinds, known, earlier } = input as Input;
				const { items, faults } = checkItems(result, { passage, kinds, known: new Map(known), earlier });
				// One good item is worth keeping as it is; the rest is dropped below.
				if (!items.length && faults.length) throw new Error(`No item can be used. ${faults.join(" ")} Correct them, or submit an empty list.`);
			},
		});
		async function pass(chatId: string, asked: boolean): Promise<void> {
			if (working.has(chatId) || s.signal.aborted) return;
			const kinds = kindsOf(wishes);
			if (!kinds.length || (!asked && (!wishes.on || (failures.get(chatId) ?? 0) >= 3))) return;
			const record = s.ctx.learning.getSession(chatId);
			if (!record) { if (asked) throw s.problem("not-found", { en: "This session does not exist.", pl: "Nie ma takiej sesji." }); return; }
			const lesson = readLesson(record);
			working.set(chatId, ""); // taken before the first wait, so that two events start one pass
			let started = false;
			const store = storeOf(chatId);
			try {
				const chat = await store.read(), done = new Set(chat.done);
				const news = lesson.tutor.filter((t) => !done.has(t.id));
				const size = news.reduce((n, t) => n + t.text.length, 0);
				if (!asked && (size < ENOUGH || fresh(chat) >= UNREAD)) return;
				// "Look now" with little or nothing new goes over the last pages again; what is there already is refused as a duplicate.
				const read = asked && size < ENOUGH ? lesson.tutor : news;
				const passage = tail(read.map((t) => t.text).join("\n\n"), WINDOW);
				if (!passage.trim()) throw s.problem("bad-input", { en: "There is nothing to collect from yet: the lesson has not begun.", pl: "Nie ma jeszcze z czego zbierać: lekcja się nie zaczęła." });
				started = true;
				problems.delete(chatId);
				tell(chatId, chat);
				const { spec } = await s.models.resolve("byproduct");
				const context = wishes.useContext ? s.peers.context : undefined, known = aliases(context?.anchors() ?? []);
				const taste = await tasteStore.read();
				const earlier = chat.items.map(({ title, body }) => ({ title, body }));
				const input: Input = { passage, kinds, known: [...known], earlier };
				const task = s.ctx.workers.start(WORKER, {
					requestId: randomUUID(), input, model: spec, purpose: asked ? "user" : "background", maxTurns: 4, timeoutMs: 4 * 60_000,
					prompt: byproductPrompt({ wishes, kinds, title: lesson.title, passage, packs: context?.active() ?? [], known, collected: chat.items, pinned: taste.pinned.slice(0, 8), dismissed: taste.dismissed.slice(0, 20) }),
				});
				working.set(chatId, task.id);
				const outcome = await s.ctx.workers.wait(task.id, s.signal);
				if (outcome.status !== "succeeded") {
					if (outcome.status === "cancelled") return;
					throw s.problem("model-failed", { en: "Collecting did not work: {why}", pl: "Zbieranie się nie udało: {why}" }, { goTo: "models", values: { why: outcome.error.message.slice(0, 200) } });
				}
				await store.update((d) => {
					// Checked again here: another pass or a dismissal may have come in between.
					const { items } = checkItems(outcome.result, { passage, kinds, known, earlier: d.items });
					const at = new Date().toISOString();
					d.items = [...items.map((i): ByproductItem => ({ ...i, id: randomUUID(), chatId, state: "new", createdAt: at })), ...d.items];
					while (d.items.length > MAX_ITEMS) {
						const drop = d.items.findLastIndex((i) => i.state === "dismissed"), or = d.items.findLastIndex((i) => i.state === "seen");
						d.items.splice(drop >= 0 ? drop : or >= 0 ? or : d.items.length - 1, 1);
					}
					d.done = [...new Set([...d.done, ...read.map((t) => t.id)])].slice(-3000);
					d.lastPassAt = at;
				});
				failures.delete(chatId);
			} catch (error) {
				if (s.signal.aborted) return;
				if (!started) throw error;
				if (!isProblem(error)) log.warn("a pass failed", error);
				failures.set(chatId, (failures.get(chatId) ?? 0) + 1);
				problems.set(chatId, isProblem(error) ? error.problem : s.problem("internal", { en: "Collecting did not work.", pl: "Zbieranie się nie udało." }).problem);
			} finally {
				working.delete(chatId);
				if (started && !s.signal.aborted) tell(chatId, await store.read().catch((): Chat => ({ items: [], done: [] })));
			}
		}
		const quietly = (chatId: string) => { void pass(chatId, false).catch((error) => log.warn("a pass could not start", error)); };
		const offEvents = s.ctx.events.on((event) => { if (event.type === "turn-settled" && wishes.on) quietly(event.chatId); });
		const offSettings = s.settings.onChange(() => failures.clear());

		// ---------------------------------------------------------------- what the learner does
		async function edit(chatId: string, itemId: string, how: (item: ByproductItem) => void): Promise<{ chat: Chat; item: ByproductItem }> {
			let item: ByproductItem | undefined;
			const chat = await storeOf(chatId).update((d) => { item = d.items.find((i) => i.id === itemId); if (item) how(item); });
			if (!item) throw s.problem("not-found", { en: "This item no longer exists.", pl: "Tej pozycji już nie ma." });
			return { chat, item };
		}
		return {
			api: {},
			ops: {
				async "byproduct.get"({ chatId }) { const id = chatOf(chatId); return view(id, await storeOf(id).read()); },
				async "byproduct.wishes"({ wishes: patch }) {
					if (patch !== undefined) {
						if (isObject(patch)) optionalText(patch.text, "text", 1500);
						wishes = await wishStore.update((d) => readWishes(patch, d));
						failures.clear(); problems.clear();
						if (!wishes.on) for (const task of working.values()) if (task) s.ctx.workers.cancel(task);
					}
					return wishes;
				},
				async "byproduct.seen"({ chatId }) {
					const id = chatOf(chatId);
					const chat = await storeOf(id).update((d) => { for (const i of d.items) if (i.state === "new") i.state = "seen"; });
					tell(id, chat);
					return view(id, chat);
				},
				async "byproduct.mark"({ chatId, itemId, as }) {
					const id = chatOf(chatId), state = oneOf(as, "as", ["pinned", "seen", "dismissed"]);
					const { chat, item } = await edit(id, needId(itemId, "itemId"), (i) => { i.state = state; });
					await tasteStore.update((d) => {
						const others = (list: Taste[]) => list.filter((t) => t.id !== item.id);
						d.pinned = others(d.pinned); d.dismissed = others(d.dismissed);
						if (state === "seen") return;
						d[state] = [{ id: item.id, kind: item.kind, title: item.title, body: item.body.slice(0, 200) }, ...d[state]].slice(0, TASTE);
					});
					tell(id, chat);
					return view(id, chat);
				},
				async "byproduct.save"({ chatId, itemId, to }) {
					const id = chatOf(chatId), target = oneOf(to, "to", ["obsidian", "archive"]);
					const { item } = await edit(id, needId(itemId, "itemId"), () => {});
					if (item.saved?.some((x) => x.to === target)) return item; // a second click adds nothing
					const lesson = s.ctx.learning.getSession(id)?.title ?? "", at = new Date().toISOString();
					const origin = [s.say(LABELS[item.kind]), lesson, at.slice(0, 10)].filter(Boolean).join(" · ");
					const body = `${item.body}\n\n> ${item.quote}\n\n*${origin}*`;
					let where: string;
					if (target === "obsidian") {
						const { context } = s.peers;
						if (!context) throw s.problem("internal", { en: "The context part of the plugin did not start.", pl: "Część wtyczki od kontekstu nie wystartowała." });
						({ where } = await context.saveToVault({ title: s.say({ en: OWN_NOTE[0]!, pl: OWN_NOTE[1]! }), markdown: `## ${item.title}\n\n${body}` }));
					} else {
						const { forest } = s.peers;
						if (!forest) throw s.problem("internal", { en: "The MindsetForest part of the plugin did not start.", pl: "Część wtyczki od MindsetForest nie wystartowała." });
						await forest.save({ title: item.title, text: body, tags: [OWN_TAG, item.kind] });
						where = "MindsetForest";
					}
					return (await edit(id, item.id, (i) => { i.saved = [...(i.saved ?? []), { to: target, where, at }]; if (i.state === "new") i.state = "seen"; })).item;
				},
				async "byproduct.pinned"({ limit }) {
					const files = await fs.readdir(path.join(s.dataDirectory, folder)).catch(() => [] as string[]);
					const items: ByproductItem[] = [];
					for (const file of files) {
						const id = /^([A-Za-z0-9][A-Za-z0-9_.-]*)\.json$/.exec(file)?.[1];
						if (id && !file.includes(".unreadable-")) items.push(...(await storeOf(id).read()).items.filter((i) => i.state === "pinned"));
					}
					return { items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, count(limit, 100, 1, 500)) };
				},
				async "byproduct.run"({ chatId }) {
					const id = chatOf(chatId);
					if (!kindsOf(wishes).length) throw s.problem("bad-input", { en: "Say first what to collect.", pl: "Napisz najpierw, co zbierać." }, { goTo: "byproduct" });
					failures.delete(id);
					// What can be refused is refused now; the model is not waited for.
					await Promise.race([pass(id, true), new Promise((r) => setTimeout(r, 150))]);
					return view(id, await storeOf(id).read());
				},
			},
			dispose() { offEvents(); offSettings(); off(); },
		};
	},
};
