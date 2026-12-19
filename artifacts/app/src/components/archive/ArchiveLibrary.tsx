import { useState, useMemo, useEffect, useRef, useCallback, useDeferredValue, memo, Suspense, type DragEvent } from "react";
import { Input } from "@/components/ui/input";
import { Link2Off, Download, Upload, FileText, FolderTree as FoldersIcon, Tags, CheckSquare, X, Loader2, LayoutDashboard, Trash2, SlidersHorizontal, ArrowDownUp, List, MoreHorizontal, RefreshCw, Merge } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HUE_SWATCH, type Hue } from "@/lib/image-palette";
import { toast } from "sonner";
import { ARCHIVE_BLOCKS_CHANGED_EVENT, ArchiveSaveError } from "@/lib/archive-data";
import { usePillars, type Pillar } from "@/hooks/usePillars";
import { useUserSettings } from "@/hooks/useUserSettings";
import { useIsMobile } from "@/hooks/use-mobile";
import PillarIcon from "@/components/shared/PillarIcon";
import ChunkErrorBoundary, { reloadIfOnline } from "@/components/ChunkErrorBoundary";
import ArchiveBlockCard, { type CardPress } from "./ArchiveBlockCard";
import ArchiveEditModal from "./ArchiveEditModal";
import ObsidianImportModal from "./ObsidianImportModal";
import VideoSummaryPanel, { type VideoPanelTarget } from "./VideoSummaryPanel";
import type { VideoMatch } from "@/hooks/useArchiveState";
import { useSavedSeedUpdates } from "@/hooks/useForestState";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { ArchiveBlock } from "@/lib/archive-data";
import type { NoteAIAction } from "@/lib/archive-ai";
import { TYPE_INFO, TYPE_TAGS, tagTree, type TypeTag } from "@/lib/archive-tags";
import { todayKey } from "@/lib/today";
import { openGroups } from "./tidy-groups";
import { useArchivePillarsOn } from "@/hooks/useUserSettings";
import { UNTAGGED, cardView, filterLibrary, filterRanked, isLinkOnly, isUntagged, tagStats, type SortMode, type TagStats, type TypeFilter } from "./archive-index";
import { isSmartNote } from "@/lib/smart-note";
import { useRemembered } from "./remembered";
import NoteReader, { preloadNoteReader, readerRequest, type ReaderRequest } from "./NoteReader";
import { canPrefetch, lazyModule, whenIdle } from "@/lib/lazy-module";
import { dialogOpen, isShortcutKey, isTypingTarget } from "./keyboard";
import { deleteWithUndo, usePendingDeletes } from "./pending-deletes";
import { ARM_MS, type Armed } from "./DeleteConfirm";
import { neighbourAfterRemoval } from "./reader-model";
import { NOTE_DRAG_TYPE, addToFolder, folderLabel, moveToFolder, removeFromFolder } from "./folder-ops";
import { applyWithUndo, useSavedFolders } from "./folder-store";
import { TYPE_CHIP, TYPE_ICONS, keyedPillars, tagText } from "./TagChips";
import { usePillarToggle } from "./pillar-toggle";
import { noteSensitivity, textFingerprint } from "@/lib/sensitive-scan";
import DateFilterRow from "@/components/shared/DateFilterRow";
import { ALL_DATES, DATE_PRESETS, filterByDate, isDateFiltered, type DateFilter } from "@/lib/date-filter";
import { noteToItems, toBitwardenCsv } from "@/lib/bitwarden-export";
import { useAuth } from "@/hooks/useAuth";
import { blockImageIndex, useImageMeta } from "@/hooks/useImageMeta";
import ColorFilterRow from "@/components/shared/ColorFilterRow";
const ArchiveTrash = lazyModule(() => import("./ArchiveTrash"));
const TidyTagsDialog = lazyModule(() => import("./TidyTagsDialog"));

// The peek and the tag queue render notes with the reader's Markdown renderer: code-split, fetched on idle.
const ArchivePeek = lazyModule(() => import("./ArchivePeek"));
const ArchiveTagQueue = lazyModule(() => import("./ArchiveTagQueue"));
// The folder tree only with Folders on (off unless he turns it on).
const FolderTree = lazyModule(() => import("./FolderTree"));
const preloadPeek = () => {
  void ArchivePeek.preload();
  preloadNoteReader();
};

interface Props {
  blocks: ArchiveBlock[];
  loading: boolean;
  updateBlock: (id: string, u: Partial<ArchiveBlock>) => Promise<unknown>;
  deleteBlock: (id: string) => Promise<unknown>;
  /** The list again, after notes came back from the Trash. */
  onTrashRestored?: () => void;
  addBlocks: (blocks: Partial<ArchiveBlock>[]) => Promise<unknown>;
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  /** Replace the selection at once (a Shift range, Ctrl+A, Esc); without it the Library toggles one id at a time. */
  setSelection?: (ids: Set<string>) => void;
  semanticSearch: (query: string) => Promise<ArchiveBlock[]>;
  /** Search that also returns matching video summaries; used for Smart search when given. */
  searchArchive?: (query: string) => Promise<{ blocks: ArchiveBlock[]; videos: VideoMatch[] }>;
  embedAll: () => Promise<any>;
  onPlant?: (block: ArchiveBlock) => void;
  /**
   * One note's AI action from the peek (the Archive's flow through the
   * preview). Without it the peek runs Shorten, Expand and Clean itself.
   */
  onAIAction?: (block: ArchiveBlock, action: NoteAIAction) => void;
  /**
   * Opening a note in the full reader. Gets the note and the whole list in
   * the order shown, the current search, filters and sort applied, so a
   * reader can step to the previous and next note. Without it the Library's
   * own reader opens.
   */
  onOpen?: (block: ArchiveBlock, list: ArchiveBlock[]) => void;
}

/** Cards rendered at first, and added each time the end of the list comes near. */
/** Meaning search starts at this many characters. */
const MEANING_MIN_CHARS = 3;
/** Notes found only by meaning need this similarity (0-1) to be listed; tune with real notes. */
const RELATED_MIN = 0.35;
const RELATED_MAX = 12;
const CARDS_PAGE = 40;
/** Tags the filter row shows before "+N more". */
const TAG_ROW = 12;

/** One Smart search's answer, kept for a switch to another sub-tab and back. */
interface SemanticHits {
  query: string;
  blocks: ArchiveBlock[];
  videos: VideoMatch[];
  scores: Record<string, number>;
}

const announceChanged = () => window.dispatchEvent(new CustomEvent(ARCHIVE_BLOCKS_CHANGED_EVENT));

/**
 * A row of filter chips: on a phone one line that scrolls sideways (the four
 * rows wrapped took more than a screen above the first note), wrapped from sm.
 */
const SORT_LABELS: Record<SortMode, string> = { newest: "Newest", oldest: "Oldest", az: "A-Z" };
const dateFilterLabel = (f: DateFilter) =>
  f.preset === "custom" ? `${f.from ?? "…"} – ${f.to ?? "…"}` : DATE_PRESETS.find((p) => p.id === f.preset)?.label ?? "Date";

const FILTER_ROW = "flex items-center gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&>*]:shrink-0 sm:flex-wrap sm:overflow-visible";

/** The pillar filter row; its own component so typing in the search does not re-render it. */
const PillarFilter = memo(function PillarFilter({ pillars, value, onChange }: { pillars: Pillar[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <div className={FILTER_ROW}>
      <button
        onClick={() => onChange(null)}
        className={`text-[11px] px-2.5 py-1 rounded-full font-semibold transition-colors ${!value ? "gradient-purple text-primary-foreground" : "bg-muted/40 text-muted-foreground"}`}
      >
        All
      </button>
      {pillars.map((p) => (
        <button
          key={p.id}
          onClick={() => onChange(value === p.id ? null : p.id)}
          className="text-[11px] px-2.5 py-1 rounded-full font-semibold transition-colors flex items-center gap-1"
          style={{
            backgroundColor: value === p.id ? p.color : p.color + "18",
            color: value === p.id ? "#fff" : p.color,
          }}
        >
          <PillarIcon icon={p.icon} iconUrl={p.iconUrl} size={14} className="inline-block" /> {p.name}
        </button>
      ))}
    </div>
  );
});

/** His eight types as a filter row, with how many notes each holds. */
const TypeFilterRow = memo(function TypeFilterRow({ stats, value, onChange }: { stats: TagStats; value: TypeFilter | null; onChange: (t: TypeFilter | null) => void }) {
  return (
    <div className={FILTER_ROW} role="group" aria-label="Filter by type">
      <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Type</span>
      {TYPE_TAGS.map((t) => {
        const Icon = TYPE_ICONS[t];
        const n = stats.types.get(t) ?? 0;
        const on = value === t;
        if (n === 0 && !on) return null;
        return (
          <button
            key={t}
            type="button"
            onClick={() => onChange(on ? null : t)}
            aria-pressed={on}
            title={`${TYPE_INFO[t].hint} (${n})`}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              on ? "border border-sky-300 bg-sky-400/30 text-sky-100 uppercase tracking-wide" : `${TYPE_CHIP} ${n === 0 ? "opacity-45" : "hover:bg-sky-400/20"}`
            }`}
          >
            <Icon className="h-3 w-3" aria-hidden /> {TYPE_INFO[t].label}
            <span className="tabular-nums opacity-70">{n}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => onChange(value === "none" ? null : "none")}
        aria-pressed={value === "none"}
        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${value === "none" ? "bg-muted text-foreground" : "bg-muted/40 text-muted-foreground hover:text-foreground"}`}
        title="Notes without a type"
      >
        No type <span className="tabular-nums opacity-70">{stats.untyped}</span>
      </button>
    </div>
  );
});

/** His tags as a filter row (when the folder tree is off): the most used first, the rest behind "+N more". */
const TagFilterRow = memo(function TagFilterRow({ stats, value, onChange }: { stats: TagStats; value: string | null; onChange: (t: string | null) => void }) {
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => [...stats.counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pl")), [stats.counts]);
  if (sorted.length === 0 && stats.untagged === 0) return null;
  const head = all ? [...sorted].sort((a, b) => a[0].localeCompare(b[0], "pl")) : sorted.slice(0, TAG_ROW);
  const activeHidden = value && value !== UNTAGGED && !head.some(([t]) => t === value);
  const chip = (on: boolean) => `max-w-[14rem] truncate rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${on ? "gradient-purple text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:text-foreground"}`;
  return (
    <div className={FILTER_ROW} role="group" aria-label="Filter by tag">
      <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Tags</span>
      <button type="button" onClick={() => onChange(value === UNTAGGED ? null : UNTAGGED)} aria-pressed={value === UNTAGGED} className={chip(value === UNTAGGED)} title="Notes in no folder">
        Untagged <span className="tabular-nums opacity-70">{stats.untagged}</span>
      </button>
      {activeHidden && (
        <button type="button" onClick={() => onChange(null)} aria-pressed className={chip(true)} title={`#${value}: press to show every note`}>
          {tagText(value!)} ✕
        </button>
      )}
      {head.map(([t, n]) => (
        <button key={t} type="button" onClick={() => onChange(value === t ? null : t)} aria-pressed={value === t} className={chip(value === t)} title={`#${t}`}>
          {tagText(t)} <span className="tabular-nums opacity-70">{n}</span>
        </button>
      ))}
      {sorted.length > TAG_ROW && (
        <button type="button" onClick={() => setAll((a) => !a)} className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
          {all ? "Fewer" : `+${sorted.length - TAG_ROW} more`}
        </button>
      )}
    </div>
  );
});

/** While the peek's code arrives (only without the prefetch): the panel's frame at once. */
function PeekShell({ phone }: { phone: boolean }) {
  return phone ? (
    <div className="fixed inset-x-0 bottom-0 z-50 flex h-[70vh] items-center justify-center rounded-t-2xl border-t border-white/10 bg-background" aria-busy="true">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Opening the note" />
    </div>
  ) : (
    <div className="fixed bottom-0 right-0 top-0 z-40 flex w-[440px] max-w-[92vw] items-center justify-center border-l border-white/10 bg-background" aria-busy="true">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Opening the note" />
    </div>
  );
}

const ArchiveLibrary = ({ blocks: allBlocks, loading, updateBlock, deleteBlock, onTrashRestored, addBlocks, selectedIds, toggleSelect, setSelection: setSelectionProp, semanticSearch, searchArchive, embedAll, onPlant, onAIAction, onOpen }: Props) => {
  const pillars = usePillars();
  const pillarById = useMemo(() => new Map(pillars.map((p) => [p.id, p])), [pillars]);
  const { preferences, saveArchiveFolders, saveNotSensitive, loading: settingsLoading } = useUserSettings();
  const foldersOn = !!preferences.archiveFolders;
  const phone = useIsMobile();
  // Notes deleted with their Undo still showing are out of every list here.
  const pending = usePendingDeletes();
  const blocks = useMemo(() => (pending.size ? allBlocks.filter((b) => !pending.has(b.id)) : allBlocks), [allBlocks, pending]);
  const byId = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks]);
  // "Update" on notes saved from the Forest, without loading the Forest.
  const { availableUpdates, resync } = useSavedSeedUpdates(blocks, announceChanged);
  // Search, filters and sort survive a switch to another sub-tab and back.
  const [search, setSearch] = useRemembered("library.search", "");
  const [filterPillar, setFilterPillar] = useRemembered<string | null>("library.pillar", null);
  const [folder, setFolder] = useRemembered<string | null>("library.folder", null);
  const [typeFilter, setTypeFilter] = useRemembered<TypeFilter | null>("library.type", null);
  // Phones: the type and tag rows sit behind a "Filters" toggle so the first note is not pushed below the fold.
  const [moreFilters, setMoreFilters] = useRemembered<boolean>("library.moreFilters", false);
  const [hideLinks, setHideLinks] = useRemembered("library.hideLinks", false);
  const pillarsOn = useArchivePillarsOn();
  // Notes that are only a saved link (no words, picture or file): out of the way when looking for text.
  const [hideLinkOnly, setHideLinkOnly] = useRemembered("library.hideLinkOnly", false);
  // Only smart notes (a note with a purpose and AI instructions; lib/smart-note.ts).
  const [smartOnly, setSmartOnly] = useRemembered("library.smartOnly", false);
  const [editBlock, setEditBlock] = useState<ArchiveBlock | null>(null);
  const [reading, setReading] = useState<ReaderRequest | null>(null);
  const [sortMode, setSortMode] = useRemembered<SortMode>("library.sort", "newest");
  // Search is keyword and meaning together; "Exact words" turns meaning off.
  const [exactSearch, setExactSearch] = useRemembered("library.exact", false);
  const smartSearch = !exactSearch;
  const { user } = useAuth();
  const imageMeta = useImageMeta(user?.id);
  const pictures = useMemo(() => blockImageIndex(imageMeta.rows), [imageMeta.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [hue, setHue] = useRemembered<string | null>("library.hue", null);
  // "Pictures" off: search reads only the notes' own words. Meaning-only hits on notes with
  // analysed pictures are dropped then (their embedding carries the picture too).
  const [withPictures, setWithPictures] = useRemembered("library.pictures", true);
  // The last Smart search's answer: coming back to the Library with the same query shows it at
  // once, without a second embedding call or keyword results reshuffling into the semantic order.
  const [lastHits, setLastHits] = useRemembered<SemanticHits | null>("library.semantic", null);
  const lastHitsRef = useRef(lastHits);
  lastHitsRef.current = lastHits;
  const [restored] = useState(() => (smartSearch && lastHits && lastHits.query === search.trim() ? lastHits : null));
  const [semanticResults, setSemanticResults] = useState<ArchiveBlock[] | null>(restored?.blocks ?? null);
  const [videoResults, setVideoResults] = useState<VideoMatch[]>(restored?.videos ?? []);
  const [video, setVideo] = useState<VideoPanelTarget | null>(null);
  const [similarityScores, setSimilarityScores] = useState<Record<string, number>>(restored?.scores ?? {});
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [includeTags, setIncludeTags] = useRemembered("library.tags", false);
  const [selectMode, setSelectMode] = useState(false);
  // Phones: a selection that empties (the bar's Clear, a confirmed bulk Delete, the last note tapped
  // off) ends Select mode too, so the next tap opens the peek again.
  const hadSelection = useRef(false);
  useEffect(() => {
    if (hadSelection.current && selectedIds.size === 0) setSelectMode(false);
    hadSelection.current = selectedIds.size > 0;
  }, [selectedIds]);
  const [foldersPanel, setFoldersPanel] = useRemembered("library.foldersPanel", false);
  const [peekId, setPeekId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [armed, setArmed] = useState<(Armed & { id: string; where: "card" | "peek" }) | null>(null);
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<string[] | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // The field shows every key at once; the list follows a moment later, when
  // React has time, so typing never waits for the cards.
  const query = useDeferredValue(search);
  // "in quotes" = these exact words, no meaning search; the quotes are not part of the match.
  const quoted = /^".+"$/.test(query.trim());
  const words = quoted ? query.trim().slice(1, -1) : query;
  const bySense = smartSearch && !quoted && query.trim().length >= MEANING_MIN_CHARS;

  // Semantic search debounce
  useEffect(() => {
    if (!bySense) {
      setSemanticResults(null);
      setVideoResults([]);
      setSimilarityScores({});
      return;
    }
    const kept = lastHitsRef.current;
    if (kept && kept.query === query.trim()) {
      setSemanticResults(kept.blocks);
      setVideoResults(kept.videos);
      setSimilarityScores(kept.scores);
      return;
    }
    const timer = setTimeout(async () => {
      setSemanticLoading(true);
      let results: ArchiveBlock[];
      let videos: VideoMatch[] = [];
      if (searchArchive) {
        const found = await searchArchive(query.trim());
        results = found.blocks;
        videos = found.videos;
        setVideoResults(videos);
      } else {
        results = await semanticSearch(query.trim());
      }
      const scores: Record<string, number> = {};
      for (const r of results as any[]) {
        if (r.similarity !== undefined) scores[r.id] = r.similarity;
      }
      setSimilarityScores(scores);
      setSemanticResults(results);
      setSemanticLoading(false);
      setLastHits({ query: query.trim(), blocks: results, videos, scores });
    }, 500);
    return () => clearTimeout(timer);
  }, [query, bySense, semanticSearch, searchArchive, setLastHits]);

  // Counts for the type and tag rows, the folder tree and "Tag untagged": one pass per change of the notes.
  const stats = useMemo(() => tagStats(blocks), [blocks]);
  const smartCount = useMemo(() => blocks.reduce((n, b) => n + (isSmartNote(b) ? 1 : 0), 0), [blocks]);
  const { folders: savedFolders } = useSavedFolders();
  const tree = useMemo(
    () => (foldersOn ? tagTree([...stats.counts, ...savedFolders.map((f) => [f, 0] as const)], { noteCounts: stats.folderCounts }) : []),
    [foldersOn, stats, savedFolders],
  );

  // Which notes match, in order: the regex and lower-casing work behind it is
  // done once per note (archive-index), not per note per key.
  // Notes that look like they hold passwords or keys (read on this device, fixed patterns).
  // Notes he checked and marked "not sensitive" stay unflagged while their text is unchanged.
  const notSensitive = preferences.archiveNotSensitive;
  const checkedSafe = useCallback((b: ArchiveBlock) => !!notSensitive && notSensitive[b.id] === textFingerprint(b.content), [notSensitive]);
  const sensitiveIds = useMemo(
    () => new Set(blocks.filter((b) => !checkedSafe(b) && noteSensitivity(b.id, b.content).length > 0).map((b) => b.id)),
    [blocks, checkedSafe],
  );
  const markSafe = useCallback(
    (b: ArchiveBlock) => {
      void saveNotSensitive(b.id, textFingerprint(b.content));
      toast("Marked as not sensitive", {
        description: "The lock is gone for this note. If you edit it, it is checked again.",
        action: { label: "Undo", onClick: () => void saveNotSensitive(b.id, null) },
      });
    },
    [saveNotSensitive],
  );
  const [sensitiveOnly, setSensitiveOnly] = useState(false);
  // "Hide" lasts on this device until the count grows.
  const [sensitiveDismissed, setDismissedState] = useState<number>(() => {
    try { return Number(localStorage.getItem("mf.sensitiveDismissed")) || 0; } catch { return 0; }
  });
  const setSensitiveDismissed = (n: number) => {
    setDismissedState(n);
    try { localStorage.setItem("mf.sensitiveDismissed", String(n)); } catch { /* private mode */ }
  };
  const filteredAll = useMemo(() => {
    const shared = { pillar: filterPillar, hideLinks, hideLinkOnly, folder, type: typeFilter, hue, imageHues: pictures.hues, smartOnly };
    // The word matches stay put in the chosen sort; meaning only adds a separate "Similar in meaning" list below.
    return filterLibrary(blocks, { ...shared, search: words, includeTags, sort: sortMode, imageText: withPictures ? pictures.text : undefined });
  }, [blocks, words, includeTags, filterPillar, hideLinks, hideLinkOnly, sortMode, folder, typeFilter, hue, pictures, withPictures, smartOnly]);
  /**
   * The flagged notes as a Bitwarden CSV, downloaded on this device. Nothing
   * is deleted: the list of those notes opens so he can check and remove them himself.
   */
  const exportForBitwarden = () => {
    const notes = blocks.filter((b) => sensitiveIds.has(b.id));
    const items = notes.flatMap((b) => noteToItems(cardView(b).title, b.content ?? ""));
    const blob = new Blob([toBitwardenCsv(items)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bitwarden-import-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSensitiveOnly(true);
    const logins = items.filter((i) => i.type === "login").length;
    toast.success(`${logins} login${logins === 1 ? "" : "s"} and ${items.length - logins} secure note${items.length - logins === 1 ? "" : "s"} from ${notes.length} note${notes.length === 1 ? "" : "s"}`, {
      description: "In Bitwarden: Tools > Import data > Bitwarden (csv). The file holds plain passwords: delete it after importing. The notes it came from are listed below.",
      duration: 12_000,
    });
  };
  const [trashOpen, setTrashOpen] = useState(false);
  // Tidy tags: tags that look the same; "not the same" answers are kept on this device.
  const [tidyOpen, setTidyOpen] = useState(false);
  const [tidyNo, setTidyNo] = useRemembered<string[]>("library.tidyNo", []);
  const tidyCount = useMemo(() => openGroups(stats.counts, tidyNo).length, [stats.counts, tidyNo]);
  // List or mosaic, remembered on this device.
  const [mosaic, setMosaicState] = useState<boolean>(() => {
    try { return localStorage.getItem("mf.libraryMosaic") === "1"; } catch { return false; }
  });
  const setMosaic = (on: boolean) => {
    setMosaicState(on);
    try { localStorage.setItem("mf.libraryMosaic", on ? "1" : "0"); } catch { /* private mode */ }
  };
  const [dateFilter, setDateFilter] = useRemembered<DateFilter>("library.date", ALL_DATES);
  const filtered = useMemo(() => {
    const dated = filterByDate(filteredAll, dateFilter, (b) => b.created_at);
    return sensitiveOnly ? dated.filter((b) => sensitiveIds.has(b.id)) : dated;
  }, [filteredAll, dateFilter, sensitiveOnly, sensitiveIds]);
  const order = useMemo(() => filtered.map((b) => b.id), [filtered]);
  /** Notes only meaning found: not among the word matches, close enough, the same filters applied. */
  const related = useMemo(() => {
    if (!bySense || semanticResults === null) return [];
    const shown = new Set(filtered.map((b) => b.id));
    const shared = { pillar: filterPillar, hideLinks, hideLinkOnly, folder, type: typeFilter, hue, imageHues: pictures.hues, smartOnly };
    // Notes found through one of their pictures: only with Pictures on, and only notes loaded here.
    const live = new Set(blocks.map((x) => x.id));
    const viaPicture = (r: ArchiveBlock) => !!(r as { viaPicture?: boolean }).viaPicture;
    const candidates = semanticResults.filter((r) => !viaPicture(r) || (withPictures && live.has(r.id)));
    const ranked = filterRanked(candidates, blocks, shared, pending).filter(
      (b) => !shown.has(b.id) && (similarityScores[b.id] ?? 1) >= RELATED_MIN && (!sensitiveOnly || sensitiveIds.has(b.id)),
    );
    return filterByDate(ranked, dateFilter, (b) => b.created_at).slice(0, RELATED_MAX);
  }, [bySense, semanticResults, filtered, filterPillar, hideLinks, hideLinkOnly, folder, typeFilter, hue, pictures, blocks, pending, similarityScores, withPictures, sensitiveOnly, sensitiveIds, dateFilter, smartOnly]);

  // The first cards render at once and the rest as the end of the list comes
  // near, so a new search shows its top matches without building every card.
  const [limit, setLimit] = useState(CARDS_PAGE);
  useEffect(() => setLimit(CARDS_PAGE), [query, includeTags, filterPillar, hideLinks, hideLinkOnly, sortMode, smartSearch, semanticResults, folder, typeFilter, hue, smartOnly]);
  const visible = useMemo(() => filtered.slice(0, limit), [filtered, limit]);
  const complete = limit >= filtered.length;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !complete) setLimit((n) => n + CARDS_PAGE);
        setShowExport(entry.isIntersecting && complete);
      },
      { rootMargin: "0px 0px 600px 0px", threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [complete, visible]);

  // -- refs the keys and the cards' callbacks read, so those keep one identity ---------------
  const live = useRef({ filtered, order, byId, selectedIds, peekId, focusId, armed, folder, limit, phone, selectMode, pillars });
  live.current = { filtered, order, byId, selectedIds, peekId, focusId, armed, folder, limit, phone, selectMode, pillars };
  const anchorRef = useRef<string | null>(null);

  // -- selection -----------------------------------------------------------------------------
  const setSelection = useCallback(
    (ids: Set<string>) => {
      if (setSelectionProp) return setSelectionProp(ids);
      const cur = live.current.selectedIds;
      for (const id of cur) if (!ids.has(id)) toggleSelect(id);
      for (const id of ids) if (!cur.has(id)) toggleSelect(id);
    },
    [setSelectionProp, toggleSelect],
  );
  const toggleOne = useCallback(
    (id: string) => {
      anchorRef.current = id;
      toggleSelect(id);
    },
    [toggleSelect],
  );
  const selectRange = useCallback(
    (toId: string) => {
      const { order: ids, selectedIds: sel, peekId: peeked, focusId: focused } = live.current;
      const from = anchorRef.current ?? peeked ?? focused ?? toId;
      let a = ids.indexOf(from);
      const b = ids.indexOf(toId);
      if (b < 0) return;
      if (a < 0) a = b;
      const next = new Set(sel);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(ids[i]);
      setSelection(next);
    },
    [setSelection],
  );

  // -- focus (one tab stop for the list; the arrows move it) --------------------------------
  const focusTarget = useRef<string | null>(null);
  const focusCard = useCallback((id: string) => {
    const at = live.current.order.indexOf(id);
    setFocusId(id);
    if (at >= live.current.limit) {
      // Not rendered yet: render up to it, then focus it (the effect below).
      focusTarget.current = id;
      setLimit(Math.ceil((at + 1) / CARDS_PAGE) * CARDS_PAGE);
      return;
    }
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(id)}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest" });
    }
  }, []);
  useEffect(() => {
    const id = focusTarget.current;
    if (!id) return;
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(id)}"]`);
    if (el) {
      focusTarget.current = null;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest" });
    }
  }, [visible]);
  // The tab stop: the card last focused, or the first one.
  const tabStop = focusId && order.includes(focusId) ? focusId : order[0] ?? null;

  // -- the peek ------------------------------------------------------------------------------
  const openPeek = useCallback((id: string) => {
    setArmed(null);
    setPeekId(id);
  }, []);
  const closePeek = useCallback(() => {
    setPeekId(null);
    setArmed((a) => (a?.where === "peek" ? null : a));
  }, []);
  const stepPeek = useCallback(
    (step: 1 | -1) => {
      const { order: ids, peekId: id } = live.current;
      if (!id) return;
      const at = ids.indexOf(id);
      const next = at < 0 ? null : ids[at + step];
      if (!next) return;
      setArmed(null);
      setPeekId(next);
      focusCard(next);
    },
    [focusCard],
  );
  // A peeked note that is gone (deleted elsewhere, or by a poll) closes the peek.
  const peekBlock = peekId ? byId.get(peekId) : undefined;
  useEffect(() => {
    if (peekId && !peekBlock && !loading) setPeekId(null);
  }, [peekId, peekBlock, loading]);

  // -- the full reader -----------------------------------------------------------------------
  const fromPeek = useRef(false);
  const openFull = useCallback(
    (block: ArchiveBlock) => {
      setArmed(null);
      if (onOpen) return onOpen(block, live.current.filtered);
      fromPeek.current = live.current.peekId !== null;
      setReading(readerRequest(block, live.current.filtered));
    },
    [onOpen],
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("note");
    if (!id || loading) return;
    const block = byId.get(id);
    if (!block) return;
    url.searchParams.delete("note");
    window.history.replaceState(window.history.state, "", url);
    openFull(block);
  }, [loading, byId, openFull]);

  const closeReader = useCallback((lastId?: string) => {
    setReading(null);
    // Back from the reader opened over the peek: the peek shows the note the reader ended on.
    if (fromPeek.current && lastId) setPeekId(lastId);
    fromPeek.current = false;
    if (lastId) setFocusId(lastId);
  }, []);
  const editOne = useCallback((block: ArchiveBlock) => setEditBlock(block), []);

  // -- delete: "Delete?" first, then the Undo toast -----------------------------------------
  const armTimer = useRef<number>();
  const disarm = useCallback(() => {
    window.clearTimeout(armTimer.current);
    setArmed(null);
  }, []);
  const arm = useCallback((id: string, where: "card" | "peek", keys = false) => {
    window.clearTimeout(armTimer.current);
    setArmed({ id, where, keys });
    armTimer.current = window.setTimeout(() => setArmed(null), ARM_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(armTimer.current), []);
  const armCard = useCallback((id: string) => arm(id, "card"), [arm]);
  const confirmDelete = useCallback(
    (block: ArchiveBlock) => {
      disarm();
      const { order: ids, peekId: peeked, focusId: focused, selectedIds: sel } = live.current;
      const next = neighbourAfterRemoval(ids, block.id, (id) => id !== block.id);
      if (peeked === block.id) setPeekId(next);
      if (focused === block.id && next) focusCard(next);
      if (sel.has(block.id)) toggleSelect(block.id);
      deleteWithUndo([block.id], deleteBlock, { label: cardView(block).title });
    },
    [deleteBlock, disarm, focusCard, toggleSelect],
  );

  // -- pillars, pin, filters -----------------------------------------------------------------
  const pillarToggle = usePillarToggle(updateBlock);
  const togglePillar = pillarToggle.toggle;
  const togglePin = useCallback((b: ArchiveBlock) => void updateBlock(b.id, { is_pinned: !b.is_pinned }), [updateBlock]);
  const filterTag = useCallback(
    (tag: string) => {
      setFolder((cur) => (cur === tag ? null : tag));
      if (live.current.phone) setPeekId(null);
    },
    [setFolder],
  );
  const filterType = useCallback(
    (t: TypeTag) => {
      setTypeFilter((cur) => (cur === t ? null : t));
      if (live.current.phone) setPeekId(null);
    },
    [setTypeFilter],
  );
  const filterTagFromReader = useCallback((tag: string) => {
    setReading(null);
    fromPeek.current = false;
    setFolder(tag);
  }, [setFolder]);
  const filterTypeFromReader = useCallback((t: TypeTag) => {
    setReading(null);
    fromPeek.current = false;
    setTypeFilter(t);
  }, [setTypeFilter]);

  // -- a press on a card ---------------------------------------------------------------------
  const pressCard = useCallback(
    (block: ArchiveBlock, how: CardPress) => {
      setFocusId(block.id);
      if (live.current.selectMode || how.toggle) return toggleOne(block.id);
      if (how.shift) return selectRange(block.id);
      anchorRef.current = block.id;
      openPeek(block.id);
    },
    [toggleOne, selectRange, openPeek],
  );

  // -- drag a card onto a folder -------------------------------------------------------------
  const dragNote = useCallback((block: ArchiveBlock, e: DragEvent) => {
    const sel = live.current.selectedIds;
    const ids = sel.has(block.id) && sel.size > 1 ? live.current.order.filter((id) => sel.has(id)) : [block.id];
    e.dataTransfer.setData(NOTE_DRAG_TYPE, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = "copyMove";
    if (ids.length > 1) {
      const ghost = document.createElement("div");
      ghost.textContent = `${ids.length} notes`;
      ghost.style.cssText = "position:fixed;top:-100px;left:0;padding:6px 10px;border-radius:10px;background:hsl(var(--primary));color:hsl(var(--primary-foreground));font:600 12px system-ui";
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 12, 12);
      window.setTimeout(() => ghost.remove(), 0);
    }
    setDragging(true);
  }, []);
  const dragEnd = useCallback(() => setDragging(false), []);
  const dropNotes = useCallback(
    (ids: string[], target: string, move: boolean) => {
      setDragging(false);
      const notes = ids.map((id) => live.current.byId.get(id)).filter((b): b is ArchiveBlock => !!b);
      if (!notes.length) return;
      const viewed = live.current.folder && live.current.folder !== UNTAGGED ? live.current.folder : null;
      const what = (n: number) => (n === 1 ? "1 note" : `${n} notes`);
      if (target === UNTAGGED) {
        if (!viewed) {
          toast("Open a folder first: dropping a note on Untagged takes it out of the folder you are viewing.");
          return;
        }
        const list = removeFromFolder(notes, viewed);
        if (!list.length) return;
        void applyWithUndo(list, updateBlock, (n) => `Took ${what(n)} out of ${folderLabel(viewed)}`);
        return;
      }
      const moving = move && !!viewed && viewed !== target;
      const list = moving ? moveToFolder(notes, target, viewed) : addToFolder(notes, target);
      if (!list.length) {
        toast(`Already in ${folderLabel(target)}`);
        return;
      }
      void applyWithUndo(list, updateBlock, (n) => (moving ? `Moved ${what(n)} to ${folderLabel(target)}` : `Added ${what(n)} to ${folderLabel(target)}`));
    },
    [updateBlock],
  );
  const canDrag = foldersOn && !phone && typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
  // "Hold Shift to move it" with Shift pressed first: Chrome starts no drag from a Shift press on
  // text (it extends a selection instead), so while Shift is down a card's text does not take the
  // press and the card itself does (index.css, body[data-archive-shift]).
  useEffect(() => {
    if (!canDrag) return;
    const set = (on: boolean) => {
      if (on) document.body.dataset.archiveShift = "";
      else delete document.body.dataset.archiveShift;
    };
    const onKey = (e: KeyboardEvent) => e.key === "Shift" && set(e.type === "keydown");
    const off = () => set(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", off);
      off();
    };
  }, [canDrag]);

  // -- the keys ------------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = live.current;
      // Ctrl/Cmd+A: every note of the list, unless a field (or a dialog) has the keys.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a") {
        if (e.defaultPrevented || isTypingTarget(e.target) || dialogOpen() || s.order.length === 0) return;
        e.preventDefault();
        setSelection(new Set(s.order));
        return;
      }
      if (!isShortcutKey(e) || dialogOpen()) return;
      const target = e.target as HTMLElement | null;
      const onCard = target?.closest?.("[data-note-id]") as HTMLElement | null;
      const cardId = onCard && gridRef.current?.contains(onCard) && onCard === target ? onCard.dataset.noteId ?? null : null;
      const inPeek = !!target?.closest?.("[data-archive-peek]");
      // A focused button or link keeps its own Enter and Space.
      const ownKeys = !!target?.closest?.("button, a, [role='button']") && !cardId;
      const plain = target === document.body || cardId !== null || target?.hasAttribute?.("data-archive-peek");
      const subject = s.peekId ?? cardId;

      // "Delete?" waits: Enter or Delete again deletes, Esc keeps the note.
      if (s.armed) {
        if (e.key === "Escape") {
          e.preventDefault();
          disarm();
          return;
        }
        if (e.key === "Enter" || e.key === "Delete") {
          const b = s.byId.get(s.armed.id);
          e.preventDefault();
          if (b) confirmDelete(b);
          return;
        }
      }

      if (e.key === "Escape") {
        if (s.peekId) {
          e.preventDefault();
          closePeek();
          if (s.peekId) focusCard(s.peekId);
        } else if (s.selectedIds.size > 0) {
          e.preventDefault();
          setSelection(new Set());
        }
        return;
      }

      const arrow = e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown";
      if (arrow && !e.shiftKey) {
        if (s.peekId && (plain || inPeek || cardId)) {
          e.preventDefault();
          stepPeek(e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1);
          return;
        }
        if (!cardId) return;
        e.preventDefault();
        const at = s.order.indexOf(cardId);
        // Up and down move a row: as many cards as the grid has columns.
        const cols = gridRef.current ? getComputedStyle(gridRef.current).gridTemplateColumns.split(" ").filter(Boolean).length || 1 : 1;
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" ? cols : -cols;
        const next = s.order[Math.max(0, Math.min(s.order.length - 1, at + d))];
        if (next && next !== cardId) focusCard(next);
        return;
      }

      if (!subject || (!plain && !inPeek)) return;
      const block = s.byId.get(subject);
      if (!block) return;
      const k = e.key.toLowerCase();
      if (e.key === " " && !ownKeys) {
        e.preventDefault();
        if (s.peekId) closePeek();
        else openPeek(subject);
      } else if (e.key === "Enter" && !ownKeys) {
        e.preventDefault();
        openFull(block);
      } else if (e.key === "Delete") {
        e.preventDefault();
        confirmDelete(block);
      } else if (k === "e" && !e.shiftKey) {
        e.preventDefault();
        setEditBlock(block);
      } else if (k === "p" && !e.shiftKey) {
        e.preventDefault();
        togglePin(block);
      } else if (s.peekId && /^[1-9]$/.test(e.key)) {
        // Digits toggle the peeked note's pillars, as numbered on its chips (1-8: his life areas).
        const p = keyedPillars(s.pillars)[Number(e.key) - 1];
        if (p) {
          e.preventDefault();
          void togglePillar(block, p.id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSelection, disarm, confirmDelete, closePeek, focusCard, stepPeek, openPeek, openFull, arm, togglePin, togglePillar]);

  // The reader's, the peek's and the queue's code are fetched once the page is quiet, so the first note opens at once.
  useEffect(() => (canPrefetch() ? whenIdle(preloadPeek, 3000) : undefined), []);
  useEffect(() => {
    if (foldersOn) void FolderTree.preload();
  }, [foldersOn]);
  const resyncSeed = useCallback((seedId: string) => void resync(seedId), [resync]);
  const showScores = bySense && semanticResults !== null;

  const openQueue = useCallback(() => {
    // A saved link needs no tag: the queue is for notes with words.
    const ids = blocks
      .filter((b) => isUntagged(b) && !isLinkOnly(b))
      .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0))
      .map((b) => b.id);
    setPeekId(null);
    setQueue(ids);
  }, [blocks]);

  const handleExport = useCallback(() => {
    const exportData = allBlocks.map(({ embedding, ...rest }: any) => rest);
    const json = JSON.stringify(exportData, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `archive-export-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${allBlocks.length} blocks`);
  }, [allBlocks]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importConfirm, setImportConfirm] = useState<{ parsed: any[]; dupes: number; total: number } | null>(null);
  const [filterDupes, setFilterDupes] = useState(true);
  const [obsidianOpen, setObsidianOpen] = useState(false);

  const handleImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const findDuplicates = useCallback((incoming: any[]) => {
    return incoming.filter((item) =>
      allBlocks.some(
        (b) => b.title === item.title && b.content === item.content
      )
    ).length;
  }, [allBlocks]);

  const onFileSelected = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        toast.error("Invalid file: expected an array of blocks");
        return;
      }
      const cleaned = parsed.map(({ id, user_id, embedding, ...rest }: any) => rest);
      const dupes = findDuplicates(cleaned);
      setImportConfirm({ parsed: cleaned, dupes, total: cleaned.length });
    } catch {
      toast.error("Failed to parse file. Make sure it's a valid archive JSON");
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [findDuplicates]);

  const confirmImport = useCallback(async () => {
    if (!importConfirm) return;
    let toImport = importConfirm.parsed;
    if (filterDupes) {
      toImport = toImport.filter(
        (item) => !allBlocks.some((b) => b.title === item.title && b.content === item.content)
      );
    }
    if (toImport.length === 0) {
      toast.info("All blocks are duplicates. Nothing to import");
    } else {
      try {
        await addBlocks(toImport);
        toast.success(`Imported ${toImport.length} blocks`);
      } catch (e) {
        const saved = e instanceof ArchiveSaveError ? e.saved : 0;
        toast.error(`Imported ${saved} of ${toImport.length} blocks, then the save failed`, {
          description: e instanceof Error ? e.message : undefined,
        });
      }
    }
    setImportConfirm(null);
  }, [importConfirm, filterDupes, allBlocks, addBlocks]);

  const saveNew = useCallback(async (note: Partial<ArchiveBlock>) => {
    try {
      await addBlocks([note]);
      toast.success("Saved as a new note");
    } catch (e) {
      toast.error("Couldn't save the new note", { description: e instanceof Error ? e.message : undefined });
    }
  }, [addBlocks]);

  const peekPos = peekBlock ? order.indexOf(peekBlock.id) : -1;
  const peekFailed = useCallback(() => {
    setPeekId(null);
    toast.error("Couldn't open the note. Check your connection, then reload.", { action: { label: "Reload", onClick: () => void reloadIfOnline() } });
  }, []);

  if (loading) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <span className="text-2xl animate-pulse">📚</span>
        <p className="mt-2">Loading library...</p>
      </div>
    );
  }

  const allSelected = filtered.length > 0 && filtered.every((b) => selectedIds.has(b.id));
  const selecting = selectedIds.size > 0 || selectMode;
  const folderName = folder === UNTAGGED ? "Untagged" : folder ? `#${folder}` : null;
  const toggleBtn = (on: boolean) =>
    `text-[11px] px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1 ${on ? "gradient-purple text-primary-foreground glow-sm" : "bg-muted/40 text-muted-foreground hover:text-foreground"}`;

  /** What narrows the list now (besides the pillar row and the search), each with its own ✕. */
  const activeFilters: { key: string; label: string; swatch?: string; clear: () => void }[] = [
    ...(typeFilter ? [{ key: "type", label: typeFilter === "none" ? "No type" : TYPE_INFO[typeFilter].label, clear: () => setTypeFilter(null) }] : []),
    ...(hue ? [{ key: "hue", label: hue, swatch: HUE_SWATCH[hue as Hue], clear: () => setHue(null) }] : []),
    ...(isDateFiltered(dateFilter) ? [{ key: "date", label: dateFilterLabel(dateFilter), clear: () => setDateFilter(ALL_DATES) }] : []),
    ...(folder && !foldersOn ? [{ key: "tag", label: folder === UNTAGGED ? "Untagged" : `#${folder}`, clear: () => setFolder(null) }] : []),
    ...(smartOnly ? [{ key: "smart", label: "Smart", clear: () => setSmartOnly(false) }] : []),
    ...(hideLinkOnly ? [{ key: "linkonly", label: "No link-only", clear: () => setHideLinkOnly(false) }] : []),
    ...(hideLinks ? [{ key: "links", label: "No links", clear: () => setHideLinks(false) }] : []),
  ];

  const renderCard = (block: ArchiveBlock) => (
                <ArchiveBlockCard
                  key={block.id}
                  block={block}
                  pillars={pillarById}
                  selected={selectedIds.has(block.id)}
                  selecting={selecting}
                  peeked={peekId === block.id}
                  focused={tabStop === block.id}
                  armed={armed?.id === block.id && armed.where === "card" ? armed : null}
                  draggable={!!canDrag}
                  activeFolder={folder}
                  onPress={pressCard}
                  onOpenFull={openFull}
                  onToggleSelect={toggleOne}
                  onArmDelete={armCard}
                  onDisarmDelete={disarm}
                  onConfirmDelete={confirmDelete}
                  onFilterTag={filterTag}
                  onFilterType={filterType}
                  onFocusCard={setFocusId}
                  onDragNote={dragNote}
                  onDragEndNote={dragEnd}
                  similarityScore={showScores ? similarityScores[block.id] : undefined}
                  updateAvailable={!!block.from_seed_id && !!availableUpdates[block.from_seed_id]}
                  onResync={resyncSeed}
                  mosaic={mosaic}
                  checkedSafe={checkedSafe(block)}
                  onMarkSafe={markSafe}
                />
  );

  return (
    <div className="space-y-4">
      {/* Search & Filters: one bar; the filters fold away, what is on shows as chips. */}
      <div className="glass-card p-3 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[12rem] flex-1 basis-full sm:basis-auto">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={smartSearch ? "🔍 Search words, meaning, pictures..." : "🔍 Exact words..."}
              className="bg-background/50 border-white/10 pr-28"
            />
            {/* How the search reads: tags, exact words, pictures. Small toggles in the field. */}
            <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
              {semanticLoading && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Searching" />}
              {search && (
                <button type="button" onClick={() => { setSearch(""); setSemanticResults(null); }} className="px-1.5 text-sm text-muted-foreground hover:text-foreground" aria-label="Clear the search">✕</button>
              )}
              {([
                { on: includeTags, set: () => setIncludeTags(!includeTags), label: "#", title: includeTags ? "Searching tags too. Click to search only the notes" : "Also search tags" },
                { on: exactSearch, set: () => { setExactSearch(!exactSearch); setSemanticResults(null); }, label: "“ ”", title: exactSearch ? "Exact words only. Click to also find notes by meaning" : "Exact words only (no meaning search)" },
                { on: withPictures, set: () => setWithPictures(!withPictures), label: "🖼", title: withPictures ? "Search reads what is in the pictures. Click to leave pictures out" : "Search ignores pictures. Click to include them" },
              ]).map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={t.set}
                  aria-pressed={t.on}
                  title={t.title}
                  className={`h-7 min-w-7 rounded-lg px-1.5 text-xs font-bold transition-colors ${t.on ? "bg-primary/25 text-primary" : "text-muted-foreground/60 hover:text-foreground"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMoreFilters(!moreFilters)}
            aria-expanded={moreFilters}
            className={`flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold transition-colors ${moreFilters || activeFilters.length ? "bg-primary/20 text-primary" : "bg-muted/40 text-muted-foreground hover:text-foreground"}`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> Filters{activeFilters.length ? ` (${activeFilters.length})` : ""} {moreFilters ? "▴" : "▾"}
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" title={`Sort: ${SORT_LABELS[sortMode]}`} className="flex h-9 items-center gap-1 rounded-xl bg-muted/40 px-3 text-xs font-semibold text-muted-foreground hover:text-foreground">
                <ArrowDownUp className="h-3.5 w-3.5" /> <span className="hidden min-[420px]:inline">{SORT_LABELS[sortMode]}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={sortMode} onValueChange={(v) => setSortMode(v as SortMode)}>
                {(Object.keys(SORT_LABELS) as SortMode[]).map((m) => <DropdownMenuRadioItem key={m} value={m}>{SORT_LABELS[m]}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* How the notes are shown: list or mosaic, and the folder tree. */}
          <div className="flex h-9 items-center rounded-xl bg-muted/40 p-0.5" role="group" aria-label="View">
            <button type="button" onClick={() => setMosaic(false)} aria-pressed={!mosaic} title="List" className={`flex h-8 w-8 items-center justify-center rounded-lg ${!mosaic ? "bg-primary/25 text-primary" : "text-muted-foreground hover:text-foreground"}`}><List className="h-4 w-4" /></button>
            <button type="button" onClick={() => setMosaic(true)} aria-pressed={mosaic} title="Mosaic: pictures, videos, quotes and pages as they look" className={`flex h-8 w-8 items-center justify-center rounded-lg ${mosaic ? "bg-primary/25 text-primary" : "text-muted-foreground hover:text-foreground"}`}><LayoutDashboard className="h-4 w-4" /></button>
            <button
              type="button"
              onClick={() => void saveArchiveFolders(!foldersOn)}
              onPointerEnter={() => void FolderTree.preload()}
              disabled={settingsLoading}
              aria-pressed={foldersOn}
              title={foldersOn ? "Folders on: your tags as a folder tree. Click to turn off" : "Show your tags as folders (a/b is a sub-folder) and drag notes onto them"}
              className={`flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-40 ${foldersOn ? "bg-primary/25 text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              <FoldersIcon className="h-4 w-4" />
            </button>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground hover:text-foreground" aria-label="More actions" title="More">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                disabled={filtered.length === 0 && selectedIds.size === 0}
                onSelect={() => setSelection(allSelected ? new Set([...selectedIds].filter((id) => !filtered.some((b) => b.id === id))) : new Set([...selectedIds, ...order]))}
              >
                <CheckSquare className="mr-2 h-4 w-4" /> {allSelected ? "Deselect all" : "Select all shown"} <span className="ml-auto text-[10px] text-muted-foreground">Ctrl+A</span>
              </DropdownMenuItem>
              {phone && (
                <DropdownMenuItem onSelect={() => setSelectMode((m) => !m)}>
                  <CheckSquare className="mr-2 h-4 w-4" /> {selectMode ? "Stop selecting" : "Select notes"}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem disabled={stats.toTag === 0} onSelect={openQueue} onPointerEnter={() => void ArchiveTagQueue.preload()}>
                <Tags className="mr-2 h-4 w-4" /> Tag untagged <span className="ml-auto text-[10px] text-muted-foreground">{stats.toTag}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTidyOpen(true)} onPointerEnter={() => void TidyTagsDialog.preload()}>
                <Merge className="mr-2 h-4 w-4" /> Tidy tags {tidyCount > 0 && <span className="ml-auto rounded-full bg-primary/20 px-1.5 text-[10px] font-semibold text-primary">{tidyCount}</span>}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setTrashOpen(true)} onPointerEnter={() => void ArchiveTrash.preload()}>
                <Trash2 className="mr-2 h-4 w-4" /> Trash <span className="ml-auto text-[10px] text-muted-foreground">7 days</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void embedAll()}>
                <RefreshCw className="mr-2 h-4 w-4" /> Re-index search
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>


        {moreFilters && (
          <div className="space-y-2 rounded-xl border border-white/10 bg-background/30 p-2.5">
            <TypeFilterRow stats={stats} value={typeFilter} onChange={setTypeFilter} />
            {pictures.hues.size > 0 && <ColorFilterRow hues={pictures.hues} value={hue} onChange={setHue} />}
            <DateFilterRow value={dateFilter} onChange={setDateFilter} />
            {!foldersOn && <TagFilterRow stats={stats} value={folder} onChange={setFolder} />}
            <div className={FILTER_ROW}>
              <button onClick={() => setSmartOnly(!smartOnly)} className={toggleBtn(smartOnly)} aria-pressed={smartOnly} title="Only smart notes: notes with a purpose and AI instructions">
                <span aria-hidden>✦</span> Smart <span className="tabular-nums opacity-70">{smartCount}</span>
              </button>
              <button onClick={() => setHideLinkOnly(!hideLinkOnly)} className={toggleBtn(hideLinkOnly)} aria-pressed={hideLinkOnly} title="Hide notes that are only a saved link, to find the ones with text">
                <Link2Off size={12} /> Link-only notes
              </button>
              <button onClick={() => setHideLinks(!hideLinks)} className={toggleBtn(hideLinks)} aria-pressed={hideLinks} title="Hide every note that contains a link">
                <Link2Off size={12} /> Any note with a link
              </button>
            </div>
          </div>
        )}

        {pillarsOn && (moreFilters || filterPillar) && <PillarFilter pillars={pillars} value={filterPillar} onChange={setFilterPillar} />}

        {activeFilters.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
            {activeFilters.map((f) => (
              <button key={f.key} type="button" onClick={f.clear} className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/25" title="Remove this filter">
                {f.swatch && <span className="h-2.5 w-2.5 rounded-full" style={{ background: f.swatch }} />}
                {f.label} <X className="h-3 w-3" />
              </button>
            ))}
            {activeFilters.length > 1 && (
              <button type="button" onClick={() => activeFilters.forEach((f) => f.clear())} className="text-[11px] text-muted-foreground hover:text-foreground">Clear all</button>
            )}
          </div>
        )}
      </div>

      {/* Notes that look like they hold secrets: one quiet line, until he looks or hides it (it comes back when the count grows). */}
      {sensitiveIds.size > 0 && (sensitiveOnly || sensitiveIds.size > sensitiveDismissed) && (
        <div className="glass-card border-amber-400/30 bg-amber-400/[0.06] px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-amber-200 font-semibold">🔒 {sensitiveIds.size} note{sensitiveIds.size === 1 ? "" : "s"} look{sensitiveIds.size === 1 ? "s" : ""} like {sensitiveIds.size === 1 ? "it holds" : "they hold"} passwords, keys or card numbers.</span>
          <span className="text-muted-foreground">Safer in a password manager (e.g. Bitwarden): copy them there, then delete them here.</span>
          <span className="flex-1" />
          <button
            onClick={exportForBitwarden}
            className="px-2.5 py-1 rounded-full font-semibold bg-amber-400/15 text-amber-200 hover:bg-amber-400/25 transition-all"
            title="Download a CSV for Bitwarden (Tools > Import data > Bitwarden (csv)). Notes are not deleted."
          >
            ⬇ Export for Bitwarden
          </button>
          <button
            onClick={() => setSensitiveOnly((v) => !v)}
            className={`px-2.5 py-1 rounded-full font-semibold transition-all ${sensitiveOnly ? "bg-amber-400/80 text-black" : "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"}`}
          >
            {sensitiveOnly ? "Show all notes" : "Show them"}
          </button>
          {!sensitiveOnly && (
            <button onClick={() => setSensitiveDismissed(sensitiveIds.size)} className="px-2 py-1 rounded-full text-muted-foreground hover:text-foreground" title="Hide until another one appears">
              Hide
            </button>
          )}
        </div>
      )}

      {/* Video summaries that matched a smart search */}
      {smartSearch && videoResults.length > 0 && (
        <div className="glass-card p-3 space-y-1.5">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Videos</p>
          {videoResults.map((v) => (
            <button
              key={v.id}
              onClick={() => setVideo({ url: v.url, videoId: v.video_id })}
              className="w-full flex items-center gap-2 text-left rounded-lg px-2 py-1.5 hover:bg-white/5 transition-colors"
            >
              <span className="text-sm">🎬</span>
              <span className="text-sm text-foreground truncate flex-1">{v.title}</span>
              <span className="text-[11px] text-muted-foreground truncate max-w-[30%]">{v.channel}</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-primary/20 text-primary shrink-0">{Math.round(v.similarity * 100)}%</span>
            </button>
          ))}
        </div>
      )}
      <VideoSummaryPanel target={video} onClose={() => setVideo(null)} />

      <div className={foldersOn ? "grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]" : ""}>
        {foldersOn && (
          <div className="space-y-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
            <button
              type="button"
              onClick={() => setFoldersPanel((o) => !o)}
              aria-expanded={foldersPanel}
              className="glass-card flex w-full items-center gap-2 px-3 py-2 text-left text-sm lg:hidden"
            >
              <FoldersIcon className="h-4 w-4 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{folderName ?? "All notes"}</span>
              <span className="text-xs text-muted-foreground">{foldersPanel ? "Hide folders" : "Folders"}</span>
            </button>
            <div className={foldersPanel ? "" : "hidden lg:block"}>
              <Suspense fallback={<div className="glass-card h-64 animate-pulse" aria-busy="true" />}>
              <FolderTree
                tree={tree}
                total={blocks.length}
                untagged={stats.untagged}
                value={folder}
                onChange={setFolder}
                onDropNotes={dropNotes}
                blocks={blocks}
                updateBlock={updateBlock}
                dragging={dragging}
              />
              </Suspense>
            </div>
          </div>
        )}

        <div className="min-w-0 space-y-3">
          {(folderName || typeFilter || isDateFiltered(dateFilter)) && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
              <span>
                {filtered.length} note{filtered.length === 1 ? "" : "s"}
                {folderName && <> in <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{folderName}</span></>}
                {typeFilter && <> · {typeFilter === "none" ? "no type" : TYPE_INFO[typeFilter].label}</>}
              </span>
              <button
                type="button"
                onClick={() => {
                  setFolder(null);
                  setTypeFilter(null);
                  setDateFilter(ALL_DATES);
                }}
                className="inline-flex items-center gap-0.5 rounded-full bg-muted/40 px-2 py-0.5 hover:text-foreground"
              >
                <X className="h-3 w-3" aria-hidden /> Show all
              </button>
              {canDrag && <span className="hidden text-[10px] opacity-70 xl:inline">Drag a note onto a folder to add it there; hold Shift to move it.</span>}
            </div>
          )}

          {/* Blocks grid */}
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <span className="text-3xl mb-2 block">📭</span>
              <p>{blocks.length === 0 ? "No blocks yet. Add some from the Inbox!" : folderName ? `No notes in ${folderName} match.` : related.length ? "No note has these words. Notes similar in meaning are below." : "No blocks match your filters."}</p>
            </div>
          ) : (
            <div
              ref={gridRef}
              className={mosaic ? "columns-2 sm:columns-3 xl:columns-4 gap-3 [column-fill:_balance]" : "grid grid-cols-1 md:grid-cols-2 gap-3"}
              onPointerEnter={preloadPeek}
              onFocus={preloadPeek}
            >
              {visible.map(renderCard)}
            </div>
          )}

          {complete && related.length > 0 && (
            <section className="space-y-2 pt-2" aria-label="Similar in meaning">
              <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className="h-px flex-1 bg-white/10" /> Similar in meaning ({related.length}) <span className="h-px flex-1 bg-white/10" />
              </p>
              <div className={mosaic ? "columns-2 sm:columns-3 xl:columns-4 gap-3" : "grid grid-cols-1 md:grid-cols-2 gap-3"}>{related.map(renderCard)}</div>
            </section>
          )}

          <div ref={sentinelRef} className="h-1" />
        </div>
      </div>

      {tidyOpen && (
        <Suspense fallback={null}>
          <TidyTagsDialog open={tidyOpen} onOpenChange={setTidyOpen} blocks={blocks} counts={stats.counts} dismissed={tidyNo} onDismiss={(id) => setTidyNo((n) => [...n, id])} updateBlock={updateBlock} />
        </Suspense>
      )}

      {trashOpen && (
        <Suspense fallback={null}>
          <ArchiveTrash open={trashOpen} onOpenChange={setTrashOpen} onRestored={() => onTrashRestored?.()} />
        </Suspense>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={onFileSelected}
      />

      <div
        className={`flex justify-center gap-3 transition-all duration-500 ${
          showExport && allBlocks.length > 0
            ? "opacity-100 translate-y-0"
            : "opacity-0 translate-y-4 pointer-events-none"
        }`}
      >
        <button
          onClick={handleExport}
          className="glass-card px-5 py-2.5 rounded-xl flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground hover:border-primary/30 transition-all"
        >
          <Download size={16} />
          💾 Export
        </button>
        <button
          onClick={handleImport}
          className="glass-card px-5 py-2.5 rounded-xl flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground hover:border-primary/30 transition-all"
        >
          <Upload size={16} />
          📂 Import
        </button>
        <button
          onClick={() => setObsidianOpen(true)}
          className="glass-card px-5 py-2.5 rounded-xl flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground hover:border-primary/30 transition-all"
        >
          <FileText size={16} />
          🪨 Obsidian
        </button>
      </div>

      <ObsidianImportModal
        open={obsidianOpen}
        onClose={() => setObsidianOpen(false)}
        existingBlocks={allBlocks}
        addBlocks={addBlocks}
      />

      {/* The peek: code-split; its frame shows at once while the code arrives (only without the prefetch). */}
      {peekBlock && (
        <ChunkErrorBoundary fallback={null} resetKey={peekBlock.id} onChunkError={peekFailed}>
          <Suspense fallback={<PeekShell phone={phone} />}>
            <ArchivePeek
              block={peekBlock}
              index={peekPos}
              total={order.length}
              phone={phone}
              pillars={pillars}
              pillarMap={pillarById}
              pillarsOn={pillarToggle.pillarsOf(peekBlock)}
              onTogglePillar={(id) => void pillarToggle.toggle(peekBlock, id)}
              blocks={blocks}
              viewedFolder={folder}
              armed={armed?.id === peekBlock.id && armed.where === "peek" ? armed : null}
              onArm={() => arm(peekBlock.id, "peek")}
              onDisarm={disarm}
              onConfirmDelete={() => confirmDelete(peekBlock)}
              onClose={closePeek}
              onStep={stepPeek}
              onOpenFull={() => openFull(peekBlock)}
              onEdit={() => setEditBlock(peekBlock)}
              onUpdate={updateBlock}
              onFilterTag={filterTag}
              onFilterType={filterType}
              onAIAction={onAIAction}
              onSaveNew={saveNew}
              onPlant={onPlant}
              onOpenNote={openPeek}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      <NoteReader
        request={reading}
        blocks={blocks}
        from={peekId ? "Preview" : "Library"}
        onClose={closeReader}
        onEdit={editOne}
        onUpdate={updateBlock}
        onDelete={deleteBlock}
        onFilterTag={filterTagFromReader}
        onFilterType={filterTypeFromReader}
        viewedFolder={folder}
      />

      {queue && (
        <ChunkErrorBoundary fallback={null} resetKey={queue.length} onChunkError={() => setQueue(null)}>
          <Suspense fallback={null}>
            <ArchiveTagQueue ids={queue} blocks={blocks} pillarMap={pillarById} onClose={() => setQueue(null)} onUpdate={updateBlock} />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      <ArchiveEditModal
        block={editBlock}
        open={editBlock !== null}
        onClose={() => setEditBlock(null)}
        onSave={updateBlock}
        onDelete={deleteBlock}
        semanticSearch={semanticSearch}
        onEditBlock={(b) => setEditBlock(b)}
      />

      <Dialog open={importConfirm !== null} onOpenChange={(open) => { if (!open) setImportConfirm(null); }}>
        <DialogContent className="glass-card border-white/10">
          <DialogHeader>
            <DialogTitle>Import Archive</DialogTitle>
            <DialogDescription>
              Found <span className="font-bold text-foreground">{importConfirm?.total ?? 0}</span> blocks in the file.
              {(importConfirm?.dupes ?? 0) > 0 && (
                <span className="block mt-1 text-yellow-400">
                  ⚠️ {importConfirm?.dupes} potential duplicate{importConfirm?.dupes === 1 ? "" : "s"} detected (same title &amp; content).
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          {(importConfirm?.dupes ?? 0) > 0 && (
            <label className="flex items-center gap-2 cursor-pointer px-1">
              <input
                type="checkbox"
                checked={filterDupes}
                onChange={(e) => setFilterDupes(e.target.checked)}
                className="rounded border-white/20 bg-background/50 accent-primary"
              />
              <span className="text-sm text-muted-foreground">Skip duplicates</span>
            </label>
          )}

          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setImportConfirm(null)}>Cancel</Button>
            <Button onClick={confirmImport} className="gradient-purple text-primary-foreground">
              Import {filterDupes && importConfirm ? importConfirm.total - importConfirm.dupes : importConfirm?.total ?? 0} blocks
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ArchiveLibrary;
