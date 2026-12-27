import type { BoxInfo, Graph, Iso, Manifest, Params, Plan, PlanStep } from "../../shared/types.ts";
import type { Services } from "../services/index.ts";
import { isObject } from "../input.ts";
import { goesOn, keyOf, overlap, pointsElsewhere, slug, subject } from "./words.ts";

/** The board's memory: which idea was shown with which boxes, with which numbers, and how that went.
 * It answers a known wording without a model, and gives the planner evidence for the rest. */

interface Tally { uses: number; kept: number; rejected: number; lastUsed: Iso }
interface Concept extends Tally {
	label: string;
	/** As people said it, newest last. */
	wordings: string[];
	/** Keys of the wordings that mean this idea also while another picture is up. */
	alone?: string[];
	/** The last plan that was shown, or that the learner kept. Absent once it was pruned away. */
	plan?: Pick<Plan, "title" | "say" | "fit" | "steps">;
	/** Nobody could write the missing box; do not pay for another try by itself. */
	authorFailedAt?: Iso;
}
interface Edge extends Tally { concept: string; box: string; order: number; params: Params; caption: string }
/** A wording that got a picture beside another one, but did not say by itself what it is about. */
interface Unsure { key: string; /** The boxes it was answered with. */ boxes: string; /** The idea and title of that answer. */ about: string; /** The idea that was on the board. */ beside: string }
interface Saved { concepts: Record<string, Concept>; edges: Record<string, Edge>; boxes: Record<string, Tally>; unsure?: Unsure[] }

const MAX_CONCEPTS = 500, MAX_WORDINGS = 14, MAX_UNSURE = 60;
const tally = (at: Iso): Tally => ({ uses: 0, kept: 0, rejected: 0, lastUsed: at });
const edgeId = (concept: string, order: number, box: string) => `${concept}.${order}.${box}`;
/** Below this a box is not worth naming to the planner: about half of one of its names, or a good past. */
const MATCH = 0.5;
/** Boxes of the learner's own that the planner's prompt describes in full. */
export const IN_FULL = 20;
/** In every second sentence, and also in the name of some box ("oś czasu", "nić"). */
const EVERYDAY = new Set(subject("czas czasem time plan nic raz dzień rzecz thing way part część człowiek ludzie people jeden one two dwa first last duży mały big small nowy new"));
/** The names a box answers to, each as its subject words. */
const namesOf = (m: Manifest): string[][] => [m.title.en, m.title.pl, ...m.good_for, ...m.shape].map((text) => [...new Set(subject(text))]).filter((words) => words.length > 0);

/** Said beside a picture, does this still mean the stored idea? "Bez tarcia" does not, whatever idea once had
 * those words: it needs three words of its own, or to be the name of the idea. A miss costs one model call. */
const isFormula = (key: string) => key.split(" ").length >= 5 && key.split("=").length === 2;
function standsAlone(text: string, concept: Pick<Concept, "label" | "plan">): boolean {
	if (goesOn(text)) return false;
	const key = keyOf(text), names = [concept.label, concept.plan?.title ?? ""];
	return names.some((name) => keyOf(name) === key) || isFormula(key) || subject(text).length >= 3 || names.some((name) => named(text, name));
}
/** The words of the text are most of the name. */
const named = (text: string, name: string): boolean => { const words = subject(name); return words.length > 0 && overlap(subject(text), new Set(words)) === 1 && overlap(words, new Set(subject(text))) >= 0.5; };
/** A wording that came up beside another picture is worth remembering only if it says by itself what it is about. */
function namesItself(text: string, plan: Pick<Plan, "concept" | "title">, others: readonly string[]): boolean {
	if (goesOn(text)) return false;
	if (others.some((other) => keyOf(other) === keyOf(text)) || standsAlone(text, { label: plan.concept, plan: { title: plan.title } as Concept["plan"] & {} }) && subject(text).length < 3) return true;
	return subject(text).length >= 3 && overlap(subject(text), new Set([plan.concept, plan.title].flatMap(subject))) > 0;
}
/** Asked on an empty board or beside a picture of something else, and answered with an idea of its own under a word of the request: "how does
 * recursion work" is no remark about the picture, however short it is. */
function isOwnQuestion(text: string, plan: Pick<Plan, "concept" | "title">, others: readonly string[]): boolean {
	const words = subject(text);
	return words.some((word) => /\p{L}{3}/u.test(word)) && !goesOn(text) && !pointsElsewhere(text) && overlap(words, new Set([plan.concept, plan.title, ...others].flatMap(subject))) > 0.3;
}
const boxNode = (box: string) => `box.${box}`;

/** Weight of the past: a kept picture counts for much more than one that merely appeared. */
const worth = (t: Tally | undefined): number => (t ? Math.min(3, Math.log2(1 + t.uses) * 0.4 + t.kept) - 1.5 * t.rejected : 0);

export interface Known { conceptId: string; label: string; plan: NonNullable<Concept["plan"]> }
export interface Evidence { concept: string; boxes: string[]; captions: string[]; uses: number; kept: number; rejected: number }

export interface Memory {
	/** A wording we have already drawn and the learner did not reject. With a picture `showing`, a short
	 * follow-up ("without friction") is about that picture and must not recall another idea. */
	recall(text: string, showing?: { concept: string; title: string }): Known | undefined;
	/** Past ideas near this request, best first, for the planner. */
	near(text: string, limit?: number): Evidence[];
	/** Boxes that fit the words of a request or did well for ideas like it, best first. Often none: a box
	 * without a real match is not listed. */
	rank(text: string, boxes: readonly Manifest[]): Manifest[];
	/** The learner's own boxes the planner sees in full, most used first, then the newest; the rest it sees by name. */
	inFull(boxes: readonly Manifest[]): string[];
	/** Never replaces a plan the learner kept, nor its verdict. `followUp`: said about a picture already there,
	 * so the wording is stored only if it names the subject itself; `other`: and was answered with a new picture of other boxes. A wording that does not name
	 * its subject is stored when it comes again `beside` another idea and gets the same boxes: then it does not depend on what is shown. */
	record(entry: { plan: Pick<Plan, "concept" | "title" | "say" | "fit" | "steps">; wordings: string[]; followUp?: boolean; other?: boolean; beside?: string }): Promise<string>;
	/** Boxes put up by hand have no idea attached, but count as used. */
	touch(boxes: string[]): Promise<void>;
	judge(entry: { concept: string; steps: PlanStep[]; from?: "kept" | "rejected" | undefined; to: "kept" | "rejected" | null; title: string; say: string; fit: Plan["fit"] }): Promise<void>;
	authorFailed(concept: string): Promise<void>;
	mayAuthor(concept: string): boolean;
	forgetBox(box: string): Promise<void>;
	prune(nodes: string[], edges: string[]): Promise<void>;
	export(boxes: readonly Manifest[]): Graph;
	info(boxes: readonly Manifest[]): BoxInfo[];
}

export async function openMemory(s: Services): Promise<Memory> {
	const store = s.store<Saved>({
		file: "board/graph.json", version: 1, empty: () => ({ concepts: {}, edges: {}, boxes: {} }),
		migrate(data) {
			const d = isObject(data) ? data : {};
			const keep = <T>(value: unknown, ok: (item: Record<string, unknown>) => boolean) => Object.fromEntries(Object.entries(isObject(value) ? value : {}).filter(([, item]) => isObject(item) && ok(item))) as Record<string, T>;
			const concepts = keep<Concept>(d.concepts, (c) => typeof c.label === "string" && Array.isArray(c.wordings) && (c.alone === undefined || Array.isArray(c.alone)));
			return { concepts, boxes: keep<Tally>(d.boxes, (b) => typeof b.uses === "number"), edges: keep<Edge>(d.edges, (e) => typeof e.concept === "string" && e.concept in concepts && typeof e.box === "string"),
				unsure: (Array.isArray(d.unsure) ? d.unsure : []).filter((u): u is Unsure => isObject(u) && [u.key, u.boxes, u.about, u.beside].every((part) => typeof part === "string")) };
		},
	});
	let now = await store.read();
	let byKey = new Map<string, string>();
	const index = () => {
		byKey = new Map();
		// Oldest first, so that the idea used last wins a wording two ideas share.
		for (const [id, concept] of Object.entries(now.concepts).sort((a, b) => a[1].lastUsed.localeCompare(b[1].lastUsed)))
			for (const wording of [concept.label, ...concept.wordings]) { const key = keyOf(wording); if (key) byKey.set(key, id); }
	};
	index();
	const write = async (change: (draft: Saved) => void) => {
		now = await store.update((draft) => { change(draft); });
		index();
		s.emit("board.library", { reason: "graph" });
	};
	/** The id of an idea: the one it has, or a new one. Two ideas never share one, however alike they spell. */
	const idOf = (label: string): string => {
		const key = keyOf(label), known = key ? byKey.get(key) : undefined;
		if (known) return known;
		const plain = slug(label), other = now.concepts[plain];
		if (!other || keyOf(other.label) === key) return plain;
		let n = 2;
		while (now.concepts[`${plain}-${n}`] && keyOf(now.concepts[`${plain}-${n}`]!.label) !== key) n++;
		return `${plain}-${n}`;
	};
	const edgesOf = (id: string) => Object.entries(now.edges).filter(([, edge]) => edge.concept === id);
	const add = (record: Record<string, Tally>, box: string, at: Iso, change: Partial<Record<"uses" | "kept" | "rejected", number>>) => {
		const t = (record[box] ??= tally(at));
		for (const [key, by] of Object.entries(change) as ["uses" | "kept" | "rejected", number][]) t[key] = Math.max(0, t[key] + by);
		if (change.uses) t.lastUsed = at;
	};

	return {
		recall(text, showing) {
			const key = keyOf(text), id = byKey.get(key), concept = id ? now.concepts[id] : undefined;
			if (showing && concept && !concept.alone?.includes(key) && !standsAlone(text, concept)) return undefined;
			// "none" was a stopgap picture: ask again, the library may have grown.
			if (!id || !concept?.plan || concept.plan.fit === "none" || concept.rejected > concept.kept) return undefined;
			return { conceptId: id, label: concept.label, plan: structuredClone(concept.plan) };
		},
		near(text, limit = 6) {
			const wanted = subject(text);
			return Object.entries(now.concepts).map(([id, concept]) => {
				const known = new Set([concept.label, ...concept.wordings].flatMap(subject));
				const likeness = overlap(wanted, known);
				// A good past makes a similar idea count for more; it does not make a stranger similar.
				return { id, concept, score: likeness && likeness * 3 + worth(concept) * 0.15 };
			}).filter(({ score }) => score > 0.1).sort((a, b) => b.score - a.score || b.concept.lastUsed.localeCompare(a.concept.lastUsed)).slice(0, limit).map(({ id, concept }) => {
				const edges = edgesOf(id).map(([, edge]) => edge).sort((a, b) => a.order - b.order);
				const last = concept.plan?.steps ?? edges;
				return { concept: concept.label, boxes: last.map((step) => step.box), captions: last.map((step) => step.caption), uses: concept.uses, kept: concept.kept, rejected: concept.rejected };
			}).filter((e) => e.boxes.length);
		},
		rank(text, boxes) {
			const wanted = subject(text);
			// What the past says about boxes for ideas that share words with this one.
			const past = new Map<string, number>();
			for (const [id, concept] of Object.entries(now.concepts)) {
				const likeness = overlap(wanted, new Set([concept.label, ...concept.wordings].flatMap(subject)));
				if (likeness > 0) for (const [, edge] of edgesOf(id)) past.set(edge.box, (past.get(edge.box) ?? 0) + likeness * (0.5 + worth(edge)));
			}
			const said = new Set(wanted.filter((word) => word.length >= 3 && !EVERYDAY.has(word))), shelf = boxes.map((m) => ({ m, names: namesOf(m) }));
			// A word that many boxes share ("time", "change") says little about any of them.
			const carriers = new Map<string, number>();
			for (const { names } of shelf) for (const word of new Set(names.flat())) carriers.set(word, (carriers.get(word) ?? 0) + 1);
			const rare = (word: string) => Math.max(0, 1 - ((carriers.get(word) ?? 1) - 1) / 5);
			const scored = shelf.map(({ m, names }) => {
				// A whole name counts ("popyt i podaż"), not one everyday word out of it.
				const hits = names.map((name) => name.reduce((sum, word) => sum + (said.has(word) ? rare(word) : 0), 0) / name.length).filter((hit) => hit >= MATCH);
				return { m, score: Math.min(2, hits.reduce((sum, hit) => sum + hit, 0)) + Math.max(-2, Math.min(2.5, past.get(m.id) ?? 0)) };
			}).sort((a, b) => b.score - a.score);
			return scored.filter(({ score }) => score >= MATCH && score >= scored[0]!.score / 2).map(({ m }) => m);
		},
		inFull(boxes) {
			const own = boxes.filter((m) => m.origin === "user");
			return own.map((m, age) => ({ id: m.id, uses: now.boxes[m.id]?.uses ?? 0, age })).sort((a, b) => b.uses - a.uses || b.age - a.age).slice(0, IN_FULL).map(({ id }) => id);
		},
		async record({ plan, wordings, followUp, other, beside }) {
			const id = idOf(plan.concept);
			const at = new Date().toISOString();
			await write((draft) => {
				const concept = (draft.concepts[id] ??= { ...tally(at), label: plan.concept.slice(0, 120), wordings: [] });
				concept.uses++;
				concept.lastUsed = at;
				const seen = new Set([concept.label, ...concept.wordings].map(keyOf));
				const rest = (i: number) => wordings.filter((_, j) => j !== i), own = followUp && !other ? [] : wordings.filter((w, i) => isOwnQuestion(w, plan, rest(i)) || (!!followUp && comesAgain(draft, w, plan, beside)));
				if (own.length) concept.alone = [...new Set([...(concept.alone ?? []), ...own.map(keyOf)])].slice(-MAX_WORDINGS);
				for (const wording of (followUp ? wordings.filter((w, i) => own.includes(w) || namesItself(w, plan, rest(i))) : wordings).map((w) => w.trim().slice(0, 160))) {
					const k = keyOf(wording);
					if (k && !seen.has(k)) { seen.add(k); concept.wordings.push(wording); }
				}
				concept.wordings = concept.wordings.slice(-MAX_WORDINGS);
				// What the learner kept stays the picture of this idea until they keep another one.
				if (!(concept.kept > 0 && concept.plan)) {
					// Another set of boxes is a new attempt: the verdict on the old one does not hang over it.
					const same = concept.plan && concept.plan.steps.map((x) => x.box).join() === plan.steps.map((x) => x.box).join();
					if (!same) { concept.kept = 0; concept.rejected = 0; }
					concept.plan = structuredClone({ title: plan.title, say: plan.say, fit: plan.fit, steps: plan.steps });
				}
				if (plan.fit === "exact") delete concept.authorFailedAt;
				plan.steps.forEach((step, order) => {
					const edge = (draft.edges[edgeId(id, order, step.box)] ??= { ...tally(at), concept: id, box: step.box, order, params: step.params, caption: step.caption });
					edge.uses++;
					Object.assign(edge, { lastUsed: at, ...(edge.kept > 0 ? {} : { params: step.params, caption: step.caption }) });
				});
				for (const box of new Set(plan.steps.map((step) => step.box))) add(draft.boxes, box, at, { uses: 1 });
				const over = Object.entries(draft.concepts).sort((a, b) => a[1].kept - b[1].kept || a[1].lastUsed.localeCompare(b[1].lastUsed)).slice(0, Math.max(0, Object.keys(draft.concepts).length - MAX_CONCEPTS));
				for (const [old] of over) drop(draft, old);
			});
			return id;
		},
		async touch(boxes) {
			const at = new Date().toISOString();
			await write((draft) => { for (const box of new Set(boxes)) add(draft.boxes, box, at, { uses: 1 }); });
		},
		async judge({ concept: label, steps, from, to, title, say, fit }) {
			const id = label ? idOf(label) : "";
			const at = new Date().toISOString();
			await write((draft) => {
				const change: Partial<Record<"kept" | "rejected", number>> = {};
				if (from) change[from] = -1;
				if (to) change[to] = (change[to] ?? 0) + 1;
				const concept = draft.concepts[id];
				if (concept) {
					for (const [key, by] of Object.entries(change) as ["kept" | "rejected", number][]) concept[key] = Math.max(0, concept[key] + by);
					// What was kept is what it looks like now, with the numbers the learner settled on.
					if (to === "kept") concept.plan = structuredClone({ title, say, fit, steps });
				}
				steps.forEach((step, order) => {
					const edge = draft.edges[edgeId(id, order, step.box)];
					if (!edge) return;
					for (const [key, by] of Object.entries(change) as ["kept" | "rejected", number][]) edge[key] = Math.max(0, edge[key] + by);
					if (to === "kept") edge.params = structuredClone(step.params);
				});
				for (const box of new Set(steps.map((step) => step.box))) add(draft.boxes, box, at, change);
			});
		},
		async authorFailed(label) {
			const id = idOf(label);
			if (now.concepts[id]) await write((draft) => { const c = draft.concepts[id]; if (c) c.authorFailedAt = new Date().toISOString(); });
		},
		mayAuthor(label) {
			const at = now.concepts[idOf(label)]?.authorFailedAt;
			return !at || Date.now() - Date.parse(at) > 7 * 24 * 3600_000;
		},
		async forgetBox(box) {
			await write((draft) => { dropBox(draft, box); delete draft.boxes[box]; });
		},
		async prune(nodes, edges) {
			await write((draft) => {
				for (const node of nodes) { if (node.startsWith("box.")) dropBox(draft, node.slice(4)); else drop(draft, node.replace(/^concept\./, "")); }
				for (const id of edges) {
					const edge = draft.edges[id];
					if (!edge) continue;
					delete draft.edges[id];
					const concept = draft.concepts[edge.concept];
					if (concept?.plan?.steps.some((step) => step.box === edge.box)) delete concept.plan;
				}
			});
		},
		export(boxes) {
			const known = new Map(boxes.map((m) => [m.id, m]));
			const used = new Set(Object.values(now.edges).map((edge) => edge.box));
			return {
				nodes: [
					...Object.entries(now.concepts).map(([id, c]) => ({ id: `concept.${id}`, kind: "concept" as const, label: c.label, ...(c.plan?.title ? { title: c.plan.title } : {}), wordings: c.wordings, uses: c.uses, lastUsed: c.lastUsed })),
					...[...used].map((box) => { const m = known.get(box), t = now.boxes[box]; return { id: boxNode(box), kind: "box" as const, boxId: box, label: m?.title ?? { en: box, pl: box }, origin: m?.origin ?? "user" as const, uses: t?.uses ?? 0, lastUsed: t?.lastUsed ?? new Date(0).toISOString() }; }),
				],
				edges: Object.entries(now.edges).map(([id, { concept, box, ...edge }]) => ({ id, from: `concept.${concept}`, to: boxNode(box), ...edge })),
			};
		},
		info: (boxes) => boxes.map((m) => { const t = now.boxes[m.id]; return { ...m, uses: t?.uses ?? 0, kept: t?.kept ?? 0, rejected: t?.rejected ?? 0, ...(t?.uses ? { lastUsed: t.lastUsed } : {}) }; }),
	};

	/** Notes a wording that is not sure, and tells whether it had the same answer beside something else before. */
	function comesAgain(draft: Saved, wording: string, plan: Pick<Plan, "concept" | "title" | "steps">, beside = ""): boolean {
		const key = keyOf(wording), boxes = plan.steps.map((step) => step.box).join(), about = `${plan.concept} ${plan.title}`;
		if (!beside || !subject(wording).some((word) => /\p{L}{3}/u.test(word)) || goesOn(wording) || pointsElsewhere(wording)) return false;
		const all = (draft.unsure ??= []), was = all.findIndex((u) => u.key === key), old = all[was];
		// The same box also serves other subjects, so the subject has to be the same.
		const same = old?.boxes === boxes && overlap(subject(about), new Set(subject(old.about))) > 0.5;
		if (same && keyOf(old!.beside) !== keyOf(beside)) { all.splice(was, 1); return true; }
		// Another answer than before: it does depend on what stands there.
		if (old) all.splice(was, 1);
		all.push({ key, boxes, about, beside });
		draft.unsure = all.slice(-MAX_UNSURE);
		return false;
	}
	function drop(draft: Saved, id: string) {
		delete draft.concepts[id];
		for (const [key, edge] of Object.entries(draft.edges)) if (edge.concept === id) delete draft.edges[key];
	}
	function dropBox(draft: Saved, box: string) {
		for (const [key, edge] of Object.entries(draft.edges)) if (edge.box === box) delete draft.edges[key];
		for (const concept of Object.values(draft.concepts)) if (concept.plan?.steps.some((step) => step.box === box)) delete concept.plan;
	}
}
