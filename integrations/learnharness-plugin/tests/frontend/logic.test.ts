import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardStep, ByproductItem, Graph, Manifest } from "../../src/shared/types.ts";
import { videoIsOld, videoKey } from "../../src/frontend/board-store.ts";
import { grouped } from "../../src/frontend/byproduct-tab.ts";
import { layout } from "../../src/frontend/graph-view.ts";
import { allWords, format, setLang } from "../../src/frontend/i18n.ts";
import { lessonNow } from "../../src/frontend/lesson.ts";
import { bridge, FITS, shortened } from "../../src/frontend/panel.ts";
import { onGrid, readList, showNumber, spanOf } from "../../src/frontend/params.ts";
import { createPump, createReader } from "../../src/frontend/pump.ts";
import { keyAndAddress, rights } from "../../src/frontend/settings-page.ts";
import { thinkingText, viewIn, waited } from "../../src/frontend/stage.ts";
import { createSilence, talkKeys, voiceTrouble } from "../../src/frontend/voice.ts";
import { widthFor } from "../../src/frontend/wide-panel.ts";
import { besideBoard, underPicture, whyOffered } from "../../src/frontend/words.ts";
import { isStopgap, WIDE_FROM } from "../../src/shared/picture.ts";

const later = () => { let done!: (value: string) => void; const promise = new Promise<string>((r) => { done = r; }); return { promise, done }; };
const settle = () => new Promise((r) => setImmediate(r));

test("words in frames count as a description only while the picture is being drawn", () => {
	const board = (box: string, state?: string) => ({ steps: [{ box, params: {} }], ...(state ? { author: { missing: "x", state, attempt: 1 } } : {}) }) as never;
	assert.deepEqual(["waiting", "writing", "checking", "repairing", "ready", "failed", "cancelled", undefined].map((state) => isStopgap(board("process_steps", state))), [true, true, true, true, false, false, false, false]);
	assert.equal(isStopgap(board("bars", "writing")), false);
	assert.equal(isStopgap(null), false);
	assert.deepEqual([allWords.onlyWords!.pl, allWords.onlyWords!.en], ["Na razie opis. Obraz powstaje.", "Only a description for now. The picture is being drawn."]);
});
test("a box that is only offered says why, and one without a doubt says nothing", () => {
	setLang("pl");
	assert.equal(whyOffered({}), "");
	assert.equal(whyOffered({ doubt: "" }), "Nie pojawił się sam: nie wszystko w nim udało się potwierdzić albo obecny obraz odpowiada równie dobrze.");
	assert.match(whyOffered({ doubt: "Sprężyny mogą być inne." }), /równie dobrze\. Sprężyny mogą być inne\.$/);
	assert.match(whyOffered({ doubt: "", differs: "Tu jest ich pięć." }), /^Pokazuje coś inaczej.* Tu jest ich pięć\.$/);
	// No promise that it takes the place by itself, for it may not.
	assert.ok(!/sam zajmie/.test(allWords.stopgap!.pl) && !/by itself/.test(allWords.stopgap!.en));
	setLang("en");
});
test("what to look at in a picture stands with that picture", () => {
	const one = { caption: "Długo nic", look: "Porównaj oba słupki." }, two = { caption: "Potem nagle!", look: "" };
	assert.deepEqual(besideBoard({ say: "Zbiera się powoli", steps: [one] }), { text: "Zbiera się powoli. Porównaj oba słupki.", more: "Długo nic" });
	assert.deepEqual(besideBoard({ say: "", steps: [one] }), { text: "Długo nic. Porównaj oba słupki.", more: "" });
	assert.equal(besideBoard({ say: "Zbiera się. Porównaj oba słupki.", steps: [one] }).text, "Zbiera się. Porównaj oba słupki.");
	// In a chain each has its own under it, and the words of the board speak of none.
	assert.deepEqual(besideBoard({ say: "Zbiera się powoli.", steps: [one, two] }), { text: "Zbiera się powoli.", more: "" });
	assert.deepEqual([one, two].map((step) => underPicture([one, two], step)), ["Długo nic. Porównaj oba słupki.", "Potem nagle!"]);
	assert.equal(underPicture([one], one), "");
});
test("a plan that takes long does not look like one that got stuck", () => {
	assert.deepEqual([0, 7, 8, 24, 25, 90].map((seconds) => thinkingText(seconds, false)), ["thinking", "thinking", "thinkingOn", "thinkingOn", "thinkingLong", "thinkingLong"]);
	assert.equal(thinkingText(60, true), "thinkingChange"); // one line beside the buttons: the seconds must not be cut off
});
test("a drag keeps one request in flight and only the newest wish behind it", async () => {
	const sent: number[] = [], shown: string[] = [], gates: ReturnType<typeof later>[] = [];
	const pump = createPump((n: number) => { sent.push(n); const gate = later(); gates.push(gate); return gate.promise; }, (out) => shown.push(out), () => {});
	for (let i = 1; i <= 50; i++) pump.push(i);
	assert.deepEqual(sent, [1]);
	gates[0]!.done("one"); await settle();
	assert.deepEqual(sent, [1, 50]);
	gates[1]!.done("fifty"); await settle();
	assert.deepEqual(shown, ["one", "fifty"]);
	pump.push(51); pump.stop(); gates[2]!.done("late"); await settle();
	assert.deepEqual(shown, ["one", "fifty"], "nothing is shown after the view is gone");
});
test("a failed frame does not stop the ones after it", async () => {
	let n = 0; const failed: unknown[] = [], shown: number[] = [];
	const pump = createPump(async (x: number) => { if (!n++) throw new Error("no"); return x; }, (x) => shown.push(x), (e) => failed.push(e));
	pump.push(1); pump.push(2); await settle(); await settle();
	assert.equal(failed.length, 1); assert.deepEqual(shown, [2]);
});
test("hints that arrive during a read cause exactly one more", async () => {
	let reads = 0; const gate = later();
	const ask = createReader(async () => { reads++; if (reads === 1) await gate.promise; });
	void ask(); void ask(); const last = ask(); gate.done(""); await last;
	assert.equal(reads, 2);
});
test("any planned number lands on the slider's grid", () => {
	for (const [min, max, step] of [[0, 1, 0.1], [-3, 7, 0.35], [0, 10, 3], [1, 9, 1], [0.05, 2, 0.0195]] as const) {
		for (const v of [min - 5, min, (min + max) / 2, 0.333, max, max + 5]) {
			const x = onGrid(v, { min, max, step }), n = (x - min) / step;
			assert.ok(x >= min && x <= max && Math.abs(n - Math.round(n)) <= 1e-7, `${v} on ${min}..${max}/${step} gave ${x}`);
		}
	}
	assert.equal(showNumber(-0.5, 0.05, "en"), "\u22120.50"); assert.equal(showNumber(4, 1, "en"), "4");
});
test("the number at a slider is written as in the picture beside it", () => {
	assert.deepEqual([showNumber(12.5, 0.5, "pl"), showNumber(109_200, 100, "pl"), showNumber(-10_000, 1, "pl"), showNumber(1600, 1, "pl")], ["12,5", "109\u202f200", "\u221210\u202f000", "1600"]);
	assert.deepEqual([showNumber(12.5, 0.5, "en"), showNumber(109_200, 100, "en"), showNumber(10_000.25, 0.01, "en")], ["12.5", "109,200", "10,000.25"]);
});
test("the ends of an axis get sliders that can be moved by hand, below zero too", () => {
	const from = { type: "number", min: -100_000, max: 100_000, step: 0.5, default: 0, wide: true, label: { en: "", pl: "" } } as const, to = { ...from, min: -100, default: 10 };
	for (const at of [-23_000, -1250, -40, -7.35, -0.5, 3, 40, 1600]) for (const p of [from, to]) {
		if (at < p.min) continue;
		const { min, max, step } = spanOf(p, at, 1600);
		assert.ok(min <= at && min <= 0 && min >= -Math.abs(at) * 10 && max >= at && max <= Math.abs(at) * 10, `${at}: ${min}..${max}/${step}`);
		assert.equal(onGrid(at, { min, max, step }), at, "the picture's own number stands on the slider");
		assert.equal(onGrid(0, { min, max, step }), 0, "and zero can be reached");
	}
	assert.deepEqual([spanOf(from, 0, 1600).min, spanOf(from, 0, 1600).max], [-2000, 2000], "from 0 it goes as far as the other end of the axis");
	assert.equal(spanOf(from, 0).max, 50); assert.equal(spanOf(to, 90_000).max, 100_000);
	assert.equal(spanOf({ ...from, min: 0 }, 0, 1600).max, 50, "a start of nothing, where nothing can be less");
});
test("a range made for true values in any unit gives a slider that can be moved by hand", () => {
	const wide = { type: "number", min: 0, max: 100_000, step: 0.1, default: 4, wide: true, label: { en: "", pl: "" } } as const;
	for (const at of [0.4, 4, 7.35, 60, 1250, 23_000]) {
		const { min, max, step } = spanOf(wide, at);
		assert.ok(min === 0 && max >= at * 4 && max <= at * 10 && (max - min) / step >= 100 && (max - min) / step <= 20_000, `${at}: ${min}..${max}/${step}`);
		assert.equal(onGrid(at, { min, max, step }), at, "the picture's own number stands on the slider");
	}
	assert.equal(spanOf(wide, 90_000).max, 100_000); assert.equal(spanOf(wide, 0).max, 20);
	assert.deepEqual(spanOf({ ...wide, wide: false }, 4), { min: 0, max: 100_000, step: 0.1 });
	assert.equal(spanOf({ ...wide, type: "int", step: 1 }, 3).step, 1);
});
test("list fields accept what people type and refuse what the box cannot take", () => {
	const words = { type: "list", item: "text", minItems: 2, maxItems: 3, default: [], label: { en: "", pl: "" } } as const;
	assert.deepEqual(readList(" a \n\nb, c\nd\ne", { ...words, default: [] as string[] }), ["a", "b, c", "d"]);
	assert.equal(readList("a", { ...words, default: [] as string[] }), null);
	assert.deepEqual(readList("1,5; 2\n\u22123", { ...words, item: "number", default: [] as number[] }), [1.5, 2, -3]);
	assert.equal(readList("1 x", { ...words, item: "number", default: [] as number[] }), null);
});
test("every string exists in both languages with the same values in it", () => {
	const names = (s: string) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort();
	for (const [key, { en, pl }] of Object.entries(allWords)) {
		assert.ok(en.trim() && pl.trim(), key); assert.deepEqual(names(en), names(pl), key);
		for (const forms of `${en}${pl}`.matchAll(/\{\w+:([^}]*)\}/g)) assert.equal(forms[1]!.split("|").length, 3, key);
	}
	const finds = (n: number) => format("{n:nowe znalezisko|nowe znaleziska|nowych znalezisk}", { n }, "pl");
	assert.deepEqual([1, 2, 5, 12, 22].map(finds), ["1 nowe znalezisko", "2 nowe znaleziska", "5 nowych znalezisk", "12 nowych znalezisk", "22 nowe znaleziska"]);
});
test("the graph keeps only links of the concepts shown and finds a concept by its box or by past words", () => {
	const at = "2026-01-01T00:00:00Z", edge = (id: string, from: string, to: string) => ({ id, from, to, order: 0, params: {}, caption: "", uses: 1, kept: 0, rejected: 0, lastUsed: at });
	const graph: Graph = {
		nodes: [{ id: "c1", kind: "concept", label: "insulin", wordings: ["cukier we krwi"], uses: 1, lastUsed: at }, { id: "c2", kind: "concept", label: "interest", wordings: [], uses: 1, lastUsed: "2026-02-01T00:00:00Z" }, { id: "b1", kind: "box", label: { en: "Loop", pl: "Pętla" }, boxId: "loop", origin: "builtin", uses: 1, lastUsed: at }, { id: "b2", kind: "box", label: { en: "Plot", pl: "Wykres" }, boxId: "plot", origin: "builtin", uses: 1, lastUsed: at }],
		edges: [edge("e1", "c1", "b1"), edge("e2", "c2", "b2"), edge("e3", "c2", "gone")],
	};
	assert.deepEqual(layout(graph, "").concepts.map((c) => c.id), ["c2", "c1"]); assert.equal(layout(graph, "").edges.length, 2);
	for (const word of ["cukier", "pętla"]) assert.deepEqual(layout(graph, word).concepts.map((c) => c.id), ["c1"]);
	assert.equal(layout(graph, "", 1).hidden, 1);
});
test("finds: pinned first and once, dismissed never", () => {
	const item = (id: string, kind: ByproductItem["kind"], state: ByproductItem["state"]): ByproductItem => ({ id, kind, state, chatId: "c", title: id, body: "", quote: "", createdAt: "" });
	const groups = grouped([item("1", "story", "new"), item("2", "video-idea", "seen"), item("3", "story", "pinned"), item("4", "metaphor", "dismissed")]);
	assert.deepEqual(groups.map((g) => [g.key, g.items.map((i) => i.id)]), [["pinned", ["3"]], ["video-idea", ["2"]], ["story", ["1"]]]);
});
test("an analogy fits the parameters of the box made for it", () => {
	const step = bridge({ anchorId: "a1", anchorName: "Stop loss", text: "", breaks: "once only", maps: [{ known: "price", fresh: "sugar" }, { known: "order", fresh: "insulin" }] }, "Insulin");
	assert.deepEqual([step.params.known, step.params.new, step.params.known_parts, step.params.new_parts, step.params.breaks], ["Stop loss", "Insulin", ["price", "order"], ["sugar", "insulin"], "once only"]);
});
test("an analogy's own names for its links go into the picture", () => {
	const step = bridge({ anchorId: "a1", anchorName: "Stop loss", text: "", breaks: "once only", maps: [{ known: "price", fresh: "sugar", link: "is watched" }, { known: "order", fresh: "insulin" }] }, "Insulin");
	assert.equal((step.params.links as string[])[0], "is watched"); assert.ok((step.params.links as string[])[1]);
});
test("what the picture of an analogy cannot hold ends after a whole word, and an analogy of any length can be drawn", () => {
	assert.equal(shortened("ustawione 21 stopni", 40), "ustawione 21 stopni");
	assert.equal(shortened("Jak roślina pije wodę z suchej ziemi i w jaki sposób robi z niej cukier", 60), "Jak roślina pije wodę z suchej ziemi i w jaki sposób robi…");
	assert.equal(shortened("ciepło, które wraca do pokoju przez nieszczelne okno", 32), "ciepło, które wraca do pokoju…", "no word that only leads to the next");
	assert.equal(shortened("Donaudampfschifffahrtsgesellschaft", 20), "Donaudampfschifffah…");
	const long = "To zdanie ma dokładnie tyle treści, ile zwykle pisze model. ".repeat(8);
	const step = bridge({ anchorId: "a", anchorName: "Piec w starym domu", text: long, breaks: "x ".repeat(200), maps: [{ known: "a".repeat(8), fresh: `${"słowo ".repeat(12)}koniec`, link: "trzyma ciepło naprawdę bardzo długo" }, { known: "b b b", fresh: "c c c", link: "trzyma" }] }, "Temat");
	assert.ok(step.caption.length <= FITS.caption && step.caption.endsWith("model."), "board.show refuses a longer line");
	assert.ok((step.params.new_parts as string[])[0]!.length <= FITS.part); assert.ok(step.params.breaks.length <= FITS.breaks);
	const links = step.params.links as string[]; assert.equal(links[1], "trzyma"); assert.ok(links[0] && links[0]!.length <= FITS.link && !"trzyma ciepło naprawdę bardzo długo".startsWith(links[0]!));
});
test("a film counts only for its own view, numbers and comparison", () => {
	const manifest = { id: "x", params: {} } as unknown as Manifest;
	const step: BoardStep = { id: "s", box: "x", caption: "", manifest, still: 1, params: { a: 1 }, films: { wide: { state: "ready", params: { a: 1 }, seconds: 3 }, compact: { state: "rendering" } } };
	assert.ok(videoKey(step, "wide")); assert.equal(videoKey(step, "compact"), "");
	assert.equal(videoIsOld(step, "wide"), false);
	assert.equal(videoIsOld({ ...step, params: { a: 2 } }, "wide"), true);
	const compare = { params: { a: 5 }, name: "now", other: "before" };
	assert.equal(videoIsOld({ ...step, compare }, "wide"), true, "a comparison was asked for after the film");
	const compared = { ...step, compare, films: { ...step.films, wide: { ...step.films.wide, compare: { other: "before", name: "now", params: { a: 5 } } } } };
	assert.equal(videoIsOld(compared, "wide"), false); assert.notEqual(videoKey(compared, "wide"), videoKey(step, "wide"));
});
test("silence ends a recording only after somebody spoke, and not in a pause for breath", () => {
	const run = (levels: [number, number][]) => { const done = createSilence(2200); let now = 0; for (const [level, ms] of levels) for (let i = 0; i < ms; i += 100) { now += 100; if (done(level, now)) return now; } return 0; };
	assert.equal(run([[0.05, 60_000]]), 0, "nobody spoke");
	assert.equal(run([[0.1, 500], [0.6, 2000], [0.1, 1500], [0.6, 1000]]), 0, "a pause of 1.5 s");
	const end = run([[0.1, 500], [0.6, 2000], [0.1, 5000]]); assert.ok(end >= 4600 && end <= 4900, String(end));
	assert.ok(run([[0.35, 1000], [0.75, 2000], [0.35, 5000]]) > 0, "a noisy room");
});
test("what the app says about dictation leads to the right card", () => {
	assert.deepEqual(["Choose a dictation engine in Settings.", "Download the Parakeet speech model", "Dictation needs a Deepgram key", "Dictation needs an OpenAI API key", "Set up the transcription server", "Microphone permission denied", "Deepgram connection lost"].map(voiceTrouble), ["engine", "download", "key", "key", "engine", "microphone", "other"]);
	assert.equal(talkKeys("Win32", null), "Ctrl+Shift+Y"); assert.equal(talkKeys("MacIntel", null), "⌘⇧Y");
	assert.equal(talkKeys("Win32", JSON.stringify({ "plugin:mindsetforest-companion:talk-to-board": "alt+m" })), "Alt+M"); assert.equal(talkKeys("Win32", "broken"), "Ctrl+Shift+Y");
});
test("the lesson offers its last words and its plan, the current part first", () => {
	const nodes = [{ id: "1", title: "Sugar", status: "done" }, { id: "2", title: "Insulin" }, { id: "3", title: "Delay" }, { id: "4", title: "Insulina" }];
	const view = { title: "Insulina", transcript: [{ id: "a", role: "assistant", parts: [{ type: "text", text: "first" }, { type: "data-plan-block", data: { current: "2", nodes } }] }, { id: "b", role: "user", parts: [{ type: "text", text: "ok" }] }, { id: "c", role: "assistant", parts: [{ type: "text", text: "The loop has a delay." }] }] };
	assert.deepEqual(lessonNow(view as never), { title: "Insulina", now: "The loop has a delay.", topics: ["Insulin", "Delay", "Sugar"] });
	assert.deepEqual(lessonNow({ title: "New", transcript: [] }), { title: "New", now: "", topics: [] });
});
test("one paste may hold the key and the address in any order", () => {
	const key = `mfa_${"9".repeat(48)}`, endpoint = "https://abc.supabase.co/functions/v1/mcp";
	assert.deepEqual(keyAndAddress(`Adres: ${endpoint}, klucz: ${key}`), { key, endpoint }); assert.deepEqual(keyAndAddress(`${key}\n${endpoint}`), { key, endpoint }); assert.deepEqual(keyAndAddress("mfa_short"), {});
});
test("bigger gives the wide picture its room and leaves the lesson enough", () => {
	for (const [screen, sidebar] of [[1280, 288], [1440, 288], [1920, 288], [1280, 0]] as const) {
		const total = screen - sidebar, width = widthFor(total)!;
		assert.ok(width - 26 >= WIDE_FROM && total - width >= 400, `${total}: ${width}`);
	}
	assert.equal(widthFor(1024 - 288), undefined, "no room beside a lesson: the full screen then");
});
test("the view follows the place it really gets, height included", () => {
	assert.equal(viewIn(326, Infinity), "compact"); assert.equal(viewIn(598, Infinity), "wide");
	assert.equal(viewIn(701, 168), "wide", "low and wide: compact would only be a smaller picture with words of the same size");
	assert.equal(viewIn(326, Infinity, true), "compact"); assert.equal(viewIn(326, 470, true), "compact");
	assert.equal(viewIn(598, 650, true), "wide", "two halves stacked would push the sliders off the screen");
});
test("the rights of a key are said in words, once each, and only those used here", () => {
	setLang("pl"); assert.deepEqual(rights(["read", "notes", "metrics"]), ["może czytać", "może zapisywać"]);
	setLang("en"); assert.deepEqual(rights(["archive:read", "read", "archive:write"]), ["may read", "may save"]);
});
test("no two buttons are called the same", () => {
	for (const lang of ["en", "pl"] as const) assert.ok(new Set(["moreSettings", "moreActions", "showMore", "missingIs"].map((key) => allWords[key]![lang])).size === 4 && !["moreSettings", "moreActions"].some((key) => /^(more|więcej)/i.test(allWords[key]![lang])));
});
test("seconds of waiting survive a wrong clock", () => {
	const at = Date.parse("2026-01-01T00:00:10Z");
	assert.equal(waited("2026-01-01T00:00:03Z", at), 7); assert.equal(waited("2026-01-01T00:01:00Z", at), 0); assert.equal(waited("2025-01-01T00:00:00Z", at), 0); assert.equal(waited(undefined, at), 0);
});
