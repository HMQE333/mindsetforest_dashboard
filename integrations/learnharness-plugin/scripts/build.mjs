/** Build dist/: manifest, browser bundle, Node bundle, styles and the Python engine.
 * Only dist/ is ever removed. A linked dist/ or a misplaced dist/data is refused, and the
 * sibling data/ folder (the learner's records when built in place) is never touched. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { packageProblems } from "./package-rules.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
// Another dist/ can be named, for example the one of a test profile: node scripts/build.mjs <folder>/dist
const dist = path.resolve(process.argv[2] ?? path.join(root, "dist"));
if (path.basename(dist) !== "dist") throw new Error("The output folder must be called dist.");
const kind = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

if (kind(dist)?.isSymbolicLink()) throw new Error("Refusing to build into a linked dist/.");
if (kind(path.join(dist, "data"))) throw new Error("Refusing to build over dist/data: move that folder out first.");

// Build next to the target and swap at the end, so a failed build keeps the last good one.
fs.mkdirSync(path.dirname(dist), { recursive: true });
const stage = fs.mkdtempSync(path.join(path.dirname(dist), ".build-"));
fs.chmodSync(stage, 0o755);
try {
	const common = { absWorkingDir: root, bundle: true, target: "es2022", legalComments: "eof", logLevel: "warning", metafile: true };
	const bundles = [
		await build({ ...common, entryPoints: ["src/frontend/main.ts"], outfile: path.join(stage, "main.js"), format: "esm", platform: "browser" }),
		await build({ ...common, entryPoints: ["src/backend/main.ts"], outfile: path.join(stage, "backend.cjs"), format: "cjs", platform: "node", target: "node22" }),
	];
	const bundled = new Set(bundles.flatMap((b) => Object.keys(b.metafile.inputs)).filter((f) => f.includes("node_modules/")));
	if (bundled.size) console.warn(`[build] bundled third-party files; ship their licences: ${[...bundled].join(", ")}`);
	for (const file of ["manifest.json", "LICENSE"]) fs.copyFileSync(path.join(root, file), path.join(stage, file));
	if (kind(path.join(root, "README.md"))) fs.copyFileSync(path.join(root, "README.md"), path.join(stage, "README.md"));
	fs.copyFileSync(path.join(root, "src/frontend/styles.css"), path.join(stage, "styles.css"));

	const engine = path.join(root, "engine");
	if (kind(engine)) copyEngine(engine, path.join(stage, "assets", "engine"));
	else console.warn("[build] engine/ does not exist yet: the board will have no Python worker.");

	const files = readTree(stage);
	const problems = packageProblems(files);
	if (problems.length) throw new Error(`The build breaks the package rules:\n  ${problems.join("\n  ")}`);
	fs.rmSync(dist, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
	fs.renameSync(stage, dist);
	for (const name of ["main.js", "backend.cjs", "styles.css"]) console.log(`[build] ${name}: ${files.get(name).length} bytes`);
	console.log(`[build] assets/engine: ${[...files.keys()].filter((f) => f.startsWith("assets/engine/")).length} files`);
} finally { fs.rmSync(stage, { recursive: true, force: true }); }

/** Tests, caches, virtual environments and rendered media stay out of the package, and so do extra packs of
 * boxes: they have licences of their own. `npm run pack -- --personal` puts them into a second ZIP. */
function copyEngine(from, to) {
	const skip = /^(?:\..*|tests?|__pycache__|venv|media|videos|images|texts|.*\.(?:pyc|pyo|mp4|log|egg-info))$/i;
	for (const name of fs.readdirSync(from).sort()) {
		if (skip.test(name) || (from === path.join(root, "engine") && name === "packs")) continue;
		const source = path.join(from, name), stat = fs.lstatSync(source);
		if (stat.isSymbolicLink()) throw new Error(`Refusing a link in engine/: ${source}`);
		if (stat.isDirectory()) { copyEngine(source, path.join(to, name)); continue; }
		if (name === "__init__.py") {
			// Package names may not start with "_". Python finds the folder without this file
			// (namespace packages), so an empty one is dropped; one with code would be lost.
			if (fs.readFileSync(source, "utf8").replace(/^\s*(?:#.*)?$/gm, "").trim()) throw new Error(`${source} holds code, but the app cannot install files starting with "_". Move the code to another module.`);
			continue;
		}
		fs.mkdirSync(to, { recursive: true });
		fs.copyFileSync(source, path.join(to, name));
	}
}
function readTree(directory, prefix = "", files = new Map()) {
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const name = prefix + entry.name, file = path.join(directory, entry.name);
		if (entry.isDirectory()) readTree(file, `${name}/`, files);
		else files.set(name, fs.readFileSync(file));
	}
	return files;
}
