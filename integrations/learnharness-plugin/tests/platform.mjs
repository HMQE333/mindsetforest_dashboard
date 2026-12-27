/** What the checks in a real app need from the operating system, on Windows, macOS and Linux. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const windows = process.platform === "win32";

/** Processes whose command line names all of these texts: [{ pid, line }]. */
export function processes(...texts) {
	const rows = windows
		// Without -EncodedCommand the output would be in the console's old code page and lose Polish letters.
		? execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | % { \"$($_.ProcessId) $($_.CommandLine)\" }"], { encoding: "utf8", windowsHide: true, maxBuffer: 32e6 })
		: execFileSync("ps", ["-axww", "-o", "pid=,args="], { encoding: "utf8", maxBuffer: 32e6, env: { ...process.env, LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" } });
	return rows.split(/\r?\n/).map((row) => /^\s*(\d+) (.*)$/.exec(row)).filter((m) => m && texts.every((t) => m[2].includes(t))).map((m) => ({ pid: Number(m[1]), line: m[2] }));
}
/** The engine's Python processes that belong to this folder, whoever their parent is now. */
export const engines = (folder) => processes(folder, "worker.py").filter((p) => !/powershell/i.test(p.line));

/** Every file once: a folder that is only a link (lib64 in a Python environment) is not entered. */
export function files(folder) {
	return fs.readdirSync(folder, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(folder, e.name)) : e.isFile() ? [path.join(folder, e.name)] : []));
}
export const megabytes = (folder) => files(folder).reduce((sum, f) => sum + fs.statSync(f).size, 0) / 2 ** 20;

export function chromePath() {
	const known = { win32: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" };
	return process.env.CHROME_PATH ?? known[process.platform] ?? "/usr/bin/google-chrome";
}
export const envPython = (data) => (windows ? path.join(data, "engine", "env", "Scripts", "python.exe") : path.join(data, "engine", "env", "bin", "python"));

/** For test machines without a graphics driver: put a software OpenGL beside the interpreter that
 * really runs (the one in a Windows environment is only a launcher). Never part of the plugin. */
export function lendOpenGL(data, from = process.env.MFC_TEST_OPENGL) {
	const home = execFileSync(envPython(data), ["-c", "import sys; sys.stdout.reconfigure(encoding='utf-8'); print(sys.base_prefix)"], { encoding: "utf8" }).trim();
	for (const name of fs.readdirSync(from)) fs.copyFileSync(path.join(from, name), path.join(home, name));
	return home;
}
