/** The app writes one file per worker task into data/tasks, never removes any, and reads them all at every
 * start. Ours are of no use once they have ended: what they found is in our own store. So at the start of
 * the plugin the ended ones go. Running tasks and tasks of other workers are not touched. */
import fs from "node:fs/promises";
import path from "node:path";

const ENDED = ["succeeded", "failed", "cancelled", "interrupted"];
export async function pruneTasks(dataDirectory: string, worker: string, signal: AbortSignal): Promise<number> {
	const folder = path.join(dataDirectory, "tasks");
	const stat = await fs.lstat(folder).catch(() => undefined);
	if (!stat?.isDirectory()) return 0; // not there, or a link
	let gone = 0;
	for (const name of await fs.readdir(folder)) {
		if (signal.aborted) break;
		if (!/^[A-Za-z0-9_-]{1,128}\.json$/.test(name)) continue;
		const file = path.join(folder, name);
		try {
			if (!(await fs.lstat(file)).isFile()) continue;
			const task = JSON.parse(await fs.readFile(file, "utf8")) as { definitionId?: unknown; status?: unknown } | null;
			if (task?.definitionId === worker && ENDED.includes(task.status as string)) { await fs.unlink(file); gone++; }
		} catch { /* unreadable, or in use on Windows: the next start tries again */ }
	}
	return gone;
}
