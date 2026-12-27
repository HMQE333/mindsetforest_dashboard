import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readRun } from "../scripts/run-file.mjs";

test("a run.json that is being written is read again; a broken one is still an error", async () => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-run-")), file = path.join(folder, "run.json");
	const whole = JSON.stringify({ pid: 7, reloads: 2 });
	for (const half of ["", whole.slice(0, 9)]) {
		fs.writeFileSync(file, half);
		setTimeout(() => fs.writeFileSync(file, whole), 60);
		assert.deepEqual(await readRun(file), { pid: 7, reloads: 2 });
	}
	fs.writeFileSync(file, "{");
	await assert.rejects(readRun(file, 2), SyntaxError);
	fs.rmSync(folder, { recursive: true });
	await assert.rejects(readRun(file), { code: "ENOENT" });
});
