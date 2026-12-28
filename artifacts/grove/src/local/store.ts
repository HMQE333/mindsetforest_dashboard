import { cardOf, picturesOf, PRIVATE } from "../core/card";
import type { CloudStore } from "../core/cloud";
import { readVector } from "../core/cloud";
import { MAX_PICTURE, rowFor, sniffPicture } from "../core/save";
import type { MeaningResult, NewNote, Note, NotePatch, PictureMeta, Store } from "../core/types";
import type { Mirror } from "./db";
import type { EyeLike } from "./eye";
import type { Pictures } from "./files";

const isOffline = (e: unknown) => /fetch failed|failed to fetch|network|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|timeout|aborted|socket/i.test(e instanceof Error ? e.message : String(e));
/** The address a picture saved offline has until it is uploaded. */
export const PENDING = "https://pending.grove.invalid/";
const byRank = (lists: string[][]) => {
  const score = new Map<string, number>();
  for (const l of lists) [...new Set(l)].forEach((k, i) => score.set(k, (score.get(k) ?? 0) + 1 / (20 + i)));
  return [...score].sort((a, b) => b[1] - a[1]);
};

/**
 * The Archive for this computer: reads come from the copy here, writes go to the shared database and
 * into the copy. Without a connection new notes and pictures wait here and are sent later; changes
 * to notes that already exist need the connection, so two devices never overwrite each other blindly.
 */
export class LocalStore implements Store {
  online = true;
  constructor(readonly mirror: Mirror, readonly cloud: CloudStore, readonly pics: Pictures, readonly eye: EyeLike, private readonly changed: () => void) {}

  private async net<T>(work: () => Promise<T>): Promise<T> {
    try { const r = await work(); if (!this.online) { this.online = true; this.changed(); } return r; }
    catch (e) {
      if (!isOffline(e)) throw e;
      if (this.online) { this.online = false; this.changed(); }
      throw new Error("There is no connection to your database right now");
    }
  }

  user() { return this.cloud.user(); }
  async signIn(email: string, password: string) {
    await this.net(() => this.cloud.signIn(email, password));
    const owner = (await this.cloud.user())?.email ?? "";
    const before = this.mirror.get("owner");
    if (before && before !== owner) { this.mirror.forget(); this.pics.forget(); }
    this.mirror.set("owner", owner);
    void this.sync();
  }
  /** Signing out takes the copy off this computer too. */
  async signOut() {
    if (this.mirror.waiting().length) throw new Error("Some notes are still waiting to be sent. Connect first, so they are not lost.");
    await this.cloud.signOut();
    this.mirror.forget();
    this.pics.forget();
    this.changed();
  }
  notes() { return Promise.resolve(this.mirror.notes()); }
  pictures() { return Promise.resolve(this.mirror.pictures()); }
  tagSources() { return Promise.resolve(this.mirror.tagSources()); }
  stamp() { return Promise.resolve(this.mirror.get("stamp") ?? ""); }

  async add(n: NewNote): Promise<Note> {
    const row = rowFor(n), id = crypto.randomUUID(), at = new Date().toISOString();
    // Written here first: a power cut between the click and the answer loses nothing.
    this.mirror.addWaiting({ id, at, note: row });
    this.changed();
    if (!row.content.includes(PENDING)) {
      try {
        const saved = await this.net(() => this.cloud.add(row, id, at));
        this.mirror.putNotes([saved]);
        this.mirror.dropWaiting(id);
        this.changed();
        return saved;
      } catch (e) {
        if (this.online) { this.mirror.dropWaiting(id); this.changed(); throw e; }
      }
    }
    return this.mirror.note(id)!;
  }
  async update(id: string, patch: NotePatch) {
    if (this.mirror.note(id)?.waiting) throw new Error("This note is still waiting to be sent");
    const n = await this.net(() => this.cloud.update(id, patch));
    this.mirror.putNotes([n]);
    this.changed();
    return n;
  }
  async trash(ids: string[]) {
    const wait = new Set(this.mirror.waiting().map((w) => w.id));
    for (const id of ids) if (wait.has(id)) this.mirror.dropWaiting(id);
    const sent = ids.filter((id) => !wait.has(id));
    if (sent.length) { await this.net(() => this.cloud.trash(sent)); this.mirror.dropNotes(sent); }
    this.changed();
  }
  async restore(ids: string[]) {
    await this.net(() => this.cloud.restore(ids));
    this.mirror.putNotes(await this.cloud.notesById(ids));
    this.changed();
  }

  async upload(bytes: Uint8Array): Promise<string> {
    const type = sniffPicture(bytes);
    if (!type) throw new Error("Only PNG, JPG, WebP, GIF and AVIF pictures");
    if (bytes.byteLength > MAX_PICTURE) throw new Error("Pictures can be up to 10 MB");
    let url: string;
    try { url = await this.net(() => this.cloud.upload(bytes, type)); }
    catch (e) { if (this.online) throw e; url = `${PENDING}${crypto.randomUUID()}`; }
    this.pics.put(url, bytes);
    return url;
  }

  // -- finding ------------------------------------------------------------------------------
  private ownerOf(): Map<string, string> {
    const m = new Map<string, string>();
    for (const n of this.mirror.notes()) for (const u of cardOf(n).pictures) if (!m.has(u)) m.set(u, n.id);
    return m;
  }
  async meaning(query: string): Promise<MeaningResult> {
    const slow = new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 12_000).unref());
    const [cloud, eye] = await Promise.all([
      Promise.race([this.cloud.meaning(query), slow]).catch((): MeaningResult => ({ notes: [], pictures: [], how: [], problem: "Search by meaning needs a connection" })),
      this.eyeSearch(query),
    ]);
    const owner = this.ownerOf();
    const pictures = byRank([[...cloud.pictures].sort((a, b) => b.similarity - a.similarity).map((p) => p.url), eye]).flatMap(([url, similarity]) => {
      const block_id = owner.get(url);
      return block_id ? [{ url, block_id, similarity }] : [];
    });
    return { notes: cloud.notes, pictures, how: [...cloud.how, ...(this.eye.state === "on" ? ["eye" as const] : [])], problem: cloud.problem };
  }
  /** Pictures that look like the words; the scores only mean something next to the best one. */
  private async eyeSearch(words: string): Promise<string[]> {
    if (this.eye.state !== "on" || !this.mirror.vecs("eye_vec").size) return [];
    try {
      const hits = this.mirror.nearest("eye_vec", await this.eye.text(words), 16);
      return hits.filter((h) => h.s >= 0.06 && h.s >= hits[0].s * 0.8).map((h) => h.key);
    } catch { return []; }
  }
  async related(id: string) {
    const n = this.mirror.note(id);
    if (!n) return [];
    const owner = this.ownerOf(), lists: string[][] = [];
    const urls = cardOf(n).pictures;
    const text = this.mirror.vecs("note_vec").get(id);
    const wordy = cardOf(n).text.length > 40 || !urls.length;
    if (text && wordy) lists.push(this.mirror.nearest("note_vec", text, 10, (k) => k === id).filter((h) => h.s > 0.3).map((h) => h.key));
    for (const u of urls.slice(0, 3)) for (const [t, min] of [["picture_vec", 0.45], ["eye_vec", 0.6]] as const) {
      const v = this.mirror.vecs(t).get(u);
      if (v) lists.push(this.mirror.nearest(t, v, 10, (k) => owner.get(k) === id).filter((h) => h.s > min).flatMap((h) => owner.get(h.key) ?? []));
    }
    // A picture nothing looks like still has neighbours by its words.
    if (text && !lists.flat().length) lists.push(this.mirror.nearest("note_vec", text, 8, (k) => k === id).filter((h) => h.s > 0.2).map((h) => h.key));
    return byRank(lists).slice(0, 8).map(([k, similarity]) => ({ id: k, similarity }));
  }
  vectors() { return Promise.resolve(this.mirror.mapVectors()); }

  suggestTags(id: string) { return this.net(() => this.cloud.suggestTags(id)); }
  async answerTags(id: string, answers: { tag: string; accepted: boolean; source: string }[]) {
    await this.net(() => this.cloud.answerTags(id, answers));
    const at = new Date().toISOString();
    this.mirror.set("tag_sources", JSON.stringify([...this.mirror.tagSources(), ...answers.map((a) => ({ ...a, block_id: id, created_at: at }))]));
    this.changed();
  }
  async look(blockId: string, url: string, colors: PictureMeta["colors"], hues: string[]) {
    const m = await this.net(() => this.cloud.look(blockId, url, colors, hues));
    if (m) { this.mirror.setPictures([...this.mirror.pictures().filter((p) => p.url !== url), m]); this.changed(); }
    return m;
  }
  async previews(urls: string[]) {
    const had = this.mirror.previews(urls), ask = urls.filter((u) => !(u in had));
    if (ask.length && this.online) {
      const got = await this.net(() => this.cloud.previews(ask)).catch(() => ({}));
      this.mirror.putPreviews(got);
      Object.assign(had, got);
    }
    return had;
  }

  // -- keeping up ---------------------------------------------------------------------------
  private syncing: Promise<void> | null = null;
  sync(): Promise<void> { return (this.syncing ??= this.run().catch(() => undefined).finally(() => { this.syncing = null; })); }

  private async run() {
    if (!(await this.cloud.user())) return;
    await this.send();
    const stamp = await this.net(() => this.cloud.stamp());
    if (stamp !== this.mirror.get("stamp")) {
      const server = new Map((await this.net(() => this.cloud.noteStamps())).map((s) => [s.id, s.updated_at]));
      const here = this.mirror.stamps();
      const get = [...server].filter(([id, at]) => here.get(id) !== at).map(([id]) => id);
      for (let i = 0; i < get.length; i += 100) { this.mirror.putNotes(await this.net(() => this.cloud.notesById(get.slice(i, i + 100)))); this.changed(); }
      const gone = [...here.keys()].filter((id) => !server.has(id));
      if (gone.length) this.mirror.dropNotes(gone);
      this.mirror.setPictures(await this.net(() => this.cloud.pictures()));
      this.mirror.set("tag_sources", JSON.stringify(await this.net(() => this.cloud.tagSources())));
      this.mirror.set("stamp", stamp);
      this.changed();
    }
    await this.fetchVectors();
    await this.fetchPictures();
    await this.lookAtPictures();
  }

  /** What was saved without a connection, oldest first. */
  private async send() {
    for (const w of this.mirror.waiting()) {
      let content = w.note.content;
      for (const url of picturesOf(content).filter((u) => u.startsWith(PENDING))) {
        const file = this.pics.have(url);
        if (!file) continue;
        const bytes = new Uint8Array((await import("node:fs")).readFileSync(file.path));
        const real = await this.net(() => this.cloud.upload(bytes, file.type));
        this.pics.put(real, bytes);
        content = content.split(url).join(real);
        this.mirror.addWaiting({ ...w, note: { ...w.note, content } });
      }
      const saved = await this.net(() => this.cloud.add({ ...w.note, content }, w.id, w.at));
      this.mirror.putNotes([saved]);
      this.mirror.dropWaiting(w.id);
      this.changed();
    }
  }
  private async fetchVectors() {
    const notes = this.mirror.missing("note_vec", this.mirror.notes().filter((n) => !n.waiting).map((n) => n.id));
    for (let i = 0; i < notes.length; i += 40) {
      const ids = notes.slice(i, i + 40), got = new Map((await this.net(() => this.cloud.noteVectors(ids))).map((r) => [r.id, readVector(r.embedding)]));
      this.mirror.putVecs("note_vec", ids.map((id) => [id, got.get(id) ?? null]));
    }
    const urls = this.mirror.missing("picture_vec", this.mirror.pictures().map((p) => p.url));
    for (let i = 0; i < urls.length; i += 20) {
      const some = urls.slice(i, i + 20), got = new Map((await this.net(() => this.cloud.pictureVectors(some))).map((r) => [r.url, readVector(r.embedding)]));
      this.mirror.putVecs("picture_vec", some.map((u) => [u, got.get(u) ?? null]));
    }
  }
  pictureUrls(): string[] { return [...new Set(this.mirror.notes().flatMap((n) => cardOf(n).pictures))]; }
  private async fetchPictures() {
    const todo = this.pictureUrls().filter((u) => !u.startsWith(PENDING) && !this.pics.have(u) && !this.pics.failedLately(u));
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < todo.length) await this.pics.get(todo[next++]).catch(() => null); }));
  }
  private async lookAtPictures() {
    if (this.eye.state !== "on") return;
    const todo = this.mirror.missing("eye_vec", this.pictureUrls().filter((u) => this.pics.have(u)));
    for (const u of todo) {
      const v = await this.eye.picture(this.pics.have(u)!.path).catch(() => null);
      this.mirror.putVecs("eye_vec", [[u, v]]);
    }
    if (todo.length) this.changed();
  }
  progress() {
    const urls = this.pictureUrls();
    return { notes: this.mirror.notes().length, waiting: this.mirror.waiting().length, pictures: urls.length, here: urls.filter((u) => this.pics.have(u)).length, seen: this.mirror.vecs("eye_vec").size, online: this.online, eye: this.eye.state, eyeProblem: this.eye.problem };
  }
}
export { PRIVATE };
