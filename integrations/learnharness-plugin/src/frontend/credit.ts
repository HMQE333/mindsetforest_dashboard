import type { Manifest } from "../shared/types.ts";
import { h } from "./dom.ts";
import { t } from "./i18n.ts";

const link = (text: string, href: string | undefined) => (href && /^https:\/\//.test(href) ? h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text) : text);
/** Whose work the pictures are adapted from, once each: a box of an extra pack says so wherever it is shown. Boxes of ours and the learner's say nothing. */
export function creditLines(manifests: readonly Pick<Manifest, "credit">[]): HTMLElement[] {
	const all = new Map(manifests.flatMap(({ credit }) => (credit ? [[JSON.stringify(credit), credit] as const] : [])));
	return [...all.values()].map((c) => h("p", { class: "mfc-hint mfc-credit" }, `${t("adaptedFrom")} `, link(c.work, c.url), `, ${c.author}. ${t("licence")}: `, link(c.licence, c.licence_url), "."));
}
