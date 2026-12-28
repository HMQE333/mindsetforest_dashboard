import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";

export interface EyeLike {
  state: "off" | "installing" | "on" | "failed";
  problem: string;
  picture(file: string): Promise<Float32Array>;
  text(words: string): Promise<Float32Array>;
  shrink(file: string): Promise<Uint8Array | null>;
}

const LIBRARY = "@huggingface/transformers@4.3.2";

/** The picture model on this computer. Off until the owner turns it on: it is about 900 MB with its library. */
export class Eye implements EyeLike {
  state: EyeLike["state"] = "off";
  problem = "";
  private worker: Worker | null = null;
  private calls = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
  private next = 1;
  private readonly home: string;

  constructor(dir: string, private readonly script: string, private readonly changed: () => void) {
    this.home = path.join(dir, "picture-ai");
    if (existsSync(path.join(this.home, "ready"))) this.state = "on";
  }
  async turnOn() {
    if (this.state === "on" || this.state === "installing") return;
    this.set("installing");
    try {
      mkdirSync(this.home, { recursive: true });
      writeFileSync(path.join(this.home, "package.json"), '{"private":true,"type":"module"}\n');
      await new Promise<void>((ok, no) => {
        const p = spawn("npm", ["install", LIBRARY, "--no-audit", "--no-fund"], { cwd: this.home, shell: process.platform === "win32", stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
        let err = "";
        p.stderr.on("data", (d) => { err = (err + String(d)).slice(-600); });
        p.on("error", no);
        p.on("exit", (code) => (code === 0 ? ok() : no(new Error(err.trim() || `npm ended with ${code}`))));
      });
      await this.ask("warm", "");
      writeFileSync(path.join(this.home, "ready"), new Date().toISOString());
      this.set("on");
    } catch (e) { this.set("failed", e instanceof Error ? e.message : String(e)); }
  }
  private set(s: EyeLike["state"], problem = "") { this.state = s; this.problem = problem; this.changed(); }

  private ask<T>(op: string, value: string): Promise<T> {
    if (!this.worker) {
      const w = new Worker(this.script, { workerData: { home: this.home, cache: path.join(this.home, "models") } });
      const end = (e: Error) => { for (const c of this.calls.values()) c.no(e); this.calls.clear(); if (this.worker === w) this.worker = null; };
      w.on("message", (m: { id: number; out: never; error?: string }) => { const c = this.calls.get(m.id); this.calls.delete(m.id); if (m.error) c?.no(new Error(m.error)); else c?.ok(m.out); });
      w.on("error", (e) => end(e instanceof Error ? e : new Error(String(e))));
      w.on("exit", () => end(new Error("The picture model stopped")));
      w.unref();
      this.worker = w;
    }
    const id = this.next++;
    return new Promise<T>((ok, no) => { this.calls.set(id, { ok: ok as (v: never) => void, no }); this.worker!.postMessage({ id, op, value }); });
  }
  picture(file: string) { return this.ask<Float32Array>("picture", file); }
  text(words: string) { return this.ask<Float32Array>("text", words); }
  shrink(file: string) { return this.state === "on" ? this.ask<Uint8Array>("shrink", file) : Promise.resolve(null); }
}
