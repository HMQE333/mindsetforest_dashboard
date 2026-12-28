/** The Chrome extension: a folder Chrome loads as it is, and the same folder as a ZIP. */
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { zipSync } from "fflate";

const root = path.resolve(import.meta.dirname, ".."), src = path.join(root, "src/extension"), out = path.resolve(root, process.argv[2] ?? "dist-extension"), dir = path.join(out, "save-to-grove");
rmSync(out, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
await build({
  entryPoints: { worker: path.join(src, "worker.ts"), panel: path.join(src, "panel.tsx"), "panel-style": path.join(src, "panel.css") },
  outdir: dir, bundle: true, minify: true, platform: "browser", target: "chrome116", format: "iife", jsx: "automatic", legalComments: "eof",
  alias: { "@app": path.join(root, "../app/src/lib") }, loader: { ".woff2": "file", ".woff": "empty" }, assetNames: "fonts/[name]",
  define: {
    "process.env.NODE_ENV": '"production"',
    __SUPABASE_URL__: JSON.stringify(process.env.VITE_SUPABASE_URL || "https://ozmephoezqjlblamwrnk.supabase.co"),
    __SUPABASE_KEY__: JSON.stringify(process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_WEOezHCeFNm1WhAKniVyzQ_Y0Y8jFyL"),
  },
});
cpSync(path.join(src, "icons"), path.join(dir, "icons"), { recursive: true });
writeFileSync(path.join(dir, "panel.html"), readFileSync(path.join(src, "panel.html"), "utf8").replace("panel.css", "panel-style.css"));
const manifest = { ...JSON.parse(readFileSync(path.join(src, "manifest.json"), "utf8")), version: JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version };
writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
const files = {};
for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) if (f.isFile()) {
  const p = path.join(f.parentPath, f.name), b = readFileSync(p);
  if (/sb_secret_\w{8,}|eyJ[\w-]{20,}\.eyJ[\w-]{20,}|sk-[A-Za-z0-9-]{20,}/.test(b.toString("latin1"))) throw new Error(`Looks like a secret in ${f.name}`);
  files[path.relative(out, p).split(path.sep).join("/")] = [b, { mtime: new Date("2026-01-01") }];
}
const zip = path.join(out, "save-to-grove.zip");
writeFileSync(zip, zipSync(files));
console.log(`${zip}: ${readFileSync(zip).length} bytes, ${Object.keys(files).length} files`);
