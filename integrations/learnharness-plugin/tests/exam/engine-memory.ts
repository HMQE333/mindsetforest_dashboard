import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Engine } from "../../src/backend/board/engine.ts";
import { EngineRefusal } from "../../src/backend/board/worker-process.ts";

/** Every step of an exam runs the whole app from the start. What the engine once drew or computed for the very same call is
 * taken from disk: it is quicker, and a picture that somebody answered about never changes under the answer. */

const sha = (value: unknown) => createHash("sha256").update(typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest("hex");
type Call = (...args: any[]) => Promise<any>;

/** What the engine is made of: its code, its fonts and the extra packs. */
function engineHash(folder: string): string {
	const hash = createHash("sha256");
	const walk = (at: string) => { for (const name of fs.readdirSync(at).sort()) {
		if (/^(?:\..*|tests|tools|wheels|__pycache__|.*\.(?:pyc|md))$/.test(name)) continue;
		const file = path.join(at, name);
		if (fs.statSync(file).isDirectory()) walk(file); else hash.update(path.relative(folder, file)).update(fs.readFileSync(file));
	} };
	walk(folder);
	return hash.digest("hex").slice(0, 16);
}
export interface EngineMemory { /** Calls that were not in the memory and were put into it. */ computed: number; /** Calls that failed, but not by a refusal. */ broken: number; engine: Engine | undefined; /** Resolves when nothing is being drawn. */ quiet(ms: number): Promise<void>; forget(): void }

/** `boxes`: the folder of the learner's own boxes, of this run. */
export function rememberEngine(store: string, engineFolder: string, boxes: () => string): EngineMemory {
	const home = path.join(store, engineHash(engineFolder)), open = new Set<Promise<unknown>>(), real = new Map<string, Call>(), proto = Engine.prototype as unknown as Record<string, Call>;
	const memory: EngineMemory = {
		computed: 0, broken: 0, engine: undefined,
		async quiet(ms) { for (const end = Date.now() + ms; open.size && Date.now() < end;) await Promise.race([Promise.allSettled([...open]), new Promise((ok) => setTimeout(ok, 250))]); },
		forget() { for (const [name, call] of real) proto[name] = call; },
	};
	/** A box of the learner's may change under the same name; the line on top of it holds the day. */
	const source = (box: string) => { const file = path.join(boxes(), `${box}.py`); return fs.existsSync(file) ? sha(fs.readFileSync(file, "utf8").replace(/^# Written by .*\n/, "")) : ""; };
	const seen = (how: any = {}) => ({ view: how.view, compare: how.compare, theme: how.theme });
	const keys: Record<string, (...args: any[]) => unknown> = {
		frame: (box, params, width, how) => [source(box), box, params, width, seen(how)],
		facts: (box, params, _signal, more) => [source(box), box, params, more],
		render: (box, params, quality, _out, how) => [source(box), box, params, quality, seen(how)],
		sheet: (box, params, _film, how) => [source(box), box, params, seen(how)],
		check: (code) => [code],
	};
	fs.mkdirSync(home, { recursive: true });
	for (const [name, key] of Object.entries(keys)) {
		const call = proto[name]!;
		real.set(name, call);
		proto[name] = function (this: Engine, ...args: any[]) {
			memory.engine = this;
			const file = path.join(home, `${name}-${sha([key(...args), this.fallback?.()]).slice(0, 32)}`), film = name === "render" ? args[3] as string : undefined;
			if (fs.existsSync(`${file}.json`)) {
				const known = JSON.parse(fs.readFileSync(`${file}.json`, "utf8"));
				if (known.refused) return Promise.reject(new EngineRefusal(known.refused, known.stage));
				if (film) { fs.mkdirSync(path.dirname(film), { recursive: true }); fs.copyFileSync(`${file}.film`, film); known.value.path = film; }
				return Promise.resolve(known.value);
			}
			const keep = (what: object) => { const part = `${file}.${process.pid}.tmp`; fs.writeFileSync(part, JSON.stringify(what)); fs.renameSync(part, `${file}.json`); memory.computed++; };
			const work = call.apply(this, args).then((value) => {
				if (film) { fs.copyFileSync(film, `${file}.film.${process.pid}`); fs.renameSync(`${file}.film.${process.pid}`, `${file}.film`); }
				keep({ value });
				return value;
			}, (error: unknown) => { if (error instanceof EngineRefusal) keep({ refused: error.message, stage: error.stage }); else if (!(args as { signal?: AbortSignal }[]).some((arg) => arg?.signal?.aborted || (arg instanceof AbortSignal && arg.aborted))) memory.broken++; throw error; });
			open.add(work);
			work.catch(() => {}).finally(() => open.delete(work));
			return work;
		};
	}
	return memory;
}
