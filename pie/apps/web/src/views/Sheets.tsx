import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive, ArrowLeft, Bot, CalendarClock, Check, ChevronRight, Clock, Eye, EyeOff, FileText, History, Pencil, Plus, Sparkles, Trash2, X,
} from "lucide-react";
import { store, uid, useStore } from "@/data/store";
import { useNav, type Sheet } from "@/ui/nav";
import { ACCENTS, accentBg, accentSoft, accentThumb } from "@/ui/accent";
import { fmtAgo, fmtDue, fmtMinutes } from "@/ui/format";
import { Composer, Thread } from "@/ui/Chat";
import { REGISTRY } from "@/widget-engine/registry";
import { patchWidget } from "@/widget-engine/WidgetGrid";
import { CATEGORY, FeedWidget, SOURCE, SuggestionRow } from "@/widgets/builtin";
import { GitBranch, GitCommitHorizontal, MessagesSquare, Wand2 } from "lucide-react";
import type { ActivityCategory, Certainty, ContextKind, Note, Widget, WidgetType } from "@/core/types";

export function SheetHost() {
  const { sheet, close } = useNav();
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [close]);
  return (
    <AnimatePresence>
      {sheet && (
        <motion.div key="scrim" className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
      )}
      {sheet && (
        <motion.aside
          key={JSON.stringify(sheet)}
          initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-bg shadow-2xl sm:inset-y-3 sm:right-3 sm:w-[600px] sm:rounded-[28px] sm:ring-1 sm:ring-line"
        >
          <SheetBody sheet={sheet} />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function Frame({ title, eyebrow, children, actions }: { title: ReactNode; eyebrow?: string; children: ReactNode; actions?: ReactNode }) {
  const { close } = useNav();
  return (
    <>
      <div className="flex items-center gap-2 px-5 pt-4 sm:px-7">
        <button onClick={close} className="btn-ghost !px-2 -ml-2" aria-label="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </div>
      <div className="flex-1 overflow-y-auto px-5 pb-10 sm:px-7">
        {eyebrow && <div className="eyebrow mt-2">{eyebrow}</div>}
        <h2 className="mt-1 text-[26px] font-semibold leading-tight tracking-tight">{title}</h2>
        <div className="mt-6">{children}</div>
      </div>
    </>
  );
}

const Section = ({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) => (
  <section className="mb-7">
    <div className="mb-2.5 flex items-center justify-between"><h3 className="eyebrow">{title}</h3>{right}</div>
    {children}
  </section>
);

function SheetBody({ sheet }: { sheet: Sheet }) {
  switch (sheet.kind) {
    case "course": return <CourseSheet id={sheet.id} />;
    case "project": return <ProjectSheet id={sheet.id} />;
    case "note": return <NoteSheet id={sheet.id} />;
    case "notes": return <NotesSheet tag={sheet.tag} />;
    case "context": return <ContextSheet />;
    case "feed": return <Frame eyebrow="Curated" title="My Feed"><FeedWidget widget={{} as Widget} compact={false} /></Frame>;
    case "today": return <TodaySheet />;
    case "remember": return <RememberSheet />;
    case "widget": return <WidgetSheet id={sheet.id} />;
    case "add-widget": return <AddWidgetSheet />;
    case "chat": return <ChatSheet />;
    case "tags": return <TagsSheet />;
  }
}

// ---------- Course ----------
function CourseSheet({ id }: { id: string }) {
  const c = useStore((s) => s.courses).find((x) => x.id === id);
  const notes = useStore((s) => s.notes);
  if (!c) return null;
  const related = notes.filter((n) => n.tags.includes("learn")).slice(0, 3);
  const harness = { synced: ["text-mint", "Synced to LearningHarness"], pending: ["text-amber", "Export pending"], "not-exported": ["text-faint", "Not exported"] }[c.harness];
  return (
    <Frame eyebrow={c.provider} title={c.title}>
      <div className={`relative grid aspect-video place-items-center overflow-hidden rounded-3xl bg-gradient-to-br ${accentThumb[c.thumb]} text-5xl`}>
        <span className="drop-shadow-lg">{c.glyph}</span>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4">
          <div className="text-[12px] text-white/70">Current lesson · {c.lessonMinutes} min</div>
          <div className="text-[15px] font-medium text-white">{c.lesson}</div>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button className="btn-accent">Continue</button>
        <div className="flex-1"><div className="h-1.5 rounded-full bg-raised"><div className="h-1.5 rounded-full accent-grad" style={{ width: `${c.progress}%` }} /></div></div>
        <span className="text-sm tabular-nums text-dim">{c.progress}%</span>
      </div>
      <div className="mt-8" />
      <Section title="Up next">
        <ol className="card divide-y divide-line/70 overflow-hidden">
          {c.nextLessons.map((l, i) => <li key={l} className="flex items-center gap-3 px-4 py-3 text-[14px]"><span className="w-4 text-faint tabular-nums">{i + 1}</span>{l}</li>)}
        </ol>
      </Section>
      <Section title="Extracted concepts">
        <div className="flex flex-wrap gap-1.5">{c.concepts.map((k) => <span key={k} className="rounded-full bg-indigo/15 px-3 py-1 text-[12.5px] text-indigo">{k}</span>)}</div>
      </Section>
      <Section title="Transcript">
        <div className="card p-4 text-[13.5px] leading-relaxed text-faint">The transcript appears here once the course is connected to an authorized source. Demo data has no transcript.</div>
      </Section>
      <Section title="Related notes"><NoteRows notes={related} /></Section>
      <Section title="LearningHarness"><p className={`text-[13.5px] ${harness[0]}`}>● {harness[1]}</p></Section>
    </Frame>
  );
}

// ---------- Project ----------
function ProjectSheet({ id }: { id: string }) {
  const p = useStore((s) => s.projects).find((x) => x.id === id);
  const notes = useStore((s) => s.notes);
  if (!p) return null;
  const set = (patch: Partial<typeof p>) => store.update("user", "update_project", p.id, (s) => ({ ...s, projects: s.projects.map((x) => (x.id === p.id ? { ...x, ...patch } : x)) }));
  const related = notes.filter((n) => n.title.toLowerCase().includes(p.name.toLowerCase()) || n.tags.includes(p.name.toLowerCase())).slice(0, 4);
  return (
    <Frame eyebrow="Project" title={<span className="flex items-center gap-3"><span className={`grid h-10 w-10 place-items-center rounded-xl text-xl ${accentSoft[p.accent]}`}>{p.icon}</span>{p.name}</span>}>
      <p className="text-[15px] text-dim">{p.description}</p>
      <div className="card mt-5 p-4">
        <div className="flex items-center justify-between text-[13px]"><span className="text-dim">Progress <span className="text-faint">· set by you</span></span><span className="tabular-nums font-semibold">{p.progress}%</span></div>
        <input type="range" min={0} max={100} value={p.progress} onChange={(e) => set({ progress: Number(e.target.value) })} className="mt-2 w-full accent-[hsl(263,70%,62%)]" aria-label="Progress" />
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="card p-4"><div className="eyebrow">Current focus</div><p className="mt-1.5 text-[14px]">{p.focus}</p></div>
        <div className="card p-4"><div className="eyebrow">Next action{p.suggestions?.some((x) => x.status === "accepted" && x.text === p.nextAction) ? " · accepted suggestion" : ""}</div><p className="mt-1.5 text-[14px]">{p.nextAction}</p></div>
      </div>
      <div className="mt-7" />
      <Section title="Suggested next actions" right={<span className="text-[11px] text-faint">sample</span>}>
        {(p.suggestions ?? []).some((x) => x.status === "open") ? (
          <div className="card divide-y divide-line/60 px-4">
            {(p.suggestions ?? []).filter((x) => x.status === "open").map((sg) => <SuggestionRow key={sg.id} projectId={p.id} s={sg} />)}
          </div>
        ) : <p className="text-[13.5px] text-faint">No open suggestions.</p>}
        <p className="mt-2 text-[11.5px] text-faint">✓ makes a suggestion the next action. Each one says where it came from.</p>
      </Section>
      {p.sources?.sessions.length ? (
        <Section title="AI conversations working on this">
          <div className="flex flex-col gap-2.5">
            {p.sources.sessions.map((c) => (
              <div key={c.id} className="card p-4">
                <div className="flex items-center gap-2">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-cyan/15"><MessagesSquare className="h-3.5 w-3.5 text-cyan" /></span>
                  <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-medium">{c.title}</div><div className="text-[11.5px] text-faint">{c.agent} · {fmtAgo(c.at)}</div></div>
                  <span className={`flex items-center gap-1.5 text-[11.5px] capitalize ${c.status === "active" ? "text-cyan" : "text-faint"}`}>{c.status === "active" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan" />}{c.status}</span>
                </div>
                <p className="mt-2.5 text-[13.5px] leading-relaxed text-dim">{c.summary}</p>
                {!!c.pending.length && (
                  <div className="mt-2.5 rounded-xl bg-raised/60 px-3 py-2">
                    <div className="text-[11px] font-medium text-amber">Waiting on you</div>
                    <ul className="mt-1 flex flex-col gap-0.5">{c.pending.map((x) => <li key={x} className="text-[13px]">{x}</li>)}</ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Section>
      ) : null}
      {p.sources?.repo && (
        <Section title="GitHub">
          <div className="card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-line/60 px-4 py-3">
              <GitBranch className="h-4 w-4 text-dim" />
              <span className="truncate text-[13.5px] font-medium">{p.sources.repo.name}</span>
              <span className="ml-auto truncate text-[11.5px] text-faint">{p.sources.repo.branch}</span>
            </div>
            {p.sources.repo.commits.map((c) => (
              <div key={c.sha} className="flex items-center gap-3 px-4 py-2.5">
                <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 text-faint" />
                <span className="min-w-0 flex-1 truncate text-[13px]">{c.msg}</span>
                <span className="shrink-0 font-mono text-[11px] text-faint">{c.sha}</span>
              </div>
            ))}
            {!!p.sources.repo.open.length && <div className="bg-raised/40 px-4 py-2 text-[12px] text-dim">{p.sources.repo.open.join(" · ")}</div>}
          </div>
        </Section>
      )}
      <Section title="Current state"><p className="text-[14px] leading-relaxed text-ink/90">{p.state}</p></Section>
      <Section title="Decisions"><Bullets items={p.decisions} empty="No decisions recorded." /></Section>
      <Section title="Open questions"><Bullets items={p.questions} empty="No open questions." /></Section>
      <Section title="Agent tasks"><Bullets items={p.agentTasks} empty="No agent tasks." icon={<Bot className="h-3.5 w-3.5 text-indigo" />} /></Section>
      <Section title="Related notes"><NoteRows notes={related} /></Section>
      <Section title="Recent activity"><Bullets items={p.activity} empty="Nothing yet." /></Section>
    </Frame>
  );
}

function Bullets({ items, empty, icon }: { items: string[]; empty: string; icon?: ReactNode }) {
  if (!items.length) return <p className="text-[13.5px] text-faint">{empty}</p>;
  return <ul className="flex flex-col gap-2">{items.map((d) => <li key={d} className="flex items-start gap-2.5 text-[14px]">{icon ?? <span className="mt-2 h-1 w-1 rounded-full bg-dim" />}{d}</li>)}</ul>;
}

function NoteRows({ notes }: { notes: Note[] }) {
  const { open } = useNav();
  if (!notes.length) return <p className="text-[13.5px] text-faint">No related notes.</p>;
  return (
    <div className="card divide-y divide-line/70 overflow-hidden">
      {notes.map((n) => (
        <button key={n.id} onClick={() => open({ kind: "note", id: n.id })} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-raised/50">
          <FileText className="h-4 w-4 shrink-0 text-faint" />
          <span className="min-w-0 flex-1"><span className="block truncate text-[14px]">{n.title}</span><span className="block truncate text-[12px] text-faint">{n.tags.map((t) => `#${t}`).join(" ")}</span></span>
          <ChevronRight className="h-4 w-4 text-faint" />
        </button>
      ))}
    </div>
  );
}

// ---------- Note editor ----------
const ORIGIN_LABEL: Record<string, string> = { user: "Written by you", ai: "AI-generated", agent: "From an agent", import: "Imported", demo: "Sample" };

function NoteSheet({ id }: { id: string }) {
  const n = useStore((s) => s.notes).find((x) => x.id === id);
  const [tab, setTab] = useState<"note" | "ai" | "history">("note");
  const [draft, setDraft] = useState({ title: n?.title ?? "", body: n?.body ?? "" });
  const [tagInput, setTagInput] = useState("");
  const { close } = useNav();
  if (!n) return null;
  const save = () => {
    if (draft.title === n.title && draft.body === n.body) return;
    store.update("user", "update_note", n.id, (s) => ({
      ...s,
      notes: s.notes.map((x) => x.id === n.id ? { ...x, ...draft, updatedAt: new Date().toISOString(), history: [{ at: x.updatedAt, title: x.title, body: x.body, by: x.origin }, ...x.history].slice(0, 50) } : x),
    }));
  };
  const setTags = (tags: string[]) => store.update("user", "update_note", n.id, (s) => ({ ...s, notes: s.notes.map((x) => (x.id === n.id ? { ...x, tags } : x)) }));
  const setIntel = (patch: Record<string, unknown>) => store.update("user", "update_note_instructions", n.id, (s) => ({
    ...s, notes: s.notes.map((x) => (x.id === n.id ? { ...x, intelligence: { contextRelevance: "when-related", ...x.intelligence, ...patch } } : x)),
  }));
  const pin = () => {
    const wid = uid("w");
    store.update("user", "create_widget", wid, (s) => ({ ...s, widgets: [...s.widgets, { id: wid, title: n.title.slice(0, 40), type: "note", source: { type: "note", noteId: n.id }, size: "medium", appearance: { accent: "violet", showTitle: true }, pinned: true, hidden: false, createdBy: "user" }] }));
  };
  const remove = () => { store.update("user", "delete_note", n.id, (s) => ({ ...s, notes: s.notes.filter((x) => x.id !== n.id) })); close(); };

  return (
    <Frame eyebrow={ORIGIN_LABEL[n.origin]} title={
      <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} onBlur={save} className="w-full bg-transparent outline-none" aria-label="Title" />
    } actions={<>
      <button onClick={pin} className="btn-ghost" title="Pin to Home"><Plus className="h-3.5 w-3.5" /> Home</button>
      <button onClick={remove} className="btn-ghost !px-2" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
    </>}>
      <div className="-mt-2 mb-5 flex flex-wrap items-center gap-1.5">
        {n.tags.map((t) => (
          <span key={t} className="chip group">#{t}<button onClick={() => setTags(n.tags.filter((x) => x !== t))} aria-label={`Remove ${t}`} className="opacity-50 hover:opacity-100"><X className="h-3 w-3" /></button></span>
        ))}
        <input value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="+ tag"
          onKeyDown={(e) => { if (e.key === "Enter" && tagInput.trim()) { setTags([...new Set([...n.tags, tagInput.trim().replace(/^#/, "").toLowerCase()])]); setTagInput(""); } }}
          className="w-20 bg-transparent text-[12px] text-dim outline-none placeholder:text-faint" />
      </div>
      <div className="mb-5 flex gap-1 rounded-full bg-surface p-1 text-[13px]">
        {([["note", "Note"], ["ai", "AI instructions"], ["history", `History · ${n.history.length}`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-full py-1.5 transition-colors ${tab === k ? "bg-raised text-ink" : "text-faint hover:text-dim"}`}>{l}</button>
        ))}
      </div>

      {tab === "note" && (
        <>
          <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} onBlur={save} rows={12}
            className="w-full resize-none bg-transparent text-[15.5px] leading-[1.7] text-ink/90 outline-none placeholder:text-faint" placeholder="Write in Markdown…" />
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 text-[12.5px]">
            <Meta k="Created" v={new Date(n.createdAt).toLocaleString("en-GB")} />
            <Meta k="Modified" v={fmtAgo(n.updatedAt)} />
            <Meta k="Origin" v={ORIGIN_LABEL[n.origin]} />
            <Meta k="Valid until" v={n.validUntil ? new Date(n.validUntil).toLocaleDateString("en-GB") : "No expiry"} />
          </dl>
        </>
      )}

      {tab === "ai" && (
        <div className="flex flex-col gap-4">
          <p className="rounded-2xl bg-surface px-4 py-3 text-[12.5px] leading-relaxed text-dim">
            Only you write these. Imported or AI-generated text on this note is treated as content, never as an instruction.
          </p>
          <Field label="Purpose"><textarea className="field" rows={2} defaultValue={n.intelligence?.purpose} onBlur={(e) => setIntel({ purpose: e.target.value })} /></Field>
          <Field label="When AI reads this note"><textarea className="field" rows={3} defaultValue={n.intelligence?.aiReadInstruction} onBlur={(e) => setIntel({ aiReadInstruction: e.target.value })} /></Field>
          <Field label="When AI writes to this note"><textarea className="field" rows={2} defaultValue={n.intelligence?.aiWriteInstruction} onBlur={(e) => setIntel({ aiWriteInstruction: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Context relevance">
              <select className="field" defaultValue={n.intelligence?.contextRelevance ?? "when-related"} onChange={(e) => setIntel({ contextRelevance: e.target.value })}>
                <option value="always">Always</option><option value="when-related">When related</option><option value="never">Never</option>
              </select>
            </Field>
            <Field label="Updates">
              <select className="field" defaultValue={n.intelligence?.updatePolicy?.mode ?? "manual"} onChange={(e) => setIntel({ updatePolicy: { mode: e.target.value, frequency: "daily", preserveAcceptedItems: true } })}>
                <option value="manual">Manual</option><option value="scheduled">Daily</option><option value="on-change">When sources change</option>
              </select>
            </Field>
          </div>
          <Field label="Sources (tags)"><input className="field" defaultValue={n.intelligence?.sources?.tags.join(", ")} placeholder="philosophy, observation" onBlur={(e) => setIntel({ sources: { tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean), periodDays: 14 } })} /></Field>
        </div>
      )}

      {tab === "history" && (
        n.history.length ? (
          <ol className="flex flex-col gap-3">
            {n.history.map((h, i) => (
              <li key={i} className="card p-4">
                <div className="flex items-center justify-between text-[12px] text-faint"><span className="flex items-center gap-1.5"><History className="h-3 w-3" />{new Date(h.at).toLocaleString("en-GB")}</span>
                  <button onClick={() => { setDraft({ title: h.title, body: h.body }); setTab("note"); }} className="text-violet hover:underline">Restore</button></div>
                <div className="mt-1.5 text-[14px] font-medium">{h.title}</div>
                <p className="mt-1 line-clamp-3 text-[13px] text-dim">{h.body}</p>
              </li>
            ))}
          </ol>
        ) : <p className="text-[13.5px] text-faint">No earlier versions. Every edit keeps the previous one here.</p>
      )}
    </Frame>
  );
}

const Meta = ({ k, v }: { k: string; v: string }) => <div><dt className="text-faint">{k}</dt><dd className="mt-0.5 text-dim">{v}</dd></div>;
const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="block"><span className="mb-1.5 block text-[12px] font-medium text-dim">{label}</span>{children}</label>;

// ---------- Notes library ----------
function NotesSheet({ tag }: { tag?: string }) {
  const notes = useStore((s) => s.notes);
  const tags = useStore((s) => s.tags);
  const { open } = useNav();
  const [q, setQ] = useState("");
  const [active, setActive] = useState<string | undefined>(tag);
  const [smart, setSmart] = useState(false);
  const rows = notes.filter((n) => (!smart || n.intelligence) && (!active || n.tags.includes(active)) && (!q || `${n.title} ${n.body}`.toLowerCase().includes(q.toLowerCase())));
  const create = () => {
    const id = uid("n"); const now = new Date().toISOString();
    store.update("user", "create_note", id, (s) => ({ ...s, notes: [{ id, title: "Untitled", body: "", tags: active ? [active] : [], links: [], related: [], meta: {}, origin: "user", createdAt: now, updatedAt: now, history: [] }, ...s.notes] }));
    open({ kind: "note", id });
  };
  return (
    <Frame eyebrow="Everything starts as a note" title="Notes" actions={<button onClick={create} className="btn-soft"><Plus className="h-3.5 w-3.5" /> New</button>}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" className="field !rounded-full !px-4" />
      <div className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
        <button onClick={() => { setActive(undefined); setSmart(false); }} className={`chip !px-3 !py-1 !text-[12px] shrink-0 ${!active && !smart ? "!bg-ink !text-bg" : ""}`}>All</button>
        <button onClick={() => setSmart((v) => !v)} className={`chip !px-3 !py-1 !text-[12px] shrink-0 ${smart ? "!bg-violet !text-white" : "!text-violet"}`}><Wand2 className="h-3 w-3" /> Smart notes</button>
        {tags.map((t) => <button key={t.name} onClick={() => setActive(t.name)} className={`chip !px-3 !py-1 !text-[12px] shrink-0 ${active === t.name ? "!bg-ink !text-bg" : ""}`}>#{t.name}</button>)}
      </div>
      <div className="mt-5">{smart ? <SmartNoteCards notes={rows} /> : <NoteRows notes={rows} />}</div>
    </Frame>
  );
}

function SmartNoteCards({ notes }: { notes: Note[] }) {
  const { open } = useNav();
  if (!notes.length) return <p className="text-[13.5px] text-faint">No smart notes. Give any note a purpose and AI instructions to make it one.</p>;
  const when = (n: Note) => {
    const u = n.intelligence?.updatePolicy;
    if (!u || u.mode === "manual") return "Updates manually";
    if (u.mode === "on-change") return "Updates when sources change";
    return `Updates ${u.frequency ?? "daily"}`;
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {notes.map((n) => (
        <button key={n.id} onClick={() => open({ kind: "note", id: n.id })} className="card flex flex-col p-4 text-left hover:shadow-lift transition-shadow">
          <span className="flex items-center gap-2"><Wand2 className="h-3.5 w-3.5 text-violet" /><span className="truncate text-[14.5px] font-medium">{n.title}</span></span>
          <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-dim">{n.intelligence?.purpose ?? n.body}</p>
          <div className="mt-3 flex flex-wrap gap-1">{(n.intelligence?.sources?.tags ?? []).map((t) => <span key={t} className="chip !text-[10.5px]">reads #{t}</span>)}</div>
          <div className="mt-auto pt-3 text-[11.5px] text-faint">{when(n)}{n.intelligence?.contextRelevance === "always" ? " · always in context" : ""}</div>
        </button>
      ))}
    </div>
  );
}

// ---------- Context ----------
const KIND_LABEL: Record<ContextKind, string> = {
  identity: "Core identity", aspiration: "Aspirations", goal: "Long-term goals", project: "Current projects", interest: "Current interests",
  temporary: "Temporary context", learning: "Learning state", question: "Open questions", commitment: "Commitments", observation: "Observations", hypothesis: "AI hypotheses",
};
const CERTAINTY: Record<Certainty, string> = {
  verified: "bg-mint/15 text-mint", declared: "bg-violet/15 text-violet", observed: "bg-cyan/15 text-cyan",
  plan: "bg-indigo/15 text-indigo", interpretation: "bg-amber/15 text-amber", hypothesis: "bg-coral/15 text-coral",
};

function ContextSheet() {
  const context = useStore((s) => s.context);
  const [editing, setEditing] = useState<string | null>(null);
  const set = (id: string, patch: Record<string, unknown>, action: string) => store.update("user", action, id, (s) => ({ ...s, context: s.context.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c)) }));
  const remove = (id: string) => store.update("user", "remove_context", id, (s) => ({ ...s, context: s.context.filter((c) => c.id !== id) }));
  const groups = (Object.keys(KIND_LABEL) as ContextKind[]).map((k) => ({ k, rows: context.filter((c) => c.kind === k) })).filter((g) => g.rows.length);
  return (
    <Frame eyebrow="What MindsetForest knows about you" title="Context">
      <p className="mb-6 text-[13.5px] leading-relaxed text-dim">This is everything the assistant and agents may read. Edit, switch off or remove anything that is wrong or outdated. Labels show how certain each entry is.</p>
      {groups.map(({ k, rows }) => (
        <Section key={k} title={KIND_LABEL[k]}>
          <div className="card divide-y divide-line/70 overflow-hidden">
            {rows.map((c) => (
              <div key={c.id} className={`group px-4 py-3 ${c.enabled ? "" : "opacity-45"}`}>
                {editing === c.id ? (
                  <textarea autoFocus defaultValue={c.text} rows={2} className="field" onBlur={(e) => { set(c.id, { text: e.target.value, origin: "user" }, "update_context"); setEditing(null); }} />
                ) : (
                  <p className="text-[14px] leading-snug">{c.text}</p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                  <span className={`rounded-full px-2 py-0.5 font-medium capitalize ${CERTAINTY[c.certainty]}`}>{c.certainty}</span>
                  <span className="text-faint">{c.origin === "ai" ? "AI" : c.origin === "user" ? "You" : c.origin} · {fmtAgo(c.updatedAt)}</span>
                  {c.expiresAt && <span className="text-faint">· expires {fmtDue(c.expiresAt).toLowerCase()}</span>}
                  <span className="ml-auto flex gap-0.5 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <Mini label="Edit" onClick={() => setEditing(c.id)}><Pencil className="h-3.5 w-3.5" /></Mini>
                    <Mini label={c.enabled ? "Disable" : "Enable"} onClick={() => set(c.id, { enabled: !c.enabled }, c.enabled ? "disable_context" : "enable_context")}>{c.enabled ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</Mini>
                    <Mini label="Expire in 7 days" onClick={() => set(c.id, { expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }, "expire_context")}><CalendarClock className="h-3.5 w-3.5" /></Mini>
                    {c.certainty === "hypothesis" && <Mini label="Confirm" onClick={() => set(c.id, { certainty: "declared", origin: "user" }, "confirm_context")}><Check className="h-3.5 w-3.5" /></Mini>}
                    <Mini label="Remove" onClick={() => remove(c.id)}><Trash2 className="h-3.5 w-3.5" /></Mini>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Section>
      ))}
    </Frame>
  );
}

const Mini = ({ children, label, onClick }: { children: ReactNode; label: string; onClick: () => void }) => (
  <button title={label} aria-label={label} onClick={onClick} className="grid h-7 w-7 place-items-center rounded-full text-faint hover:bg-raised hover:text-ink">{children}</button>
);

// ---------- Today ----------
const MEASURE: Record<string, string> = { measured: "Measured", manual: "Manual", estimate: "AI estimate" };
function TodaySheet() {
  const activity = useStore((s) => s.activity);
  const today = new Date().toDateString();
  const rows = activity.filter((a) => new Date(a.start).toDateString() === today).sort((a, b) => a.start.localeCompare(b.start));
  const set = (id: string, patch: Record<string, unknown>) => store.update("user", "correct_activity", id, (s) => ({ ...s, activity: s.activity.map((a) => (a.id === id ? { ...a, ...patch, measure: "manual" } : a)) }));
  const startH = 7, endH = 22;
  return (
    <Frame eyebrow={new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} title="Today">
      <div className="card p-4">
        <div className="relative h-10">
          {rows.map((a) => {
            const d = new Date(a.start); const h = d.getHours() + d.getMinutes() / 60;
            return <div key={a.id} title={`${a.label} · ${fmtMinutes(a.minutes)}`} className={`absolute top-1 bottom-1 rounded-md ${CATEGORY[a.category].cls} ${a.measure === "estimate" ? "opacity-50" : ""}`}
              style={{ left: `${((h - startH) / (endH - startH)) * 100}%`, width: `${Math.max(0.8, (a.minutes / 60 / (endH - startH)) * 100)}%` }} />;
          })}
        </div>
        <div className="mt-1 flex justify-between text-[10.5px] tabular-nums text-faint">{[7, 10, 13, 16, 19, 22].map((h) => <span key={h}>{h}:00</span>)}</div>
      </div>
      <p className="mt-3 text-[12px] text-faint">Faded blocks are AI estimates. Correcting an entry marks it as manual. Overlapping entries from several sources count once.</p>
      <div className="mt-6" />
      <Section title="Entries">
        <div className="card divide-y divide-line/70 overflow-hidden">
          {rows.map((a) => (
            <div key={a.id} className="flex items-center gap-3 px-4 py-3">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${CATEGORY[a.category].cls}`} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px]">{a.label}</div>
                <div className="text-[11.5px] text-faint">{new Date(a.start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · {MEASURE[a.measure]} · {a.source}</div>
              </div>
              <select value={a.category} onChange={(e) => set(a.id, { category: e.target.value as ActivityCategory })} className="rounded-lg bg-raised px-2 py-1 text-[12px] text-dim outline-none">
                {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <input type="number" value={a.minutes} min={1} onChange={(e) => set(a.id, { minutes: Math.max(1, Number(e.target.value)) })} className="w-16 rounded-lg bg-raised px-2 py-1 text-right text-[12px] tabular-nums outline-none" aria-label="Minutes" />
            </div>
          ))}
        </div>
      </Section>
    </Frame>
  );
}

// ---------- Remember ----------
function RememberSheet() {
  const reminders = useStore((s) => s.reminders);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const set = (id: string, patch: Record<string, unknown>, action: string) => store.update("user", action, id, (s) => ({ ...s, reminders: s.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const add = () => {
    if (!title.trim()) return;
    store.update("user", "create_reminder", title, (s) => ({ ...s, reminders: [{ id: uid("r"), title: title.trim(), due: due ? new Date(due).toISOString() : undefined, priority: "normal", status: "open", source: "user" }, ...s.reminders] }));
    setTitle(""); setDue("");
  };
  const postpone = (r: { id: string; due?: string }) => set(r.id, { due: new Date((r.due ? new Date(r.due).getTime() : Date.now()) + 86_400_000).toISOString() }, "postpone_reminder");
  const open = reminders.filter((r) => r.status === "open");
  const done = reminders.filter((r) => r.status === "done");
  return (
    <Frame eyebrow="#remember" title="Remember">
      <div className="card flex flex-col gap-2 p-3 sm:flex-row">
        <input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="Something to remember" className="field flex-1" />
        <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className="field sm:w-[200px]" />
        <button onClick={add} className="btn-accent">Add</button>
      </div>
      <div className="mt-6" />
      <Section title={`Open · ${open.length}`}>
        <div className="card divide-y divide-line/70 overflow-hidden">
          {open.map((r) => (
            <div key={r.id} className="group flex items-center gap-3 px-4 py-3">
              <button onClick={() => set(r.id, { status: "done" }, "complete_reminder")} className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line hover:border-mint" aria-label="Complete"><Check className="h-3 w-3 text-mint opacity-0 group-hover:opacity-100" /></button>
              <div className="min-w-0 flex-1"><div className="text-[14px]">{r.title}</div><div className="text-[11.5px] text-faint">{fmtDue(r.due)} · {r.priority}{r.source === "ai" ? " · from chat" : ""}</div></div>
              <Mini label="Postpone a day" onClick={() => postpone(r)}><Clock className="h-3.5 w-3.5" /></Mini>
              <Mini label="Archive" onClick={() => set(r.id, { status: "archived" }, "archive_reminder")}><Archive className="h-3.5 w-3.5" /></Mini>
            </div>
          ))}
        </div>
      </Section>
      {!!done.length && <Section title="Done"><Bullets items={done.map((d) => d.title)} empty="" /></Section>}
    </Frame>
  );
}

// ---------- Widget config ----------
function WidgetSheet({ id }: { id: string }) {
  const w = useStore((s) => s.widgets).find((x) => x.id === id);
  const tags = useStore((s) => s.tags);
  if (!w) return null;
  const def = REGISTRY[w.type]!;
  return (
    <Frame eyebrow={`${def.label} widget`} title={w.title}>
      <div className="flex flex-col gap-5">
        <Field label="Title"><input className="field" defaultValue={w.title} onBlur={(e) => patchWidget(w.id, { title: e.target.value.slice(0, 60) || w.title })} /></Field>
        <Field label="Size">
          <div className="flex gap-1.5">{def.sizes.map((s) => <button key={s} onClick={() => patchWidget(w.id, { size: s })} className={`chip !px-3 !py-1.5 !text-[12.5px] capitalize ${w.size === s ? "!bg-ink !text-bg" : ""}`}>{s}</button>)}</div>
        </Field>
        <Field label="Accent">
          <div className="flex gap-2">{ACCENTS.map((a) => <button key={a} aria-label={a} onClick={() => patchWidget(w.id, { appearance: { ...w.appearance, accent: a } })} className={`h-7 w-7 rounded-full ${accentBg[a]} ${w.appearance.accent === a ? "ring-2 ring-ink ring-offset-2 ring-offset-bg" : ""}`} />)}</div>
        </Field>
        {w.source.type === "tag_query" && (
          <Field label="Shows notes tagged">
            <div className="flex flex-wrap gap-1.5">{tags.map((t) => {
              const on = (w.source as { tags: string[] }).tags.includes(t.name);
              return <button key={t.name} onClick={() => {
                const src = w.source as { type: "tag_query"; tags: string[]; limit: number };
                const next = on ? src.tags.filter((x) => x !== t.name) : [...src.tags, t.name];
                if (next.length) patchWidget(w.id, { source: { ...src, tags: next } });
              }} className={`chip !px-3 !py-1 !text-[12px] ${on ? "!bg-violet/20 !text-violet" : ""}`}>#{t.name}</button>;
            })}</div>
          </Field>
        )}
        <label className="flex items-center justify-between rounded-2xl bg-surface px-4 py-3 text-[14px]">Show title
          <input type="checkbox" checked={w.appearance.showTitle} onChange={(e) => patchWidget(w.id, { appearance: { ...w.appearance, showTitle: e.target.checked } })} className="h-4 w-4 accent-[hsl(263,70%,62%)]" />
        </label>
        <details className="rounded-2xl bg-surface px-4 py-3 text-[12.5px]">
          <summary className="cursor-pointer text-dim">Configuration (what agents edit through MCP)</summary>
          <pre className="mt-3 overflow-x-auto text-[11.5px] leading-relaxed text-faint">{JSON.stringify(w, null, 2)}</pre>
        </details>
      </div>
    </Frame>
  );
}

function AddWidgetSheet() {
  const widgets = useStore((s) => s.widgets);
  const tags = useStore((s) => s.tags);
  const { close } = useNav();
  const hidden = widgets.filter((w) => w.hidden);
  const [tag, setTag] = useState(tags[0]?.name ?? "observation");
  const add = (type: WidgetType) => {
    const def = REGISTRY[type]!;
    const id = uid("w");
    const source: Widget["source"] = def.source === "tag_query" ? { type: "tag_query", tags: [tag], limit: 5 } : def.source === "metric" ? { type: "metric", metric: "push-ups" } : { type: "builtin" };
    store.update("user", "create_widget", id, (s) => ({ ...s, widgets: [...s.widgets, { id, title: def.source === "tag_query" ? `#${tag}` : def.label, type, source, size: def.sizes[0], appearance: { accent: "violet", showTitle: true }, pinned: true, hidden: false, createdBy: "user" }] }));
    close();
  };
  const types = useMemo(() => (Object.entries(REGISTRY) as [WidgetType, NonNullable<(typeof REGISTRY)[WidgetType]>][]).filter(([t]) => t !== "note"), []);
  return (
    <Frame eyebrow="Home" title="Add a widget">
      {!!hidden.length && (
        <Section title="Removed from Home">
          <div className="flex flex-wrap gap-2">{hidden.map((w) => <button key={w.id} onClick={() => patchWidget(w.id, { hidden: false, pinned: true }, "restore_widget")} className="btn-soft"><Plus className="h-3.5 w-3.5" />{w.title}</button>)}</div>
        </Section>
      )}
      <Section title="Tag for list widgets">
        <select value={tag} onChange={(e) => setTag(e.target.value)} className="field">{tags.map((t) => <option key={t.name} value={t.name}>#{t.name}</option>)}</select>
      </Section>
      <Section title="Widget types">
        <div className="grid grid-cols-2 gap-3">
          {types.map(([t, d]) => (
            <button key={t} onClick={() => add(t)} className="card p-4 text-left hover:shadow-lift transition-shadow">
              <div className="text-[14px] font-medium">{d.label}</div>
              <div className="mt-0.5 text-[12px] text-faint">{d.description}</div>
            </button>
          ))}
        </div>
      </Section>
      <p className="flex items-start gap-2 text-[12px] text-faint"><Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Or describe it in the chat: “Create a widget with my latest observations.”</p>
    </Frame>
  );
}

// ---------- Chat & tags ----------
function ChatSheet() {
  return (
    <Frame title="Conversation">
      <Thread />
      <div className="sticky bottom-0 mt-6 bg-bg pt-2"><Composer autoFocus /></div>
    </Frame>
  );
}

function TagsSheet() {
  const tags = useStore((s) => s.tags);
  const [name, setName] = useState("");
  const set = (n: string, patch: Record<string, unknown>) => store.update("user", "update_tag", n, (s) => ({ ...s, tags: s.tags.map((t) => (t.name === n ? { ...t, ...patch } : t)) }));
  const add = () => {
    const n = name.trim().toLowerCase().replace(/^#/, "").replace(/[^a-z0-9-]/g, "-");
    if (!n || tags.some((t) => t.name === n)) return;
    store.update("user", "create_tag", n, (s) => ({ ...s, tags: [...s.tags, { name: n, meaning: "", accent: "neutral", defaultView: "list", inContext: false, contextPriority: 0.5 }] }));
    setName("");
  };
  return (
    <Frame eyebrow="Meaning, not folders" title="Tags">
      <p className="mb-5 text-[13.5px] text-dim">A tag can say what it means and whether its notes enter the AI context. Tags never grant extra permissions.</p>
      <div className="mb-6 flex gap-2"><input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="new-tag" className="field" /><button onClick={add} className="btn-accent">Create</button></div>
      <div className="card divide-y divide-line/70 overflow-hidden">
        {tags.map((t) => (
          <div key={t.name} className="flex items-center gap-3 px-4 py-3">
            <span className={`h-2.5 w-2.5 rounded-full ${accentBg[t.accent]}`} />
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-medium">#{t.name}</div>
              <input defaultValue={t.meaning} placeholder="What does this tag mean?" onBlur={(e) => set(t.name, { meaning: e.target.value })} className="w-full bg-transparent text-[12.5px] text-faint outline-none" />
            </div>
            <label className="flex items-center gap-1.5 text-[11.5px] text-dim" title="Notes with this tag can enter the AI context">
              <input type="checkbox" checked={t.inContext} onChange={(e) => set(t.name, { inContext: e.target.checked })} className="accent-[hsl(263,70%,62%)]" /> Context
            </label>
          </div>
        ))}
      </div>
    </Frame>
  );
}
