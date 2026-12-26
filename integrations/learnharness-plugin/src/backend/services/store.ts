import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PluginStorage } from "learnharness-plugin-api";
import type { Logger } from "./log.ts";
import type { Speaker } from "./i18n.ts";

export interface JsonStoreOptions<T> {
	/** Relative to the plugin's data folder, for example "board/graph.json". Host-owned and
	 * therefore refused: agents/, tasks/, records/<id>/coverage.jsonl, usage.jsonl, credentials.json. */
	file: string;
	/** Raise it when the shape changes and handle the old number in `migrate`. */
	version: number;
	empty(): T;
	/** Turn older or damaged data into today's shape. Runs on every read, also for the current
	 * version, so it is also the place to drop fields of a wrong type. */
	migrate(data: unknown, from: number): T;
}
export interface JsonStore<T> {
	read(): Promise<T>;
	/** Read, change, write as one step; other writers wait. `change` is synchronous (the host
	 * allows no await inside): do slow work before and re-check inside. Return the new value, or
	 * nothing after changing the draft in place. Not written when nothing changed. */
	update(change: (draft: T) => T | void): Promise<T>;
}

/** One JSON document per file as `{"version": n, "data": ...}`. Up to 16 MiB (a host limit). */
export function openStore<T>(storage: PluginStorage, options: JsonStoreOptions<T>, tools: { log: Logger; speaker: Speaker }): JsonStore<T> {
	const { file, version } = options;
	type Parsed = { data: T; text: string | undefined; broken?: string };
	function parse(text: string | undefined): Parsed {
		if (text === undefined) return { data: options.empty(), text };
		let found: { version?: unknown; data?: unknown } | null = null;
		try { found = JSON.parse(text); } catch { /* handled below */ }
		if (!found || typeof found !== "object" || !Number.isInteger(found.version)) return { data: options.empty(), text, broken: text };
		const from = found.version as number;
		if (from > version) throw tools.speaker.problem("newer-data",
			{ en: "{file} was written by a newer version of this plugin.", pl: "Plik {file} zapisała nowsza wersja tej wtyczki." },
			{ fix: { en: "Update the plugin. Nothing was changed.", pl: "Zaktualizuj wtyczkę. Nic nie zostało zmienione." }, values: { file } });
		return { data: options.migrate(found.data, from), text };
	}
	return {
		async read() {
			const text = await storage.withWriteScope((scope) => scope.readText(file));
			return parse(text).data;
		},
		async update(change) {
			let kept: string | undefined;
			const value = await storage.withWriteScope((scope) => {
				const current = parse(scope.readText(file));
				const next = change(current.data) ?? current.data;
				const text = JSON.stringify({ version, data: next });
				if (text === current.text) return next;
				if (current.broken !== undefined) {
					// Never throw away something we could not read: keep a copy beside the new file.
					kept = `${file.replace(/\.json$/, "")}.unreadable-${Date.now()}.json`;
					scope.replaceText(kept, current.broken);
				}
				scope.replaceText(file, text);
				return next;
			});
			if (kept) tools.log.warn(`${file} was not readable and was started again; the old file is ${kept}`);
			return value;
		},
	};
}

/** API keys. `credentials.json` directly in the data folder is the one file name that the app's
 * agents refuse to read (docs/plugin-authoring.md, "Backend and data"), and the scoped storage
 * refuses it for the same reason, so it is written here with plain file calls. */
export interface Secrets {
	get(name: string): string | undefined;
	set(name: string, value: string | undefined): void;
}
export function openSecrets(dataDirectory: string): Secrets {
	const file = path.join(dataDirectory, "credentials.json");
	const load = (): Record<string, unknown> => {
		let text: string;
		try { text = fs.readFileSync(file, "utf8"); }
		catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return {}; throw error; }
		const value: unknown = JSON.parse(text);
		if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("credentials.json is not an object");
		return value as Record<string, unknown>;
	};
	return {
		get(name) {
			let value: unknown;
			// Not readable = no key saved. `set` below refuses to overwrite such a file.
			try { value = load()[name]; } catch { return undefined; }
			return typeof value === "string" && value ? value : undefined;
		},
		set(name, value) {
			const all = load();
			if (value === undefined) delete all[name]; else all[name] = value;
			fs.mkdirSync(dataDirectory, { recursive: true });
			const temporary = path.join(dataDirectory, `.credentials.json-${randomUUID()}.tmp`);
			try {
				fs.writeFileSync(temporary, JSON.stringify(all), { mode: 0o600, flag: "wx" });
				fs.renameSync(temporary, file);
			} finally { fs.rmSync(temporary, { force: true }); }
		},
	};
}
