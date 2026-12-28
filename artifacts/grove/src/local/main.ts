import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { HOME, start, ticket } from "./server";

declare const __SUPABASE_URL__: string;
declare const __SUPABASE_KEY__: string;

/**
 * node grove.mjs         the board, at http://127.0.0.1:4747
 * node grove.mjs mcp     the same board for an agent that starts its tools itself (stdio)
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.GROVE_PORT || 4747);
const base = `http://127.0.0.1:${port}`;
const [major, minor] = process.versions.node.split(".").map(Number);
const up = () => fetch(`${base}/icon.svg`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Grove needs Node 22.13 or newer; this is ${process.versions.node}. Get it from nodejs.org.`);
  process.exit(1);
}
if (process.argv[2] === "mcp") await bridge(); else await board();

function openWindow() {
  if (process.env.GROVE_NO_OPEN) return;
  const address = ticket(HOME(), base);
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", address]] : process.platform === "darwin" ? ["open", [address]] : ["xdg-open", [address]];
  spawn(cmd as string, args as string[], { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => undefined).unref();
}
async function board() {
  if (await up()) { console.log(`Grove is already open at ${base}`); openWindow(); return; }
  await start({ home: HOME(), web: path.join(here, "web"), port, url: process.env.GROVE_SUPABASE_URL || __SUPABASE_URL__, key: process.env.GROVE_SUPABASE_KEY || __SUPABASE_KEY__, eyeScript: path.join(here, "eye-worker.mjs") });
  console.log(`Grove is open at ${base}\nYour copy is in ${HOME()}\nThe first time in a browser, open it from here, not by typing the address.\nLeave this window open while you use it.`);
  openWindow();
}
/** Passes each message on to the board, and starts the board when it is not running. Only messages go to stdout. */
async function bridge() {
  const run = async () => {
    if (await up()) return;
    mkdirSync(HOME(), { recursive: true });
    const log = openSync(path.join(HOME(), "grove.log"), "a");
    spawn(process.execPath, [fileURLToPath(import.meta.url)], { detached: true, stdio: ["ignore", log, log], windowsHide: true, env: { ...process.env, GROVE_NO_OPEN: "1" } }).unref();
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 250)); if (await up()) return; }
    throw new Error("The board did not start");
  };
  const tokenFile = path.join(HOME(), "agent-token");
  let queue = Promise.resolve();
  createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let id: unknown = null;
      try {
        id = (JSON.parse(line) as { id?: unknown }).id ?? null;
        await run();
        const res = await fetch(`${base}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : ""}` }, body: line });
        if (res.status !== 202) process.stdout.write(`${JSON.stringify(await res.json())}\n`);
      } catch (e) {
        if (id !== null) process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message: e instanceof Error ? e.message : "The board does not answer" } })}\n`);
      }
    });
  });
}
