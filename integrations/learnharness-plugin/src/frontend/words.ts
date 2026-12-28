import type { AuthorJob, Board } from "../shared/types.ts";
import { h, rewriter, type Life } from "./dom.ts";
import { t } from "./i18n.ts";

interface Said { say: string; steps: readonly { caption: string; look?: string }[] }
const ended = (text: string) => (/[.!?…]["”)]?$/.test(text) ? text : `${text}.`);
/** The sentences beside the board. With one picture, what to look at in it follows the answer, and its caption stands by itself (`more`);
 * in a chain every picture has its own under it (`underPicture`), so nothing here speaks of one that is not on the screen. */
export function besideBoard({ say, steps }: Said): { text: string; more: string } {
	const { caption = "", look: own = "" } = steps.length === 1 ? steps[0]! : {}, first = say || caption, look = first.includes(own) ? "" : own; // never the same sentence twice
	return { text: look ? [first && ended(first), look].filter(Boolean).join(" ") : first, more: say && caption !== say ? caption : "" };
}
/** Why a new box that is ready is only offered, in one line for the learner; "" when nothing is held against it. */
export const whyOffered = ({ differs, doubt }: Pick<AuthorJob, "differs" | "doubt">): string => (differs !== undefined ? [t("boxDiffers"), differs] : doubt !== undefined ? [t("boxDoubt"), doubt] : []).filter(Boolean).join(" ");
export const underPicture = (steps: Said["steps"], now: Said["steps"][number] | undefined): string => (steps.length > 1 && now ? (now.look ? [now.caption && ended(now.caption), now.look].filter(Boolean).join(" ") : now.caption) : "");

/** What is said beside a picture: heading and sentences, and what they are worth by now. The same in the panel
 * and in a lesson card, where `heading` is a line of its own. */
export function mountWords(life: Life, heading?: (text: string) => void) {
	const about = h("p", { class: "mfc-hint", hidden: true }, t("firstSetting")), title = h("h2", { class: "mfc-title mfc-title-small", hidden: true }), say = h("p", { class: "mfc-say", hidden: true });
	const corrected = h("p", { class: "mfc-hint mfc-corrected", role: "status", hidden: true }, t("wordsCorrected"));
	const root = h("div", { class: "mfc-words" }, about, title, say, corrected), rewrite = rewriter(root, life);
	let correctedIn = "";
	return {
		root,
		paint(board: Pick<Board, "id" | "version" | "title" | "say" | "moved"> & { steps: readonly { caption: string; look?: string }[] } | null) {
			const has = !!board?.steps.length, name = has ? board.title : "", { text, more } = has ? besideBoard(board) : { text: "", more: "" };
			const version = `${board?.id}/${board?.version ?? 1}`;
			const settle = () => { corrected.hidden = correctedIn !== version || !!board?.moved; };
			// Checked against the picture and put right while it was already there: said once, quietly, and it stays.
			// The first words of a board that was empty correct nothing.
			const changed = rewrite(name || text ? JSON.stringify([name, text, more]) : "", version, () => {
				if (heading) heading(name); else { title.textContent = name; title.hidden = !name; }
				say.hidden = !text; say.replaceChildren(text, ...(more ? [h("span", { class: "mfc-only" }, more)] : []));
				settle();
			});
			if (changed) correctedIn = version;
			if (!root.classList.contains("mfc-fading")) settle();
			// After a slider was moved both the heading and the sentence are about a picture that is gone.
			const moved = !!board?.moved && !!(name || text);
			about.hidden = !moved; root.classList.toggle("mfc-past", moved);
			root.hidden = !name && !text;
		},
	};
}
