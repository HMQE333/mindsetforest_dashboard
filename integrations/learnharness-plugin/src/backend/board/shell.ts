import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { killTree } from "./worker-process.ts";

export class CommandFailed extends Error {
	readonly lines: string[];
	constructor(message: string, lines: string[]) { super(message); this.name = "CommandFailed"; this.lines = lines; }
}
export interface RunOptions { cwd?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal; timeoutMs?: number; onLine?: (line: string) => void }

/** Runs a program without a shell and without a window; resolves with its stdout. */
export function run(command: string, args: string[], options: RunOptions = {}): Promise<string> {
	return new Promise((resolve, reject) => {
		if (options.signal?.aborted) return reject(options.signal.reason);
		const child = spawn(command, args, { cwd: options.cwd, env: options.env ?? process.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
		const out: string[] = [], tail: string[] = [];
		let failure: unknown;
		const stop = (why: unknown) => { failure ??= why; killTree(child); };
		const onAbort = () => stop(options.signal!.reason);
		options.signal?.addEventListener("abort", onAbort, { once: true });
		const timer = options.timeoutMs ? setTimeout(() => stop(new CommandFailed(`${command} took too long`, tail)), options.timeoutMs) : undefined;
		const line = (text: string) => { tail.push(text); if (tail.length > 40) tail.shift(); options.onLine?.(text); };
		createInterface({ input: child.stdout }).on("line", (text) => { out.push(text); line(text); });
		createInterface({ input: child.stderr }).on("line", line);
		const finish = () => { clearTimeout(timer); options.signal?.removeEventListener("abort", onAbort); };
		child.once("error", (error) => { finish(); reject(failure ?? new CommandFailed(error.message, tail)); });
		child.once("close", (code, signal) => {
			finish();
			if (failure) reject(failure);
			else if (code === 0) resolve(out.join("\n"));
			else reject(new CommandFailed(tail.findLast((text) => /error|failed|cause|cannot|denied|No space/i.test(text)) ?? `${command} ended with ${signal ?? `code ${code}`}`, tail));
		});
	});
}
