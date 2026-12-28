/** The local version as one ZIP: plain files that run with Node alone, nothing to install or build. */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { zipSync } from "fflate";

const root = path.resolve(import.meta.dirname, ".."), out = path.join(root, "dist-local");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
execFileSync(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "build", "--logLevel", "warn"], { cwd: root, stdio: "inherit", env: { ...process.env, GROVE_LOCAL: "1" } });
const url = process.env.VITE_SUPABASE_URL || "https://ozmephoezqjlblamwrnk.supabase.co";
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_WEOezHCeFNm1WhAKniVyzQ_Y0Y8jFyL";
await build({
  entryPoints: { grove: path.join(root, "src/local/main.ts"), "eye-worker": path.join(root, "src/local/eye-worker.ts") },
  outdir: out, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", target: "node22", format: "esm", legalComments: "eof",
  alias: { "@app": path.join(root, "../app/src/lib") }, external: ["@huggingface/transformers"],
  define: { __SUPABASE_URL__: JSON.stringify(url), __SUPABASE_KEY__: JSON.stringify(key) },
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
for (const f of ["README.md", "Grove.cmd", "grove.sh"]) cpSync(path.join(root, "local", f), path.join(out, f));
cpSync(path.join(root, "skill"), path.join(out, "skill"), { recursive: true });
const files = {};
const walk = (d) => { for (const n of readdirSync(d)) { const p = path.join(d, n); if (statSync(p).isDirectory()) walk(p); else files[`grove/${path.relative(out, p).split(path.sep).join("/")}`] = [readFileSync(p), { mtime: new Date("2026-01-01") }]; } };
walk(out);
for (const [n, [b]] of Object.entries(files)) if (/sb_secret_\w{8,}|eyJ[\w-]{20,}\.eyJ[\w-]{20,}|sk-[A-Za-z0-9-]{20,}|mfa_[0-9a-f]{8}/.test(b.toString("latin1"))) throw new Error(`Looks like a secret in ${n}`);
const zip = path.join(root, "dist-local", "grove-local.zip");
writeFileSync(zip, zipSync(files));
console.log(`${zip}: ${statSync(zip).size} bytes, ${Object.keys(files).length} files`);
