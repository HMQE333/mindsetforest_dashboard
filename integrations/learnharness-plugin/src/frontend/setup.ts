import type { SetupStatus } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { button, h, icon, sureButton, type Life } from "./dom.ts";
import { t } from "./i18n.ts";
import { problemCard, type Shell } from "./ui.ts";

const STEPS = ["find-python", "download-python", "create-env", "install-packages", "download-gl", "check-draw"] as const;

/** The engine's state, shared by the board and the settings page. */
export function openSetup(api: Api, life: Life) {
	let status: SetupStatus | undefined;
	const listeners = new Set<() => void>();
	const accept = (next: SetupStatus) => { status = next; if (!life.over) for (const listener of [...listeners]) listener(); };
	const run = async (op: "setup.status" | "setup.install" | "setup.cancel" | "setup.remove" | "setup.softwareGl", input = {}) => {
		try { accept(await api.call(op, input)); }
		catch (error) { accept({ state: status?.state ?? "unknown", log: status?.log ?? [], ...status, problem: asProblem(error) }); }
	};
	life.own(api.on("setup.changed", accept));
	life.own(api.onResync(() => run("setup.status")));
	void run("setup.status");
	return {
		get status() { return status; },
		onChange(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
		install: () => run("setup.install"), cancel: () => run("setup.cancel"), remove: () => run("setup.remove"), recheck: () => run("setup.status", { recheck: true }), softwareGl: () => run("setup.softwareGl"),
	};
}
export type Setup = ReturnType<typeof openSetup>;

/** One button from nothing to a working board, with visible progress. `always`: also show the ready state. */
export function mountSetup(root: HTMLElement, setup: Setup, shell: Shell, life: Life, always = false) {
	const box = h("div", { class: "mfc-setup" });
	root.append(box);
	let logOpen = false, painted = "";
	function paint() {
		const s = setup.status;
		root.hidden = !always && (!s || s.state === "ready" || (s.state === "unknown" && (!s.problem || s.problem.code === "internal")));
		if (!s) { box.replaceChildren(h("p", { class: "mfc-hint" }, t("checking"))); return; }
		// The log grows many times a second: only then patch the text, so nothing loses focus.
		const shape = JSON.stringify([s.state, s.step, s.problem, s.manim, s.boxes, s.python, s.softwareGl]);
		if (shape === painted) { patch(s); return; }
		painted = shape;
		// The driver is a step only for the few who need it.
		const steps0 = STEPS.filter((step) => step !== "download-gl" || s.step === step || s.softwareGl?.state === "on"), at = steps0.indexOf(s.step as (typeof STEPS)[number]);
		const steps = () => h("ol", { class: "mfc-steps" }, ...steps0.map((step, i) => h("li", { class: i < at ? "mfc-done" : i === at ? s.state === "failed" ? "mfc-failed" : "mfc-now" : "" },
			h("span", { class: "mfc-step-mark" }, i < at ? icon("keep") : i === at && s.state === "failed" ? icon("close") : ""), t(`setup-${step}`))));
		const log = () => h("details", { class: "mfc-details", open: logOpen, on: { toggle: (e: Event) => { logOpen = (e.currentTarget as HTMLDetailsElement).open; } } },
			h("summary", {}, t("installerLog")), h("pre", { class: "mfc-log" }, s.log.join("\n")));
		if (s.state === "ready") {
			box.replaceChildren(h("p", { class: "mfc-ok" }, icon("keep"), h("span", {}, t("setupReady", { manim: s.manim ?? "" }))),
				...(s.python ? [h("p", { class: "mfc-hint mfc-path" }, `Python ${s.python.version} · ${s.python.path}`)] : []),
				h("div", { class: "mfc-row" }, button({ label: t("checkAgain"), icon: "refresh", kind: "quiet", run: setup.recheck }),
					s.python?.origin === "private" && sureButton(life, { label: t("removeEngine"), sure: t("removeEngineSure"), icon: "trash", kind: "quiet", run: setup.remove })));
		} else if (s.state === "installing") {
			box.replaceChildren(h("h3", {}, t("setupRunning")), h("progress", { class: "mfc-progress", max: 1, ...(s.progress === undefined ? {} : { value: s.progress }) }), steps(),
				h("p", { class: "mfc-hint" }, t("setupKeepLearning")), log(), h("div", { class: "mfc-row" }, button({ label: t("cancel"), kind: "quiet", run: setup.cancel })));
		} else {
			box.replaceChildren(h("h3", {}, t(s.state === "failed" ? "setupFailed" : "setupMissing")),
				s.state === "failed" ? "" : h("p", {}, t("setupWhat")),
				s.problem && s.problem.code !== "no-manim" && s.problem.code !== "no-python" ? problemCard(shell, { ...s.problem, goTo: undefined }) : "",
				s.state === "failed" && at >= 0 ? steps() : "",
				s.softwareGl?.state === "offered" ? h("div", { class: "mfc-notice", data: { offer: "software-gl" } }, h("strong", {}, t("glTitle")), h("p", {}, t("glWhat")), h("p", { class: "mfc-hint" }, t("glFrom", { mb: s.softwareGl.megabytes, from: s.softwareGl.from.join(t("and")) })),
					h("div", { class: "mfc-row" }, button({ label: t("glStart"), kind: "primary", id: "software-gl", run: setup.softwareGl }))) : "",
				h("div", { class: "mfc-row" }, button({ label: t(s.state === "failed" ? "tryAgain" : "setupStart"), kind: s.softwareGl?.state === "offered" ? "plain" : "primary", id: "prepare", run: setup.install }),
					button({ label: t("checkAgain"), kind: "quiet", run: setup.recheck })),
				s.state === "failed" ? "" : h("p", { class: "mfc-hint" }, t("setupSize")),
				s.log.length ? log() : "");
		}
	}
	function patch(s: SetupStatus) {
		const pre = box.querySelector("pre"), bar = box.querySelector("progress");
		if (pre) { const end = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 20; pre.textContent = s.log.join("\n"); if (end) pre.scrollTop = pre.scrollHeight; }
		if (bar && s.progress !== undefined) bar.value = s.progress;
	}
	life.own(setup.onChange(paint));
	paint();
	return { repaint() { painted = ""; paint(); } };
}
