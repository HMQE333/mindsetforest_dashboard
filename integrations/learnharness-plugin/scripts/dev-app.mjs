/** Run the plugin in the real LearnHarness with a throw-away profile and a fake model.
 *
 *   LEARNHARNESS_DIR=<checkout> node scripts/dev-app.mjs start --profile <folder> [--port 3111]
 *        [--rules tests/fixtures/rules.json] [--no-provider] [--no-enable] [--keep]
 *        [--no-sizes]                                    models without a context size, as from Ollama
 *        [--zip release/<id>-<version>.zip]              install this release instead of building
 *   node scripts/dev-app.mjs reload --profile <folder>     rebuild the plugin, restart the app
 *   node scripts/dev-app.mjs stop   --profile <folder>
 *
 * `start` builds straight into the profile (never the shared dist/), starts the fake model and the
 * app's production server, connects them and switches the plugin on. It stays in the foreground;
 * Ctrl+C or `stop` ends everything it started. The checkout needs one `npm run plugins:setup &&
 * npm run build` beforehand; after that any number of profiles can run side by side on other ports.
 * The profile holds data/, auth.json, app.log, provider.log and run.json (url, pids, provider). */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readRules, startFakeProvider } from "../tests/fake-provider.mjs";
import { readZip } from "./pack.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { id } = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const command = process.argv[2];
const flag = (name) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? undefined : process.argv[at + 1]; };
const has = (name) => process.argv.includes(`--${name}`);
const die = (message) => { console.error(`[dev-app] ${message}`); process.exit(1); };
if (!flag("profile")) die("--profile <folder> is required");
const profile = path.resolve(flag("profile")), runFile = path.join(profile, "run.json");
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

if (command === "start") await start();
else if (command === "stop" || command === "reload") {
	if (!fs.existsSync(runFile)) die("nothing is running for this profile");
	const { pid, reloads } = JSON.parse(fs.readFileSync(runFile, "utf8"));
	if (!alive(pid)) { fs.rmSync(runFile); die("it had already ended"); }
	// Windows has no signals: there the running half looks for a file.
	if (process.platform === "win32") { fs.writeFileSync(path.join(profile, "do.new"), command); fs.renameSync(path.join(profile, "do.new"), path.join(profile, "do")); }
	else process.kill(pid, command === "stop" ? "SIGTERM" : "SIGUSR2");
	for (let i = 0; i < 600; i++) {
		await new Promise((r) => setTimeout(r, 100));
		if (command === "stop" ? !alive(pid) : JSON.parse(fs.readFileSync(runFile, "utf8")).reloads > reloads) { console.log(`[dev-app] ${command} done`); process.exit(0); }
	}
	die(`${command} did not finish in 60 s; see ${path.join(profile, "app.log")}`);
} else die("use start, reload or stop");

async function start() {
	const app = path.resolve(process.env.LEARNHARNESS_DIR ?? die("set LEARNHARNESS_DIR to a LearnHarness checkout"));
	if (!fs.existsSync(path.join(app, ".next", "BUILD_ID"))) die("the checkout is not built: run npm run plugins:setup && npm run build there once");
	const port = Number(flag("port") ?? 3111), url = `http://localhost:${port}`, data = path.join(profile, "data");
	if (fs.existsSync(runFile) && alive(JSON.parse(fs.readFileSync(runFile, "utf8")).pid)) die("this profile is already running");
	if (await fetch(url).then(() => true, () => false)) die(`port ${port} is taken`);
	if (!has("keep")) fs.rmSync(data, { recursive: true, force: true });
	fs.mkdirSync(path.join(data, "plugins"), { recursive: true });
	if (!fs.existsSync(path.join(profile, "auth.json")) || !has("keep")) fs.writeFileSync(path.join(profile, "auth.json"), "{}", { mode: 0o600 });

	/** What a learner does by hand: the ZIP's contents become <plugins>/<id>/dist. */
	function unpack(zip) {
		const dist = path.join(data, "plugins", id, "dist");
		fs.rmSync(dist, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
		for (const [name, bytes] of readZip(fs.readFileSync(zip))) { const file = path.join(dist, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); }
		return true;
	}
	const buildPlugin = () => flag("zip") ? unpack(path.resolve(flag("zip"))) : spawnSync(process.execPath, [path.join(root, "scripts/build.mjs"), path.join(data, "plugins", id, "dist")], { stdio: "inherit" }).status === 0;
	if (!buildPlugin()) die("the plugin did not build");
	const providerLog = fs.createWriteStream(path.join(profile, "provider.log"), { flags: "a" });
	const provider = has("no-provider") ? undefined : await startFakeProvider({
		port: Number(flag("provider-port") ?? 0), sizes: !has("no-sizes"), rules: readRules(flag("rules") ?? path.join(root, "tests/fixtures/rules.json")), log: (line) => providerLog.write(`${line}\n`),
	});

	// Keep real keys of this shell away from the test app.
	const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/(?:_API_KEY|_TOKEN|_SECRET)$/.test(key)));
	Object.assign(env, { LH_DATA_DIR: data, LH_AUTH_FILE: path.join(profile, "auth.json"), LH_IGNORE_ENV_KEYS: "1", NEXT_TELEMETRY_DISABLED: "1" });
	let server, reloads = 0, stopping = false;
	const save = () => fs.writeFileSync(runFile, JSON.stringify({ pid: process.pid, serverPid: server?.pid, url, provider: provider?.origin, data, reloads }, null, 2));
	async function boot() {
		const log = fs.openSync(path.join(profile, "app.log"), "a");
		const mine = server = spawn(process.execPath, [path.join(app, "node_modules/next/dist/bin/next"), "start", "-H", "localhost", "-p", String(port)], { cwd: app, env, stdio: ["ignore", log, log] });
		fs.closeSync(log);
		mine.once("exit", (code) => { if (server === mine && !stopping) { console.error(`[dev-app] the app ended (${code}); see app.log`); void stop(1); } });
		for (let i = 0; ; i++) {
			if (await fetch(`${url}/api/plugins`).then((r) => r.ok, () => false)) return;
			if (i > 300 || mine.exitCode !== null) { await stop(1); }
			await new Promise((r) => setTimeout(r, 200));
		}
	}
	async function halt() {
		const mine = server; server = undefined;
		if (!mine || mine.exitCode !== null || mine.signalCode !== null) return;
		const gone = new Promise((r) => mine.once("exit", r));
		mine.kill("SIGTERM");
		const hard = setTimeout(() => mine.kill("SIGKILL"), 10_000);
		await gone; clearTimeout(hard);
	}
	async function stop(code = 0) {
		if (stopping) return; stopping = true;
		await halt(); await provider?.close(); fs.rmSync(runFile, { force: true });
		process.exit(code);
	}
	process.on("SIGINT", () => void stop()); process.on("SIGTERM", () => void stop());
	const again = async () => { // Loaded backend code stays cached, so new code needs a new process.
		if (process.platform === "win32") await halt(); // Windows does not replace a folder in use.
		const built = buildPlugin();
		if (built || !server) { await halt(); await boot(); }
		if (built) console.log("[dev-app] reloaded"); else console.error("[dev-app] build failed; the old version keeps running");
		reloads++; save();
	};
	if (process.platform !== "win32") process.on("SIGUSR2", () => void again());
	else setInterval(() => {
		const file = path.join(profile, "do");
		if (!fs.existsSync(file)) return;
		const what = fs.readFileSync(file, "utf8"); fs.rmSync(file);
		void (what === "stop" ? stop() : what === "reload" ? again() : undefined);
	}, 200);

	await boot(); save();
	const api = async (method, where, body, headers = {}) => {
		const res = await fetch(url + where, { method, headers: { origin: url, ...(body ? { "content-type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
		const value = await res.json();
		if (!res.ok) throw new Error(`${method} ${where}: ${res.status} ${JSON.stringify(value)}`);
		return { value, etag: res.headers.get("etag") };
	};
	try {
		if (provider) {
			const { etag } = await api("GET", "/api/custom-provider");
			await api("POST", "/api/custom-provider", { baseUrl: provider.url, authMode: "keyless" }, { "if-match": etag });
			const slot = (model) => ({ model: { provider: "custom", id: model } });
			await api("PUT", "/api/settings/models", { strong: slot("fake-strong"), cheap: slot("fake-cheap"), vision: slot("fake-cheap") });
		}
		await api("PUT", "/api/plugins", { enabled: true });
		const found = (await api("POST", "/api/plugins", { action: "refresh" })).value.plugins.find((p) => p.id === id);
		if (!found) throw new Error("the app does not list the plugin");
		if (!has("no-enable")) await api("PUT", `/api/plugins/${id}`, { enabled: true });
		const now = (await api("GET", "/api/plugins")).value.plugins.find((p) => p.id === id);
		console.log(`[dev-app] ${url}  plugin: ${now.status}${now.error ? ` (${now.error})` : ""}  fake model: ${provider?.url ?? "off"}\n[dev-app] profile: ${profile}  stop: node scripts/dev-app.mjs stop --profile ${profile}`);
	} catch (error) { console.error(`[dev-app] ${error.message}`); await stop(1); }
}
