import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SetupStatus } from "../../shared/types.ts";
import { ProblemError } from "../../shared/problem.ts";
import { redact } from "../services/redact.ts";
import { isObject } from "../input.ts";
import type { Services } from "../services/index.ts";
import type { Engine } from "./engine.ts";
import { CommandFailed, run } from "./shell.ts";
import { fileInZip } from "./unzip.ts";
import { workerEnv, type Launch } from "./worker-process.ts";

/** Prepares the private Python: <data>/engine/{uv,python,env,cache}. One button, no terminal.
 *
 * `uv` (Astral's installer) does the work. It is one file, taken from PyPI because the packages
 * come from there anyway, so a network that lets the packages through lets uv through. A finished
 * part is found again on the next try, so an interrupted install goes on where it stopped. */

const UV_VERSION = "0.14.0";
const FILES = "https://files.pythonhosted.org/packages/";
/** Wheels of uv 0.14.0 as listed by https://pypi.org/pypi/uv/0.14.0/json. */
const UV: Record<string, { at: string; sha256: string }> = {
	"win32-x64": { at: "bf/58/06a44d31faa6c149eb8ff52b5f8788a1a7ab49a99600d648c49c96d0f53d/uv-0.14.0-py3-none-win_amd64.whl", sha256: "bf2aa77b0798ddc74520593c4a89f37deca603761eec08a792587a934f42ecb3" },
	"darwin-arm64": { at: "4f/b6/53273f03693939d28b735d44d37dadd578187efefab8f91e1b3fdfb5dbfe/uv-0.14.0-py3-none-macosx_11_0_arm64.whl", sha256: "facb765f1064d5831935155ff350e181a691aeb57671edac3df03e4fc19c43ee" },
	"darwin-x64": { at: "cc/44/25800c67dc2bfc113b878c51d46efb9de2db785315106197530caa393fdf/uv-0.14.0-py3-none-macosx_10_12_x86_64.whl", sha256: "278b26679b8213678e50c675d44fe374086ae4451c10503021fba1745af1317f" },
	"linux-x64": { at: "82/2e/71128f4d8235d7d82560f0c9ab305f26880a2122e4402f464dff7aae14f1/uv-0.14.0-py3-none-manylinux2014_x86_64.manylinux_2_17_x86_64.whl", sha256: "db600d1278ae358b79cad74f956e1e147a9d234303dbf67c2749bb9f0446bb66" },
	"linux-arm64": { at: "c3/9c/539451da25a0501c0512317f41678d73a97601e29693ea0737a4b3967c24/uv-0.14.0-py3-none-manylinux2014_aarch64.manylinux_2_17_aarch64.musllinux_1_1_aarch64.whl", sha256: "8e0f49f43a6b8dffa1101e53543e751f8ef2b89e2554b820dfd556bc4a4ae3c3" },
};
/** The graphics packages have no wheels for Windows on ARM; Windows runs the x64 ones there. */
const PLATFORM = process.platform === "win32" ? "win32-x64" : `${process.platform}-${process.arch}`;
const PYTHON = "3.12";
const MANAGED = PLATFORM === "win32-x64" ? "cpython-3.12-windows-x86_64-none" : PYTHON;
/** What engine/requirements.txt is resolved for. */
const SUITABLE = /^3\.1[0-3]\./;
const NEEDED_BYTES = 1.5e9;
const windows = process.platform === "win32";

interface Marker { python: string; origin: "private" | "chosen"; version: string; manim: string; boxes: number; packages: string }
interface Found { path: string; version: string }

export interface Setup {
	status(): SetupStatus;
	/** How to start a worker now. Throws a Problem that leads to the setup page. */
	launch(): Launch;
	ready(): boolean;
	install(): SetupStatus;
	cancel(): SetupStatus;
	remove(): Promise<SetupStatus>;
	/** Look again: files on disk, and one real start of the engine. */
	recheck(): Promise<SetupStatus>;
	/** A worker did not start although it was thought to be ready. */
	failedToStart(error: unknown): ProblemError;
	dispose(): Promise<void>;
}

export async function createSetup(s: Services, engine: () => Engine, onChange: () => void): Promise<Setup> {
	const home = path.join(s.dataDirectory, "engine");
	const uv = path.join(home, "uv", windows ? "uv.exe" : "uv");
	const envDirectory = path.join(home, "env");
	const envPython = windows ? path.join(envDirectory, "Scripts", "python.exe") : path.join(envDirectory, "bin", "python");
	const requirements = path.join(s.engineDirectory, "requirements.txt");
	const wheels = path.join(s.engineDirectory, "wheels");
	/** By interpreter path, so that going back to the private one needs no new check. */
	const store = s.store<Record<string, Marker>>({
		file: "board/engine.json", version: 1, empty: () => ({}),
		migrate: (data) => Object.fromEntries(Object.entries(isObject(data) ? data : {}).filter(([at, m]) => isObject(m) && m.python === at && typeof m.packages === "string")) as Record<string, Marker>,
	});
	let markers = await store.read();
	let now: SetupStatus = { state: "unknown", log: [] };
	/** True while `prove` runs: the only time a worker may start before the state is "ready". */
	let proving = false;
	let running: { stop: AbortController; done: Promise<void> } | undefined;

	/** What the environment was made from: changes when a plugin update brings other packages. */
	const packages = () => {
		const hash = createHash("sha256");
		try { hash.update(fs.readFileSync(requirements)); } catch { hash.update("none"); }
		try { hash.update(fs.readdirSync(wheels).sort().join("\n")); } catch { /* none */ }
		return hash.digest("hex").slice(0, 16);
	};
	const chosen = () => s.settings.get().python;
	const python = () => chosen() || envPython;
	const say = (change: Partial<SetupStatus>) => {
		const before = now.state;
		now = { ...now, ...change };
		if (now.problem === undefined) delete now.problem;
		if (now.progress === undefined) delete now.progress;
		if (now.step === undefined) delete now.step;
		s.emit("setup.changed", now);
		if (now.state !== before) onChange();
	};
	const tidy = (line: string) => redact(line.replaceAll(os.homedir(), "~")).slice(0, 300);
	let logged = 0;
	const log = (line: string) => {
		now.log = [...now.log, tidy(line)].slice(-40);
		if (Date.now() - logged > 400) { logged = Date.now(); s.emit("setup.changed", now); }
	};

	/** The state as the disk shows it, without starting anything. */
	function look(): Partial<SetupStatus> {
		const clear = { step: undefined, progress: undefined, problem: undefined };
		if (!fs.existsSync(python())) {
			if (!chosen()) return { ...clear, state: "missing" };
			return { ...clear, state: "failed", problem: s.problem("no-python", { en: "There is no Python at {path}.", pl: "Nie ma Pythona pod {path}." }, { values: { path: tidy(chosen()) }, goTo: "setup", fix: { en: "Correct the path in this plugin's settings, or clear it to use the private engine.", pl: "Popraw ścieżkę w ustawieniach wtyczki albo ją wyczyść, żeby użyć prywatnego silnika." } }).problem };
		}
		const marker = markers[python()];
		if (!marker) return { ...clear, state: chosen() ? "unknown" : "missing" };
		if (!chosen() && marker.packages !== packages()) return { ...clear, state: "missing", problem: s.problem("no-manim", { en: "This version of the plugin needs newer drawing packages.", pl: "Ta wersja wtyczki potrzebuje nowszych pakietów do rysowania." }, { goTo: "setup", fix: { en: "Press Prepare. It takes less time than the first time.", pl: "Naciśnij Przygotuj. Potrwa krócej niż za pierwszym razem." } }).problem };
		return { ...clear, state: "ready", python: { path: tidy(marker.python), version: marker.version, origin: marker.origin }, manim: marker.manim, boxes: marker.boxes };
	}

	/** Start the engine once and draw one picture. Writes the marker. */
	async function prove(signal: AbortSignal) {
		await engine().stop();
		proving = true;
		try {
			const started = await engine().probe();
			signal.throwIfAborted();
			const boxes = await engine().catalog();
			signal.throwIfAborted();
			const box = boxes[0];
			if (!box) throw new Error("the engine has no boxes");
			await engine().frame(box.id, box.example, 640, signal);
			const version = (await run(python(), ["-c", "import sys; print(sys.version.split()[0])"], { signal, timeoutMs: 30_000 })).trim();
			const marker: Marker = { python: python(), origin: chosen() ? "chosen" : "private", version, manim: started.manim, boxes: boxes.length, packages: packages() };
			markers = await store.update((all) => ({ ...all, [marker.python]: marker }));
			say(look());
			engine().warm();
		} finally { proving = false; }
	}

	/** Turn whatever went wrong into one sentence and one thing to do. */
	function explain(error: unknown): ProblemError {
		if (error instanceof ProblemError) return error;
		const lines = error instanceof CommandFailed ? error.lines : engine().tail();
		const message = error instanceof Error ? error.message : String(error);
		const all = `${message}\n${lines.join("\n")}`;
		const why = tidy(message);
		if (/ENOSPC|No space left|not enough space|os error 112/i.test(all)) return s.problem("install-failed", { en: "The disk is full.", pl: "Dysk jest pełny." }, { goTo: "setup", fix: { en: "Free about 1.5 GB and press Prepare again.", pl: "Zwolnij około 1,5 GB i naciśnij Przygotuj jeszcze raz." } });
		if (/OpenGL|GL context|libEGL|libGL|cannot create context/i.test(all)) return s.problem("engine-failed", { en: "This computer offers no OpenGL 3.3, which drawing needs.", pl: "Ten komputer nie udostępnia OpenGL 3.3, a bez tego nie da się rysować." }, { goTo: "setup", fix: process.platform === "linux"
			? { en: "Install the current driver of your graphics card. Without one: install libegl1 and libgl1-mesa-dri.", pl: "Zainstaluj aktualny sterownik karty graficznej. Bez karty: zainstaluj libegl1 i libgl1-mesa-dri." }
			: { en: "Install the current driver of your graphics card (NVIDIA, AMD or Intel) from its maker's page, restart the computer and press Try again. Over Remote Desktop or in a virtual machine it may not work at all: use the computer directly.", pl: "Zainstaluj aktualny sterownik karty graficznej (NVIDIA, AMD albo Intel) ze strony producenta, uruchom komputer ponownie i naciśnij Spróbuj ponownie. Przez Pulpit zdalny albo w maszynie wirtualnej może to nie działać: usiądź bezpośrednio przy komputerze." } });
		if (/DLL load failed|vcruntime|msvcp/i.test(all)) return s.problem("engine-failed", { en: "Windows is missing the Visual C++ runtime.", pl: "W Windows brakuje bibliotek Visual C++." }, { goTo: "setup", fix: { en: "Install \"Microsoft Visual C++ Redistributable (x64)\" from microsoft.com and press Prepare again.", pl: "Zainstaluj „Microsoft Visual C++ Redistributable (x64)” z microsoft.com i naciśnij Przygotuj jeszcze raz." } });
		if (/No module named/i.test(all)) return s.problem("no-manim", { en: "This Python has no manimgl: {why}", pl: "Ten Python nie ma manimgl: {why}" }, { values: { why }, goTo: "setup", fix: { en: "Clear the chosen Python in settings and press Prepare.", pl: "Wyczyść wybranego Pythona w ustawieniach i naciśnij Przygotuj." } });
		if (/fetch failed|network|dns|resolve host|connect|timed out|ECONN|ENOTFOUND|certificate|TLS|proxy|403|error sending request/i.test(all)) return s.problem("install-failed", { en: "The download did not work: {why}", pl: "Pobieranie się nie udało: {why}" }, { values: { why }, goTo: "setup", fix: { en: "Check the internet connection (a company proxy or firewall may block pypi.org or github.com) and press Prepare again. It goes on where it stopped.", pl: "Sprawdź połączenie z internetem (firmowe proxy lub zapora może blokować pypi.org albo github.com) i naciśnij Przygotuj jeszcze raz. Praca ruszy od miejsca, w którym stanęła." } });
		return s.problem("install-failed", { en: "Preparing the engine failed: {why}", pl: "Przygotowanie silnika się nie udało: {why}" }, { values: { why }, goTo: "setup", fix: { en: "Press Prepare again. If it fails the same way, the log below says why.", pl: "Naciśnij Przygotuj jeszcze raz. Jeśli znów się nie uda, powód jest w dzienniku poniżej." } });
	}

	async function download(url: string, sha256: string, signal: AbortSignal): Promise<Buffer> {
		let bytes: Buffer | undefined;
		try {
			const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]) });
			if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
			const total = Number(response.headers.get("content-length")) || 0, parts: Uint8Array[] = [];
			let got = 0, shown = 0;
			for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
				parts.push(part);
				got += part.length;
				if (total && got / total - shown > 0.05) { shown = got / total; say({ progress: shown }); }
			}
			bytes = Buffer.concat(parts);
		} catch (error) {
			signal.throwIfAborted();
			// Node ignores the system's proxy settings; curl, which Windows 10, macOS and most Linux have, does not.
			log(`direct download failed (${error instanceof Error ? error.message : error}), trying curl`);
			const file = path.join(home, "download.part");
			await run("curl", ["-fsSL", "--proto", "=https", "--max-time", "600", "-o", file, url], { signal });
			bytes = fs.readFileSync(file);
			fs.rmSync(file, { force: true });
		}
		if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("the downloaded file is not the one this plugin expects (checksum); a proxy may have changed it");
		return bytes;
	}
	async function getUv(signal: AbortSignal) {
		const works = async () => (await run(uv, ["--version"], { signal, timeoutMs: 30_000 }).catch(() => { signal.throwIfAborted(); return ""; })).startsWith(`uv ${UV_VERSION}`);
		if (await works()) return;
		const wheel = UV[PLATFORM];
		if (!wheel) throw new Error(`no installer for ${PLATFORM}`);
		log(`downloading uv ${UV_VERSION}`);
		const bytes = fileInZip(await download(FILES + wheel.at, wheel.sha256, signal), (name) => name.endsWith(windows ? ".data/scripts/uv.exe" : ".data/scripts/uv"));
		if (!bytes) throw new Error("uv is missing in its package");
		fs.mkdirSync(path.dirname(uv), { recursive: true });
		fs.writeFileSync(uv, bytes, { mode: 0o755 });
		if (!(await works())) throw new Error("uv does not run on this computer; an antivirus program may have blocked it");
	}
	/** A Python that is already here and fits. Bare `python3` is not tried on a Mac: without the
	 * developer tools it opens an installer window. */
	async function findPython(signal: AbortSignal): Promise<Found | undefined> {
		const script = "import json,struct,sys,ssl,venv; print(json.dumps([sys.version.split()[0], struct.calcsize('P'), sys.executable, sys.implementation.name]))";
		const versions = ["3.12", "3.13", "3.11", "3.10"];
		const tries: [string, string[]][] = windows
			? [...versions.map((v): [string, string[]] => ["py", [`-${v}`]]), ["python", []], ["python3", []]]
			: [...versions.map((v): [string, string[]] => [`python${v}`, []]), ...(process.platform === "darwin" ? [] : [["python3", []], ["python", []]] as [string, string[]][])];
		for (const [command, args] of tries) {
			signal.throwIfAborted();
			try {
				const [version, bytes, at, kind] = JSON.parse(await run(command, [...args, "-I", "-c", script], { signal, timeoutMs: 20_000 })) as [string, number, string, string];
				if (SUITABLE.test(version) && bytes === 8 && kind === "cpython" && at && !/WindowsApps/i.test(at)) return { path: at, version };
			} catch { signal.throwIfAborted(); }
		}
		return undefined;
	}

	async function install(signal: AbortSignal) {
		fs.mkdirSync(home, { recursive: true });
		try {
			const { bavail, bsize } = fs.statfsSync(home);
			if (bavail * bsize < NEEDED_BYTES && !fs.existsSync(envPython)) throw new Error("ENOSPC");
		} catch (error) { if ((error as Error).message === "ENOSPC") throw error; }
		if (!fs.existsSync(requirements)) throw new Error("requirements.txt is missing in the plugin package");

		say({ step: "find-python" });
		const found = await findPython(signal);
		log(found ? `found Python ${found.version} at ${found.path}` : "no suitable Python here, a private one will be downloaded");

		say({ step: "download-python" });
		const env: NodeJS.ProcessEnv = {
			...process.env, UV_CACHE_DIR: path.join(home, "cache"), UV_PYTHON_INSTALL_DIR: path.join(home, "python"), UV_SYSTEM_CERTS: "1",
			UV_NO_CONFIG: "1", UV_PYTHON_INSTALL_BIN: "0", UV_PYTHON_INSTALL_REGISTRY: "0", NO_COLOR: "1", VIRTUAL_ENV: "", PYTHONUTF8: "1", PIP_DISABLE_PIP_VERSION_CHECK: "1",
		};
		delete env.UV_NATIVE_TLS;
		let plain = false;
		try { await getUv(signal); } catch (error) {
			signal.throwIfAborted();
			if (!found) throw error;
			log(`uv is not available (${(error as Error).message}); going on with Python's own installer`);
			plain = true;
		}
		const watch = progress(log, (share) => say({ progress: share }));
		const tool = (args: string[]) => run(uv, args, { signal, env, cwd: s.engineDirectory, onLine: watch });
		if (!found) await tool(["python", "install", MANAGED]);

		say({ step: "create-env", progress: undefined });
		await engine().stop(); // Windows does not replace files in use
		const good = await run(envPython, ["-c", "import sys; print(sys.version.split()[0])"], { signal, timeoutMs: 30_000 }).then((v) => SUITABLE.test(v), () => false);
		signal.throwIfAborted();
		if (!good) {
			fs.rmSync(envDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
			if (plain) await run(found!.path, ["-m", "venv", envDirectory], { signal, env, onLine: log });
			else await tool(["venv", "--python", found?.path ?? MANAGED, ...(found ? [] : ["--managed-python"]), envDirectory]);
		}

		say({ step: "install-packages" });
		const links = fs.existsSync(wheels) ? ["--find-links", wheels] : [];
		// Wheels only: building from source would need a compiler the learner does not have.
		const what = ["--only-binary", ":all:", ...links, "-r", requirements];
		if (plain) await run(envPython, ["-m", "pip", "install", ...what], { signal, env, cwd: s.engineDirectory, onLine: log });
		else await tool(["pip", "install", "--python", envPython, "--link-mode", "copy", ...what]);

		say({ step: "check-draw", progress: undefined });
		log("starting the engine and drawing a first picture");
		await prove(signal);
		fs.rmSync(path.join(home, "cache"), { recursive: true, force: true, maxRetries: 3 });
	}

	/** One job at a time; its end always leaves a state that says what is true. */
	function begin(step: SetupStatus["step"], job: (signal: AbortSignal) => Promise<void>): SetupStatus {
		if (running) return now;
		const stop = new AbortController();
		const signal = AbortSignal.any([stop.signal, s.signal]);
		now = { state: "installing", log: [] };
		say({ step });
		const done = job(signal).catch((error: unknown) => {
			if (signal.aborted) { say({ ...look(), problem: s.problem("cancelled", { en: "Stopped. Press Prepare to go on from there.", pl: "Zatrzymano. Naciśnij Przygotuj, żeby pójść dalej od tego miejsca." }).problem }); return; }
			s.log.warn("setup failed", error);
			now.log = [...now.log, ...(error instanceof CommandFailed ? error.lines.slice(-10) : engine().tail()).map(tidy)].slice(-40);
			if (error instanceof Error) now.log = [...now.log, tidy(error.message)].slice(-40);
			say({ state: "failed", problem: explain(error).problem });
		}).finally(() => { running = undefined; });
		running = { stop, done };
		return now;
	}

	const api: Setup = {
		status: () => now,
		ready: () => now.state === "ready",
		launch() {
			if (now.state !== "ready" && !proving) {
				if (now.state === "installing") throw s.problem("installing", { en: "The drawing engine is still being prepared.", pl: "Silnik do rysowania jest jeszcze przygotowywany." }, { goTo: "setup" });
				if (now.problem) throw new ProblemError(now.problem);
				if (now.state !== "unknown") throw s.problem("no-python", { en: "The drawing engine is not prepared yet.", pl: "Silnik do rysowania nie jest jeszcze przygotowany." }, { goTo: "setup", fix: { en: "Press Prepare in the plugin's settings. It downloads Python and manim into the plugin's own folder.", pl: "Naciśnij Przygotuj w ustawieniach wtyczki. Pobierze Pythona i manim do własnego folderu wtyczki." } });
			}
			const boxes = path.join(s.dataDirectory, "board", "boxes");
			fs.mkdirSync(boxes, { recursive: true });
			return { command: python(), args: [path.join(s.engineDirectory, "worker.py"), "--user-boxes", boxes], cwd: s.dataDirectory, env: workerEnv(path.join(s.dataDirectory, "engine", "pycache")) };
		},
		install: () => begin(chosen() ? "check-draw" : "find-python", chosen() ? prove : install),
		cancel() { running?.stop.abort(); return now; },
		async remove() {
			running?.stop.abort();
			await running?.done;
			await engine().stop();
			fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
			markers = await store.update(({ [envPython]: _gone, ...others }) => others);
			now = { state: "unknown", log: [] };
			say(look());
			return now;
		},
		async recheck() {
			if (running) return now;
			const seen = look();
			if (seen.state === "failed" || (seen.state === "missing" && !chosen())) { say(seen); return now; }
			return begin("check-draw", prove);
		},
		failedToStart(error) {
			const problem = explain(error);
			if (!running) say({ state: "failed", problem: problem.problem, log: [...engine().tail(), error instanceof Error ? error.message : String(error)].map(tidy) });
			return problem;
		},
		async dispose() { running?.stop.abort(); await running?.done; },
	};
	Object.assign(now, look());
	s.settings.onChange((after, before) => {
		if (after.python === before.python) return;
		void (async () => {
			running?.stop.abort();
			await running?.done;
			await engine().stop();
			if (s.signal.aborted) return;
			now = { state: "unknown", log: [] };
			say(look());
			if (now.state === "unknown") begin("check-draw", prove);
		})();
	});
	return api;
}

/** Reads uv's lines: "Downloading scipy (35.1MiB)" announces, " Downloaded scipy" finishes. */
export function progress(log: (line: string) => void, share: (value: number) => void) {
	const sizes = new Map<string, number>();
	let done = 0;
	return (line: string) => {
		log(line);
		const start = /^\s*Downloading (\S+).*\(([\d.]+)\s*([KMG])iB\)/.exec(line);
		if (start) sizes.set(start[1]!, Number(start[2]) * { K: 1 / 1024, M: 1, G: 1024 }[start[3] as "K" | "M" | "G"]);
		const end = /^\s*Downloaded (\S+)/.exec(line);
		if (end) { done += sizes.get(end[1]!) ?? 0; const all = [...sizes.values()].reduce((a, b) => a + b, 0); if (all) share(Math.min(0.99, done / all)); }
	};
}
