import { useEffect, useRef, useState } from "react";
import { ArrowUp, Laptop } from "lucide-react";
import { toast } from "sonner";
import { useAssistant } from "@/hooks/useAssistant";
import type { WorkspaceApi } from "@/hooks/useWorkspaceData";

/**
 * "What's on your mind?": the text goes to the app's assistant (its panel
 * opens with the answer), or, with Ask Fleet on, becomes a task for Fleet,
 * the agent that runs errands in a browser on the user's PC.
 */
export default function WorkspaceChat({ ws }: { ws: WorkspaceApi }) {
  const assistant = useAssistant();
  const [text, setText] = useState("");
  const [fleet, setFleet] = useState(false);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    if (fleet) {
      setBusy(true);
      const res = await ws.askFleet(t);
      setBusy(false);
      if (!res.ok) { toast.error(res.error); return; }
      setText("");
      toast.success("Fleet has it", { description: "It starts when Fleet runs on your PC. Follow it in Agents." });
      return;
    }
    if (assistant.isStreaming) { toast("The assistant is still answering. Try again in a moment."); return; }
    setText("");
    assistant.openPanel();
    void assistant.sendMessage(t);
  };

  return (
    <div className={`glass-card relative transition-shadow ${focused ? "ring-1 ring-primary/40 glow-sm" : ""}`}>
      <label htmlFor="workspace-chat" className="sr-only">{fleet ? "A task for Fleet" : "Ask the assistant"}</label>
      <textarea
        id="workspace-chat"
        ref={ta}
        rows={1}
        value={text}
        maxLength={10000}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
        placeholder={fleet ? "What should Fleet do in your browser?" : "What's on your mind?"}
        className="block w-full resize-none bg-transparent px-5 pb-2 pt-4 text-base leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70"
      />
      <div className="flex items-center gap-2 px-3 pb-3">
        <button
          type="button"
          onClick={() => setFleet((f) => !f)}
          aria-pressed={fleet}
          title="Instead of the assistant, hand this to Fleet: it does it in a real browser on your PC and reports back"
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
            fleet ? "gradient-purple text-primary-foreground" : "bg-white/5 text-muted-foreground hover:text-foreground"
          }`}
        >
          <Laptop className="h-3.5 w-3.5" /> Ask Fleet
        </button>
        <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
          {fleet ? "First line becomes the task title" : "Enter to send · Shift+Enter for a new line"}
        </span>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!text.trim() || busy}
          aria-label={fleet ? "Send to Fleet" : "Send to the assistant"}
          className="ml-auto grid h-8 w-8 place-items-center rounded-full gradient-purple text-primary-foreground transition-opacity disabled:opacity-30"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
