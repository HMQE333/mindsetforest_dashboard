/** What a public web page says about itself, for link previews and covers. */
const MAX_BYTES = 400_000;

export function publicUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (!h.includes(".") || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return null;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":")) return null; // no literal IPs at all
    return u;
  } catch {
    return null;
  }
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).trim();

function meta(html: string, keys: string[]): string | null {
  for (const k of keys) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*>`, "i");
    const tag = html.match(re)?.[0];
    const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
    if (content) return decode(content);
  }
  return null;
}

export async function fetchPreview(u: URL) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(u.href, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; MindsetForestPreview/1.0)", Accept: "text/html" },
    });
    if (!res.ok || !(res.headers.get("content-type") || "").includes("html") || !res.body) return null;
    if (!publicUrl(res.url)) return null; // redirected somewhere private
    const reader = res.body.getReader();
    let html = "";
    const dec = new TextDecoder();
    while (html.length < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    reader.cancel().catch(() => {});
    const title = meta(html, ["og:title", "twitter:title"]) || decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || "") || null;
    let image = meta(html, ["og:image", "og:image:url", "twitter:image", "twitter:image:src"]);
    if (image) {
      try {
        const abs = new URL(image, res.url);
        image = abs.protocol === "https:" || abs.protocol === "http:" ? abs.href : null;
      } catch { image = null; }
    }
    return {
      title: title?.slice(0, 300) || null,
      description: meta(html, ["og:description", "description", "twitter:description"])?.slice(0, 500) || null,
      image: image?.slice(0, 1000) || null,
      site: (meta(html, ["og:site_name"]) || new URL(res.url).hostname.replace(/^www\./, "")).slice(0, 100),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
