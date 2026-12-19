import { Suspense, useState, useRef, useCallback, useMemo, useEffect, useLayoutEffect, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { Upload, X, Sparkles, MessageSquare, Hash, Loader2, Copy, Clapperboard, Paperclip, Camera, SendHorizontal, CornerDownRight } from "lucide-react";
import {
  ArchiveSaveError,
  agoText,
  findRecentDuplicates,
  inboxNotes,
  splitInboxItems,
  type ArchiveBlock,
} from "@/lib/archive-data";
import { isTypeTag, mergeTags, normaliseTag, parseInlineTags } from "@/lib/archive-tags";
import { aiTooLong } from "@/lib/archive-ai";
import { invokeFunction } from "@/lib/function-error";
import { isPinUrl, socialNoteContent, socialVideoUrl } from "@/lib/social-video";
import { fetchSocialNote } from "@/lib/social-video-fetch";
import { savePendingShares } from "@/lib/share-target";
import { CREDENTIAL_MESSAGE, looksLikeCredential } from "@/lib/credential-check";
import { formatHotkey, matchesHotkey } from "@/lib/hotkeys";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useArchiveComposer } from "@/hooks/useArchiveComposer";
import { lazyModule } from "@/lib/lazy-module";
import { fetchNoteAI, useArchiveAI } from "./ArchiveAIProvider";
import type { TagSuggestionListHandle } from "./TagSuggestionList";
import ArchiveStream from "./ArchiveStream";
import ArchiveEditModal from "./ArchiveEditModal";
import NoteReader, { readerRequest, type ReaderRequest } from "./NoteReader";
import { deleteWithUndo } from "./pending-deletes";
import { cardView } from "./archive-index";
import { enterAction, isLongDraft, streamTitle, toAscending } from "./stream-model";
import { useLinkAutocomplete } from "./LinkAutocomplete";
import { useArchiveLinks } from "@/hooks/useArchiveLinks";
import { useAlreadyHave } from "@/hooks/useAlreadyHave";
import { withRelatedLink } from "@/lib/related-notes";
import AlreadyHaveLine from "./AlreadyHaveLine";
import StreamEcho, { useEchoCount } from "./StreamEcho";
import { linkFor, linkLabel, plainLinks, splitReplies, withReplies } from "@/lib/archive-links";

// The strip after a send: fetched when the box is first used, so it is in before the first send ends.
const TagSuggestionList = lazyModule(() => import("./TagSuggestionList"));

/**
 * The Strumień (the Archive's Inbox): every note as a message in a channel,
 * newest at the bottom, with the composer docked under it. Enter sends a short
 * note; a long one (or one with a blank line) takes Ctrl+Enter. A picture
 * pasted or dropped into the empty box is sent at once as its own note. A
 * text with "---" lines asks once whether it is one note or several (the last
 * answer is the default); #tags in the text become the note's tags and stay
 * in the text; what was sent word for word in the last ten minutes asks first.
 * Quiet: the message appearing is the receipt, a failure says so under the
 * box and keeps the text. Clean and Prompt open the AI preview; nothing
 * replaces the text unseen.
 */

interface Props {
  addBlocks: (b: Partial<ArchiveBlock>[]) => Promise<ArchiveBlock[] | unknown>;
  existingTags?: string[];
  /** The Archive's notes, newest first, without the ones deleted with their Undo still open. */
  blocks: readonly ArchiveBlock[];
  loading?: boolean;
  updateBlock: (id: string, updates: Partial<ArchiveBlock>) => Promise<unknown>;
  deleteBlock: (id: string) => Promise<boolean>;
  selectedIds: ReadonlySet<string>;
  toggleSelect: (id: string) => void;
  /** "Szukaj znaczeniowo w Bibliotece" from the stream's find field. */
  onSearchLibrary?: (q: string) => void;
}

const IMAGE_URL_REGEX = /\[image\]\s*(https?:\/\/[^\s]+)/g;

const DRAFT_KEY = "archive-inbox-draft";
/** "one" or "many": the last answer to "1 note or N notes?". */
const SPLIT_KEY = "archive-inbox-split";
/** The composer grows up to this many lines, then scrolls. */
const MAX_ROWS = 10;
/** Room kept under the stream (the page's own margin). */
const BOTTOM_GAP_PX = 12;

type BusyAction = "clean" | "prompt" | "tag" | "save" | "video" | null;

/** The decision a send is waiting for, shown over the box. */
type Pending =
  | { kind: "split"; parts: number }
  | { kind: "dup"; contents: string[]; dups: { index: number; savedAt: string }[] }
  | null;

const readSplit = (): "one" | "many" => {
  try {
    return localStorage.getItem(SPLIT_KEY) === "many" ? "many" : "one";
  } catch {
    return "one";
  }
};

const isTouch = () => typeof window !== "undefined" && !!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches;

const notesWord = (n: number) => (n === 1 ? "notatka" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "notatki" : "notatek");

/** The stream's height: from where it starts to the bottom of the window, so the page itself does not scroll. */
function useFillHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      setHeight(Math.max(420, Math.round(vh - top - BOTTOM_GAP_PX)));
      setWidth(el.clientWidth);
    };
    measure();
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, []);
  return { ref, height, width };
}

const ArchiveStreamView = ({ addBlocks, existingTags = [], blocks, loading = false, updateBlock, deleteBlock, selectedIds, toggleSelect, onSearchLibrary }: Props) => {
  const hotkeys = useHotkeys();
  const ai = useArchiveAI();
  const [text, setText] = useState(() => {
    try { return localStorage.getItem(DRAFT_KEY) || ""; } catch { return ""; }
  });
  const textRef = useRef(text);
  textRef.current = text;
  const [busy, setBusy] = useState<BusyAction>(null);
  const [showPromptInput, setShowPromptInput] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [splitDefault, setSplitDefault] = useState<"one" | "many">(readSplit);
  /** A send that failed: the text is still in the box, "Ponów" tries again. */
  const [sendFailed, setSendFailed] = useState<string | null>(null);
  // What was just sent: the suggestion strip's notes, shown under the last of them.
  const [justSaved, setJustSaved] = useState<ArchiveBlock[] | null>(null);
  const stripRef = useRef<TagSuggestionListHandle>(null);
  // Sent from here this session, newest first: "already saved" works before the list has caught up.
  const savedHere = useRef<Pick<ArchiveBlock, "content" | "created_at">[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** Bumped on each own send: the stream goes to the bottom. */
  const [snap, setSnap] = useState(0);
  const [reading, setReading] = useState<ReaderRequest | null>(null);
  const [editBlock, setEditBlock] = useState<ArchiveBlock | null>(null);
  // "Odpowiedz": the notes this one answers. On send each becomes a "↪ [[…]]" line at its top.
  const links = useArchiveLinks();
  const [replyTo, setReplyTo] = useState<string[]>([]);
  const replyRef = useRef(replyTo);
  replyRef.current = replyTo;
  const already = useAlreadyHave();
  const linksRef = useRef(links);
  linksRef.current = links;
  /** The draft's notes with the reply lines in front (the notes answered that still exist). */
  const asReply = useCallback((content: string) => {
    const index = linksRef.current;
    if (!index || !replyRef.current.length) return content;
    const lines = replyRef.current.map((id) => index.byId.get(id)).filter((b): b is ArchiveBlock => !!b).map((b) => linkFor(index, b));
    return withReplies(content, lines);
  }, []);
  const fill = useFillHeight();
  const [touch] = useState(isTouch);
  // A phone's box is narrow: the tools go under it and a short placeholder keeps it one line high.
  const narrow = (fill.width ?? 640) < 640;

  useEffect(() => {
    const focus = () => {
      if (!document.documentElement.dataset.focusInbox || !textareaRef.current) return;
      delete document.documentElement.dataset.focusInbox;
      textareaRef.current.focus();
    };
    focus();
    window.addEventListener("mf:open-inbox", focus);
    return () => window.removeEventListener("mf:open-inbox", focus);
  }, []);

  const processing = busy !== null;
  const items = useMemo(() => splitInboxItems(text), [text]);
  const hasText = text.trim().length > 0;
  const videoUrl = useMemo(() => socialVideoUrl(text), [text]);
  const long = isLongDraft(text);

  const updateText = useCallback((val: string) => {
    setText(val);
    textRef.current = val;
    try { localStorage.setItem(DRAFT_KEY, val); } catch { /* private mode */ }
  }, []);

  // A changed text is a new question.
  useEffect(() => setPending(null), [text]);

  // The box grows with the text, one to ten lines.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const line = parseFloat(getComputedStyle(el).lineHeight) || 22;
    el.style.height = `${Math.min(el.scrollHeight, line * MAX_ROWS + 12)}px`;
  }, [text, narrow]);

  const clearDraft = () => updateText("");

  const getSelection = () => {
    const el = textareaRef.current;
    if (!el) return null;
    const { selectionStart: start, selectionEnd: end } = el;
    if (start === end) return null;
    return { start, end, value: text.slice(start, end) };
  };

  // Pictures already in the draft, as thumbnails over the box.
  const imageUrls = useMemo(() => {
    const urls: string[] = [];
    let match;
    const regex = new RegExp(IMAGE_URL_REGEX.source, "g");
    while ((match = regex.exec(text)) !== null) urls.push(match[1]);
    return urls;
  }, [text]);

  /** One line into the draft at the caret, on a line of its own. */
  const insertLine = useCallback((line: string) => {
    const el = textareaRef.current;
    const current = textRef.current;
    if (el) {
      const start = el.selectionStart;
      const before = current.slice(0, start);
      const after = current.slice(start);
      const prefix = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
      const suffix = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
      updateText(before + prefix + line + suffix + after);
    } else {
      updateText(current ? current + "\n" + line : line);
    }
  }, [updateText]);

  /** A note straight from a picture (the box was empty): saved now, no question asked. */
  const sendNow = useCallback(async (picture: string) => {
    const content = asReply(picture);
    const saved = await addBlocks([{ title: streamTitle(picture), content, pillars: [], directions: [], tags: [] }]);
    savedHere.current = [{ content, created_at: new Date().toISOString() }, ...savedHere.current].slice(0, 50);
    setReplyTo([]);
    setSnap((n) => n + 1);
    return saved;
  }, [addBlocks, asReply]);

  const composer = useArchiveComposer({ insertLine, sendNow, isEmpty: () => !textRef.current.trim() });
  const autocomplete = useLinkAutocomplete({ textareaRef, setText: updateText, side: "top" });
  const { setError } = composer;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // ---- Video -> note ----

  /** A reel's link (and his words around it) becomes a note: key points, transcript, cover. */
  const handleVideo = () => {
    if (videoUrl && !busy) void saveVideo(text, videoUrl, true);
  };

  /**
   * Save `source` (a reel's link and any words around it) as a note with key
   * points and transcript. From the box (`fromDraft`) the box clears on
   * success; from a share, a failed transcript still saves the link as it is.
   */
  const saveVideo = async (source: string, url: string, fromDraft: boolean) => {
    setBusy("video");
    setError(null);
    let inserting = false;
    const pin = isPinUrl(url);
    const comment = source.replace(url, "").trim();
    try {
      const n = await fetchSocialNote(url);
      inserting = true;
      await addBlocks([{ title: n.title, content: socialNoteContent(n, comment), source_url: n.url, pillars: [], directions: [], tags: mergeTags([], parseInlineTags(comment)) }]);
      if (fromDraft) clearDraft();
      setSnap((s) => s + 1);
    } catch (e) {
      if (inserting && !fromDraft) throw e;
      const reason = e instanceof Error && e.message ? `: ${e.message}` : ".";
      if (fromDraft) setError(`${pin ? "Nie udało się zapisać pinu" : "Nie udało się przepisać wideo"}${reason}`);
      else {
        await addBlocks([{ title: streamTitle(source), content: source, source_url: url, pillars: [], directions: [], tags: mergeTags([], parseInlineTags(source)) }]);
        setError(pin ? "Zapisano sam link, bez obrazka." : "Zapisano sam link, bez transkryptu.");
      }
    } finally {
      setBusy(null);
    }
  };

  const [shareFailed, setShareFailed] = useState(false);
  const retryShare = () => {
    setShareFailed(false);
    void savePendingShares(async shared => {
      const url = socialVideoUrl(shared);
      if (url) return saveVideo(shared, url, false);
      setBusy("save");
      try {
        await addBlocks([{ title: streamTitle(shared), content: shared, pillars: [], directions: [],
          tags: mergeTags([], parseInlineTags(shared)) }]);
        setSnap((s) => s + 1);
      } finally { setBusy(null); }
    }).catch(() => setShareFailed(true));
  };
  useEffect(() => { retryShare(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Send ----

  const writeNotes = async (contents: string[]) => {
    if (!contents.length) return;
    setBusy("save");
    setPending(null);
    setSendFailed(null);
    setError(null);
    const now = new Date();
    const notes: Partial<ArchiveBlock>[] = contents.map((content) => ({
      // A reply's title is its own words, not the "↪" lines.
      title: streamTitle(plainLinks(splitReplies(content).body), now),
      content,
      pillars: [],
      directions: [],
      // The #tags he wrote, read with the tag rules (one type at most: the last one written); the text keeps them.
      tags: mergeTags([], parseInlineTags(content)),
    }));
    try {
      const saved = ((await addBlocks(notes)) as ArchiveBlock[] | undefined) ?? [];
      savedHere.current = [...contents.map((content) => ({ content, created_at: now.toISOString() })), ...savedHere.current].slice(0, 50);
      clearDraft();
      setReplyTo([]);
      setSnap((n) => n + 1);
      if (Array.isArray(saved) && saved.length) {
        setJustSaved(saved);
        // "Masz już": the notes nearest what was just written, once its embedding is in.
        const sent = saved.map((b) => b?.id).filter((x): x is string => !!x);
        for (const id of sent.slice(-3)) already.track(id, sent);
      }
    } catch (e) {
      // A failed send never loses the text: what did not make it stays in the box.
      const done = e instanceof ArchiveSaveError ? e.saved : 0;
      if (done > 0) {
        // Without the reply lines: the chips over the box still hold them.
        updateText(contents.slice(done).map((c) => splitReplies(c).body).join("\n\n---\n\n"));
        setSnap((n) => n + 1);
      }
      setSendFailed(done > 0 ? `Zapisano ${done} z ${contents.length}, reszta została w polu.` : "Nie zapisano.");
    }
    setBusy(null);
    textareaRef.current?.focus();
  };

  /** Send with the split decided: checks for a just-sent twin first, unless told to send anyway. */
  const saveAs = (split: boolean, force = false) => {
    const contents = inboxNotes(textRef.current, split).map(asReply);
    if (!contents.length) return;
    if (!force) {
      const now = Date.now();
      const seen = new Map<number, string>();
      for (const d of [...findRecentDuplicates(contents, savedHere.current, now), ...findRecentDuplicates(contents, blocks, now)]) {
        if (!seen.has(d.index)) seen.set(d.index, d.savedAt);
      }
      if (seen.size) {
        setPending({ kind: "dup", contents, dups: [...seen].map(([index, savedAt]) => ({ index, savedAt })).sort((a, b) => a.index - b.index) });
        return;
      }
    }
    void writeNotes(contents);
  };

  const chooseSplit = (choice: "one" | "many") => {
    setSplitDefault(choice);
    try { localStorage.setItem(SPLIT_KEY, choice); } catch { /* private mode */ }
    saveAs(choice === "many");
  };

  /** Send (the button, Enter, Ctrl+Enter). Pressed again while a question is open, it takes the default answer. */
  const handleSave = () => {
    if (!hasText || processing) return;
    if (pending?.kind === "split") return chooseSplit(splitDefault);
    if (pending?.kind === "dup") return void writeNotes(pending.contents);
    // A pin is only worth saving with its picture: sending fetches it (no separate button).
    if (items.length === 1 && videoUrl && isPinUrl(videoUrl)) { handleVideo(); return; }
    if (items.length > 1) {
      setPending({ kind: "split", parts: items.length });
      return;
    }
    saveAs(false);
  };

  // ---- AI on the draft: always through the preview ----

  /** A function's own words for what went wrong, under the box. */
  const showError = (e: unknown, fallback: string) => {
    console.error(e);
    setError(e instanceof Error && e.message ? e.message : fallback);
  };

  const runOnDraft = (action: "clean" | "prompt", prompt?: string) => {
    if (!hasText || processing) return;
    if (!ai) { setError("Podgląd AI nie jest tu dostępny."); return; }
    const sel = getSelection();
    const snapshot = textRef.current;
    const target = sel ? sel.value : snapshot;
    if (!target.trim()) return;
    const tooLong = aiTooLong(action, target);
    if (tooLong) { setError(tooLong); return; }
    // All of what would be sent is read (the length was checked above).
    if (looksLikeCredential(target)) { setError(CREDENTIAL_MESSAGE); return; }
    setError(null);
    ai.preview({
      action,
      subject: sel ? "the selected text" : "Inbox draft",
      original: target,
      fetch: () => fetchNoteAI(action, target, "", prompt),
      replaceLabel: "Use this text",
      replace: async (result) => {
        if (textRef.current !== snapshot) {
          setError("Tekst zmienił się w międzyczasie, więc niczego nie podmieniono.");
          return false;
        }
        const next = sel ? snapshot.slice(0, sel.start) + result + snapshot.slice(sel.end) : result;
        updateText(next);
        toast(sel ? "Zaznaczenie podmienione" : "Tekst podmieniony", {
          action: { label: "Cofnij", onClick: () => { if (textRef.current === next) updateText(snapshot); } },
        });
        window.setTimeout(() => textareaRef.current?.focus(), 0);
        return true;
      },
    });
  };

  const handleAIByPrompt = () => {
    if (!customPrompt.trim()) return;
    runOnDraft("prompt", customPrompt.trim());
    setShowPromptInput(false);
    setCustomPrompt("");
  };

  // AI Tag: appends #tags at the end of each part, in the text (they become the note's tags on send).
  const handleAITag = async () => {
    if (!hasText || processing) return;
    const sel = getSelection();
    const snapshot = textRef.current;
    const target = sel ? sel.value : snapshot;
    if (!target.trim()) return;
    setBusy("tag");
    setError(null);
    try {
      const targetItems = splitInboxItems(target);
      const data = await invokeFunction<{ tags?: string[][] }>("ai-suggest-tags", { items: targetItems, existingTags });
      const suggested: string[][] = data?.tags || [];
      let added = 0;
      const tagged = targetItems.map((item, i) => {
        const already = new Set(parseInlineTags(item));
        // Topic tags only: a type is one tag a note carries at most once, offered by the strip after a send.
        const fresh = (suggested[i] || [])
          .map(normaliseTag)
          .filter((t, idx, arr) => t && !isTypeTag(t) && !already.has(t) && arr.indexOf(t) === idx);
        added += fresh.length;
        return fresh.length ? `${item} ${fresh.map((t) => `#${t}`).join(" ")}` : item;
      });
      if (added === 0) {
        setError("Brak nowych tagów do dodania.");
      } else if (textRef.current !== snapshot) {
        setError("Tekst zmienił się w międzyczasie, więc tagów nie dodano.");
      } else {
        const result = tagged.length > 1 ? tagged.join("\n\n---\n\n") : tagged[0];
        const next = sel ? snapshot.slice(0, sel.start) + result + snapshot.slice(sel.end) : result;
        updateText(next);
      }
    } catch (e) { showError(e, "Tagowanie AI nie zadziałało."); }
    setBusy(null);
  };

  // Keys, scoped to the box; the AI ones are set in Settings -> Keybinds.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    // The [[ list, while it is open, has the arrows, Enter, Tab and Esc.
    if (autocomplete.onKeyDown(e)) return;
    const ev = e.nativeEvent;
    if (matchesHotkey(ev, hotkeys.inboxSave)) { e.preventDefault(); handleSave(); return; }
    if (matchesHotkey(ev, hotkeys.inboxTags)) { e.preventDefault(); void handleAITag(); return; }
    if (matchesHotkey(ev, hotkeys.inboxClean)) { e.preventDefault(); runOnDraft("clean"); return; }
    if (matchesHotkey(ev, hotkeys.inboxPrompt)) { e.preventDefault(); setShowPromptInput((v) => !v); return; }
    if (e.key === "Escape") {
      // One thing at a time: the open question, then the suggestions, then the reply.
      if (pending) { e.preventDefault(); setPending(null); return; }
      if (justSaved) { e.preventDefault(); stripRef.current?.dismiss(); return; }
      if (replyTo.length && !textRef.current.trim()) { e.preventDefault(); setReplyTo([]); return; }
    }
    // The box is empty right after a send: Enter takes the suggested tags (once there are some to take).
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && justSaved && !textRef.current.trim() && stripRef.current?.hasChips()) {
      e.preventDefault();
      stripRef.current?.acceptAll();
      return;
    }
    if (enterAction(ev, textRef.current, touch) === "send") {
      e.preventDefault();
      handleSave();
    }
  };

  // ---- Messages ----

  const openNote = useCallback((b: ArchiveBlock) => setReading(readerRequest(b, toAscending(blocks))), [blocks]);
  const starNote = useCallback((b: ArchiveBlock) => void updateBlock(b.id, { is_starred: !b.is_starred }), [updateBlock]);
  const deleteNote = useCallback((b: ArchiveBlock) => deleteWithUndo([b.id], deleteBlock, { label: cardView(b).title }), [deleteBlock]);
  const lastSaved = justSaved?.[justSaved.length - 1]?.id ?? null;
  // "Masz już" under the notes sent this session; "↪" writes the link into the sent note.
  const linkAlready = useCallback((id: string, target: ArchiveBlock) => {
    const index = linksRef.current;
    const note = index?.byId.get(id);
    if (!index || !note) return;
    void updateBlock(id, { content: withRelatedLink(note.content ?? "", linkFor(index, target)) });
  }, [updateBlock]);
  const { map: alreadyMap, dismiss: dismissAlready } = already;
  const below = useMemo(() => {
    if (!alreadyMap.size) return undefined;
    const m = new Map<string, ReactNode>();
    for (const [id, rows] of alreadyMap) {
      m.set(id, <AlreadyHaveLine id={id} rows={rows} onOpen={openNote} onLink={(t) => linkAlready(id, t)} onDismiss={() => dismissAlready(id)} />);
    }
    return m;
  }, [alreadyMap, dismissAlready, openNote, linkAlready]);
  const [echoCount, setEchoCount] = useEchoCount();
  const replyNote = useCallback((b: ArchiveBlock) => {
    setReplyTo((ids) => (ids.includes(b.id) ? ids : [...ids, b.id]));
    textareaRef.current?.focus();
  }, []);

  const actionBtn =
    "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-all duration-200 disabled:opacity-35 disabled:pointer-events-none";
  const iconBtn =
    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground disabled:opacity-35 disabled:pointer-events-none";
  const choiceBtn = (on: boolean) =>
    `${actionBtn} ${on ? "font-semibold text-primary-foreground border-transparent bg-primary/85 hover:bg-primary" : "text-foreground border-white/15 bg-white/[0.04] hover:bg-white/[0.08]"}`;

  const dupCount = pending?.kind === "dup" ? pending.dups.length : 0;
  const dupAll = pending?.kind === "dup" && dupCount === pending.contents.length;
  const sendKey = hotkeys.inboxSave ? formatHotkey(hotkeys.inboxSave) : "Ctrl+Enter";
  const hint = touch ? null : long ? `${sendKey} wyślij · Enter nowa linia` : `Enter wyślij · Shift+Enter nowa linia`;

  // The attach buttons and the AI menu: in the box's row, or on a phone in the row under it (the text gets the width).
  const attachTools = (
    <>
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={composer.uploading}
        title="Załącz plik (PDF, dokument, audio, wideo, do 25 MB). Obrazy zostają obrazami."
        aria-label="Załącz plik"
        className={iconBtn}
      >
        {composer.uploading ? <Loader2 size={15} className="animate-spin" /> : <Paperclip size={15} />}
      </button>
      <button
        type="button"
        onClick={() => cameraInputRef.current?.click()}
        disabled={composer.uploading}
        title="Zrób zdjęcie"
        aria-label="Zrób zdjęcie"
        className={iconBtn}
      >
        <Camera size={15} />
      </button>
    </>
  );
  const aiMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onPointerEnter={ai?.preload}
          disabled={!hasText || processing}
          title="AI: wyczyść, otaguj, własne polecenie"
          aria-label="AI"
          className={iconBtn}
        >
          {busy === "clean" || busy === "tag" || busy === "prompt" ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-[200px]">
        <DropdownMenuItem onSelect={() => runOnDraft("clean")} disabled={ai?.busy}>
          <Sparkles className="mr-2 h-3.5 w-3.5" /> Wyczyść
          {hotkeys.inboxClean && <span className="ml-auto pl-3 text-[10px] text-muted-foreground">{formatHotkey(hotkeys.inboxClean)}</span>}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void handleAITag()}>
          <Hash className="mr-2 h-3.5 w-3.5" /> Dodaj tagi
          {hotkeys.inboxTags && <span className="ml-auto pl-3 text-[10px] text-muted-foreground">{formatHotkey(hotkeys.inboxTags)}</span>}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setShowPromptInput(true)} disabled={ai?.busy}>
          <MessageSquare className="mr-2 h-3.5 w-3.5" /> Własne polecenie…
          {hotkeys.inboxPrompt && <span className="ml-auto pl-3 text-[10px] text-muted-foreground">{formatHotkey(hotkeys.inboxPrompt)}</span>}
        </DropdownMenuItem>
        {videoUrl && !isPinUrl(videoUrl) && (
          <DropdownMenuItem onSelect={handleVideo}>
            <Clapperboard className="mr-2 h-3.5 w-3.5" /> Przepisz wideo
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div
      ref={fill.ref}
      style={fill.height ? { height: fill.height } : undefined}
      className="relative flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-background/40"
      {...composer.dropProps}
    >
      {composer.dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/50 bg-primary/10 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 text-primary">
            <Upload size={28} />
            <span className="text-sm font-semibold">{hasText ? "Upuść, żeby dodać do tekstu" : "Upuść, żeby od razu zapisać"}</span>
          </div>
        </div>
      )}

      <ArchiveStream
        blocks={blocks}
        loading={loading}
        selectedIds={selectedIds}
        onSelect={toggleSelect}
        onSearchLibrary={onSearchLibrary}
        onOpen={openNote}
        onEdit={setEditBlock}
        onStar={starNote}
        onDelete={deleteNote}
        onReply={replyNote}
        echoCount={echoCount}
        onEchoCount={setEchoCount}
        snap={snap}
        afterId={lastSaved}
        below={below}
        after={justSaved ? (
          <Suspense
            fallback={
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Szukam podobnych notatek…
              </p>
            }
          >
            <TagSuggestionList handle={stripRef} notes={justSaved} onClose={() => setJustSaved(null)} />
          </Suspense>
        ) : undefined}
      />

      {/* "Z archiwum": one old note, just above the composer. */}
      <StreamEcho blocks={blocks} count={echoCount} onOpen={openNote} onReply={replyNote} onDelete={deleteNote} />

      {/* The composer, docked at the bottom. */}
      {/* On a phone the assistant's round button sits in the bottom-right corner: the send button stays clear of it. */}
      <div className="shrink-0 space-y-2 border-t border-white/10 bg-background/70 pl-2 pr-16 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-3">
        {shareFailed && (
          <div role="alert" className="rounded-lg border border-amber-400/30 px-3 py-2 text-xs">
            Nie potwierdzono zapisu udostępnienia. Wciąż czeka w tej karcie; sprawdź Bibliotekę, zanim ponowisz.
            <button disabled={!!busy} className="ml-2 font-semibold text-primary" onClick={retryShare}>Ponów</button>
          </div>
        )}
        {sendFailed && (
          <div role="alert" className="flex items-center gap-2 px-1 text-xs text-destructive">
            <span>{sendFailed}</span>
            <button type="button" className="font-semibold text-primary hover:underline" onClick={handleSave} disabled={!hasText || processing}>Ponów</button>
            <button type="button" className="ml-auto text-muted-foreground hover:text-foreground" onClick={() => setSendFailed(null)} aria-label="Zamknij"><X size={13} /></button>
          </div>
        )}
        {composer.error && (
          <div role="status" className="flex items-center gap-2 px-1 text-xs text-amber-200/90">
            <span className="min-w-0 flex-1">{composer.error}</span>
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setError(null)} aria-label="Zamknij"><X size={13} /></button>
          </div>
        )}
        {busy === "video" && (
          <p role="status" className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {videoUrl && isPinUrl(videoUrl) ? "Zapisuję pin…" : "Przepisuję wideo…"}
          </p>
        )}

        {/* What a send is waiting for: never a dialog, the box stays usable. */}
        {pending?.kind === "split" && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs" role="group" aria-label="Jedna notatka czy kilka">
            <span className="min-w-0 flex-1 basis-56 text-muted-foreground">
              Ten tekst ma {pending.parts} części rozdzielone liniami <code className="text-foreground">---</code>. Zapisać jako:
            </span>
            <button type="button" onClick={() => chooseSplit("one")} className={choiceBtn(splitDefault === "one")}>
              1 notatka
            </button>
            <button type="button" onClick={() => chooseSplit("many")} className={choiceBtn(splitDefault === "many")}>
              {pending.parts} {notesWord(pending.parts)}
            </button>
            <button type="button" onClick={() => setPending(null)} className="px-1 text-muted-foreground hover:text-foreground" aria-label="Anuluj">
              <X size={14} />
            </button>
            <span className="w-full text-[10px] text-muted-foreground/70">{sendKey} jeszcze raz wybiera podświetloną (ostatni wybór) · Esc anuluje</span>
          </div>
        )}
        {pending?.kind === "dup" && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs" role="alert">
            <Copy size={14} className="shrink-0 text-amber-300" aria-hidden />
            <span className="min-w-0 flex-1 basis-56 text-amber-100">
              {pending.contents.length === 1
                ? `To już jest zapisane (${agoText(pending.dups[0].savedAt)}).`
                : `${dupCount} z ${pending.contents.length} notatek zapisano już w ostatnich 10 minutach.`}
            </span>
            <button type="button" onClick={() => void writeNotes(pending.contents)} className={choiceBtn(false)}>
              Zapisz mimo to
            </button>
            {!dupAll && (
              <button
                type="button"
                onClick={() => {
                  const skip = new Set(pending.dups.map((d) => d.index));
                  void writeNotes(pending.contents.filter((_, i) => !skip.has(i)));
                }}
                className={choiceBtn(false)}
              >
                Zapisz tylko nowe ({pending.contents.length - dupCount})
              </button>
            )}
            <button type="button" onClick={() => setPending(null)} className="px-1 text-muted-foreground hover:text-foreground" aria-label="Wróć do edycji">
              <X size={14} />
            </button>
          </div>
        )}

        {showPromptInput && (
          <div className="flex gap-2">
            <Input
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder='np. „Przetłumacz na angielski”, „Pogrupuj według tematu”'
              className="bg-background/50 border-white/10 text-sm flex-1"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAIByPrompt();
                else if (e.key === "Escape") setShowPromptInput(false);
              }}
            />
            <button
              onClick={handleAIByPrompt}
              disabled={!customPrompt.trim() || processing}
              className={`${actionBtn} px-4 font-semibold text-primary-foreground border-transparent bg-primary/85 hover:bg-primary`}
            >
              Uruchom
            </button>
          </div>
        )}

        {items.length > 1 && (
          <p className="px-1 text-[11px] text-muted-foreground">
            {items.length} części rozdzielonych <code>---</code>{splitDefault === "one" ? " (zapisze się jako 1 notatka, chyba że wybierzesz inaczej)" : ""}
          </p>
        )}

        {links && replyTo.some((id) => links.byId.has(id)) && (
          <div className="flex flex-wrap items-center gap-1.5 px-1" aria-label="Odpowiadasz na">
            <span className="text-[11px] text-muted-foreground">Odpowiadasz na:</span>
            {replyTo.map((id) => {
              const b = links.byId.get(id);
              if (!b) return null;
              return (
                <span key={id} className="inline-flex max-w-[16rem] items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] py-0.5 pl-1.5 pr-0.5 text-[12px] text-foreground/85">
                  <CornerDownRight size={11} className="shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate">{linkLabel(b)}</span>
                  <button
                    type="button"
                    onClick={() => setReplyTo((ids) => ids.filter((x) => x !== id))}
                    className="rounded p-0.5 text-muted-foreground hover:bg-white/10 hover:text-foreground"
                    aria-label={`Nie odpowiadaj na: ${linkLabel(b)}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {imageUrls.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {imageUrls.map((url, i) => (
              <div key={i} className="group relative h-14 w-14 overflow-hidden rounded-lg border border-white/10">
                <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
                <button
                  onClick={() => {
                    const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                    const lineRegex = new RegExp(`\\n?\\[image\\]\\s*${escaped}\\n?`, "g");
                    updateText(text.replace(lineRegex, "\n").trim());
                  }}
                  className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity hover:bg-destructive group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                  aria-label="Usuń obraz"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ""; if (list.length) void composer.attachFiles(list); }}
        />
        {/* The phone's camera: opens it straight away; the picture goes like a pasted one. */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ""; if (list.length) void composer.attachFiles(list); }}
        />

        <div className="relative flex items-end gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-1.5 py-1 transition-colors focus-within:border-primary/40">
          {autocomplete.popup}
          {!narrow && attachTools}
          <textarea
            ref={textareaRef}
            value={text}
            rows={1}
            onChange={(e) => { updateText(e.target.value); if (sendFailed) setSendFailed(null); autocomplete.onCaret(); }}
            onSelect={autocomplete.onCaret}
            onPaste={composer.handlePaste}
            onKeyDown={handleKeyDown}
            onFocus={() => void TagSuggestionList.preload()}
            placeholder={narrow ? "Notatka, link, obraz…" : "Napisz notatkę, wklej link albo obraz…"}
            aria-label="Nowa notatka"
            enterKeyHint={touch ? "enter" : "send"}
            className="min-h-[32px] flex-1 resize-none bg-transparent px-1.5 py-1.5 text-sm leading-[22px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />
          {!narrow && aiMenu}
          <button
            type="button"
            onClick={handleSave}
            disabled={!hasText || processing}
            title={`Wyślij (${long || touch ? sendKey : "Enter"})`}
            aria-label="Wyślij"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/85 text-primary-foreground transition-colors hover:bg-primary disabled:bg-white/[0.06] disabled:text-muted-foreground disabled:opacity-60"
          >
            {busy === "save" ? <Loader2 size={15} className="animate-spin" /> : <SendHorizontal size={15} />}
          </button>
        </div>
        <div className="flex items-center gap-3 px-1 text-[10px] text-muted-foreground/55">
          {narrow && <div className="-ml-1 flex items-center gap-0.5">{attachTools}{aiMenu}</div>}
          {videoUrl && !isPinUrl(videoUrl) && (
            <button type="button" onClick={handleVideo} disabled={processing} className="inline-flex items-center gap-1 font-medium text-primary/90 hover:text-primary">
              <Clapperboard size={11} /> Przepisz wideo
            </button>
          )}
          {composer.uploading && <span className="animate-pulse">Wysyłam plik…</span>}
          {hint && <span className="ml-auto hidden sm:inline">{hint}</span>}
        </div>
      </div>

      <NoteReader
        request={reading}
        blocks={blocks as ArchiveBlock[]}
        from="Strumień"
        onClose={() => setReading(null)}
        onEdit={(b) => { setReading(null); setEditBlock(b); }}
        onUpdate={updateBlock}
        onDelete={deleteBlock}
      />
      <ArchiveEditModal
        block={editBlock}
        open={editBlock !== null}
        onClose={() => setEditBlock(null)}
        onSave={updateBlock}
        onDelete={deleteBlock}
        onEditBlock={(b) => setEditBlock(b)}
      />
    </div>
  );
};

export default ArchiveStreamView;
