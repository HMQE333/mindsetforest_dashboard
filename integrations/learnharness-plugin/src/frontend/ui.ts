import type { Problem } from "../shared/types.ts";
import { button, h, icon } from "./dom.ts";
import { t } from "./i18n.ts";

/** The parts of the interface every view needs from the plugin as a whole. */
export interface Shell {
	/** Take the learner where a problem can be fixed. */
	goTo(place: NonNullable<Problem["goTo"]>): void;
}

/** What went wrong and the one thing to do about it. */
export function problemCard(shell: Shell, problem: Problem, retry?: () => void | Promise<void>, close?: () => void): HTMLElement {
	const goTo = problem.goTo;
	return h("div", { class: "mfc-problem", role: "status", data: { problem: problem.code } }, icon("alert"),
		h("div", { class: "mfc-problem-text" }, h("p", {}, problem.message), problem.fix && h("p", { class: "mfc-hint" }, problem.fix),
			problem.detail && h("details", { class: "mfc-details" }, h("summary", {}, t("details")), h("p", { class: "mfc-hint" }, problem.detail)),
			(goTo || retry) && h("div", { class: "mfc-row" },
				goTo && button({ label: t(`goTo-${goTo}`), kind: "plain", run: () => shell.goTo(goTo) }),
				retry && button({ label: t("tryAgain"), kind: "quiet", icon: "refresh", run: retry }))),
		close && button({ label: t("close"), kind: "quiet", icon: "close", iconOnly: true, run: close }));
}
export const loadingLine = (text = t("loading")): HTMLElement => h("p", { class: "mfc-hint mfc-loading", role: "status" }, text);
export const sectionTitle = (text: string, ...more: (Node | string | false | undefined)[]): HTMLElement =>
	h("div", { class: "mfc-section-title" }, h("h3", {}, text), ...more);
/** A quiet label that is not a button. */
export const chip = (text: string, title = ""): HTMLElement => h("span", { class: "mfc-chip", title }, text);
