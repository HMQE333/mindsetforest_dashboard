import type { PluginDictationHandle, PluginUi } from "learnharness-plugin-api";
import { button, fill, h, icon, type Life } from "./dom.ts";
import { getLang, t } from "./i18n.ts";
import { keep, recall } from "./local.ts";

const TALK_ID = "plugin:mindsetforest-companion:talk-to-board", TALK_DEFAULT = "mod+shift+y";
/** The learner can give the action another key in the app's settings; those live in this browser. */
export function talkKeys(platform = navigator.platform, stored = (() => { try { return localStorage.getItem("lh:keymap"); } catch { return null; } })()): string {
	let binding = TALK_DEFAULT;
	try { const own = (JSON.parse(stored ?? "{}") as Record<string, unknown>)[TALK_ID]; if (typeof own === "string") binding = own; } catch { /* Keep the default. */ }
	const mac = /mac|iphone|ipad/i.test(platform);
	const names: Record<string, string> = mac ? { mod: "⌘", alt: "⌥", shift: "⇧" } : { mod: "Ctrl", alt: "Alt", shift: "Shift" };
	return binding ? binding.split("+").map((key) => names[key] ?? key.toUpperCase()).join(mac ? "" : "+") : "";
}

/** Tells when somebody has spoken and then stopped. Fed with the loudness the app itself shows (0..1). */
export function createSilence(quietMs = 2200) {
	let floor = 1, loud = 0, last = 0;
	return (level: number, now: number): boolean => {
		// The room itself: follows a fall at once and a rise slowly.
		floor = Math.min(level, floor + 0.004);
		if (level > Math.max(0.3, floor + 0.22)) { loud++; last = now; }
		return loud >= 4 && now - last >= quietMs;
	};
}

export type VoiceTrouble = "engine" | "download" | "key" | "microphone" | "other";
/** The app reports in English what is missing before it listens. */
export function voiceTrouble(message: string): VoiceTrouble {
	if (/permission|notallowed|denied/i.test(message)) return "microphone";
	if (/download/i.test(message)) return "download";
	if (/choose a dictation engine|set up the transcription/i.test(message)) return "engine";
	if (/\bkey\b/i.test(message)) return "key";
	return "other";
}
/** What the app has now. Reads its settings, changes nothing; unknown when a newer app answers differently. */
export async function dictationNow(): Promise<{ engine?: string | null; language?: string }> {
	try {
		const body = await (await fetch("/api/settings", { cache: "no-store" })).json() as { dictationEngine?: unknown; settings?: { dictation?: { language?: unknown } } | null };
		const engine = body.dictationEngine === null || typeof body.dictationEngine === "string" ? body.dictationEngine : undefined;
		return { engine, language: typeof body.settings?.dictation?.language === "string" ? body.settings.dictation.language : "en" };
	} catch { return {}; }
}

const HOST_BUTTON = '[data-testid="dictation-toggle"]', HOST_BAR = '[data-testid="dictation-bar"]', HOST_METER = '[data-testid="dictation-meter"]';
/** The app's own dictation behind one button of ours that says in the learner's language what to do.
 * If the app ever looks different, its own control is simply shown instead. */
export function mountVoice(deps: { ui: PluginUi; onText(text: string): void }, life: Life) {
	const slot = h("div", { class: "mfc-mic-host" }), under = h("div", { class: "mfc-voice", role: "status" }), card = h("div", { class: "mfc-voice-card" });
	const speak = button({ label: t("speak"), icon: "mic", kind: "plain", id: "speak", run: () => toggle() });
	const root = h("div", { class: "mfc-mic" }, speak, slot);
	const handle: PluginDictationHandle = deps.ui.mountDictation(slot, { onTranscript: deps.onText }, { signal: life.signal });
	let state: "idle" | "listening" | "writing" = "idle", error = "", auto = recall("stop-when-quiet") !== "no", heard = () => {};
	const keys = () => talkKeys();
	const autoBox = h("input", { type: "checkbox", checked: auto, data: { id: "auto-stop" }, on: { change: () => { auto = autoBox.checked; keep("stop-when-quiet", auto ? "yes" : "no"); } } });
	const autoStop = h("label", { class: "mfc-check" }, autoBox, h("span", {}, t("stopsItself")));

	function toggle() { fill(card); handle.toggle(); }
	/** The app's button, while it shows a missing engine, opens exactly the right place in the app's settings. */
	function openDictationSettings() {
		const theirs = slot.querySelector<HTMLElement>(`${HOST_BUTTON}[data-dictation-error]`);
		if (theirs) theirs.click(); else { again = true; handle.toggle(); }
	}
	let again = false;
	function look() {
		const bar = slot.querySelector(HOST_BAR), theirs = slot.querySelector<HTMLButtonElement>(HOST_BUTTON);
		root.classList.toggle("mfc-mic-plain", !bar && !theirs && slot.childElementCount > 0); // an app we do not know
		const now = bar ? theirs?.disabled ? "writing" : "listening" : "idle";
		const said = theirs?.hasAttribute("data-dictation-error") ? (theirs.getAttribute("aria-label") ?? "").replace(/^Dictation failed:\s*/, "") || "?" : "";
		if (now !== state) { state = now; heard(); if (state === "listening") { again = false; listen(); } paint(); }
		if (said !== error) {
			error = said;
			if (said && again) { again = false; openDictationSettings(); } else if (said) explain(said);
		}
	}
	const watcher = new MutationObserver(look);
	watcher.observe(slot, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "data-dictation-error", "aria-label"] });
	life.own(() => watcher.disconnect());

	/** The app draws how loud it is, 60 ms a bar. Reading that needs no second microphone. */
	function listen() {
		const done = createSilence();
		const timer = setInterval(() => {
			const newest = slot.querySelector(HOST_METER)?.lastElementChild as HTMLElement | null;
			if (newest && done(Math.max(0, (parseFloat(newest.style.height) - 2) / 14), performance.now()) && auto) { heard(); handle.toggle(); }
		}, 100);
		heard = () => { clearInterval(timer); heard = () => {}; };
		if (getLang() === "pl" && !recall("dictation-language")) void dictationNow().then((d) => {
			if (life.over || !d.engine || d.engine === "parakeet" || d.language !== "en") return;
			keep("dictation-language", "told"); fill(card, h("div", { class: "mfc-tutor" }, h("span", {}, t("speakEnglish")), button({ label: t("close"), icon: "close", iconOnly: true, kind: "quiet", run: () => fill(card) })));
		});
	}
	life.own(() => heard());

	function explain(message: string) {
		const kind = voiceTrouble(message), setUp = kind === "engine" || kind === "download" || kind === "key";
		fill(card, h("section", { class: "mfc-notice", role: "status", data: { voice: kind } },
			h("strong", {}, t(setUp ? "voiceSetUp" : kind === "microphone" ? "voiceNoMic" : "voiceFailed")),
			setUp ? h("ol", { class: "mfc-numbered" }, ...([...(kind === "download" ? [] : ["voiceStep1"]), "voiceStep2", "voiceStep3"] as const).map((key) => h("li", {}, t(key as "voiceStep1"))))
				: h("p", {}, t(kind === "microphone" ? "voiceNoMicHow" : "voiceFailedHow")),
			kind === "other" && h("details", { class: "mfc-details" }, h("summary", {}, t("details")), h("p", { class: "mfc-hint" }, message)),
			h("div", { class: "mfc-row" }, setUp && button({ label: t("voiceOpen"), kind: "primary", id: "voice-settings", run: openDictationSettings }),
				button({ label: t("tryAgain"), kind: "quiet", icon: "mic", run: toggle }), button({ label: t("close"), kind: "quiet", iconOnly: true, icon: "close", run: () => fill(card) }))));
	}
	function paint() {
		root.classList.toggle("mfc-mic-on", state !== "idle"); under.classList.toggle("mfc-voice-idle", state === "idle");
		const k = keys(); speak.set({ title: k ? t("speakHint", { keys: k }) : t("speakHintNoKeys") });
		fill(under, state === "idle" ? h("span", { class: "mfc-hint" }, k ? t("speakHint", { keys: k }) : t("speakHintNoKeys")) : state === "writing" ? h("span", { class: "mfc-hint mfc-working" }, t("speakWriting"))
			: h("span", { class: "mfc-hint" }, t("speakNow", { keys: k || "Esc" })), state === "listening" && autoStop);
	}
	paint(); look();
	return { root, under, card, toggle, cancel: () => handle.cancel(), finish: () => handle.finish(), get listening() { return state !== "idle"; } };
}
export type Voice = ReturnType<typeof mountVoice>;

/** The settings page's row: what is chosen in the app now, and the steps. */
export function mountVoiceSettings(root: HTMLElement, ui: PluginUi, life: Life) {
	const slot = h("div", { class: "mfc-mic-host" }), now = h("div", { role: "status" });
	const handle = ui.mountDictation(slot, { onTranscript() {} }, { signal: life.signal });
	let tries = 0;
	const open = () => {
		const theirs = slot.querySelector<HTMLElement>(`${HOST_BUTTON}[data-dictation-error]`);
		if (theirs) { theirs.click(); return; }
		if (!tries++) handle.toggle();
		life.after(400, () => { if (slot.querySelector(HOST_BAR)) handle.cancel(); else if (tries < 6) { tries++; open(); } });
	};
	root.append(slot, now);
	void dictationNow().then((d) => {
		if (life.over) return;
		const ready = !!d.engine;
		fill(now, ready ? h("p", { class: "mfc-ok" }, icon("keep"), h("span", {}, t("voiceReady", { keys: talkKeys() }))) : h("ol", { class: "mfc-numbered" }, ...(["voiceStep1", "voiceStep2", "voiceStep3"] as const).map((key) => h("li", {}, t(key)))),
			ready && getLang() === "pl" && d.engine !== "parakeet" && d.language === "en" && h("p", { class: "mfc-hint" }, t("speakEnglish")),
			!ready && h("div", { class: "mfc-row" }, button({ label: t("voiceOpen"), kind: "plain", id: "voice-settings", run() { tries = 0; open(); } })));
	});
}
