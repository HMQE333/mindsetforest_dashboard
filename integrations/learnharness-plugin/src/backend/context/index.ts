import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Anchor, Briefing, Digest, Pack, PackInput, PackSource, Problem } from "../../shared/types.ts";
import { isProblem } from "../../shared/problem.ts";
import { isObject, needId, needText, oneOf, optionalText } from "../input.ts";
import type { BackendModule, ContextApi } from "../module.ts";
import { aliases, briefingPrompt, BRIEFING_SYSTEM, correction, readBriefing, together, worthAnotherTry, type Told } from "./briefing.ts";
import { digestPrompt, DIGEST_SYSTEM, gather, hashOf, readDigest, soundDigest, typedDigest } from "./digest.ts";
import { profile, proberText, teacherText, type ActivePack } from "./instructions.ts";
import { hasSubject, readLesson } from "./lesson.ts";
import { lookupTool } from "./lookup.ts";
import { appendNote, checkFolder, createVaultReader, knownVaults, vaultRoot } from "./vault.ts";

const MAX_PACKS = 40, MAX_SOURCES = 12, MAX_BRIEFINGS = 200, TOLD = 12;
const DAY = 24 * 3600_000;
/** Enough of a lesson to say something about it without being asked. */
const LESSON_BEGAN = 200;
/** Enough of it to look once more when the first message alone gave no analogy. */
const LESSON_ON_ITS_WAY = 1200;
/** Nobody waits for these two; a model that says nothing for a minute will not. */
const LIMITS = { silent: 60_000, total: 180_000 };

interface Kept { key: string; briefing: Briefing; /** Written before the tutor had taught anything. */ opening?: true; /** The idea of each analogy, in their order. */ points?: string[] }
/** One thing the briefing says, with the anchor it stands on if it is an analogy. */
export interface Beside { anchorId?: string; anchorName?: string; text: string; /** The idea of the subject it carries. */ point?: string }
/** For the byproduct. */
export interface ContextWithVaults extends ContextApi {
	/** Where a find could be saved while no vault is chosen in settings. */
	vaults(): Promise<{ name: string; folder: string }[]>;
	/** What stands beside this lesson already, so that it is not collected again. */
	beside(chatId: string): Beside[];
}
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
const inputOf = ({ name, goal, becoming, knows, sources }: PackInput): PackInput => ({ name, goal, becoming, knows, sources });
/** The name of a pack says nothing about the learner. */
const sameContent = (a: PackInput, b: PackInput) => JSON.stringify({ ...inputOf(a), name: "" }) === JSON.stringify({ ...inputOf(b), name: "" });

/** Only what later code can rely on: one damaged entry must not stop the others (O14). */
function soundPack(v: unknown): Pack[] {
	if (!isObject(v) || typeof v.id !== "string" || !v.id) return [];
	const text = (x: unknown) => (typeof x === "string" ? x : ""), { digest: raw, ...rest } = v, digest = soundDigest(raw);
	const sources = (Array.isArray(v.sources) ? v.sources : []).filter((x) => isObject(x) && typeof x.id === "string"
		&& (x.kind === "text" ? typeof x.title === "string" && typeof x.text === "string" : x.kind === "obsidian" ? typeof x.folder === "string" : x.kind === "mindsetforest")) as PackSource[];
	const states: Pack["digestState"][] = ["none", "making", "ready", "failed", "stale"];
	return [{
		...(rest as unknown as Pack), name: text(v.name) || "?", goal: text(v.goal), becoming: text(v.becoming), knows: text(v.knows), sources, on: v.on === true,
		digestState: states.includes(v.digestState as Pack["digestState"]) && (digest || v.digestState !== "ready") ? (v.digestState as Pack["digestState"]) : "none", ...(digest ? { digest } : {}),
	}];
}
function soundBriefing(v: unknown): v is Kept {
	if (!isObject(v) || !isObject(v.briefing)) return false;
	if (v.points !== undefined && !(Array.isArray(v.points) && v.points.every((p) => typeof p === "string"))) delete v.points;
	const b = v.briefing, texts = (o: unknown, ...keys: string[]) => isObject(o) && keys.every((k) => typeof o[k] === "string");
	return texts(b, "chatId", "state") && (b.why === undefined || typeof b.why === "string") && Array.isArray(b.packs) && b.packs.every((p) => texts(p, "id", "name"))
		&& (b.tips === undefined || (Array.isArray(b.tips) && b.tips.every((t) => typeof t === "string")))
		&& Array.isArray(b.analogies) && b.analogies.every((a) => texts(a, "anchorId", "anchorName", "text", "breaks") && Array.isArray(a.maps) && a.maps.every((m: unknown) => texts(m, "known", "fresh")));
}

/** Packs, sources, digests, tutor instructions, briefing. */
export const context: BackendModule<"context", ContextWithVaults> = {
	async activate(s) {
		const log = s.log.in("context");
		const store = s.store<{ packs: Pack[] }>({
			file: "context/packs.json", version: 1, empty: () => ({ packs: [] }),
			migrate: (d) => ({ packs: isObject(d) && Array.isArray(d.packs) ? d.packs.flatMap(soundPack) : [] }),
		});
		const briefings = s.store<{ chats: Record<string, Kept> }>({
			file: "context/briefings.json", version: 1, empty: () => ({ chats: {} }),
			migrate: (d) => ({ chats: isObject(d) && isObject(d.chats) ? (Object.fromEntries(Object.entries(d.chats).filter(([, v]) => soundBriefing(v))) as Record<string, Kept>) : {} }),
		});
		let packs = (await store.read()).packs, kept = (await briefings.read()).chats;
		const reader = createVaultReader();
		const missing = () => s.problem("not-found", { en: "This context no longer exists.", pl: "Tego kontekstu już nie ma." });
		const find = (id: string) => { const pack = packs.find((p) => p.id === id); if (!pack) throw missing(); return pack; };
		const active = (): ActivePack[] => packs.flatMap((p) => (p.on && p.digest ? [{ id: p.id, name: p.name, digest: p.digest }] : []));
		const anchors = (): Anchor[] => active().flatMap((p) => p.digest.anchors.map((a) => ({ ...a, id: `${p.id}.${a.id}` })));

		/** Change one pack; the instructions follow in the same step, before anyone is told. */
		async function change(id: string, edit: (pack: Pack) => Pack | undefined): Promise<Pack> {
			let changed: Pack | undefined;
			packs = (await store.update((d) => {
				const i = d.packs.findIndex((p) => p.id === id);
				const next = i < 0 ? undefined : edit(d.packs[i]!);
				if (next) { d.packs[i] = next; changed = next; }
			})).packs;
			contribute();
			if (changed) announce(id);
			return changed ?? find(id);
		}
		const announce = (packId?: string) => s.emit("context.changed", { ...(packId ? { packId } : {}), anyOn: packs.some((p) => p.on) });

		// ---------------------------------------------------------------- the tutor
		let release = () => {}, contributed = "";
		function contribute() {
			const on = active(), said = profile(on);
			const key = on.length ? JSON.stringify([said, s.lang()]) : "";
			if (key === contributed) return;
			release();
			contributed = key;
			if (!on.length) { release = () => {}; return; }
			const tools = () => [lookupTool(s, reader, () => packs.filter((p) => p.on))];
			const offTeacher = s.contribute({ agents: ["teacher", "practice", "free"], tools, ...(said ? { text: teacherText(on) } : {}) });
			const offProber = s.contribute({ agents: ["prober"], tools, ...(said ? { text: proberText(on) } : {}) });
			release = () => { offTeacher(); offProber(); };
		}

		// ---------------------------------------------------------------- digests
		const digesting = new Map<string, { stop: AbortController; done: Promise<void> }>();
		function digest(id: string): Promise<void> {
			digesting.get(id)?.stop.abort();
			const stop = new AbortController(), signal = AbortSignal.any([s.signal, stop.signal]);
			const done = compile(id, signal).catch((error) => { if (!signal.aborted) log.warn("digest failed", error); }).finally(() => { if (digesting.get(id)?.stop === stop) digesting.delete(id); });
			digesting.set(id, { stop, done });
			return done;
		}
		async function compile(id: string, signal: AbortSignal) {
			const pack = find(id), input = inputOf(pack);
			const settle = (state: Pack["digestState"], next: Digest | undefined, problem: Problem | undefined) => change(id, (now) => {
				if (signal.aborted || !sameContent(now, input)) return undefined; // edited meanwhile: that edit started its own run
				const { problem: _old, ...rest } = now;
				return { ...rest, digestState: state, ...(next ? { digest: next } : {}), ...(problem ? { problem } : {}) };
			});
			const found = await gather(s, reader, input, signal);
			const { prompt, sources } = await digestPrompt(input, found.docs, signal);
			const contentHash = hashOf(prompt), typed = typedDigest(s, input, contentHash, found.skipped);
			signal.throwIfAborted();
			if (pack.digest?.by === "model" && pack.digest.contentHash === contentHash) { await settle("ready", { ...pack.digest, madeAt: new Date().toISOString(), skipped: found.skipped }, found.problem); return; }
			if (!sources.length) { await settle(found.problem ? "failed" : "ready", typed, found.problem); return; }
			if (pack.digestState !== "making") await settle("making", undefined, found.problem);
			try {
				const answer = await s.models.ask({ use: "digest", system: DIGEST_SYSTEM, prompt, purpose: "background", signal, limits: LIMITS });
				await settle("ready", readDigest(answer, input, sources, typed, contentHash), found.problem);
			} catch (error) {
				if (signal.aborted) return;
				const problem = isProblem(error) ? error.problem : s.problem("model-failed", { en: "The model's answer could not be used. The typed fields are used as they are.", pl: "Odpowiedzi modelu nie dało się użyć. Działają pola wpisane ręcznie." }).problem;
				// An older digest from the model is still better than the bare fields, if the fields are the same.
				await settle("failed", pack.digest?.by === "model" ? undefined : typed, problem);
			}
		}

		// ---------------------------------------------------------------- briefing
		const briefing = new Map<string, AbortController>(), failed = new Map<string, Problem>(), tried = new Set<string>();
		const keyOf = (on: ActivePack[]) => sha(on.map((p) => [p.id, p.digest.goal, p.digest.becoming, p.digest.season, p.digest.anchors]));
		const samePacks = (b: Briefing, on: ActivePack[]) => b.packs.map((p) => p.id).sort().join() === on.map((p) => p.id).sort().join();
		function briefingNow(chatId: string): Briefing {
			const on = active(), about = on.map(({ id, name }) => ({ id, name })), old = kept[chatId]?.briefing;
			// Two contexts on make another briefing than one: never show the wrong one as current.
			const shown = old && on.length && samePacks(old, on) ? old : undefined;
			if (briefing.has(chatId)) return { ...(shown ?? { chatId, analogies: [], packs: about }), state: "making" };
			const problem = failed.get(chatId);
			if (problem && on.length) return { ...(shown ?? { chatId, analogies: [], packs: about }), state: "failed", problem };
			return shown ?? { chatId, state: "none", analogies: [], packs: about };
		}
		/** The thoughts of the last notes beside other lessons, newest first. Notes written before points were kept have none. */
		const toldElsewhere = (chatId: string): Told[] => Object.entries(kept).filter(([id]) => id !== chatId).map(([, k]) => k)
			.sort((a, b) => (b.briefing.madeAt ?? "").localeCompare(a.briefing.madeAt ?? ""))
			.flatMap(({ briefing: b, points }) => b.analogies.flatMap((a, i) => (points?.[i] ? [{ anchorId: a.anchorId, anchorName: a.anchorName, point: points[i]! }] : []))).slice(0, TOLD);
		const tell = (chatId: string) => s.emit("briefing.changed", { chatId, state: briefingNow(chatId).state });
		function brief(chatId: string, again: boolean) {
			if (!active().length) return;
			briefing.get(chatId)?.abort();
			const stop = new AbortController(), signal = AbortSignal.any([s.signal, stop.signal]);
			briefing.set(chatId, stop);
			failed.delete(chatId);
			tell(chatId);
			void write(chatId, again, signal).catch((error) => {
				if (signal.aborted) return;
				if (!isProblem(error)) log.warn("briefing failed", error);
				failed.set(chatId, isProblem(error) ? error.problem : s.problem("model-failed", { en: "The briefing could not be written.", pl: "Nie udało się przygotować skrótu." }).problem);
			}).finally(() => { if (briefing.get(chatId) === stop) { briefing.delete(chatId); tell(chatId); } });
		}
		async function write(chatId: string, again: boolean, signal: AbortSignal) {
			// The digest just started by the same click names the anchors: wait for it, but not forever.
			const waits = packs.filter((p) => p.on).flatMap((p) => digesting.get(p.id)?.done ?? []);
			if (waits.length) await Promise.race([Promise.all(waits), new Promise((r) => { const t = setTimeout(r, 60_000); signal.addEventListener("abort", () => { clearTimeout(t); r(undefined); }, { once: true }); })]);
			signal.throwIfAborted();
			const on = active(), chat = s.ctx.learning.getSession(chatId);
			if (!on.length) return;
			if (!chat) throw s.problem("not-found", { en: "This session does not exist.", pl: "Nie ma takiej sesji." });
			const key = keyOf(on), before = kept[chatId];
			const lesson = readLesson(chat), taught = lesson.tutor.reduce((n, t) => n + t.text.length, 0);
			if (!again && before?.key === key && !(before.opening && !before.briefing.analogies.length && taught >= LESSON_ON_ITS_WAY)) return;
			const known = aliases(anchors()), told = toldElsewhere(chatId), prompt = briefingPrompt(on, known, lesson, told), said = [lesson.title, ...lesson.learner, ...lesson.tutor.map((t) => t.text)].join("\n");
			const ask = (text: string) => s.models.ask({ use: "digest", system: BRIEFING_SYSTEM, prompt: text, purpose: again ? "user" : "background", signal, limits: LIMITS });
			let answer = await ask(prompt), written = readBriefing(answer, known, said, told);
			if (written?.left.length) log.info(`briefing: left out ${written.left.join(", ")}`);
			if (worthAnotherTry(written)) {
				try {
					answer = await ask(correction(prompt, answer, written));
					const second = readBriefing(answer, known, said, told);
					if (second?.left.length) log.info(`briefing, second answer: left out ${second.left.join(", ")}`);
					written = together(written, second);
				} catch (error) {
					// What the first answer had is not lost with the second.
					if (signal.aborted || !(written?.analogies.length || written?.why)) throw error;
				}
			}
			if (!written) throw s.problem("model-failed", { en: "The model's answer could not be used.", pl: "Odpowiedzi modelu nie dało się użyć." }, { goTo: "models" });
			signal.throwIfAborted();
			const made: Briefing = { chatId, state: "ready", ...(written.why ? { why: written.why } : {}), analogies: written.analogies, ...(written.tips.length ? { tips: written.tips } : {}), packs: on.map(({ id, name }) => ({ id, name })), madeAt: new Date().toISOString() };
			kept = (await briefings.update((d) => {
				d.chats[chatId] = { key, briefing: made, ...(written.analogies.length ? { points: written.points } : {}), ...(taught < LESSON_BEGAN ? { opening: true as const } : {}) };
				const old = Object.entries(d.chats).sort((a, b) => (b[1].briefing.madeAt ?? "").localeCompare(a[1].briefing.madeAt ?? "")).slice(MAX_BRIEFINGS);
				for (const [id] of old) delete d.chats[id];
			})).chats;
		}
		const started = (chatId: string) => { const chat = s.ctx.learning.getSession(chatId); return !!chat && readLesson(chat).learner.length > 0; };
		const offEvents = s.ctx.events.on((event) => {
			if (event.type !== "turn-settled") return;
			const on = active(), { chatId } = event;
			if (!on.length || briefing.has(chatId)) return;
			const before = kept[chatId] && samePacks(kept[chatId].briefing, on) ? kept[chatId] : undefined;
			if (before && !(before.opening && !before.briefing.analogies.length)) return;
			const chat = s.ctx.learning.getSession(chatId), lesson = chat && readLesson(chat);
			if (!lesson) return;
			// The learner's first words name the subject: that is enough to begin with. If nothing fitted them, the
			// lesson itself gets one more look; a note that already says something is never swapped under the reader.
			const taught = lesson.tutor.reduce((n, t) => n + t.text.length, 0), began = taught >= LESSON_BEGAN;
			if (before ? taught < LESSON_ON_ITS_WAY : !began && !hasSubject(lesson)) return;
			const attempt = `${chatId}:${on.map((p) => p.id).join()}:${began ? "lesson" : "opening"}`;
			if (tried.has(attempt)) return;
			tried.add(attempt); // one try by itself; after a failure the learner decides
			brief(chatId, false);
		});

		// ---------------------------------------------------------------- input
		function readSource(raw: unknown, i: number): PackSource {
			const v = isObject(raw) ? raw : {};
			const id = typeof v.id === "string" && v.id ? needId(v.id, "source id") : `s${i + 1}-${randomUUID().slice(0, 6)}`;
			switch (oneOf(v.kind, "source kind", ["text", "obsidian", "mindsetforest"])) {
				case "text": return { id, kind: "text", title: optionalText(v.title, "title", 120), text: needText(v.text, "text", 60_000) };
				case "obsidian": return { id, kind: "obsidian", folder: readFolder(v.folder) };
				default: {
					if (oneOf(v.use, "use", ["profile", "notes"]) === "profile") return { id, kind: "mindsetforest", use: "profile" };
					const tag = optionalText(v.tag, "tag", 60).replace(/^#/, "").toLowerCase(), query = optionalText(v.query, "query", 200);
					return { id, kind: "mindsetforest", use: "notes", ...(tag ? { tag } : {}), ...(query ? { query } : {}) };
				}
			}
		}
		function readFolder(raw: unknown): string {
			const folder = needText(raw, "folder", 1000).replace(/^"(.*)"$/, "$1");
			if (!path.isAbsolute(folder)) throw s.problem("bad-input", { en: "Give the full path of the folder.", pl: "Podaj pełną ścieżkę do folderu." });
			return path.normalize(folder);
		}
		/** In the editor of a context the folder field is right there, so no way to it is offered. */
		const noFolder = (folder: string, goTo?: "obsidian") => s.problem("no-vault", { en: "There is no folder {folder}.", pl: "Nie ma folderu {folder}." },
			{ fix: { en: "Choose your Obsidian vault, or a folder inside it.", pl: "Wybierz swój sejf Obsidiana albo folder wewnątrz niego." }, ...(goTo ? { goTo } : {}), values: { folder } });
		const isFolder = (folder: string) => fs.stat(folder).then((x) => x.isDirectory(), () => false);
		function readInput(raw: unknown): PackInput {
			const v = isObject(raw) ? raw : {};
			const sources = Array.isArray(v.sources) ? v.sources : [];
			if (sources.length > MAX_SOURCES) throw s.problem("bad-input", { en: "A context can have up to {n} sources.", pl: "Kontekst może mieć najwyżej tyle źródeł: {n}." }, { values: { n: MAX_SOURCES } });
			return { name: needText(v.name, "name", 80), goal: optionalText(v.goal, "goal", 2000), becoming: optionalText(v.becoming, "becoming", 1000), knows: optionalText(v.knows, "knows", 8000), sources: sources.map(readSource) };
		}

		// ---------------------------------------------------------------- start
		contribute();
		for (const pack of packs) if (pack.on && (pack.digestState === "making" || !pack.digest || Date.now() - Date.parse(pack.digest.madeAt) > DAY)) void digest(pack.id);
		const offSettings = s.settings.onChange(() => contribute());

		let saving: Promise<unknown> = Promise.resolve();
		return {
			api: {
				active, anchors,
				beside(chatId) {
					const { why, analogies, tips = [] } = briefingNow(chatId), points = kept[chatId]?.points;
					return [...analogies.map(({ anchorId, anchorName, text }, i) => ({ anchorId, anchorName, text, ...(points?.[i] ? { point: points[i] } : {}) })), ...[...(why ? [why] : []), ...tips].map((text) => ({ text }))];
				},
				async vaults() {
					const out = new Map<string, { name: string; folder: string }>();
					for (const pack of [...packs].sort((a, b) => Number(b.on) - Number(a.on))) for (const x of pack.sources) {
						if (x.kind !== "obsidian" || !(await isFolder(x.folder))) continue;
						const folder = (await vaultRoot(x.folder)) ?? x.folder;
						out.set(folder, { name: path.basename(folder) || folder, folder });
					}
					return [...out.values()].slice(0, 5);
				},
				saveToVault({ title, markdown }) {
					const next = saving.catch(() => {}).then(async () => {
						const { vault, folder } = s.settings.get().obsidian;
						if (!vault) throw s.problem("no-vault", { en: "No Obsidian vault is chosen.", pl: "Nie wybrano sejfu Obsidiana." },
							{ fix: { en: "Choose the vault to save to in this plugin's settings.", pl: "Wybierz sejf do zapisywania w ustawieniach tej wtyczki." }, goTo: "obsidian" });
						if (!path.isAbsolute(vault) || !(await isFolder(vault))) throw noFolder(vault, "obsidian");
						try { return { where: await appendNote(vault, folder, title, markdown) }; }
						catch (error) { throw s.problem("vault-unreadable", { en: "The vault could not be written to: {why}", pl: "Nie udało się zapisać w sejfie: {why}" }, { goTo: "obsidian", values: { why: (error as Error).message.slice(0, 200) } }); }
					});
					saving = next;
					return next;
				},
			},
			ops: {
				"context.list": () => ({ packs }),
				async "context.save"({ id, pack }) {
					const input = readInput(pack), before = id === undefined ? undefined : find(needId(id, "id"));
					// A folder that was fine and is unplugged now must not block editing the rest.
					for (const x of input.sources) if (x.kind === "obsidian" && !before?.sources.some((o) => o.kind === "obsidian" && o.folder === x.folder) && !(await isFolder(x.folder))) throw noFolder(x.folder);
					if (!before) {
						const made: Pack = { ...input, id: `p${randomUUID().slice(0, 8)}`, on: false, digestState: "none", updatedAt: new Date().toISOString() };
						packs = (await store.update((d) => {
							if (d.packs.length >= MAX_PACKS) throw s.problem("bad-input", { en: "Delete a context you no longer use first.", pl: "Najpierw usuń kontekst, którego już nie używasz." });
							d.packs.push(made);
						})).packs;
						announce(made.id);
						return made;
					}
					const same = sameContent(before, input);
					const saved = await change(before.id, (now) => {
						const next: Pack = { ...now, ...input, updatedAt: new Date().toISOString() };
						if (same) return next;
						delete next.problem;
						if (!now.on) return { ...next, digestState: now.digest ? "stale" : "none" };
						// On: the typed fields count from the next turn, the model's digest follows.
						return { ...next, digest: typedDigest(s, input), digestState: "making" };
					});
					if (!same && saved.on) void digest(saved.id);
					return saved;
				},
				async "context.delete"({ id }) {
					const gone = find(needId(id, "id"));
					digesting.get(gone.id)?.stop.abort();
					packs = (await store.update((d) => ({ packs: d.packs.filter((p) => p.id !== gone.id) }))).packs;
					for (const x of gone.sources) if (x.kind === "obsidian") reader.forget(x.folder);
					contribute(); announce(gone.id);
					return { ok: true };
				},
				async "context.toggle"({ id, on, chatId }) {
					const pack = find(needId(id, "id")), chat = chatId === undefined ? undefined : needId(chatId, "chatId");
					if (on !== true) {
						digesting.get(pack.id)?.stop.abort();
						const off = await change(pack.id, (now) => ({ ...now, on: false, digestState: now.digestState === "making" ? (now.digest?.by === "model" ? "stale" : "none") : now.digestState }));
						for (const [id, stop] of briefing) { stop.abort(); briefing.delete(id); tell(id); }
						if (chat && active().length && started(chat)) brief(chat, false); // the other contexts are still on
						return off;
					}
					const next = await change(pack.id, (now) => (now.digest?.by === "model" && now.digestState !== "stale" ? { ...now, on: true } : { ...now, on: true, digest: typedDigest(s, now), digestState: "making" }));
					void digest(pack.id);
					if (chat) { for (const x of [...tried]) if (x.startsWith(`${chat}:`)) tried.delete(x); if (started(chat)) brief(chat, false); }
					return next;
				},
				async "context.redigest"({ id }) {
					const pack = find(needId(id, "id"));
					// Without its hash the old digest cannot pass for a fresh one, but it stays in use meanwhile.
					const next = await change(pack.id, (now) => ({ ...now, digest: now.digest ? { ...now.digest, contentHash: "" } : typedDigest(s, now), digestState: "making" }));
					void digest(pack.id);
					return next;
				},
				async "context.testFolder"({ folder }) {
					const where = readFolder(folder);
					if (!(await isFolder(where))) throw noFolder(where);
					try { return await checkFolder(createVaultReader(), where, s.signal); }
					catch (error) { throw s.problem("vault-unreadable", { en: "The folder cannot be read: {why}", pl: "Nie da się odczytać folderu: {why}" }, { values: { why: (error as Error).message.slice(0, 200) } }); }
				},
				"context.vaults": async () => ({ vaults: await knownVaults() }),
				"context.briefing"({ chatId, make }) {
					const chat = needId(chatId, "chatId");
					if (make === true && active().length) {
						if (started(chat)) brief(chat, true);
						else failed.set(chat, s.problem("bad-input", { en: "Say first what you want to learn.", pl: "Napisz najpierw, czego chcesz się nauczyć." }).problem);
					}
					return briefingNow(chat);
				},
			},
			async dispose() {
				offEvents(); offSettings(); release();
				for (const { stop } of digesting.values()) stop.abort();
				for (const stop of briefing.values()) stop.abort();
				reader.forget();
			},
		};
	},
};
