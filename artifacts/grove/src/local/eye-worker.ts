import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { parentPort, workerData } from "node:worker_threads";

/**
 * The picture model, in a thread of its own so the board never waits for it: SigLIP 2 (Apache 2.0),
 * which puts pictures and words in one space and reads Polish. Nothing leaves the computer.
 */
const { home, cache } = workerData as { home: string; cache: string };
const MODEL = "onnx-community/siglip2-base-patch16-224-ONNX";
const req = createRequire(pathToFileURL(`${home}/package.json`));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const lib = import(pathToFileURL(req.resolve("@huggingface/transformers")).href) as Promise<Any>;
const once = <T,>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f().catch((e) => { p = null; throw e; })); };
const T = once(async () => { const t = await lib; t.env.cacheDir = cache; return t; });
const see = once(async () => { const t = await T(); return Promise.all([t.AutoProcessor.from_pretrained(MODEL), t.SiglipVisionModel.from_pretrained(MODEL, { dtype: "q8" })]); });
const read = once(async () => { const t = await T(); return Promise.all([t.AutoTokenizer.from_pretrained(MODEL), t.SiglipTextModel.from_pretrained(MODEL, { dtype: "q8" })]); });

parentPort!.on("message", async (m: { id: number; op: "warm" | "picture" | "text" | "shrink"; value: string }) => {
  try {
    let out: unknown = null;
    if (m.op === "warm") { await see(); await read(); }
    if (m.op === "picture") { const [p, v] = await see(); const img = await (await T()).RawImage.read(m.value); out = Float32Array.from((await v(await p(img))).pooler_output.data as Float32Array); }
    if (m.op === "text") { const [t, x] = await read(); out = Float32Array.from((await x(t([m.value.toLowerCase()], { padding: "max_length", max_length: 64, truncation: true }))).pooler_output.data as Float32Array); }
    if (m.op === "shrink") {
      const sharp = createRequire(req.resolve("@huggingface/transformers"))("sharp") as Any;
      out = new Uint8Array(await sharp(m.value).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer());
    }
    parentPort!.postMessage({ id: m.id, out });
  } catch (e) { parentPort!.postMessage({ id: m.id, error: e instanceof Error ? e.message : String(e) }); }
});
