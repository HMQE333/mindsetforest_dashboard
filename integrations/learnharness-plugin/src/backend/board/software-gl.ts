import fs from "node:fs";
import path from "node:path";
import type { SetupStatus } from "../../shared/types.ts";

/** Drawing without a graphics driver, on Windows: Mesa's software OpenGL, fetched only after the learner's
 * click. Neither file is in our ZIP; both come from their makers and must match these checksums. */

export const FILES = {
	/** Mesa 26.3.3 for Windows (MIT; the LLVM in it: Apache-2.0 with exception). */
	mesa: { url: "https://github.com/pal1000/mesa-dist-win/releases/download/26.3.3/mesa3d-26.3.3-release-msvc.7z", sha256: "13e1eac06eae95235d9fc539479e76249aae620073db2a9f3724c25a4d92f48c", bytes: 66_311_245 },
	/** 7-Zip's small unpacker 26.02 (LGPL). The archive uses BCJ2, which nothing on a plain Windows can read for certain. */
	unpacker: { url: "https://github.com/ip7z/7zip/releases/download/26.02/7zr.exe", sha256: "56b8cc9f4971cef253644fafe54063ed7fdca551d4dee0f8c6baa81b855acd72", bytes: 602_112 },
} as const;
const WANTED = ["opengl32.dll", "libgallium_wgl.dll"];
export const about = (state: "offered" | "on"): NonNullable<SetupStatus["softwareGl"]> => ({ state, megabytes: 67, from: ["github.com/pal1000/mesa-dist-win", "github.com/ip7z/7zip"] });

const folder = (home: string) => path.join(home, "gl");
/** The files are there, so they are used: nothing else has to be remembered. */
export const present = (home: string) => WANTED.every((name) => fs.existsSync(path.join(folder(home), name)));
/** What the worker needs to know; engine/headless.py loads the DLL from there by its full path. */
export const glEnv = (home: string): NodeJS.ProcessEnv => (present(home) ? { LH_SOFTWARE_GL: folder(home), GALLIUM_DRIVER: "llvmpipe" } : {});

export async function fetchSoftwareGl(home: string, tools: {
	/** Downloads and checks the checksum. */
	download(url: string, sha256: string): Promise<Buffer>;
	run(command: string, args: string[]): Promise<unknown>;
}): Promise<void> {
	const work = path.join(home, "gl.new"), archive = path.join(work, "mesa.7z"), unpacker = path.join(work, "7zr.exe");
	const clear = () => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
	clear();
	fs.mkdirSync(work, { recursive: true });
	try {
		fs.writeFileSync(unpacker, await tools.download(FILES.unpacker.url, FILES.unpacker.sha256), { mode: 0o755 });
		fs.writeFileSync(archive, await tools.download(FILES.mesa.url, FILES.mesa.sha256));
		await tools.run(unpacker, ["e", "-y", `-o${work}`, archive, ...WANTED.map((name) => `x64/${name}`)]);
		for (const name of WANTED) if (!fs.existsSync(path.join(work, name))) throw new Error(`${name} is missing in the archive`);
		fs.rmSync(archive);
		fs.rmSync(unpacker);
		fs.rmSync(folder(home), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
		fs.renameSync(work, folder(home));
	} finally { clear(); }
}
