/** Generate the type-only LearnHarness SDK into .sdk/ from a checkout of the app.
 * Usage: LEARNHARNESS_DIR=/path/to/learnharness npm run sdk   (or pass the path as an argument)
 * The checkout needs its npm dependencies installed. Nothing from it is used at runtime. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const app = process.argv[2] ?? process.env.LEARNHARNESS_DIR;
const generator = app && path.join(path.resolve(app), "scripts", "build-plugin-types.mjs");
if (!generator || !fs.existsSync(generator)) {
	console.error("[sdk] Point LEARNHARNESS_DIR (or the first argument) at a LearnHarness checkout with npm dependencies installed.");
	process.exit(1);
}
const output = path.join(root, ".sdk");
fs.rmSync(output, { recursive: true, force: true });
const run = spawnSync(process.execPath, [generator, output], { stdio: "inherit", cwd: path.resolve(app) });
process.exit(run.status ?? 1);
