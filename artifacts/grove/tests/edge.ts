import { realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

/** A real edge function from supabase/functions, run here with Deno's two globals stood in for. */
export async function edgeFunction(name: string, env: Record<string, string>): Promise<(r: Request) => Promise<Response>> {
  const root = path.resolve(import.meta.dirname, ".."), out = path.join(root, `tests/.fake-edge-${name}-${process.pid}.mjs`);
  await build({
    entryPoints: [path.join(root, `../../supabase/functions/${name}/index.ts`)], outfile: out, bundle: true, platform: "node", format: "esm", logLevel: "error",
    plugins: [{ name: "deno", setup(b) {
      b.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase/ }, () => ({ path: realpathSync(path.join(root, "node_modules/@supabase/supabase-js/dist/index.mjs")) }));
      b.onResolve({ filter: /^https:\/\/deno\.land/ }, () => ({ path: "serve", namespace: "deno" }));
      b.onLoad({ filter: /.*/, namespace: "deno" }, () => ({ contents: "export const serve = (f) => { globalThis.__edge = f; };" }));
    } }],
  });
  Object.assign(globalThis, { Deno: { env: { get: (k: string) => env[k] } } });
  try { await import(/* @vite-ignore */ out); } finally { rmSync(out, { force: true }); }
  return (globalThis as unknown as { __edge: (r: Request) => Promise<Response> }).__edge;
}
