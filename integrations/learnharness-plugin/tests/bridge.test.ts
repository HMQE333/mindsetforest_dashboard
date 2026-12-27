/** "Draw it" under an analogy, from the words of the briefing to the real box, with no model between (ux0).
 *   BOARD_PYTHON=/path/to/python node --test tests/bridge.test.ts */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { Engine } from "../src/backend/board/engine.ts";
import { complete } from "../src/backend/board/params.ts";
import { workerEnv } from "../src/backend/board/worker-process.ts";
import { bridge } from "../src/frontend/panel.ts";
import type { Analogy, Manifest } from "../src/shared/types.ts";

const python = process.env.BOARD_PYTHON ?? "", skip = fs.existsSync(python) ? false : "BOARD_PYTHON is not set";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-bridge-"));
const engine = new Engine(() => ({ command: python, args: [path.join(import.meta.dirname, "../engine/worker.py"), "--user-boxes", path.join(work, "boxes")], cwd: work, env: workerEnv() }));
after(async () => { await engine.stop(); fs.rmSync(work, { recursive: true, force: true }); });

const make = (anchorName: string, maps: Analogy["maps"], breaks: string): Analogy => ({ anchorId: "a", anchorName, text: "Zaczynasz od znanego i przechodzisz do nowego.", maps, breaks });
/** Ordinary Polish parts of two to five words, as a briefing has them. */
const CASES: [Analogy, string][] = [
	[make("Pieczenie chleba na zakwasie", [{ known: "temperatura w kuchni", fresh: "ilość światła na liściach", link: "nadaje tempo" }, { known: "zakwas dokarmiany co rano", fresh: "woda ciągnięta z korzeni", link: "musi dopływać" }, { known: "pęcherzyki dwutlenku węgla", fresh: "tlen uchodzący przez szparki", link: "ucieka na zewnątrz" }],
		"Zakwas rośnie z tego, co mu dasz do jedzenia. Roślina swoje jedzenie robi sama, więc bez światła nie pomoże jej żadna ilość wody."), "W jaki sposób roślina zamienia światło słoneczne w cukier?"],
	[make("Prowadzenie zespołu", [{ known: "kolejka spraw do decyzji", fresh: "zadania czekające na procesor", link: "czeka na jednego" }, { known: "osoba, która rozdziela pracę", fresh: "program planujący kolejność", link: "wybiera następne" }], "Człowiek sam powie, że się spieszy. Zadanie czeka w milczeniu, dopóki ktoś nie nada mu ważności."), "Jak komputer robi wiele rzeczy naraz"],
];
test("ordinary Polish parts of an analogy reach the picture whole, in both views (ux0)", { skip }, async () => {
	const manifest: Manifest = (await engine.catalog()).find((m) => m.id === "analogy_bridge")!;
	for (const [analogy, lesson] of CASES) {
		const { params } = bridge(analogy, lesson), taken = complete(manifest, params);
		for (const name of ["known", "new", "known_parts", "new_parts", "links", "breaks"] as const) assert.deepEqual(taken[name], params[name], `${name}: the box takes it as it is`);
		assert.deepEqual([params.known_parts, params.new_parts], [analogy.maps.map((m) => m.known), analogy.maps.map((m) => m.fresh)]);
		const [row] = await engine.facts("analogy_bridge", [taken], undefined, { words: true });
		assert.deepEqual((row as { cuts?: unknown[] }).cuts ?? [], [], analogy.anchorName);
	}
});
