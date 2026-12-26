import type { EngineReady, EngineResults, Manifest, Params, Quality } from "../../shared/types.ts";
import { EngineGone, WorkerProcess, type EngineCall, type EngineOp, type Launch } from "./worker-process.ts";

/** Two warm workers. "frames" answers slider drags and stills, "films" renders animations and tests
 * new boxes, so that a film never makes a slider wait. Each does one thing at a time. */

type LaneName = "frames" | "films";
const TIMEOUT: Record<EngineOp, number> = { catalog: 30_000, reload: 60_000, frame: 25_000, facts: 15_000, render: 75_000, check: 150_000 };
/** The first start after an install compiles thousands of files, on Windows under a virus scanner. */
const START_MS = 150_000;
const IDLE_MS = 15 * 60_000;

interface Job { /** A function is asked when the worker is free, not when the job was queued. */ call: () => EngineCall; resolve(value: unknown): void; reject(error: unknown): void; signal?: AbortSignal | undefined; }

class Lane {
	#launch: () => Launch;
	#worker: WorkerProcess | undefined;
	#queue: Job[] = [];
	#busy = false;
	#idle: NodeJS.Timeout | undefined;
	#idleMs: number;
	/** Started or not, each process we made, until it is really gone. */
	#all = new Set<WorkerProcess>();

	constructor(launch: () => Launch, idleMs: number) { this.#launch = launch; this.#idleMs = idleMs; }

	get worker() { return this.#worker; }
	/** Start (or find) the worker. Resolves when it can take requests. */
	async start(): Promise<EngineReady> {
		if (!this.#worker || this.#worker.gone) {
			const worker = new WorkerProcess(this.#launch(), START_MS);
			this.#worker = worker;
			this.#all.add(worker);
			void worker.exited.then(() => this.#all.delete(worker));
		}
		this.#rest();
		return this.#worker.ready;
	}
	run<K extends EngineOp>(call: (EngineCall & { op: K }) | (() => EngineCall & { op: K }), options: { signal?: AbortSignal; first?: boolean } = {}): Promise<EngineResults[K]> {
		return new Promise((resolve, reject) => {
			const job: Job = { call: typeof call === "function" ? call : () => call, resolve: resolve as (value: unknown) => void, reject, signal: options.signal };
			if (options.first) this.#queue.unshift(job); else this.#queue.push(job);
			void this.#pump();
		});
	}
	async #pump() {
		if (this.#busy) return;
		this.#busy = true;
		clearTimeout(this.#idle);
		for (let job = this.#queue.shift(); job; job = this.#queue.shift()) {
			if (job.signal?.aborted) { job.reject(job.signal.reason); continue; }
			try {
				await this.start();
				if (job.signal?.aborted) { job.reject(job.signal.reason); continue; }
				const call = job.call() as EngineCall & { op: EngineOp };
				job.resolve(await this.#worker!.send(call, TIMEOUT[call.op]));
			} catch (error) {
				job.reject(error);
				// A worker that cannot start will not start for the next request either: fail them all now.
				if (error instanceof EngineGone && (error.why === "start" || error.why === "stopped")) for (const rest of this.#queue.splice(0)) rest.reject(error);
			}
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
		this.#worker = undefined;
		await Promise.all([...this.#all].map((worker) => worker.stop()));
	}
}

export interface FrameResult { jpeg: string; params: Params; ms: number }
interface Drag { call: EngineCall & { op: "frame" }; resolve(value: FrameResult | { overtaken: true }): void; reject(error: unknown): void }

export class Engine {
	#lanes: Record<LaneName, Lane>;
	#catalog: Promise<Manifest[]> | undefined;
	#dragging = false;
	#nextDrag: Drag | undefined;

	/** `launch` is asked at every start, so that a new interpreter is used from the next start on. */
	constructor(launch: () => Launch, idleMs = IDLE_MS) { this.#lanes = { frames: new Lane(launch, idleMs), films: new Lane(launch, idleMs) }; }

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
			const reading = this.#lanes.frames.run({ op: "catalog" }, { first: true }).then((reply) => reply.boxes);
			this.#catalog = reading;
			reading.catch(() => { if (this.#catalog === reading) this.#catalog = undefined; });
		}
		return this.#catalog;
	}
	frame(box: string, params: Params, width: number, signal?: AbortSignal): Promise<FrameResult> {
		return this.#lanes.frames.run({ op: "frame", box, params, width }, signal ? { signal } : {});
	}
	/** Slider drag: one request runs, at most one waits, and a newer one replaces the waiting one. */
	drag(box: string, params: Params, width: number): Promise<FrameResult | { overtaken: true }> {
		return new Promise((resolve, reject) => {
			this.#nextDrag?.resolve({ overtaken: true });
			this.#nextDrag = { call: { op: "frame", box, params, width }, resolve, reject };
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
	render(box: string, params: Params, quality: Quality, out: string, signal?: AbortSignal): Promise<EngineResults["render"]> {
		return this.#lanes.films.run({ op: "render", box, params, quality, out }, signal ? { signal } : {});
	}
	check(source: string, signal?: AbortSignal): Promise<EngineResults["check"]> {
		return this.#lanes.films.run({ op: "check", source }, signal ? { signal } : {});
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
