/** The tutor's way behind the profile: searches everything the active packs point at. */
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { TOOL, type Pack, type Problem } from "../../shared/types.ts";
import { isProblem } from "../../shared/problem.ts";
import { DATA_RULE, objectSchema, quoted, tutorTool } from "../forest/tools.ts";
import { flat, holds, passage, wordsOf } from "../forest/words.ts";
import type { Services } from "../services/index.ts";
import { eachDoc, gather, type Doc } from "./digest.ts";
import type { VaultReader } from "./vault.ts";

export interface Hit { title: string; from: string; excerpt: string }

export async function lookUp(s: Services, reader: VaultReader, packs: Pack[], query: string, limit = 6, signal?: AbortSignal): Promise<{ hits: Hit[]; problem?: Problem }> {
	const words = wordsOf(query).slice(0, 12), docs = new Set<Doc>(), hits: (Hit & { score: number })[] = [];
	let problem: Problem | undefined;
	await Promise.all(packs.map(async (pack) => {
		const own = await gather(s, reader, { ...pack, sources: pack.sources.filter((x) => !(x.kind === "mindsetforest" && x.use === "notes")) }, signal);
		for (const doc of own.docs) docs.add(doc);
		problem ??= own.problem;
		// Archive notes are asked for with this question, not with the one saved in the pack.
		for (const source of pack.sources) if (source.kind === "mindsetforest" && source.use === "notes") {
			try {
				for (const n of (await s.peers.forest?.search(query, { limit, ...(source.tag ? { tag: source.tag } : {}), ...(signal ? { signal } : {}) })) ?? [])
					hits.push({ title: n.title, from: `MindsetForest: ${n.title}`, excerpt: n.excerpt, score: (n.coverage ?? 0) * Math.max(1, words.length) });
			} catch (error) { signal?.throwIfAborted(); if (isProblem(error)) problem ??= error.problem; }
		}
	}));
	if (words.length) {
		const found: { doc: Doc; has: boolean[] }[] = [], seen = words.map(() => 0);
		await eachDoc([...docs], (doc, text) => {
			const has = words.map((w) => holds(text, w));
			if (!has.includes(true)) return;
			has.forEach((h, i) => { if (h) seen[i]!++; });
			found.push({ doc, has });
		}, signal);
		for (const { doc, has } of found) {
			const title = flat(doc.title);
			const score = words.reduce((sum, w, i) => sum + (has[i] ? (1 + (holds(title, w) ? 0.5 : 0)) / Math.log2(1 + seen[i]!) : 0), 0);
			hits.push({ title: doc.title, from: doc.from, excerpt: "", score: score * (0.5 + has.filter(Boolean).length / words.length) });
			(hits.at(-1) as Hit & { doc?: Doc }).doc = doc;
		}
	}
	hits.sort((a, b) => b.score - a.score);
	const best = hits[0]?.score ?? 0;
	return {
		hits: hits.filter((h) => h.score >= best / 4).slice(0, limit).map((h) => {
			const doc = (h as { doc?: Doc }).doc;
			return { title: h.title, from: h.from, excerpt: doc ? passage(doc.text, words, 600) : h.excerpt };
		}),
		...(problem ? { problem } : {}),
	};
}

export function lookupTool(s: Services, reader: VaultReader, packs: () => Pack[]): AgentTool<any> {
	return tutorTool(s, {
		name: TOOL.lookup, label: s.say({ en: "Look into the context", pl: "Zajrzyj do kontekstu" }),
		description: "Search the notes behind the learner's context: what they wrote, collected and typed about themselves. Use it when a step touches something they may have written about, or before you build on one of the things they hold, to see how they themselves describe it. Give two to five subject words, in the learner's language. Returns short passages, or nothing.",
		parameters: objectSchema({ query: { type: "string", minLength: 1, maxLength: 300, description: "Subject words, not a sentence." } }, ["query"]),
		failed: ({ query }, problem) => ({ query, hits: [], problem }),
		async execute({ query }, signal) {
			const { hits, problem } = await lookUp(s, reader, packs(), query, 6, signal);
			const partly = problem ? `\nOne source could not be read: ${problem.message}` : "";
			if (!hits.length) return { text: `Nothing about this in the learner's notes.${partly} Go on without it, and do not make up what they know.`, details: { query, hits, ...(problem ? { problem } : {}) } };
			return { text: `${DATA_RULE}${partly}\n\n${hits.map((h) => quoted("note", { title: h.title, from: h.from }, h.excerpt)).join("\n\n")}`, details: { query, hits, ...(problem ? { problem } : {}) } };
		},
	});
}
