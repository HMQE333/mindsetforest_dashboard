import { useState } from "react";
import { Archive, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { toast } from "sonner";
import { FEED_KIND_LABEL, safeHref, type FeedItem } from "@/lib/workspace-data";
import type { WorkspaceApi } from "@/hooks/useWorkspaceData";
import { ConnectAgentButton, EmptyState, IconButton } from "./shared";

const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);

/** Discoveries an agent picked: watch, save to the Archive, or teach it with more / less. */
export default function FeedWidget({ ws, compact }: { ws: WorkspaceApi; compact: boolean }) {
  if (!ws.feed.length) {
    return (
      <EmptyState icon="✨" title="Your feed is empty" action={<ConnectAgentButton label="Connect a curator" />}>
        An agent with the <b>feed</b> permission (Grokbot, for example) finds videos, articles and courses that fit what you
        are working on, and says why. Save the good ones to the Archive; more / less teaches it your taste.
      </EmptyState>
    );
  }
  return (
    <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2 scrollbar-hide">
      {ws.feed.slice(0, compact ? 6 : 12).map((f) => <FeedCard key={f.id} f={f} ws={ws} />)}
    </div>
  );
}

function FeedCard({ f, ws }: { f: FeedItem; ws: WorkspaceApi }) {
  const [saving, setSaving] = useState(false);
  const href = safeHref(f.url);
  const thumb = safeHref(f.thumbnail_url);
  const run = async (p: Promise<{ ok: boolean; error?: string }>, success?: string) => {
    const res = await p;
    if (!res.ok) toast.error(res.error ?? "Something went wrong");
    else if (success) toast.success(success);
  };
  const save = async () => {
    setSaving(true);
    await run(ws.saveFeedItem(f), "Saved to the Archive");
    setSaving(false);
  };
  return (
    <article className="group w-[240px] shrink-0 snap-start">
      <a href={href ?? undefined} target="_blank" rel="noreferrer noopener"
        className="relative block aspect-video overflow-hidden rounded-2xl bg-gradient-to-br from-primary/30 via-primary/10 to-transparent">
        {thumb && <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />}
        <span className="absolute left-2.5 top-2.5 rounded-full bg-black/45 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm">
          {FEED_KIND_LABEL[f.kind] ?? f.kind}
        </span>
        {f.minutes ? <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10.5px] tabular-nums text-white">{fmtMinutes(f.minutes)}</span> : null}
      </a>
      <h4 className="mt-2 line-clamp-2 text-sm font-medium leading-snug">{f.title}</h4>
      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{[f.source, f.category].filter(Boolean).join(" · ") || f.agent_name}</p>
      {f.reason && <p className="mt-1 line-clamp-2 text-[11px] text-foreground/70"><span className="text-primary">Why · </span>{f.reason}</p>}
      <div className="mt-1.5 flex items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
        <IconButton label="Save to Archive" disabled={saving} onClick={() => void save()}><Archive className="h-3.5 w-3.5" /></IconButton>
        <IconButton label="More like this" active={f.feedback === "more"} onClick={() => void run(ws.feedFeedback(f, "more"))}><ThumbsUp className="h-3.5 w-3.5" /></IconButton>
        <IconButton label="Less like this" active={f.feedback === "less"} onClick={() => void run(ws.feedFeedback(f, "less"))}><ThumbsDown className="h-3.5 w-3.5" /></IconButton>
        <IconButton label="Dismiss" onClick={() => void run(ws.dismissFeedItem(f))}><X className="h-3.5 w-3.5" /></IconButton>
      </div>
    </article>
  );
}
