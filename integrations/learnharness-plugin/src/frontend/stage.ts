import type { Board, BoardStep, View } from "../shared/types.ts";
import { SPEEDS, nextSpeed, type Speed } from "../shared/commands.ts";
import { aspectOf, compareMode, viewFor } from "../shared/picture.ts";
import { filmOf, videoIsOld, videoKey, type BoardStore } from "./board-store.ts";
import { button, h, rewriter, type Life } from "./dom.ts";
import { getLang, pick, t } from "./i18n.ts";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const speedText = (speed: number): string => `${String(speed).replace(".", getLang() === "pl" ? "," : ".")}×`;
/** One speed for the whole page: whoever slowed one film down wants the next one slow too. */
let speed: Speed = 1;
const speedListeners = new Set<() => void>();
const halvesOf = (step: BoardStep | undefined) => !!step && compareMode(step.manifest, step.compare) === "halves";
/** What stands there while the model thinks. A picture that takes half a minute must not look like one that got stuck. Beside a picture that is
 * already there is room for one word and the seconds. */
export const thinkingText = (seconds: number, change: boolean) => (change ? "thinkingChange" : seconds >= 25 ? "thinkingLong" : seconds >= 8 ? "thinkingOn" : "thinking");
/** Seconds since the plan was asked for; both clocks are of one computer, but never trust that. */
export const waited = (since: string | undefined, now = Date.now()): number => { const s = since ? Math.floor((now - Date.parse(since)) / 1000) : 0; return s > 0 && s < 600 ? s : 0; };

/** Which view belongs in a place of this size. The wide one wherever its words can be read; and where the
 * height is what is missing, the compact one would only be smaller, not easier to read. */
export function viewIn(width: number, height: number, halves = false): View {
	/** CSS pixels one unit of the drawing takes: what decides how large the words are. */
	const unit = (view: View) => Math.min(width, height * aspectOf(view, halves)) / (aspectOf(view, halves) * (!halves ? 8 : view === "wide" ? 8.8 : 17.6));
	if (viewFor(Math.min(width, height * aspectOf("wide", halves)), halves) === "wide") return "wide";
	// Words in the compact view are 1.15 times larger to begin with.
	return unit("compact") * 1.15 > unit("wide") * 1.5 ? "compact" : "wide";
}

/** The picture: a still at once, the animation over it as soon as it exists, a live frame while a
 * slider moves. A chain of boxes plays through its steps; the dots go to one of them. */
export function mountStage(root: HTMLElement, store: BoardStore, life: Life, options: {
	onStep?(step: BoardStep | undefined): void; onFullScreen?(): void; bigger?: HTMLElement;
	/** The place has a height of its own (the full screen): the picture fills it. */
	fills?(): boolean;
	/** The same film already runs elsewhere on the page. */
	quiet?(): boolean;
	/** The first board seen here is finished already. Normally it waits to be played. */
	eager?(board: Board): boolean;
} = {}) {
	let current = "", asked = "", live: string | undefined, liveFor = "";
	/** The step whose film starts by itself once it is here: after a new ask, and along a chain.
	 * Moving a slider never starts a film. */
	let wants = "", quiet = false, seenAny = false, waits = false;

	const image = h("img", { class: "mfc-still", alt: "", hidden: true, draggable: false });
	const video = h("video", { class: "mfc-film", muted: true, playsInline: true, preload: "auto", hidden: true });
	video.disablePictureInPicture = true;
	const note = h("div", { class: "mfc-stage-note", role: "status", aria: { live: "polite" } });
	const begin = h("button", { type: "button", class: "mfc-begin", hidden: true, on: { click: (e: Event) => { e.stopPropagation(); void toggle(); } } });
	const screen = h("div", { class: "mfc-screen", data: { screen: "" } }, image, video, note, begin);
	const play = button({ label: t("play"), icon: "play", iconOnly: true, kind: "quiet", id: "play", run: toggle });
	const line = h("input", { type: "range", class: "mfc-slider mfc-scrub", min: "0", max: "1000", step: "1", value: "0", aria: { label: t("position") } });
	const paintLine = () => line.style.setProperty("--at", String(Number(line.value) / 1000));
	const progress = h("span", { class: "mfc-hint mfc-transport-note", role: "status", hidden: true });
	const tempo = button({ label: speedText(speed), kind: "quiet", id: "speed", run() { setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + SPEEDS.length - 1) % SPEEDS.length]!); } });
	const dots = h("div", { class: "mfc-dots", role: "group", aria: { label: t("steps") } });
	const full = options.onFullScreen && button({ label: t("fullScreen"), icon: "expand", iconOnly: true, kind: "quiet", id: "full", run: options.onFullScreen });
	const bar = h("div", { class: "mfc-transport" }, play, line, progress, tempo, options.bigger, full);
	const caption = h("p", { class: "mfc-caption" }), captions = rewriter(caption, life);
	const sayCaption = (text: string, of: string) => captions(text, of, () => { caption.textContent = text; });
	// Each picture of a chain has its own sentence, right beside its number.
	root.append(screen, bar, h("div", { class: "mfc-chain" }, dots, caption));

	const step = () => store.board?.steps.find((s) => s.id === current);
	const showFilm = (on: boolean) => { video.hidden = !on; image.hidden = on || !image.src; if (on) { waits = false; paintBegin(); } };
	const paintBegin = () => { begin.hidden = !waits || !video.src || !video.hidden; };
	async function toggle() {
		if (!video.src || !video.paused && !video.hidden) { video.pause(); return; }
		if (live) { dropLive(); paint(); }
		showFilm(true); quiet = false;
		await start();
	}
	/** A play() cut short by a newer picture is not an error. */
	const start = () => { video.playbackRate = speed; return video.play().catch(() => {}); };
	const paintPlay = () => {
		const going = !video.paused && !video.ended && !video.hidden;
		play.set(going ? { label: t("pause"), icon: "pause" } : { label: t(video.ended ? "playAgain" : "play"), icon: video.ended ? "replay" : "play" });
	};
	const paintSpeed = () => { video.defaultPlaybackRate = speed; video.playbackRate = speed; tempo.set({ label: speedText(speed), title: t("speedIs", { x: speedText(speed) }), pressed: speed !== 1 }); tempo.setAttribute("aria-label", t("speedIs", { x: speedText(speed) })); };
	function setSpeed(next: Speed) { speed = next; for (const listener of [...speedListeners]) listener(); }
	speedListeners.add(paintSpeed); life.own(() => { speedListeners.delete(paintSpeed); }); paintSpeed();
	for (const name of ["play", "pause", "ended", "loadeddata"] as const) video.addEventListener(name, paintPlay, { signal: life.signal });
	video.addEventListener("timeupdate", () => { if (video.duration) { line.value = String(Math.round(video.currentTime / video.duration * 1000)); paintLine(); } }, { signal: life.signal });
	video.addEventListener("ended", () => {
		const steps = store.board?.steps ?? [], next = steps[steps.findIndex((s) => s.id === current) + 1];
		if (next && !quiet && !document.hidden) life.after(500, () => { if (video.ended && !quiet && step()) choose(next.id, true); });
	}, { signal: life.signal });
	line.addEventListener("input", () => {
		if (!video.duration) return;
		if (live) dropLive();
		quiet = true; video.pause(); showFilm(true); paintLine(); video.currentTime = Number(line.value) / 1000 * video.duration;
	}, { signal: life.signal });
	screen.addEventListener("click", () => { if (video.src) void toggle(); }, { signal: life.signal });

	// ---------------------------------------------------------------- how wide is it here
	/** How tall it may get here. */
	const tallest = () => {
		const cap = options.fills?.() ? screen.clientHeight : parseFloat(getComputedStyle(screen).maxHeight);
		return cap > 0 ? cap : Infinity;
	};
	/** Where the height is the limit, the picture is narrower than its place. */
	const usable = () => Math.min(screen.clientWidth, tallest() * aspectOf(store.view, halvesOf(step())));
	let looked = false, settleView = () => {};
	const look = () => { if (screen.clientWidth) { looked = true; store.setView(viewIn(screen.clientWidth, tallest(), halvesOf(step()))); } };
	const sizes = new ResizeObserver(() => { settleView(); if (looked) settleView = life.after(250, look); else look(); });
	sizes.observe(screen); life.own(() => sizes.disconnect());

	function dropLive() { if (live) URL.revokeObjectURL(live); live = undefined; liveFor = ""; }
	life.own(dropLive);
	function dropFilm() { video.pause(); video.removeAttribute("src"); delete video.dataset.key; waits = false; showFilm(false); paintBegin(); }
	function choose(id: string, playIt = false) {
		if (id === current) return;
		current = id; dropLive(); dropFilm(); video.load();
		wants = playIt ? id : "";
		look(); paint(); options.onStep?.(step());
	}
	let ticking = () => {};
	function paint() {
		const board = store.board, steps = board?.steps ?? [], view = store.view, thinking = board?.phase === "thinking";
		const ask = board ? `${board.id}/${board.asked}` : "", over = thinking || board?.phase === "failed", isNew = ask !== asked && !over;
		if (!over) asked = ask; // while it thinks, and when that failed, the picture is still the one before
		if (!steps.some((s) => s.id === current)) {
			// Another picture took the place of this one without a new ask: a new box was accepted.
			if (current && steps[0] && !calm()) { wants = steps[0].id; quiet = false; }
			current = steps[0]?.id ?? ""; dropLive(); image.removeAttribute("src"); dropFilm();
			if (looked) look();
			options.onStep?.(step());
		}
		// A board that was already finished when this panel opened stays still until asked to play.
		if (isNew) { quiet = false; wants = board?.phase === "ready" && !seenAny && !options.eager?.(board) || options.quiet?.() ? "" : steps[0]?.id ?? "soon"; }
		else if (wants === "soon" && steps[0]) wants = steps[0].id;
		seenAny ||= !!board || store.loaded;
		const now = step(), media = now ? store.media(now.id) : {};
		screen.style.setProperty("--mfc-aspect", String(aspectOf(view, halvesOf(now))));
		screen.dataset.view = view; screen.dataset.paper = store.theme; screen.classList.toggle("mfc-halves", halvesOf(now));
		root.classList.toggle("mfc-stage-empty", !now);
		root.classList.toggle("mfc-stage-waiting", thinking && !now || !!now && !media.still && !live && !over);
		if (now) {
			const picture = live && liveFor === now.id ? live : media.still?.url;
			if (picture && image.getAttribute("src") !== picture) image.src = picture;
			image.alt = `${pick(now.manifest.title)}. ${now.caption || pick(now.manifest.says)}`;
			const film = media.video, fresh = film && film.key === videoKey(now, view) && !videoIsOld(now, view); // not the film of a moment ago
			if (film && fresh && video.dataset.key !== `${now.id}${film.url}`) {
				video.dataset.key = `${now.id}${film.url}`; video.src = film.url; video.playbackRate = speed; line.value = "0"; paintLine();
				if (wants === now.id && !live) {
					wants = "";
					if (calm()) { waits = true; showFilm(false); begin.replaceChildren(h("strong", {}, t("playFilm")), h("span", {}, t("playCalm"))); } else { showFilm(true); void start(); }
				} else showFilm(false);
			} else if (!fresh && video.dataset.key) {
				// It was running and only the view changed (a window was made larger): the new one goes on.
				if (!video.paused && !video.hidden) wants = now.id;
				dropFilm();
			}
			else if (video.hidden && image.src) image.hidden = false;
		}
		const has = !!video.src && !!video.dataset.key, state = now && filmOf(now, view).state;
		play.set({ disabled: !has }); line.disabled = !has; paintBegin();
		const seconds = thinking ? waited(board?.since) : 0;
		ticking(); if (thinking) ticking = life.after(1000, paint);
		const waiting = `${t(thinkingText(seconds, !!now))}${seconds > 5 ? ` ${t("seconds", { n: seconds })}` : ""}`;
		note.textContent = !board ? "" : thinking && !now ? waiting : now && !media.still && !live && !over ? t("drawing") : "";
		// Below the picture, not over it: the picture is already there to be read.
		progress.textContent = !now || !media.still ? "" : thinking ? waiting : state === "queued" || state === "rendering" ? t("animating") : state === "failed" ? t("filmFailed") : "";
		progress.title = now && filmOf(now, view).error || "";
		progress.classList.toggle("mfc-working", thinking || state !== "failed");
		progress.hidden = !progress.textContent; line.hidden = !progress.hidden; tempo.hidden = line.hidden;
		// With one picture its sentences stand with the words below; in a chain every step has its own, and what to look at in it.
		sayCaption(steps.length > 1 ? [now?.caption, now?.look].filter(Boolean).map((part) => /[.!?…]["”)]?$/.test(part!) ? part : `${part}.`).join(" ") : "", `${board?.id}/${board?.version ?? 1}/${now?.id}`);
		dots.hidden = steps.length < 2;
		dots.replaceChildren(...(steps.length > 1 ? steps.map((s, i) => h("button", {
			type: "button", class: "mfc-step", title: s.caption || pick(s.manifest.title),
			aria: { label: t("stepN", { n: i + 1, all: steps.length }), current: String(s.id === current) }, on: { click: () => { quiet = true; choose(s.id, true); } },
		}, String(i + 1))) : []));
		bar.hidden = !now;
		paintPlay();
	}
	life.own(store.onChange(paint));
	paint();
	return {
		get step() { return step(); },
		choose, look,
		/** The film ones of commands.ts. False: there is no film to do it to. */
		command(what: "slower" | "faster" | "normal" | "replay" | "play" | "stop"): boolean {
			if (what === "slower" || what === "faster" || what === "normal") { setSpeed(what === "normal" ? 1 : nextSpeed(speed, what)); if (video.src && (video.paused || video.ended)) { video.currentTime = 0; void toggle(); } return true; }
			if (!video.src) return false;
			if (what === "stop") { video.pause(); return true; }
			if (what === "replay") { video.pause(); video.currentTime = 0; }
			if (video.paused || video.hidden) void toggle();
			return true;
		},
		get speed() { return speed; },
		/** A frame rendered for the slider positions of this moment. */
		showLive(url: string) {
			dropLive(); live = url; liveFor = current; wants = ""; waits = false;
			video.pause(); image.src = url; showFilm(false); paintPlay(); paintBegin();
		},
		/** The saved picture has caught up with the sliders. */
		settleLive() { if (live) { const at = step(); if (at && store.media(at.id).still) { dropLive(); paint(); } } },
		width: () => Math.min(854, Math.max(320, Math.round(Math.min(usable(), screen.clientWidth) * Math.min(devicePixelRatio || 1, 2) / 2) * 2)),
	};
}
export type Stage = ReturnType<typeof mountStage>;
