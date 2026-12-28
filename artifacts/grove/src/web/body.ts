/** The lines that hold the picture or file itself are kept as they are; only the words around them are edited. */
const FIXED = /^(\[image\] |\[private-screenshot\] |📎 |Source: |https?:\/\/\S+$)/;
export function splitBody(content: string, kind: string): { fixed: string[]; body: string } {
  if (kind !== "picture" && kind !== "file") return { fixed: [], body: content };
  const lines = content.split("\n");
  return { fixed: lines.filter((l) => FIXED.test(l.trim())), body: lines.filter((l) => !FIXED.test(l.trim())).join("\n").trim() };
}
export const joinBody = (fixed: string[], body: string) => (fixed.length ? [fixed.join("\n"), body.trim()].filter(Boolean).join("\n\n") : body);
