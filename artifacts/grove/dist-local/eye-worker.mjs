import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);

// src/local/eye-worker.ts
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { parentPort, workerData } from "node:worker_threads";
var { home, cache } = workerData;
var MODEL = "onnx-community/siglip2-base-patch16-224-ONNX";
var req = createRequire(pathToFileURL(`${home}/package.json`));
var lib = import(pathToFileURL(req.resolve("@huggingface/transformers")).href);
var once = (f) => {
  let p = null;
  return () => p ??= f().catch((e) => {
    p = null;
    throw e;
  });
};
var T = once(async () => {
  const t = await lib;
  t.env.cacheDir = cache;
  return t;
});
var see = once(async () => {
  const t = await T();
  return Promise.all([t.AutoProcessor.from_pretrained(MODEL), t.SiglipVisionModel.from_pretrained(MODEL, { dtype: "q8" })]);
});
var read = once(async () => {
  const t = await T();
  return Promise.all([t.AutoTokenizer.from_pretrained(MODEL), t.SiglipTextModel.from_pretrained(MODEL, { dtype: "q8" })]);
});
parentPort.on("message", async (m) => {
  try {
    let out = null;
    if (m.op === "warm") {
      await see();
      await read();
    }
    if (m.op === "picture") {
      const [p, v] = await see();
      const img = await (await T()).RawImage.read(m.value);
      out = Float32Array.from((await v(await p(img))).pooler_output.data);
    }
    if (m.op === "text") {
      const [t, x] = await read();
      out = Float32Array.from((await x(t([m.value.toLowerCase()], { padding: "max_length", max_length: 64, truncation: true }))).pooler_output.data);
    }
    if (m.op === "shrink") {
      const sharp = createRequire(req.resolve("@huggingface/transformers"))("sharp");
      out = new Uint8Array(await sharp(m.value).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer());
    }
    parentPort.postMessage({ id: m.id, out });
  } catch (e) {
    parentPort.postMessage({ id: m.id, error: e instanceof Error ? e.message : String(e) });
  }
});
