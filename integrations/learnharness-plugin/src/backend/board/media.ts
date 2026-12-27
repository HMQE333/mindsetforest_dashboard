import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { shortNow } from "../../shared/picture.ts";
import type { Compare, Params, Quality, ShortWords, Theme, View } from "../../shared/types.ts";

/** What a picture shows, as a name: the same box with the same numbers is the same file, so going back to
 * an earlier version finds its picture and film at once. */
export const contentKey = (step: { box: string; params: Params; compare?: Compare | undefined; short?: ShortWords | undefined }): string => {
	const short = Object.entries(shortNow(step)).sort(([a], [b]) => (a < b ? -1 : 1));
	return createHash("sha256").update(JSON.stringify([step.box, Object.entries(step.params).sort(([a], [b]) => (a < b ? -1 : 1)), step.compare ?? null, ...(short.length ? [short] : [])])).digest("hex").slice(0, 20);
};

const on = (theme: Theme) => (theme === "light" ? ".light" : "");

/** Pictures and films, one file each, below <data>/board/media: <board>.<content>.<view>.jpg and
 * <board>.<content>.<view>.<quality>.mp4, with ".light" after the view when they are for a light page. The names come from ids we made ourselves (letters, digits,
 * "-"), checked again here because paths are built from them. */
export class Media {
	#folder: string;
	constructor(dataDirectory: string) {
		this.#folder = path.join(dataDirectory, "board", "media");
		fs.mkdirSync(this.#folder, { recursive: true });
	}
	#file(board: string, content: string, end: string) {
		if (!/^[A-Za-z0-9-]+$/.test(board) || !/^[A-Za-z0-9-]+$/.test(content)) throw new Error("bad media id");
		return path.join(this.#folder, `${board}.${content}.${end}`);
	}
	still = (board: string, content: string, view: View, theme: Theme) => this.#file(board, content, `${view}${on(theme)}.jpg`);
	film = (board: string, content: string, view: View, theme: Theme, quality: Quality) => this.#file(board, content, `${view}${on(theme)}.${quality}.mp4`);
	/** The best film there is, "good" before "draft". */
	bestFilm = (board: string, content: string, view: View, theme: Theme) => (["good", "draft"] as const).map((quality) => this.film(board, content, view, theme, quality)).find(this.has);
	thumb = (box: string, version: string) => this.#file("thumb", `${box.replaceAll("_", "-")}-${version}`, "jpg");
	/** Through a second name, so that a reader never sees half a file. */
	async write(file: string, bytes: Buffer) {
		await fs.promises.writeFile(`${file}.tmp`, bytes);
		await fs.promises.rename(`${file}.tmp`, file);
	}
	read = (file: string) => fs.promises.readFile(file).catch(() => undefined);
	has = (file: string) => fs.existsSync(file);
	/** Until 0.1.0 files were named after the step and always wide. */
	adopt(board: string, step: string, content: string) {
		for (const [from, to] of [[this.#file(board, step, "jpg"), this.still(board, content, "wide", "dark")], [this.#file(board, step, "mp4"), this.film(board, content, "wide", "dark", "draft")]] as const) {
			try { fs.renameSync(from, to); } catch { /* never made */ }
		}
	}
	async #names() { return fs.promises.readdir(this.#folder).catch((): string[] => []); }
	async #remove(name: string) { await fs.promises.rm(path.join(this.#folder, name), { force: true }).catch(() => {}); }
	/** All pictures of one board for a copy of it. */
	async copy(from: string, to: string) {
		for (const name of await this.#names()) if (name.startsWith(`${from}.`) && !/\.(?:tmp|part\.mp4)$/.test(name)) await fs.promises.copyFile(path.join(this.#folder, name), path.join(this.#folder, to + name.slice(from.length))).catch(() => {});
	}
	/** Removes what no board can show any more, and what a stopped render left behind. */
	async sweep(used: ReadonlyMap<string, ReadonlySet<string>>) {
		for (const name of await this.#names()) {
			const [board, content] = name.split(".") as [string, string];
			if (/\.(?:tmp|part\.mp4)$/.test(name) || (board !== "thumb" && !used.get(board)?.has(content))) await this.#remove(name);
		}
	}
	/** The same for one board, while it is in use. */
	async tidy(board: string, used: ReadonlySet<string>) {
		for (const name of await this.#names()) if (name.startsWith(`${board}.`) && !/\.(?:tmp|part\.mp4)$/.test(name) && !used.has(name.split(".")[1]!)) await this.#remove(name);
	}
	async drop(board: string) { for (const name of await this.#names()) if (name.startsWith(`${board}.`)) await this.#remove(name); }
}
