import fs from "node:fs";
import path from "node:path";

/** Pictures and films of boards, one file each, below <data>/board/media. The names come from ids
 * we made ourselves (letters, digits, "-"), checked again here because paths are built from them. */
export class Media {
	#folder: string;
	constructor(dataDirectory: string) {
		this.#folder = path.join(dataDirectory, "board", "media");
		fs.mkdirSync(this.#folder, { recursive: true });
	}
	#file(board: string, step: string, end: string) {
		if (!/^[A-Za-z0-9-]+$/.test(board) || !/^[A-Za-z0-9-]+$/.test(step)) throw new Error("bad media id");
		return path.join(this.#folder, `${board}.${step}.${end}`);
	}
	stillFile = (board: string, step: string) => this.#file(board, step, "jpg");
	filmFile = (board: string, step: string) => this.#file(board, step, "mp4");
	thumbFile = (box: string, version: string) => this.#file("thumb", `${box.replaceAll("_", "-")}-${version}`, "jpg");
	/** Through a second name, so that a reader never sees half a file. */
	async write(file: string, bytes: Buffer) {
		await fs.promises.writeFile(`${file}.tmp`, bytes);
		await fs.promises.rename(`${file}.tmp`, file);
	}
	read = (file: string) => fs.promises.readFile(file).catch(() => undefined);
	has = (file: string) => fs.existsSync(file);
	async copy(from: string, to: string) { await fs.promises.copyFile(from, to).catch(() => {}); }
	/** Removes everything of boards that no longer exist, and what a stopped render left behind. */
	async sweep(boards: ReadonlySet<string>) {
		for (const name of await fs.promises.readdir(this.#folder).catch(() => [])) {
			const board = name.split(".")[0]!;
			if (board !== "thumb" ? !boards.has(board) || /\.(?:tmp|new\.mp4)$/.test(name) : name.endsWith(".tmp")) await fs.promises.rm(path.join(this.#folder, name), { force: true }).catch(() => {});
		}
	}
	async drop(board: string) {
		for (const name of await fs.promises.readdir(this.#folder).catch(() => [])) if (name.startsWith(`${board}.`)) await fs.promises.rm(path.join(this.#folder, name), { force: true }).catch(() => {});
	}
}
