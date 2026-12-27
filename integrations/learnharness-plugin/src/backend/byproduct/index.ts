import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { ByproductItem, ByproductState, Problem, Wishes, WishKind } from "../../shared/types.ts";
import { isProblem } from "../../shared/problem.ts";
import { aliases } from "../context/briefing.ts";
import { OWN_NOTE, OWN_TAG } from "../context/digest.ts";
import { readLesson, tail, type Lesson } from "../context/lesson.ts";
import { count, isObject, needId, oneOf, optionalText } from "../input.ts";
import type { BackendModule, ByproductApi } from "../module.ts";
import type { JsonStore } from "../services/store.ts";
import { jsonIn } from "../services/models.ts";
import { tokens } from "../context/instructions.ts";
import type { ContextWithVaults } from "../context/index.ts";
import { checkItems, spotOf, type Checked } from "./check.ts";
import { byproductPrompt, byproductSystem, correction, KINDS, pickKnown, RESULT_SCHEMA, type Spot, type Taste } from "./prompt.ts";
import { pruneTasks } from "./tasks.ts";

/** When a pass is worth its cost. One call reads several messages of the tutor: after `enough` new
 * characters and `gap` since the last one, or when the lesson rests for `pause` with at least `least`. */
export const PACE = { enough: 3000, gap: 5 * 60_000, pause: 3 * 60_000, least: 900 };
/** The most lesson text one pass reads; older text is let go. */
const WINDOW = 9000;
/** Nobody reads the list right now: wait instead of piling up. */
const UNREAD = 12;
const MAX_ITEMS = 200, TASTE = 30, WALK = 300;
/** What a tutor writes in an hour of a lively lesson, for the estimate beside the switch. */
const HOUR = 24_000;
const LIMITS = { silent: 60_000, total: 180_000 };
const WORKER = "byproduct";
/** The one provider that refuses plain requests and works only through the app's workers. */
const WORKERS_ONLY = "antigravity";

interface Chat { items: ByproductItem[]; /** Tutor messages already looked through. */ done: string[]; lastPassAt?: string; /** How many so far: whose turn it is among the things known. */ passes?: number }
type Rules = Parameters<typeof checkItems>[1];
const LABELS: Record<WishKind, { en: string; pl: string }> = {
	"video-idea": { en: "Video idea", pl: "Pomysł na film" }, metaphor: { en: "Metaphor", pl: "Metafora" }, story: { en: "Story", pl: "Historia" }, anecdote: { en: "Anecdote", pl: "Anegdota" },
	"memory-palace": { en: "Memory palace", pl: "Pałac pamięci" }, mnemonic: { en: "Mnemonic", pl: "Mnemotechnika" }, question: { en: "Question", pl: "Pytanie" }, custom: { en: "Note", pl: "Notatka" },
};

const texts = (v: unknown, ...keys: string[]) => isObject(v) && keys.every((k) => typeof v[k] === "string");
/** One damaged entry in a file must not stop the others (O14). */
const soundItem = (v: unknown): v is ByproductItem => texts(v, "id", "title", "body", "quote", "createdAt") && KINDS.includes((v as ByproductItem).kind) && ["new", "seen", "pinned", "dismissed"].includes((v as ByproductItem).state);
const soundTaste = (v: unknown): Taste[] => (Array.isArray(v) ? v.filter((x): x is Taste => texts(x, "id", "kind", "title", "body")) : []);
/** The wishes name a language: then the items need not be in the one of the lesson. */
const FOREIGN = /\b(?:po|in|auf) (?:angielsk|polsk|niemieck|hiszpańsk|francusk|włosk|english|polish|german|spanish|french|deutsch)|\b(?:język|language)/iu;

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
			migrate: (d) => ({ pinned: soundTaste(isObject(d) && d.pinned), dismissed: soundTaste(isObject(d) && d.dismissed) }),
		});
		const walkStore = s.store<{ spots: Spot[] }>({
			file: "byproduct/walk.json", version: 1, empty: () => ({ spots: [] }),
			migrate: (d) => ({ spots: isObject(d) && Array.isArray(d.spots) ? d.spots.filter((x): x is Spot => isObject(x) && typeof x.id === "string" && typeof x.place === "string" && [x.title, x.point, x.lesson].every((t) => t === undefined || typeof t === "string")) : [] }),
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
					return { items: Array.isArray(v.items) ? v.items.filter(soundItem) : [], done: Array.isArray(v.done) ? v.done.filter((x) => typeof x === "string") : [], ...(typeof v.passes === "number" ? { passes: v.passes } : {}), ...(typeof v.lastPassAt === "string" ? { lastPassAt: v.lastPassAt } : {}) };
				},
			})));
			return store;
		}
		const chatOf = (value: unknown) => needId(value, "chatId");

		const working = new Map<string, AbortController>(), missed = new Set<string>(), timers = new Map<string, NodeJS.Timeout>(), problems = new Map<string, Problem>(), failures = new Map<string, number>();
		const fresh = (chat: Chat) => chat.items.filter((i) => i.state === "new").length;
		const tell = (chatId: string, chat: Chat) => s.emit("byproduct.changed", { chatId, fresh: fresh(chat), working: working.has(chatId) });
		/** Roughly what an hour costs: the fixed part and what is sent along, for every pass, and the lesson once. */
		function hourly(): ByproductState["hourly"] {
			const kinds = kindsOf(wishes);
			if (!kinds.length) return undefined;
			const context = wishes.useContext ? s.peers.context : undefined, sample = "ą".repeat(PACE.enough);
			const input = byproductPrompt({ wishes, kinds, title: "", passage: sample, packs: context?.active() ?? [], known: pickKnown(aliases(context?.anchors() ?? []), "", 0), collected: [], pinned: [], dismissed: [], walk: [] });
			const passes = Math.min(Math.floor(3600_000 / PACE.gap), Math.ceil(HOUR / PACE.enough));
			// 500 for what is collected and pinned by then, 700 for the answer.
			return { passes, tokens: Math.round((passes * (tokens(byproductSystem(kinds)) + tokens(input) + 1200)) / 1000) * 1000 };
		}
		/** Until a vault is chosen in settings, the vaults of the contexts can be offered on the card. */
		const vaults = async () => (s.settings.get().obsidian.vault ? [] : ((await (s.peers.context as ContextWithVaults | undefined)?.vaults?.()) ?? []));
		async function view(chatId: string, chat: Chat): Promise<ByproductState> {
			const problem = problems.get(chatId), cost = hourly(), offered = await vaults();
			return { chatId, wishes, items: chat.items.filter((i) => i.state !== "dismissed"), fresh: fresh(chat), working: working.has(chatId), ...(problem ? { problem } : {}), ...(chat.lastPassAt ? { lastPassAt: chat.lastPassAt } : {}), ...(cost ? { hourly: cost } : {}), ...(offered.length ? { vaults: offered } : {}) };
		}

		// ---------------------------------------------------------------- one pass
		/** What a running worker task is checked against. In memory: the app keeps every task's input on disk for ever. */
		const rules = new Map<string, Rules>();
		const off = s.ctx.workers.register({
			id: WORKER, instructions: byproductSystem(KINDS, "tool"), resultSchema: RESULT_SCHEMA as never,
			validateResult(result, { input }) {
				const by = rules.get(String((input as { pass?: unknown }).pass));
				if (!by) return;
				const { items, faults } = checkItems(result, by);
				// One good item is worth keeping as it is; the rest is dropped below.
				if (!items.length && faults.length) throw new Error(`No item can be used. ${faults.join(" ")} Correct them, or submit an empty list.`);
			},
		});
		async function byWorker(prompt: string, by: Rules, asked: boolean, signal: AbortSignal): Promise<unknown> {
			const { spec } = await s.models.resolve("byproduct"), requestId = randomUUID();
			rules.set(requestId, by);
			try {
				const task = s.ctx.workers.start(WORKER, { requestId, input: { pass: requestId }, prompt, model: spec, purpose: asked ? "user" : "background", maxTurns: 4, timeoutMs: 4 * 60_000 });
				const stop = () => s.ctx.workers.cancel(task.id);
				signal.addEventListener("abort", stop, { once: true });
				try {
					const outcome = await s.ctx.workers.wait(task.id, s.signal);
					if (outcome.status === "succeeded") return outcome.result;
					signal.throwIfAborted();
					throw s.problem("model-failed", { en: "Collecting did not work: {why}", pl: "Zbieranie się nie udało: {why}" }, { goTo: "models", values: { why: outcome.error.message.slice(0, 200) } });
				} finally { signal.removeEventListener("abort", stop); }
			} finally { rules.delete(requestId); }
		}
		async function byAsking(kinds: WishKind[], prompt: string, by: Rules, asked: boolean, signal: AbortSignal): Promise<unknown> {
			const ask = (text: string) => s.models.ask({ use: "byproduct", system: byproductSystem(kinds), prompt: text, purpose: asked ? "user" : "background", signal, limits: LIMITS });
			const answer = await ask(prompt), found = jsonIn(answer, "items"), readable = isObject(found) && Array.isArray(found.items), { items, faults } = checkItems(found, by);
			if (items.length || (readable && !faults.length)) return found;
			const second = jsonIn(await ask(correction(prompt, answer, faults)), "items");
			if (!readable && !(isObject(second) && Array.isArray(second.items))) throw s.problem("model-failed", { en: "Collecting did not work: the model's answer could not be read.", pl: "Zbieranie się nie udało: odpowiedzi modelu nie dało się odczytać." }, { goTo: "models" });
			return second;
		}
		async function pass(chatId: string, asked: boolean): Promise<void> {
			if (s.signal.aborted) return;
			if (working.has(chatId)) { missed.add(chatId); return; }
			const kinds = kindsOf(wishes);
			if (!kinds.length || (!asked && (!wishes.on || (failures.get(chatId) ?? 0) >= 3))) return;
			const record = s.ctx.learning.getSession(chatId);
			if (!record) { if (asked) throw s.problem("not-found", { en: "This session does not exist.", pl: "Nie ma takiej sesji." }); return; }
			const lesson = readLesson(record), stop = new AbortController(), signal = AbortSignal.any([s.signal, stop.signal]);
			working.set(chatId, stop); // taken before the first wait, so that two events start one pass
			rest(chatId);
			let started = false;
			const store = storeOf(chatId);
			try {
				const chat = await store.read(), { news, size } = unread(lesson, chat);
				if (!asked && (size < PACE.least || fresh(chat) >= UNREAD)) return;
				// "Look now" with little or nothing new goes over the last pages again; what is there already is refused as a duplicate.
				const read = asked && size < PACE.least ? lesson.tutor : news;
				const passage = tail(read.map((t) => t.text).join("\n\n"), WINDOW);
				if (!passage.trim()) throw s.problem("bad-input", { en: "There is nothing to collect from yet: the lesson has not begun.", pl: "Nie ma jeszcze z czego zbierać: lekcja się nie zaczęła." });
				started = true;
				problems.delete(chatId);
				tell(chatId, chat);
				const { spec } = await s.models.resolve("byproduct");
				const context = wishes.useContext ? (s.peers.context as ContextWithVaults | undefined) : undefined, known = pickKnown(aliases(context?.anchors() ?? []), passage, chat.passes ?? 0), beside = context?.beside(chatId) ?? [];
				const taste = await tasteStore.read(), { spots } = await walkStore.read();
				// Pictures collected before spots were kept have theirs in the first words.
				const older = chat.items.filter((i) => i.kind === "memory-palace" && i.state !== "dismissed" && !spots.some((x) => x.id === i.id)).map((i): Spot => ({ id: i.id, place: spotOf(i.body), title: i.title, lesson: lesson.title })).reverse();
				const walk = [...older, ...spots.filter((x) => !x.free)];
				const by: Rules = { passage, kinds, known, earlier: chat.items, shown: beside, walk: walk.map((x) => x.place), foreign: FOREIGN.test(wishes.text) };
				const prompt = byproductPrompt({ wishes, kinds, title: lesson.title, passage, packs: context?.active() ?? [], known, collected: chat.items, beside, pinned: taste.pinned.slice(0, 4), dismissed: taste.dismissed.slice(0, 12), walk: walk.slice(-30) });
				const result = spec.provider === WORKERS_ONLY ? await byWorker(prompt, by, asked, signal) : await byAsking(kinds, prompt, by, asked, signal);
				signal.throwIfAborted();
				let added: { id: string; checked: Checked }[] = [];
				let faults = 0, repeats = 0;
				await store.update((d) => {
					// Checked again here: a dismissal may have come in between.
					const last = checkItems(result, { ...by, earlier: d.items });
					faults = last.faults.length; repeats = last.repeats;
					added = last.items.map((checked) => ({ id: randomUUID(), checked }));
					const at = new Date().toISOString();
					d.items = [...added.map(({ id, checked }): ByproductItem => ({ ...checked.item, id, chatId, state: "new", createdAt: at })), ...d.items];
					while (d.items.length > MAX_ITEMS) {
						const drop = d.items.findLastIndex((i) => i.state === "dismissed"), or = d.items.findLastIndex((i) => i.state === "seen");
						d.items.splice(drop >= 0 ? drop : or >= 0 ? or : d.items.length - 1, 1);
					}
					d.done = [...new Set([...d.done, ...read.map((t) => t.id)])].slice(-3000);
					d.lastPassAt = at;
					d.passes = (d.passes ?? 0) + 1;
				});
				if (faults || repeats) log.info(`kept ${added.length}, refused ${faults}, said already ${repeats}`);
				const taken = added.flatMap(({ id, checked: { item, place, point } }): Spot[] => (place ? [{ id, place, title: item.title.slice(0, 100), ...(point ? { point } : {}), lesson: lesson.title.slice(0, 80) }] : []));
				if (taken.length) await walkStore.update((d) => { d.spots = [...d.spots, ...taken].slice(-WALK); });
				failures.delete(chatId);
			} catch (error) {
				if (signal.aborted) return;
				if (!started) throw error;
				if (!isProblem(error)) log.warn("a pass failed", error);
				failures.set(chatId, (failures.get(chatId) ?? 0) + 1);
				problems.set(chatId, isProblem(error) ? error.problem : s.problem("internal", { en: "Collecting did not work.", pl: "Zbieranie się nie udało." }).problem);
			} finally {
				working.delete(chatId);
				if (started && !s.signal.aborted) tell(chatId, await store.read().catch((): Chat => ({ items: [], done: [] })));
				// Something was said while this pass read: it may have been the last message of the lesson.
				if (missed.delete(chatId)) consider(chatId);
			}
		}
		// ---------------------------------------------------------------- when
		function unread(lesson: Lesson, chat: Chat) {
			const done = new Set(chat.done), news = lesson.tutor.filter((t) => !done.has(t.id));
			return { news, size: news.reduce((n, t) => n + t.text.length, 0) };
		}
		const rest = (chatId: string) => { clearTimeout(timers.get(chatId)); timers.delete(chatId); };
		const quietly = (work: Promise<void>) => { void work.catch((error) => { if (!s.signal.aborted) log.warn("a pass could not start", error); }); };
		/** The tutor said something: pass now, later, or when the lesson rests. */
		function consider(chatId: string): void {
			if (!wishes.on || !kindsOf(wishes).length || s.signal.aborted) return;
			if (working.has(chatId)) { missed.add(chatId); return; }
			rest(chatId);
			quietly((async () => {
				const record = s.ctx.learning.getSession(chatId);
				if (!record) return;
				const chat = await storeOf(chatId).read(), { size } = unread(readLesson(record), chat);
				if (size < PACE.least || fresh(chat) >= UNREAD) return;
				const left = chat.lastPassAt ? Math.min(PACE.gap, Date.parse(chat.lastPassAt) + PACE.gap - Date.now()) : 0;
				const wait = size >= PACE.enough ? left : Math.max(PACE.pause, left);
				if (wait <= 0) return pass(chatId, false);
				if (s.signal.aborted) return;
				rest(chatId);
				const timer = setTimeout(() => { timers.delete(chatId); quietly(pass(chatId, false)); }, wait);
				timer.unref();
				timers.set(chatId, timer);
			})());
		}
		const offEvents = s.ctx.events.on((event) => { if (event.type === "turn-settled") consider(event.chatId); });
		const offSettings = s.settings.onChange(() => failures.clear());
		void pruneTasks(s.dataDirectory, WORKER, s.signal).catch((error) => { if (!s.signal.aborted) log.warn("old task files could not be removed", error); });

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
						if (!wishes.on) { for (const stop of working.values()) stop.abort(); for (const id of [...timers.keys()]) rest(id); }
					}
					return wishes;
				},
				async "byproduct.seen"({ chatId }) {
					const id = chatOf(chatId);
					let full = false;
					const chat = await storeOf(id).update((d) => { full = fresh(d) >= UNREAD; for (const i of d.items) if (i.state === "new") i.state = "seen"; });
					tell(id, chat);
					if (full) consider(id); // it waited for a reader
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
					if (item.kind === "memory-palace") await walkStore.update((d) => { for (const x of d.spots) if (x.id === item.id) { if (state === "dismissed") x.free = true; else delete x.free; } });
					tell(id, chat);
					return view(id, chat);
				},
				async "byproduct.save"({ chatId, itemId, to, vault }) {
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
						if (vault !== undefined) {
							// Only a folder the learner has already given to a context, never any path from the page.
							const chosen = (await (context as ContextWithVaults).vaults()).find((v) => v.folder === vault);
							if (!chosen) throw s.problem("no-vault", { en: "This vault is not in any of your contexts.", pl: "Tego sejfu nie ma w żadnym z Twoich kontekstów." }, { goTo: "obsidian" });
							await s.settings.save({ obsidian: { vault: chosen.folder } });
						}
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
			dispose() { offEvents(); offSettings(); off(); for (const id of [...timers.keys()]) rest(id); },
		};
	},
};
