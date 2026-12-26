import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Manifest } from "../../shared/types.ts";
import type { Services } from "../services/index.ts";
import type { Engine } from "./engine.ts";

/** The shelf of boxes. Remembered on disk, so that planning can begin while a cold engine is still
 * starting: the two then take the same seconds instead of adding up. */
export function createCatalog(s: Services, engine: Engine, boxFolder: string): () => Promise<Manifest[]> {
	const file = path.join(s.dataDirectory, "board", "catalog.json");
	/** Changes whenever a box or the engine does. */
	const key = () => {
		const hash = createHash("sha256");
		for (const folder of [s.engineDirectory, path.join(s.engineDirectory, "boxes"), boxFolder]) {
			let names: string[] = [];
			try { names = fs.readdirSync(folder).filter((name) => name.endsWith(".py")).sort(); } catch { /* none yet */ }
			for (const name of names) { const stat = fs.statSync(path.join(folder, name)); hash.update(`${folder}/${name}:${stat.size}:${stat.mtimeMs}\n`); }
		}
		return hash.digest("hex");
	};
	let fresh: Promise<Manifest[]> | undefined;
	return async () => {
		const now = key();
		const reading = engine.catalog();
		if (reading !== fresh) {
			fresh = reading;
			reading.then((boxes) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify({ key: now, boxes })); fs.renameSync(`${file}.tmp`, file); }).catch(() => {});
			let saved: { key?: string; boxes?: Manifest[] } | undefined;
			try { saved = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* first time */ }
			if (saved?.key === now && saved.boxes?.length) return saved.boxes;
		}
		return reading;
	};
}
