import { useState } from "react";

export default function Copy({ text }: { text: string }) {
  const [done, set] = useState("");
  const copy = () => navigator.clipboard.writeText(text).then(() => set("Copied"), () => set("Select it and copy")).then(() => setTimeout(() => set(""), 1800));
  return <div className="copy"><code>{text}</code><button onClick={() => void copy()}>{done || "Copy"}</button></div>;
}
