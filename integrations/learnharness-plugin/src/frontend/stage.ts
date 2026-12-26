import type { BoardStep } from "../shared/types.ts";
import { videoIsOld, videoKey, type BoardStore } from "./board-store.ts";
import { button, h, type Life } from "./dom.ts";
import { pick, t } from "./i18n.ts";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The picture: a still at once, the animation over it as soon as it exists, a live frame while a
 * slider moves. A chain of boxes plays through its steps; the dots go to one of them. */
export function mountStage(root: HTMLElement, store: BoardStore, life: Life, options: { onStep?(step: BoardStep | undefined): void } = {}) {
	let current = "", asked = "", live: string | undefined, liveFor = "";
	/** The step whose film starts by itself once it is here: after a new ask, and along a chain.
	 * Moving a slider never starts a film. */
	let wants = "", quiet = false, seenAny = false;

	const image = h("img", { class: "mfc-still", alt: "", hidden: true, draggable: false });
	const video = h("video", { class: "mfc-film", muted: true, playsInline: true, preload: "auto", hidden: true });
	video.disablePictureInPicture = true;
	const note = h("div", { class: "mfc-stage-note", role: "status", aria: { live: "polite" } });
	const screen = h("div", { class: "mfc-screen", data: { screen: "" } }, image, video, note);
	const play = button({ label: t("play"), icon: "play", iconOnly: true, kind: "quiet", id: "play", run: toggle });
	const line = h("input", { type: "range", class: "mfc-scrub", min: "0", max: "1000", step: "1", value: "0", aria: { label: t("position") } });
	const progress = h("span", { class: "mfc-hint mfc-transport-note", role: "status", hidden: true });
	const dots = h("div", { class: "mfc-dots", role: "group", aria: { label: t("steps") } });
	const full = button({ label: t("fullScreen"), icon: "expand", iconOnly: true, kind: "quiet", id: "full", run: async () => {
		if (document.fullscreenElement) await document.exitFullscreen(); else await screen.requestFullscreen?.();
	} });
	const bar = h("div", { class: "mfc-transport" }, play, line, progress, dots, full);
	const caption = h("p", { class: "mfc-caption" });
	root.append(screen, bar, caption);

	const step = () => store.board?.steps.find((s) => s.id === current);
	const showFilm = (on: boolean) => { video.hidden = !on; image.hidden = on || !image.src; };
	async function toggle() {
		if (!video.src || !video.paused && !video.hidden) { video.pause(); return; }
		if (live) { dropLive(); paint(); }
		showFilm(true); quiet = false;
		await start();
	}
	/** A play() cut short by a newer picture is not an error. */
	const start = () => video.play().catch(() => {});
	const paintPlay = () => {
		const going = !video.paused && !video.ended && !video.hidden;
		play.set(going ? { label: t("pause"), icon: "pause" } : { label: t(video.ended ? "playAgain" : "play"), icon: video.ended ? "replay" : "play" });
	};
	for (const name of ["play", "pause", "ended", "loadeddata"] as const) video.addEventListener(name, paintPlay, { signal: life.signal });
	video.addEventListener("timeupdate", () => { if (video.duration) { line.value = String(Math.round(video.currentTime / video.duration * 1000)); line.style.setProperty("--at", `${Number(line.value) / 10}%`); } }, { signal: life.signal });
	video.addEventListener("ended", () => {
		const steps = store.board?.steps ?? [], next = steps[steps.findIndex((s) => s.id === current) + 1];
		if (next && !quiet && !document.hidden) life.after(500, () => { if (video.ended && !quiet && step()) choose(next.id, true); });
	}, { signal: life.signal });
	line.addEventListener("input", () => {
		if (!video.duration) return;
		if (live) dropLive();
		quiet = true; video.pause(); showFilm(true); video.currentTime = Number(line.value) / 1000 * video.duration;
	}, { signal: life.signal });
	screen.addEventListener("click", () => { if (video.src) void toggle(); }, { signal: life.signal });

	function dropLive() { if (live) URL.revokeObjectURL(live); live = undefined; liveFor = ""; }
	life.own(dropLive);
	function choose(id: string, playIt = false) {
		if (id === current) return;
		current = id; dropLive(); video.pause(); video.removeAttribute("src"); video.load(); delete video.dataset.key; showFilm(false);
		wants = playIt ? id : "";
		paint(); options.onStep?.(step());
	}
	function paint() {
		const board = store.board, steps = board?.steps ?? [];
		const ask = board ? `${board.id}/${board.asked}` : "", isNew = ask !== asked;
		asked = ask;
		if (!steps.some((s) => s.id === current)) {
			// Another picture took the place of this one without a new ask: a new box was accepted.
			if (current && steps[0] && !calm()) { wants = steps[0].id; quiet = false; }
			current = steps[0]?.id ?? ""; dropLive(); video.pause(); video.removeAttribute("src"); delete video.dataset.key; image.removeAttribute("src"); showFilm(false);
			options.onStep?.(step());
		}
		// A board that was already finished when this panel opened stays still until asked to play.
		if (isNew) { quiet = false; wants = calm() || (board?.phase === "ready" && !seenAny) ? "" : steps[0]?.id ?? "soon"; }
		else if (wants === "soon" && steps[0]) wants = steps[0].id;
		seenAny ||= !!board || store.loaded;
		const now = step(), media = now ? store.media(now.id) : {};
		root.classList.toggle("mfc-stage-empty", !now);
		root.classList.toggle("mfc-stage-waiting", board?.phase === "thinking" || (!!now && !media.still && !live && board?.phase !== "failed"));
		if (now) {
			const picture = live && liveFor === now.id ? live : media.still?.url;
			if (picture && image.getAttribute("src") !== picture) image.src = picture;
			image.alt = `${pick(now.manifest.title)}. ${now.caption || pick(now.manifest.says)}`;
			const film = media.video, fresh = film && film.key === videoKey(now) && !videoIsOld(now); // not the film of a moment ago
			if (film && fresh && video.dataset.key !== `${now.id}${film.url}`) {
				video.dataset.key = `${now.id}${film.url}`; video.src = film.url; line.value = "0"; line.style.setProperty("--at", "0%");
				if (wants === now.id && !live) { wants = ""; showFilm(true); void start(); }
				else showFilm(false);
			} else if (!fresh && video.dataset.key) { video.pause(); video.removeAttribute("src"); delete video.dataset.key; showFilm(false); }
			else if (video.hidden && image.src) image.hidden = false;
		}
		const has = !!video.src && !!video.dataset.key;
		play.set({ disabled: !has }); line.disabled = !has;
		const state = now?.films.wide.state;
		note.textContent = !board ? "" : board.phase === "thinking" ? t("thinking")
			: now && !media.still && !live && board.phase !== "failed" ? t("drawing")
			: "";
		// Below the picture, not over it: the picture is already there to be read.
		progress.textContent = note.textContent || !now ? "" : state === "queued" || state === "rendering" ? t("animating") : state === "failed" ? t("filmFailed") : "";
		progress.title = now?.films.wide.error ?? "";
		progress.classList.toggle("mfc-working", state !== "failed");
		progress.hidden = !progress.textContent; line.hidden = !progress.hidden;
		caption.textContent = board?.phase === "thinking" ? "" : now?.caption ?? "";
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
		choose,
		/** A frame rendered for the slider positions of this moment. */
		showLive(url: string) {
			dropLive(); live = url; liveFor = current; wants = "";
			video.pause(); image.src = url; showFilm(false); paintPlay();
		},
		/** The saved picture has caught up with the sliders. */
		settleLive() { if (live) { const at = step(); if (at && store.media(at.id).still) { dropLive(); paint(); } } },
		width: () => Math.min(854, Math.max(320, Math.round(screen.clientWidth * Math.min(devicePixelRatio || 1, 2) / 2) * 2)),
	};
}
export type Stage = ReturnType<typeof mountStage>;
