import type { SupabaseClient } from "@supabase/supabase-js";
import { looksLikeCredential } from "@app/credential-check";
import { PRIVATE } from "./card";
import { MAX_PICTURE, PICTURE_TYPES, rowFor } from "./save";
import type { LinkPreview, MeaningResult, NewNote, Note, NoteHit, NotePatch, PictureMeta, Store, TagChip, TagSource, Vec, VideoState } from "./types";

export const COLUMNS = "id,title,content,tags,pillars,source_url,is_pinned,is_starred,created_at,updated_at,smart";
const META = "block_id,url,kind,description,text_in_image,objects,tags,colors,hues";
const PAGE = 1000;

/** Grove's accounts and MindsetForest's are in one Supabase project; this mark, given at sign-up, tells them apart. */
const APP = "grove";
export const MIN_PASSWORD = 8;
const ours = (u: { user_metadata?: Record<string, unknown> } | null | undefined) => u?.user_metadata?.app === APP;

/** Carries the database's own code, so a refusal can be told from a lost connection. */
export class DbError extends Error { constructor(message: string, readonly code = "") { super(message); } }
const fail = (e: { message?: string; code?: string; statusCode?: string } | null) => { if (e) throw new DbError(e.message || "The database did not answer", e.code || e.statusCode || ""); };
export const CONFLICT = "This note was changed somewhere else in the meantime";
export const readVector = (v: unknown): number[] | null => {
  if (Array.isArray(v)) return v as number[];
  if (typeof v !== "string") return null;
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : null; } catch { return null; }
};
/** 1536 numbers carry more than a map needs: neighbours summed in eights keep the order of distances well enough. */
export const shorten = (v: readonly number[], by = 8): number[] => {
  const out = new Array(Math.ceil(v.length / by)).fill(0);
  v.forEach((x, i) => { out[Math.floor(i / by)] += i % 2 ? -x : x; });
  return out;
};

/**
 * The notes as they are in Supabase: the tables, bucket and functions the dashboard uses too, with
 * the signed-in user's own token, so the database's row rules decide what can be read. Runs in the
 * browser and in the local server alike.
 */
export class CloudStore implements Store {
  constructor(readonly db: SupabaseClient, private readonly forgetSession: () => void = () => undefined) {}

  private async uid(): Promise<string> {
    const { data, error } = await this.db.auth.getSession();
    // Without a connection an old session cannot be renewed; that is not the same as being signed out.
    if (!data.session && error?.name === "AuthRetryableFetchError") throw new Error("network: the session could not be renewed");
    if (!data.session || !ours(data.session.user)) throw new Error("Sign in first");
    return data.session.user.id;
  }
  async user() {
    const { data } = await this.db.auth.getSession();
    if (data.session && !ours(data.session.user)) { await this.signOut(); return null; } // from before Grove had its own accounts
    return data.session ? { email: data.session.user.email ?? "" } : null;
  }
  async signIn(email: string, password: string) {
    const { data, error } = await this.db.auth.signInWithPassword({ email, password });
    if (error?.code === "email_not_confirmed") throw new Error("Open the link in the email we sent you first. To get a new one, create the account again.");
    fail(error);
    if (!ours(data.user)) { await this.signOut(); throw new Error("There is no grove for this email. Grove has its own accounts: create one with an email you do not use for MindsetForest."); }
  }
  /** True when the account is open at once, false when the link in the email comes first. */
  async signUp(email: string, password: string, back: string): Promise<boolean> {
    const { data, error } = await this.db.auth.signUp({ email, password, options: { data: { app: APP }, emailRedirectTo: back } });
    if (error?.code === "over_email_send_rate_limit") throw new Error("Too many emails were sent just now. Try again in an hour.");
    fail(error);
    // For an address that is taken the server answers as if all went well, but with no identity and no email.
    if (data.user?.identities?.length === 0) throw new Error("This email is already taken. Sign in, or use another one.");
    return !!data.session;
  }
  async forgot(email: string, back: string) {
    const { error } = await this.db.auth.resetPasswordForEmail(email, { redirectTo: back });
    if (error?.code === "over_email_send_rate_limit") throw new Error("Too many emails were sent just now. Try again in an hour.");
    fail(error);
  }
  async newPassword(password: string) {
    await this.uid();
    const { error } = await this.db.auth.updateUser({ password });
    fail(error);
  }
  async signOut() {
    // Offline the library keeps the session, so it is removed here in any case.
    await this.db.auth.signOut({ scope: "local" }).catch(() => undefined);
    this.forgetSession();
    this.kept.clear();
    this.noteCache = null;
  }

  /** A list that is read again only when its count or newest date changed. */
  private kept = new Map<string, { stamp: string; list: unknown[] }>();
  private async fresh<T>(table: string, column: string, me: string, read: () => Promise<T[]>): Promise<T[]> {
    const { data, count, error } = await this.db.from(table).select(column, { count: "exact" }).eq("user_id", me).order(column, { ascending: false }).limit(1);
    fail(error);
    const stamp = `${me}:${count}:${(data?.[0] as unknown as Record<string, string> | undefined)?.[column] ?? ""}`, had = this.kept.get(table);
    if (had?.stamp === stamp) return had.list as T[];
    const list = await read();
    this.kept.set(table, { stamp, list });
    return list;
  }
  private noteCache: { me: string; byId: Map<string, Note> } | null = null;

  private async pages<T>(read: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>, size = PAGE): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += size) {
      const { data, error } = await read(from, from + size - 1);
      fail(error);
      const page = (data ?? []) as T[];
      out.push(...page);
      if (page.length < size) return out;
    }
  }

  /** The first call reads everything; later ones only what changed. */
  async notes() {
    const me = await this.uid(), had = this.noteCache?.me === me ? this.noteCache.byId : null;
    if (had) {
      const stamps = await this.noteStamps(), get = stamps.filter((s) => had.get(s.id)?.updated_at !== s.updated_at).map((s) => s.id);
      if (get.length <= 500) {
        const here = new Set(stamps.map((s) => s.id));
        for (const id of [...had.keys()]) if (!here.has(id)) had.delete(id);
        for (let i = 0; i < get.length; i += 100) for (const n of await this.notesById(get.slice(i, i + 100))) had.set(n.id, n);
        return [...had.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id));
      }
    }
    const rows = await this.pages<Note>((a, b) => this.db.from("archive_blocks").select(COLUMNS).eq("user_id", me)
      .order("created_at", { ascending: false }).order("id", { ascending: true }).range(a, b));
    this.noteCache = { me, byId: new Map(rows.map((r) => [r.id, r])) };
    return [...this.noteCache.byId.values()];
  }
  async noteStamps() {
    const me = await this.uid();
    return this.pages<Pick<Note, "id" | "updated_at">>((a, b) => this.db.from("archive_blocks").select("id,updated_at").eq("user_id", me).order("id", { ascending: true }).range(a, b));
  }
  async notesById(ids: string[]) {
    const me = await this.uid();
    const { data, error } = await this.db.from("archive_blocks").select(COLUMNS).eq("user_id", me).in("id", ids);
    fail(error);
    return (data ?? []) as Note[];
  }
  async noteVectors(ids: string[]) {
    const me = await this.uid();
    const { data, error } = await this.db.from("archive_blocks").select("id,embedding").eq("user_id", me).in("id", ids);
    fail(error);
    return (data ?? []) as { id: string; embedding: unknown }[];
  }
  async pictureVectors(urls: string[]) {
    const me = await this.uid();
    const { data, error } = await this.db.from("archive_image_meta").select("url,embedding").eq("user_id", me).in("url", urls);
    fail(error);
    return (data ?? []) as { url: string; embedding: unknown }[];
  }
  async pictures() {
    const me = await this.uid();
    return this.fresh<PictureMeta>("archive_image_meta", "analyzed_at", me, () => this.pages<PictureMeta>((a, b) => this.db.from("archive_image_meta").select(META).eq("user_id", me).order("url", { ascending: true }).range(a, b)));
  }
  async tagSources() {
    const me = await this.uid();
    return this.fresh<TagSource>("archive_tag_feedback", "created_at", me, () => this.pages<TagSource>((a, b) => this.db.from("archive_tag_feedback").select("block_id,tag,accepted,source,created_at").eq("user_id", me).order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b)));
  }
  async stamp() {
    const me = await this.uid();
    const [n, p] = await Promise.all([
      this.db.from("archive_blocks").select("updated_at", { count: "exact" }).eq("user_id", me).order("updated_at", { ascending: false }).limit(1),
      this.db.from("archive_image_meta").select("analyzed_at", { count: "exact" }).eq("user_id", me).order("analyzed_at", { ascending: false }).limit(1),
    ]);
    fail(n.error);
    return `${n.count}:${n.data?.[0]?.updated_at ?? ""}:${p.count ?? 0}:${p.data?.[0]?.analyzed_at ?? ""}`;
  }

  /** With an id of our own a save can be sent again after a lost answer without making a second note. */
  async add(n: NewNote, id: string = crypto.randomUUID(), created_at?: string) {
    const row = { ...rowFor(n), id, user_id: await this.uid(), ...(created_at ? { created_at } : {}) };
    const { data, error } = await this.db.from("archive_blocks").insert(row).select(COLUMNS).single();
    if (error?.code === "23505") { const [had] = await this.notesById([id]); if (had) return had; }
    fail(error);
    const note = data as unknown as Note;
    void this.embed(note.id);
    return note;
  }
  async update(id: string, patch: NotePatch, was?: { title: string; content: string }) {
    const me = await this.uid();
    let data: unknown = null;
    // With `was` the write goes through only from the version it was made from; a version that
    // differs in something else (a tag, a star) is tried again.
    for (let i = 0; i < (was ? 3 : 1) && !data; i++) {
      let q = this.db.from("archive_blocks").update(patch).eq("id", id).eq("user_id", me);
      if (was) {
        const [now] = await this.notesById([id]);
        if (!now) break;
        if ((patch.title !== undefined && now.title !== was.title) || (patch.content !== undefined && now.content !== was.content)) throw new Error(CONFLICT);
        q = q.eq("updated_at", now.updated_at);
      }
      const r = await q.select(COLUMNS).maybeSingle();
      fail(r.error);
      data = r.data;
    }
    if (!data) throw new Error("This note is no longer there");
    if (patch.title !== undefined || patch.content !== undefined) void this.embed(id);
    return data as unknown as Note;
  }
  /** The function itself skips a note that looks like it holds a password. */
  async embed(id: string) {
    await this.db.functions.invoke("ai-embed-block", { body: { action: "embed", blockId: id } }).catch(() => null);
  }
  async trash(ids: string[]) { fail((await this.db.rpc("trash_archive_blocks", { ids })).error); }
  async restore(ids: string[]) { fail((await this.db.rpc("restore_archive_blocks", { ids })).error); }

  async meaning(query: string): Promise<MeaningResult> {
    const { data, error } = await this.db.functions.invoke("ai-embed-block", { body: { action: "search", query } });
    if (error || !data) return { notes: [], pictures: [], how: [], problem: "Search by meaning did not answer" };
    return {
      notes: ((data.results ?? []) as NoteHit[]).map(({ id, similarity }) => ({ id, similarity })),
      pictures: (data.images ?? []) as MeaningResult["pictures"],
      how: ["cloud"],
    };
  }
  async related(id: string) {
    const { data, error } = await this.db.rpc("related_archive_blocks", { p_block: id, p_k: 8 });
    fail(error);
    return (data ?? []) as NoteHit[];
  }

  async suggestTags(id: string) {
    const { data, error } = await this.db.functions.invoke("ai-suggest-tags", { body: { mode: "learn", blockIds: [id] } });
    if (error) throw new Error("No tag ideas right now");
    return ((data?.suggestions?.[id] ?? []) as TagChip[]).filter((s) => !s.tag.startsWith("pillar:"));
  }
  async answerTags(id: string, answers: { tag: string; accepted: boolean; source: string }[]) {
    if (!answers.length) return;
    const me = await this.uid();
    fail((await this.db.from("archive_tag_feedback").insert(answers.map((a) => ({ ...a, user_id: me, block_id: id })))).error);
  }

  async look(blockId: string, url: string, colors: PictureMeta["colors"], hues: string[]) {
    if (!url.startsWith("https://")) return null; // a private screenshot is never handed to the cloud model
    const { data, error } = await this.db.functions.invoke("ai-image-analyze", { body: { blockId, url, colors, hues } });
    return error ? null : ((data?.meta ?? null) as PictureMeta | null);
  }
  async previews(urls: string[]) {
    const out: Record<string, LinkPreview | null> = {};
    for (let i = 0; i < urls.length; i += 40) {
      const { data } = await this.db.functions.invoke("link-preview", { body: { urls: urls.slice(i, i + 40) } });
      Object.assign(out, data?.previews ?? {});
    }
    return out;
  }
  async vectors(): Promise<Vec[]> {
    const me = await this.uid();
    const [notes, pics] = await Promise.all([
      this.pages<{ id: string; embedding: unknown }>((a, b) => this.db.from("archive_blocks").select("id,embedding").eq("user_id", me).not("embedding", "is", null).order("id", { ascending: true }).range(a, b), 200),
      this.pages<{ block_id: string; url: string; embedding: unknown }>((a, b) => this.db.from("archive_image_meta").select("block_id,url,embedding").eq("user_id", me).not("embedding", "is", null).order("url", { ascending: true }).range(a, b), 200),
    ]);
    const out: Vec[] = [];
    for (const n of notes) { const v = readVector(n.embedding); if (v) out.push({ id: n.id, v: shorten(v) }); }
    for (const p of pics) { const v = readVector(p.embedding); if (v) out.push({ id: p.block_id, url: p.url, v: shorten(v) }); }
    return out;
  }

  async readVideo(id: string) {
    const { error } = await this.db.functions.invoke("video-read", { body: { blockId: id } });
    if (!error) return;
    const answer = await (error as { context?: Response }).context?.json?.().catch(() => null) as { error?: string; code?: string } | null | undefined;
    throw new Error(answer?.error ?? "AI could not start on this video");
  }
  async videoStates(): Promise<VideoState[]> {
    const me = await this.uid();
    const rows = await this.pages<{ video_id: string; status: string; error: string | null; updated_at: string }>((a, b) => this.db.from("link_summaries").select("video_id,status,error,updated_at").eq("user_id", me).like("video_id", "note:%").order("video_id", { ascending: true }).range(a, b));
    return rows.map((r) => {
      // The function was cut off: nothing will change this row any more.
      const lost = /ing$/.test(r.status) && Date.now() - Date.parse(r.updated_at) > 12 * 60_000;
      return { id: r.video_id.slice(5), state: r.status === "ready" ? "ready" : r.status === "error" || lost ? "failed" : "working", error: lost ? "It took too long and stopped" : r.error };
    });
  }
  async videoUrl(id: string) {
    const { data } = await this.db.storage.from("archive-library-private").createSignedUrl(`${await this.uid()}/video-${id}.mp4`, 6 * 3600);
    return data?.signedUrl ?? null;
  }

  /** Into the Archive's own bucket and path, so every app on this database shows it. */
  async upload(bytes: Blob | Uint8Array, type: string): Promise<string> {
    const ext = PICTURE_TYPES[type];
    if (!ext) throw new Error("Only PNG, JPG, WebP, GIF and AVIF pictures");
    if ((bytes instanceof Uint8Array ? bytes.byteLength : bytes.size) > MAX_PICTURE) throw new Error("Pictures can be up to 10 MB");
    const path = `${await this.uid()}/${Date.now()}-${crypto.randomUUID().slice(0, 12)}.${ext}`;
    const bucket = this.db.storage.from("archive-images");
    const { error } = await bucket.upload(path, bytes as Blob, { contentType: type });
    fail(error);
    return bucket.getPublicUrl(path).data.publicUrl;
  }
  async privatePicture(key: string): Promise<Blob> {
    const { data, error } = await this.db.storage.from("archive-library-private").download(`${await this.uid()}/${key.slice(PRIVATE.length)}`);
    if (error || !data) throw new Error("This screenshot is not available");
    return data;
  }
}

/** A note agents do not get to read: it looks like it holds a password, a token or a key. */
export const isSecret = (n: Pick<Note, "title" | "content">, extra = "") => looksLikeCredential(`${n.title}\n\n${n.content}\n${extra}`);
