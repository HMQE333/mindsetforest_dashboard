/** A row of archive_blocks as this app reads it (never the embedding: it is ~20 KB of text a note). */
export interface Note {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pillars: string[];
  source_url: string | null;
  is_pinned: boolean;
  is_starred: boolean;
  created_at: string;
  updated_at: string;
  /** A smart note's settings; this app only knows that there are some. */
  smart?: unknown;
  /** Saved offline on this computer and not yet in the database (local version only). */
  waiting?: boolean;
  /** Why it could not be sent. */
  problem?: string;
}

/** What one picture shows: a row of archive_image_meta, written by ai-image-analyze. */
export interface PictureMeta {
  block_id: string;
  url: string;
  kind: string | null;
  description: string | null;
  text_in_image: string | null;
  objects: string[];
  tags: string[];
  colors: { hex: string; share: number; hue: string | null }[];
  hues: string[];
}

export interface LinkPreview { title: string | null; description: string | null; image: string | null; site: string | null }
export interface NoteHit { id: string; similarity: number }
export interface PictureHit { block_id: string; url: string; similarity: number }
/** `how` says what looked: "cloud" is the shared embeddings, "eye" the picture model on this computer. */
export interface MeaningResult { notes: NoteHit[]; pictures: PictureHit[]; how: ("cloud" | "eye")[]; problem?: string }
export interface TagChip { tag: string; source: "neighbours" | "ai" | "type-rule"; reason?: string }
/** An answer to a tag suggestion (archive_tag_feedback): who a tag on a note came from. */
export interface TagSource { block_id: string; tag: string; accepted: boolean; source: string; created_at: string }
export interface NewNote { title?: string; content: string; tags?: string[]; source_url?: string | null }
export type NotePatch = Partial<Pick<Note, "title" | "content" | "tags" | "is_pinned" | "is_starred" | "source_url">>;
/** One vector of the map: of a picture (url set) or of a note's text. */
export interface Vec { id: string; url?: string; v: number[] }

/** Where AI is with a video: working on it, done, or why not. */
export interface VideoState { id: string; state: "working" | "ready" | "failed"; error: string | null }

export interface Store {
  user(): Promise<{ email: string } | null>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  notes(): Promise<Note[]>;
  pictures(): Promise<PictureMeta[]>;
  tagSources(): Promise<TagSource[]>;
  /** Changes exactly when the list or a note does. */
  stamp(): Promise<string>;
  add(n: NewNote): Promise<Note>;
  /** `was` is the title and text the change was made from: when the note says something else by now, nothing is overwritten. */
  update(id: string, patch: NotePatch, was?: { title: string; content: string }): Promise<Note>;
  /** To the trash all apps on this database share; 7 days. */
  trash(ids: string[]): Promise<void>;
  restore(ids: string[]): Promise<void>;
  meaning(query: string): Promise<MeaningResult>;
  related(id: string): Promise<NoteHit[]>;
  suggestTags(id: string): Promise<TagChip[]>;
  answerTags(id: string, answers: { tag: string; accepted: boolean; source: string }[]): Promise<void>;
  look(blockId: string, url: string, colors: PictureMeta["colors"], hues: string[]): Promise<PictureMeta | null>;
  previews(urls: string[]): Promise<Record<string, LinkPreview | null>>;
  vectors(): Promise<Vec[]>;
  /** Has AI download and watch the video of a note. Comes back at once; videoStates says how it goes. */
  readVideo(id: string): Promise<void>;
  videoStates(): Promise<VideoState[]>;
  /** Where the kept file plays from, or null when there is none (YouTube, or not downloaded). */
  videoUrl(id: string): Promise<string | null>;
}
