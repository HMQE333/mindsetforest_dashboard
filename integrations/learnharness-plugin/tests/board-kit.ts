import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Board, OpName } from "../src/shared/types.ts";
import { workerEnv } from "../src/backend/board/worker-process.ts";
import { createHost, type HostOptions } from "./fake-host.ts";

/** The whole backend with the fake engine, or with a real Python when `python` is given. */
export async function boardHost(options: HostOptions & { python?: string; ready?: boolean } = {}) {
	const work = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-board-"));
	const root = path.join(import.meta.dirname, "..");
	const assets = path.join(work, "dist", "assets"), engineFolder = path.join(assets, "engine"), log = path.join(work, "engine.log"), shim = process.execPath;
	fs.mkdirSync(assets, { recursive: true });
	if (options.python) fs.symlinkSync(path.join(root, "engine"), engineFolder, "junction");
	else {
		// Node runs a file of any name as JavaScript, so node itself can be the "Python", on Windows too.
		fs.mkdirSync(engineFolder);
		for (const name of ["AUTHORING.md", "requirements.txt"]) fs.copyFileSync(path.join(root, "engine", name), path.join(engineFolder, name));
		fs.writeFileSync(path.join(engineFolder, "worker.py"), `globalThis.FAKE_ENGINE_LOG = ${JSON.stringify(log)};\nimport(${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "fake-engine.mjs")).href)});\n`);
	}
	const dataDirectory = options.dataDirectory ?? path.join(work, "data");
	fs.mkdirSync(dataDirectory, { recursive: true });
	const host = await createHost({ ...options, dataDirectory });
	(host.ctx as { directory: string }).directory = path.join(work, "dist");
	await host.activate();
	const until = async <T>(what: () => T | undefined | false | Promise<T | undefined | false>, ms = 10_000): Promise<T> => {
		for (const end = Date.now() + ms; ;) {
			const value = await what();
			if (value) return value;
			if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`);
			await new Promise((ok) => setTimeout(ok, 5));
		}
	};
	if (options.ready !== false) {
		await host.call("settings.save", { patch: { python: options.python ?? shim } });
		await until(async () => { const { state, problem } = await host.call("setup.status"); if (state === "failed") throw new Error(problem?.message); return state === "ready"; }, 60_000);
	}
	return {
		...host, work, shim, log, until,
		/** How to start one fake worker without the board. */
		launch: () => ({ command: shim, args: [path.join(engineFolder, "worker.py"), "--user-boxes", work], cwd: work, env: workerEnv() }),
		sent: (op?: string): any[] => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((r) => !op || r.op === op) : []),
		board: (scope: string) => host.call("board.get", { scope }) as Promise<Board>,
		settled: (scope: string, ms = 10_000) => until(async () => { const b = await host.call("board.get", { scope }); return b && (b.phase === "failed" || (b.phase === "ready" && b.steps.every((step) => !["queued", "rendering"].includes(step.films.wide.state)))) && b; }, ms) as Promise<Board>,
		async close() { await host.close(); fs.rmSync(work, { recursive: true, force: true }); },
	};
}
export type BoardHost = Awaited<ReturnType<typeof boardHost>>;
export type { OpName };
/** A planner answer for the fake shelf. */
export const plan = (change: Record<string, unknown> = {}) => JSON.stringify({
	see: "the result weakens its cause", mode: "new", fit: "exact", missing: "", steps: [{ box: "feedback_loop", params: { parts: ["sugar", "pancreas", "insulin"], gain: 2 }, caption: "Watch the level return" }],
	concept: "insulin feedback loop", title: "Insulin holds the level", say: "The rise calls its own end.", also: ["jak insulina reguluje cukier", "blood sugar regulation"], ...change,
});
