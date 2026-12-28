/**
 * Two jobs. "Share → Grove" on a phone arrives here as a POST: what was shared is put aside in this
 * browser first and only then the page opens, so nothing is lost without a connection or a sign-in.
 * And the page itself opens offline from the last copy.
 */
const SHARED = "grove-shared", PAGE = "grove-page";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

async function putAside(request) {
  const f = await request.formData(), id = crypto.randomUUID(), box = await caches.open(SHARED);
  const files = f.getAll("files").filter((x) => typeof x !== "string" && x.size);
  for (const [i, x] of files.entries()) await box.put(`/shared/${id}/${i}`, new Response(x, { headers: { "Content-Type": x.type } }));
  const word = (k) => String(f.get(k) ?? "").trim();
  // Last: a share without this entry was cut off and is not used.
  await box.put(`/shared/${id}`, Response.json({ id, at: Date.now(), title: word("title"), text: word("text"), url: word("url"), files: files.length }));
}
async function page(request) {
  const box = await caches.open(PAGE);
  try {
    const r = await fetch(request);
    if (r.ok) await box.put("/", r.clone());
    return r;
  } catch (e) { return (await box.match("/")) ?? Promise.reject(e); }
}
/** The names of built files change with their content, so a copy is never out of date. */
async function asset(request) {
  const box = await caches.open(PAGE), had = await box.match(request);
  if (had) return had;
  const r = await fetch(request);
  if (r.ok) {
    const keys = await box.keys();
    if (keys.length > 60) await Promise.all(keys.filter((k) => new URL(k.url).pathname !== "/").map((k) => box.delete(k)));
    await box.put(request, r.clone());
  }
  return r;
}
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (e.request.method === "POST" && u.pathname === "/share") e.respondWith(putAside(e.request).then(() => Response.redirect("/?shared", 303), () => Response.redirect("/?shared=failed", 303)));
  else if (e.request.method === "GET" && e.request.mode === "navigate" && u.pathname === "/") e.respondWith(page(e.request));
  else if (e.request.method === "GET" && u.pathname.startsWith("/assets/")) e.respondWith(asset(e.request));
});
