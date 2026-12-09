import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Activity, ArrowUp, Bell, Clock, FileText, LayoutGrid, Mic, Paperclip, RotateCcw, Square } from "lucide-react";
import { EXAMPLES, demoProvider, send } from "@/ai/provider";
import { store, useStore } from "@/data/store";
import type { ChatMessage } from "@/core/types";

const OP_ICON: Record<string, typeof Activity> = { activity: Activity, bell: Bell, clock: Clock, file: FileText, layout: LayoutGrid };

export function Composer({ autoFocus, onSent }: { autoFocus?: boolean; onSent?: () => void }) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [recording, setRecording] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ta.current; if (!el) return;
    el.style.height = "0px"; el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const submit = async () => {
    const t = text.trim(); if (!t) return;
    setText("");
    onSent?.();
    await send(t);
  };

  return (
    <div className={`card relative transition-shadow ${focused ? "shadow-lift ring-1 ring-violet/30" : ""}`}>
      <textarea
        ref={ta} autoFocus={autoFocus} rows={1} value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
        placeholder="What's on your mind?"
        className="block w-full resize-none bg-transparent px-5 pt-4 pb-2 text-[16px] leading-relaxed text-ink placeholder:text-faint outline-none"
      />
      <div className="flex items-center gap-1 px-3 pb-3">
        <button className="btn-ghost !px-2" title="Attach a file" aria-label="Attach a file"><Paperclip className="h-4 w-4" /></button>
        <button onClick={() => setRecording((r) => !r)} className={`btn-ghost !px-2 ${recording ? "!text-coral" : ""}`} title="Voice" aria-label="Voice">
          {recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
        </button>
        {recording && <span className="text-[12px] text-coral">Listening… (demo: voice is not transcribed yet)</span>}
        <span className="ml-auto mr-2 hidden text-[11px] text-faint sm:inline" title="Responses come from fixed rules, not a language model">{demoProvider.label}</span>
        <button onClick={() => void submit()} disabled={!text.trim()} aria-label="Send"
          className="grid h-8 w-8 place-items-center rounded-full accent-grad text-white transition-opacity disabled:opacity-25">
          <ArrowUp className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function Thread({ limit }: { limit?: number }) {
  const chat = useStore((s) => s.chat);
  const rows = limit ? chat.slice(-limit) : chat;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [chat.length]);
  if (!rows.length) return null;
  return (
    <div className="flex flex-col gap-3">
      <AnimatePresence initial={false}>
        {rows.map((m) => (
          <motion.div key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
            {m.role === "user" ? <UserBubble m={m} /> : <SystemReply m={m} />}
          </motion.div>
        ))}
      </AnimatePresence>
      <div ref={end} />
    </div>
  );
}

const UserBubble = ({ m }: { m: ChatMessage }) => (
  <div className="flex justify-end"><p className="max-w-[85%] rounded-[20px] rounded-br-md bg-raised px-4 py-2.5 text-[14.5px] leading-relaxed">{m.text}</p></div>
);

function SystemReply({ m }: { m: ChatMessage }) {
  return (
    <div className="max-w-[92%]">
      <p className="text-[14.5px] leading-relaxed text-ink/90">{m.text}</p>
      {!!m.ops?.length && (
        <div className={`mt-2.5 overflow-hidden rounded-2xl bg-surface ring-1 ring-line ${m.undone ? "opacity-50" : ""}`}>
          {m.ops.map((o, i) => {
            const Icon = OP_ICON[o.icon] ?? FileText;
            return (
              <div key={i} className="flex items-center gap-3 border-b border-line/70 px-3.5 py-2.5 last:border-0">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-violet/15"><Icon className="h-3.5 w-3.5 text-violet" /></span>
                <div className="min-w-0">
                  <div className={`truncate text-[13.5px] font-medium ${m.undone ? "line-through" : ""}`}>{o.label}</div>
                  <div className="truncate text-[11.5px] text-faint">{o.detail}</div>
                </div>
              </div>
            );
          })}
          <div className="flex items-center justify-between bg-raised/40 px-3.5 py-2">
            <span className="text-[11px] text-faint">{m.undone ? "Undone" : "Applied · demo rules"}</span>
            {m.undoId && !m.undone && (
              <button onClick={() => store.undo(m.undoId!)} className="flex items-center gap-1 text-[12px] font-medium text-dim hover:text-ink"><RotateCcw className="h-3 w-3" /> Undo</button>
            )}
          </div>
        </div>
      )}
      {!!m.suggestions?.length && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {m.suggestions.map((s) => (
            <button key={s} onClick={() => void send(s)} className="rounded-full bg-raised px-3 py-1 text-[12px] text-dim hover:text-ink transition-colors">{s}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ExampleChips() {
  return (
    <div className="flex flex-wrap justify-center gap-1.5">
      {EXAMPLES.slice(0, 4).map((e) => (
        <button key={e} onClick={() => void send(e)} className="max-w-full truncate rounded-full bg-surface px-3 py-1.5 text-[12px] text-dim ring-1 ring-line/70 hover:text-ink transition-colors">{e}</button>
      ))}
    </div>
  );
}
