import type { Compare, EngineReady, EngineResults, FactRow, Lang, Manifest, Params, Quality, Theme, View } from "../../shared/types.ts";
import { EngineCancelled, EngineGone, WorkerProcess, type EngineCall, type EngineOp, type Launch } from "./worker-process.ts";
import { languageOf } from "./words.ts";

/** Two warm workers. "frames" answers slider drags and stills, "films" renders animations and tests
 * new boxes, so that a film never makes a slider wait. Each does one thing at a time. */

type LaneName = "frames" | "films";
const TIMEOUT: Record<EngineOp, number> = { catalog: 30_000, reload: 60_000, frame: 25_000, facts: 15_000, render: 75_000, sheet: 60_000, check: 150_000 };
/** The first start after an install compiles thousands of files, on Windows under a virus scanner. */
const START_MS = 150_000;
const IDLE_MS = 15 * 60_000;
/** A start can fail once for a passing reason: the computer just woke up, a driver was reset. A start that
 * took longer than SLOW_START_MS to fail is not tried again by itself. */
const RETRY_MS = 2000, SLOW_START_MS = 30_000;
/** So often a check of a new box makes room for a film before it may finish. */
const MAX_WAYS = 5;

interface Job {
	/** A function is asked when the worker is free, not when the job was queued. */
	call: () => EngineCall;
	resolve(value: unknown): void; reject(error: unknown): void;
	signal: AbortSignal | undefined;
	/** Not urgent: runs when nothing else waits, and is started again later when something urgent comes. */
	gives: boolean;
	ways: number;
}

class Lane {
	#launch: () => Launch;
	#onStart: () => void;
	#worker: WorkerProcess | undefined;
	#queue: Job[] = [];
	#busy = false;
	#running: { job: Job; giveWay: AbortController } | undefined;
	#idle: NodeJS.Timeout | undefined;
	#idleMs: number;
	#stop = new AbortController();
	/** Started or not, each process we made, until it is really gone. */
	#all = new Set<WorkerProcess>();

	constructor(launch: () => Launch, idleMs: number, onStart: () => void) { this.#launch = launch; this.#idleMs = idleMs; this.#onStart = onStart; }

	get worker() { return this.#worker; }
	/** Start (or find) the worker. Resolves when it can take requests. */
	async start(): Promise<EngineReady> {
		if (!this.#worker || this.#worker.gone) {
			const worker = new WorkerProcess(this.#launch(), START_MS);
			this.#worker = worker;
			this.#all.add(worker);
			void worker.exited.then(() => this.#all.delete(worker));
			worker.ready.then(this.#onStart, () => {});
		}
		this.#rest();
		return this.#worker.ready;
	}
	async #startOrRetry() {
		const stop = this.#stop.signal, began = Date.now();
		try { await this.start(); } catch (error) {
			if (!(error instanceof EngineGone) || error.why !== "start" || Date.now() - began > SLOW_START_MS) throw error;
			await new Promise<void>((resolve) => { const timer = setTimeout(resolve, RETRY_MS); stop.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true }); });
			if (stop.aborted) throw new EngineGone("stopped", "The engine was stopped");
			await this.start();
		}
	}
	run<K extends EngineOp>(call: (EngineCall & { op: K }) | (() => EngineCall & { op: K }), options: { signal?: AbortSignal | undefined; first?: boolean; gives?: boolean } = {}): Promise<EngineResults[K]> {
		return new Promise((done, failed) => {
			const { signal, first, gives = false } = options;
			if (signal?.aborted) return failed(signal.reason);
			// Most signals live as long as the plugin: a listener left on one would keep every picture in memory.
			const give = () => reject(signal!.reason), forget = () => signal?.removeEventListener("abort", give);
			const resolve = (value: EngineResults[K]) => { forget(); done(value); }, reject = (error: unknown) => { forget(); failed(error); };
			const job: Job = { call: typeof call === "function" ? call : () => call, resolve: resolve as (value: unknown) => void, reject, signal, gives, ways: 0 };
			// Whoever gave up is told at once; the worker may need a moment longer.
			signal?.addEventListener("abort", give);
			if (first) this.#queue.unshift(job); else this.#queue.push(job);
			const now = this.#running;
			if (!gives && now?.job.gives && now.job.ways < MAX_WAYS) now.giveWay.abort();
			void this.#pump();
		});
	}
	#next(): Job | undefined {
		this.#queue = this.#queue.filter((job) => !job.signal?.aborted);
		const urgent = this.#queue.findIndex((job) => !job.gives);
		return this.#queue.splice(Math.max(0, urgent), 1)[0];
	}
	async #pump() {
		if (this.#busy) return;
		this.#busy = true;
		clearTimeout(this.#idle);
		for (let job = this.#next(); job; job = this.#next()) {
			const giveWay = new AbortController();
			try {
				await this.#startOrRetry();
				if (job.signal?.aborted) continue;
				const call = job.call() as EngineCall & { op: EngineOp };
				this.#running = { job, giveWay };
				job.resolve(await this.#worker!.send(call, TIMEOUT[call.op], job.signal ? AbortSignal.any([job.signal, giveWay.signal]) : giveWay.signal));
			} catch (error) {
				// Also when the worker had to be ended because it did not hear the cancel.
				if (giveWay.signal.aborted && !job.signal?.aborted && (error instanceof EngineCancelled || (error instanceof EngineGone && error.why === "timeout"))) { job.ways++; this.#queue.push(job); continue; }
				job.reject(error);
				// A worker that cannot start will not start for the next request either: fail them all now.
				if (error instanceof EngineGone && (error.why === "start" || error.why === "stopped")) for (const rest of this.#queue.splice(0)) rest.reject(error);
			} finally { this.#running = undefined; }
		}
		this.#busy = false;
		this.#rest();
	}
	#rest() {
		clearTimeout(this.#idle);
		this.#idle = setTimeout(() => { if (!this.#busy) void this.stop(); }, this.#idleMs);
		this.#idle.unref();
	}
	async stop() {
		clearTimeout(this.#idle);
		this.#stop.abort();
		this.#stop = new AbortController();
		this.#worker = undefined;
		await Promise.all([...this.#all].map((worker) => worker.stop()));
	}
}

export interface FrameResult { jpeg: string; params: Params; ms: number }
/** How a picture is framed, for the calls that draw. */
export interface Look { view?: View | undefined; compare?: Compare | undefined; theme?: Theme | undefined; signal?: AbortSignal | undefined }
const look = ({ view, compare, theme }: Look) => ({ ...(view ? { view } : {}), ...(compare ? { compare } : {}), ...(theme === "light" ? { theme } : {}) });
/** The language in which the words of a picture are, when they show it. */
export const spokenIn = (params: Params, compare?: Compare): Lang | undefined => languageOf([...Object.values(params).flat(), ...(compare ? [compare.name, compare.other, ...Object.values(compare.params).flat()] : [])].filter((value) => typeof value === "string").join(" "));
interface Drag { call: EngineCall & { op: "frame" }; resolve(value: FrameResult | { overtaken: true }): void; reject(error: unknown): void }

export class Engine {
	#lanes: Record<LaneName, Lane>;
	#catalog: Promise<Manifest[]> | undefined;
	#dragging = false;
	#nextDrag: Drag | undefined;

	/** `launch` is asked at every start, so that a new interpreter is used from the next start on.
	 * `onStart` hears of each worker that got ready. */
	constructor(launch: () => Launch, idleMs = IDLE_MS, onStart = () => {}) { this.#lanes = { frames: new Lane(launch, idleMs, onStart), films: new Lane(launch, idleMs, onStart) }; }

	/** For pictures whose words show no language. */
	fallback: (() => Lang) | undefined;
	/** Hears which files of boxes were left out, by packs/<name>/... or file name, and why. */
	onLeftOut: ((problems: Record<string, string>) => void) | undefined;
	#lang(params: Params | undefined, compare?: Compare): { lang?: Lang } {
		const lang = (params && spokenIn(params, compare)) ?? this.fallback?.();
		return lang ? { lang } : {};
	}

	/** Bring both workers up in the background, so that the next request finds them warm. */
	warm(): void {
		this.catalog().catch(() => {});
		this.#lanes.films.start().catch(() => {});
	}
	/** Start one worker and say what it is. Used to prove that an interpreter works. */
	probe(): Promise<EngineReady> { return this.#lanes.frames.start(); }
	pids(): number[] { return Object.values(this.#lanes).flatMap((lane) => (lane.worker && !lane.worker.gone && lane.worker.pid ? [lane.worker.pid] : [])); }
	tail(): string[] { return this.#lanes.frames.worker?.tail ?? []; }

	catalog(): Promise<Manifest[]> {
		if (!this.#catalog) {
			const reading = this.#lanes.frames.run({ op: "catalog" }, { first: true }).then((reply) => { if (reply.problems && Object.keys(reply.problems).length) this.onLeftOut?.(reply.problems); return reply.boxes; });
			this.#catalog = reading;
			reading.catch(() => { if (this.#catalog === reading) this.#catalog = undefined; });
		}
		return this.#catalog;
	}
	frame(box: string, params: Params, width: number, how: Look = {}): Promise<FrameResult> {
		return this.#lanes.frames.run({ op: "frame", box, params, width, ...look(how), ...this.#lang(params, how.compare) }, { signal: how.signal });
	}
	/** Slider drag: one request runs, at most one waits, and a newer one replaces the waiting one. */
	drag(box: string, params: Params, width: number, how: Look = {}): Promise<FrameResult | { overtaken: true }> {
		return new Promise((resolve, reject) => {
			this.#nextDrag?.resolve({ overtaken: true });
			this.#nextDrag = { call: { op: "frame", box, params, width, ...look(how), ...this.#lang(params, how.compare) }, resolve, reject };
			if (!this.#dragging) void this.#drag();
		});
	}
	async #drag() {
		this.#dragging = true;
		while (this.#nextDrag) {
			let taken: Drag | undefined;
			try {
				const result = await this.#lanes.frames.run(() => { taken = this.#nextDrag!; this.#nextDrag = undefined; return taken.call; }, { first: true });
				taken!.resolve(result);
			} catch (error) {
				if (!taken) { taken = this.#nextDrag; this.#nextDrag = undefined; } // the worker never started
				taken?.reject(error);
			}
		}
		this.#dragging = false;
	}
	/** Numbers of the final picture, one row per set of parameters. A few milliseconds; with `more`, which lays the
	 * picture out to see what its words and curves do, a few tenths of a second. */
	async facts(box: string, params: Params[], signal?: AbortSignal, more: { words?: true; course?: true } = {}): Promise<FactRow[]> {
		return (await this.#lanes.frames.run({ op: "facts", box, params, ...more, ...this.#lang(params[0]) }, { signal, first: true })).rows;
	}
	render(box: string, params: Params, quality: Quality, out: string, how: Look = {}): Promise<EngineResults["render"]> {
		return this.#lanes.films.run({ op: "render", box, params, quality, out, ...look(how), ...this.#lang(params, how.compare) }, { signal: how.signal });
	}
	/** The film of a step as one picture for a model to look at, JPEG as base64. `film`: where it is, asked when the worker is free; none: a draft is made for it. */
	async sheet(box: string, params: Params, film: () => string | undefined, how: Look = {}): Promise<string> {
		return (await this.#lanes.films.run(() => { const file = film(); return { op: "sheet", box, params, ...(file ? { film: file } : {}), ...look(how), ...this.#lang(params, how.compare) }; }, { signal: how.signal })).jpeg;
	}
	/** Tests the source of a new box. Makes room for films. */
	check(source: string, signal?: AbortSignal): Promise<EngineResults["check"]> {
		return this.#lanes.films.run({ op: "check", source }, { signal, gives: true });
	}
	/** After a user box was added or removed. A worker that is not running reads them when it starts. */
	async reload(): Promise<void> {
		this.#catalog = undefined;
		await Promise.all(Object.values(this.#lanes).map((lane) => (lane.worker && !lane.worker.gone ? lane.run({ op: "reload" as const }) : undefined)));
	}
	async stop(): Promise<void> {
		this.#catalog = undefined;
		await Promise.all(Object.values(this.#lanes).map((lane) => lane.stop()));
	}
}
