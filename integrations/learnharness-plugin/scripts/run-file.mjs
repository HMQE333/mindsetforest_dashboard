/** Reading a profile's run.json. The running half writes it again after each reload, so a reader can
 * find it half written: it is read once more, for up to a second. A file that is not there stays an error. */
import fs from "node:fs";

export async function readRun(file, tries = 20) {
	for (let left = tries; ; left--) {
		const text = fs.readFileSync(file, "utf8");
		try { return JSON.parse(text); } catch (error) { if (left <= 1) throw error; }
		await new Promise((r) => setTimeout(r, 50));
	}
}
