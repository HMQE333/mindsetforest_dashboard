import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import type { CheckStage, EngineCancel, EngineReady, EngineRequest, EngineResults } from "../../shared/types.ts";

/** One Python worker: JSON lines in, JSON lines out. It knows nothing about lanes or restarts:
 * when it dies, or when a request runs out of time, it is finished for good and `onExit` says so. */

export type EngineOp = keyof EngineResults;
type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;
export type EngineCall = WithoutId<EngineRequest>;

/** The worker answered `ok: false`: the request was bad, the worker is fine. */
export class EngineRefusal extends Error {
	readonly stage: CheckStage | undefined;
	constructor(message: string, stage?: CheckStage) { super(message); this.name = "EngineRefusal"; this.stage = stage; }
}
/** Nobody wants the answer any more. The worker is fine. */
export class EngineCancelled extends Error { constructor() { super("cancelled"); this.name = "EngineCancelled"; } }
/** The worker is gone: did not start, crashed, or was stopped because it took too long. */
export class EngineGone extends Error {
	readonly why: "start" | "exit" | "timeout" | "stopped";
	constructor(why: EngineGone["why"], message: string) { super(message); this.name = "EngineGone"; this.why = why; }
}

export interface Launch { command: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }

/** What a worker may see of our environment: enough to run, nothing that could be a key. */
const PASS = /^(?:PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|HOMEDRIVE|HOMEPATH|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES.*|NUMBER_OF_PROCESSORS|PROCESSOR_.*|LANG|LC_.*|TZ|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_RUNTIME_DIR|LD_LIBRARY_PATH|DYLD_.*|LIBGL_.*|MESA_.*|GALLIUM_.*|LP_NUM_THREADS|LH_SOFTWARE_GL|__EGL_.*|__GLX_.*)$/i;
export function workerEnv(from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [name, value] of Object.entries(from)) if (PASS.test(name)) env[name] = value;
	// No PYTHONPYCACHEPREFIX: it repeats the whole path under itself, which passes the 260 characters
	// Windows allows, so most compiled files were silently lost and every start took 5 s longer.
	return { ...env, PYTHONNOUSERSITE: "1", PYTHONUTF8: "1", PYTHONUNBUFFERED: "1" };
}

/** Ends a process and what it started. Never throws, never waits. */
export function killTree(child: { pid?: number | undefined; kill(signal?: NodeJS.Signals): boolean; exitCode: number | null; signalCode: NodeJS.Signals | null }): void {
	if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
	if (process.platform === "win32") {
		// python.exe in a virtual environment is a small launcher; /T takes the real one too.
		try { spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill()); return; } catch { /* fall through */ }
	}
	try { child.kill("SIGKILL"); } catch { /* already gone */ }
}

/** How long a cancelled request may still hold the worker before the process is replaced. */
const CANCEL_MS = 3000;
interface Waiting { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }

export class WorkerProcess {
	readonly ready: Promise<EngineReady>;
	readonly exited: Promise<void>;
	#child: ChildProcessWithoutNullStreams;
	#waiting = new Map<number, Waiting>();
	#next = 1;
	#gone: EngineGone | undefined;
	#tail: string[] = [];

	constructor(launch: Launch, startMs: number) {
		this.#child = spawn(launch.command, launch.args, { cwd: launch.cwd, env: launch.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
		const child = this.#child;
		let started = false;
		let settle: { resolve(value: EngineReady): void; reject(error: Error): void };
		this.ready = new Promise((resolve, reject) => { settle = { resolve, reject }; });
		this.ready.catch(() => {}); // whoever needs it awaits it; nobody has to
		const timer = setTimeout(() => this.#end("start", `The engine did not start within ${Math.round(startMs / 1000)} s`), startMs);
		this.exited = new Promise((resolve) => {
			child.once("error", (error) => { this.#end("start", error.message); resolve(); });
			// Gone before it was ready is a start that failed, also when Python itself could not say why.
			child.once("close", (code, signal) => { this.#end(started ? "exit" : "start", `The engine stopped (${signal ?? `code ${code}`})${started ? "" : `: ${this.#tail.at(-1) ?? "without a word"}`}`); resolve(); });
		});
		child.stdin.on("error", () => {}); // a broken pipe arrives as "close" too
		createInterface({ input: child.stderr }).on("line", (line) => { this.#tail.push(line.slice(0, 400)); if (this.#tail.length > 30) this.#tail.shift(); });
		createInterface({ input: child.stdout }).on("line", (line) => {
			let message: Record<string, unknown>;
			try { message = JSON.parse(line); } catch { return; }
			if (!message || typeof message !== "object") return;
			if ("ready" in message) {
				if (started) return;
				if (message.ready !== true) return this.#end("start", String(message.error ?? "unknown reason"));
				started = true;
				clearTimeout(timer);
				settle.resolve(message as unknown as EngineReady);
				return;
			}
			const waiting = this.#waiting.get(message.id as number);
			if (!waiting) return;
			this.#waiting.delete(message.id as number);
			clearTimeout(waiting.timer);
			if (message.ok === true) waiting.resolve(message);
			else if (message.cancelled === true) waiting.reject(new EngineCancelled());
			else waiting.reject(new EngineRefusal(String(message.error ?? "unknown error"), message.stage as CheckStage | undefined));
			// "fatal" announces that the worker is about to end itself: nothing may be sent to it any more.
			if (message.fatal) this.#end("exit", String(message.error ?? "The engine stopped"));
		});
		this.#onGone = (error) => { clearTimeout(timer); settle.reject(error); };
	}
	#onGone: (error: EngineGone) => void;

	get gone(): EngineGone | undefined { return this.#gone; }
	get pid(): number | undefined { return this.#child.pid; }
	/** The last lines Python wrote to stderr. */
	get tail(): string[] { return [...this.#tail]; }

	/** Settles when the worker is free again: after an abort that is its "cancelled", soon, or its end. */
	send<K extends EngineOp>(call: EngineCall & { op: K }, timeoutMs: number, signal?: AbortSignal): Promise<EngineResults[K]> {
		if (this.#gone) return Promise.reject(this.#gone);
		if (signal?.aborted) return Promise.reject(new EngineCancelled());
		const id = this.#next++;
		let cancel!: () => void;
		return new Promise<EngineResults[K]>((resolve, reject) => {
			const timer = setTimeout(() => this.#end("timeout", `The engine did not answer "${call.op}" within ${Math.round(timeoutMs / 1000)} s and was restarted`), timeoutMs);
			const waiting: Waiting = { resolve: resolve as (value: unknown) => void, reject, timer };
			this.#waiting.set(id, waiting);
			this.#child.stdin.write(`${JSON.stringify({ ...call, id })}\n`);
			cancel = () => {
				if (this.#waiting.get(id) !== waiting) return;
				this.#child.stdin.write(`${JSON.stringify({ op: "cancel", target: id } satisfies EngineCancel)}\n`);
				clearTimeout(waiting.timer);
				waiting.timer = setTimeout(() => this.#end("timeout", `The engine did not stop "${call.op}" and was restarted`), CANCEL_MS);
			};
			signal?.addEventListener("abort", cancel, { once: true });
		}).finally(() => signal?.removeEventListener("abort", cancel)); // the signal may live as long as the plugin
	}
	/** Asks it to leave by closing its input, then makes sure. */
	async stop(graceMs = 300): Promise<void> {
		this.#gone ??= new EngineGone("stopped", "The engine was stopped");
		this.#rejectAll(this.#gone);
		this.#onGone(this.#gone);
		try { this.#child.stdin.end(); } catch { /* gone */ }
		const late = setTimeout(() => killTree(this.#child), graceMs);
		// Python may ignore a kill only while the system holds it; do not hold up a disable for that.
		await Promise.race([this.exited, new Promise((resolve) => setTimeout(resolve, graceMs + 3000).unref())]);
		clearTimeout(late);
	}
	#end(why: EngineGone["why"], message: string) {
		if (this.#gone) return;
		this.#gone = new EngineGone(why, message);
		killTree(this.#child);
		this.#rejectAll(this.#gone);
		this.#onGone(this.#gone);
	}
	#rejectAll(error: Error) {
		for (const waiting of this.#waiting.values()) { clearTimeout(waiting.timer); waiting.reject(error); }
		this.#waiting.clear();
	}
}
