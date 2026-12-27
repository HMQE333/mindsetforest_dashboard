import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readPacks, readZip, writeZip, zipProblems } from "../scripts/pack.mjs";
import { pathProblem } from "../scripts/package-rules.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = Buffer.from(JSON.stringify({ apiVersion: 1, id: "a-b", name: "A", version: "1.0.0", minAppVersion: "0.9.3", backend: "backend.cjs" }));

test("names the app refuses are caught", () => {
	for (const bad of ["assets/engine/__init__.py", "assets/.env", "assets/a b.txt", "assets/con.txt", "assets/data/x.json", "src/main.ts", "../x", "assets/x.", "credentials.json", "assets/" + "a".repeat(130)]) assert.ok(pathProblem(bad), bad);
	for (const good of ["manifest.json", "main.js", "assets/engine/worker.py", "assets/engine/wheels/a-1.0-py3-none-any.whl"]) assert.equal(pathProblem(good), undefined, good);
});
test("the ZIP reads back unchanged and its check finds faults", () => {
	const files = new Map([["manifest.json", manifest], ["backend.cjs", Buffer.from("x")], ["assets/engine/worker.py", Buffer.from("print(1)\n".repeat(500))]]);
	const zip = writeZip(files);
	assert.deepEqual([...readZip(zip)].sort(), [...files].sort());
	assert.deepEqual(zipProblems(zip, "a-b-1.0.0.zip"), []);
	assert.ok(zipProblems(zip, "a b.zip").length);
	assert.ok(zipProblems(writeZip(new Map([["manifest.json", manifest]])), "a.zip")[0].includes("backend.cjs"));
	assert.ok(zipProblems(writeZip(new Map([...files, ["assets/Engine/x.py", Buffer.from("x")]])), "a.zip")[0].includes("collides"));
	const broken = Buffer.from(zip); broken[60] ^= 0xff;
	assert.ok(zipProblems(broken, "a.zip").length);
});
test("extra packs go into a personal ZIP with their licence and notice, and never without them", () => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-packs-")), write = (file, text = "x") => { fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true }); fs.writeFileSync(path.join(folder, file), text); };
	try {
		assert.equal(readPacks(folder).problems.length, 1);
		assert.equal(readPacks(path.join(folder, "nowhere")).problems.length, 1);
		for (const file of ["LICENSE", "NOTICE.md", "pack.json", "boxes/one.py", "boxes/__pycache__/one.pyc", "tests/test_one.py", "notes.txt"]) write(`tiny/${file}`);
		const { files, problems } = readPacks(folder);
		assert.deepEqual(problems, []);
		assert.deepEqual([...files.keys()].sort(), ["LICENSE", "NOTICE.md", "boxes/one.py", "pack.json"].map((file) => `assets/engine/packs/tiny/${file}`));
		assert.deepEqual([...files.keys()].map(pathProblem).filter(Boolean), []);
		write("tiny/NOTICE.md", " \n");
		assert.deepEqual(readPacks(folder).problems, ["packs/tiny: NOTICE.md is missing"]);
	} finally { fs.rmSync(folder, { recursive: true, force: true }); }
	assert.match(fs.readFileSync(path.join(root, ".gitignore"), "utf8"), /^engine\/packs\/$/m);
	assert.equal(spawnSync("git", ["ls-files", "engine/packs"], { cwd: root, encoding: "utf8" }).stdout, "");
});
test("build: writes a package, never touches data/, refuses links and dist/data", () => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-build-")), dist = path.join(folder, "dist");
	const build = () => spawnSync(process.execPath, [path.join(root, "scripts/build.mjs"), dist], { encoding: "utf8" });
	try {
		fs.mkdirSync(path.join(folder, "data")); fs.writeFileSync(path.join(folder, "data", "keep.json"), "1");
		let run = build();
		assert.equal(run.status, 0, run.stderr);
		assert.ok(fs.existsSync(path.join(dist, "backend.cjs")));
		assert.ok(fs.existsSync(path.join(dist, "assets/engine/extras.py")) && !fs.existsSync(path.join(dist, "assets/engine/packs")));
		assert.equal(build().status, 0);
		assert.deepEqual(fs.readdirSync(folder).sort(), ["data", "dist"]);
		fs.mkdirSync(path.join(dist, "data"));
		run = build(); assert.notEqual(run.status, 0); assert.match(run.stderr, /dist\/data/);
		fs.rmSync(dist, { recursive: true });
		fs.symlinkSync(path.join(folder, "data"), dist, "junction");
		run = build(); assert.notEqual(run.status, 0); assert.match(run.stderr, /linked/);
		assert.equal(fs.readFileSync(path.join(folder, "data", "keep.json"), "utf8"), "1");
	} finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
