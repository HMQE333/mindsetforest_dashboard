/** The words of a session, taken from the app's own record. Same rule as the app's
 * userFacingTextOf (upstream src/core/native-messages.ts): text blocks, and the message of a
 * successful send_to_user call, which some providers use instead of text. */
import type { ChatRecord } from "learnharness-plugin-api";
import { wordsOf } from "../forest/words.ts";

export interface Said { id: string; text: string }
export interface Lesson {
	title: string;
	/** What the learner wrote. */
	learner: string[];
	/** What the tutor wrote, oldest first. The probe before the lesson is left out. */
	tutor: Said[];
	/** Names on the plan, in order. */
	plan: string[];
	/** The app still measures what the learner knows; the lesson has not begun. */
	probing: boolean;
	/** While probing: the tutor's last words, usually a question that is still open. */
	asking?: string;
}
type Block = { type?: string; text?: unknown; name?: unknown; id?: unknown; arguments?: { message?: unknown } };

export function readLesson(chat: ChatRecord): Lesson {
	const failed = new Set<unknown>();
	for (const m of chat.messages) if (m.role === "toolResult" && m.isError) failed.add(m.toolCallId);
	const learner: string[] = [];
	let tutor: Said[] = [], handedOver = false;
	for (const m of chat.messages) {
		if (m.role === "user") {
			const text = typeof m.content === "string" ? m.content : (m.content as Block[]).map((b) => (b.type === "text" ? b.text : "")).join("\n");
			if (text.trim()) learner.push(text.trim());
		} else if (m.role === "assistant" && m.stopReason !== "error" && m.stopReason !== "aborted") {
			const blocks = m.content as Block[];
			const text = blocks.flatMap((b) => {
				const said = b.type === "text" ? b.text : b.type === "toolCall" && b.name === "send_to_user" && !failed.has(b.id) ? b.arguments?.message : undefined;
				return typeof said === "string" && said.trim() ? [said.trim()] : [];
			}).join("\n\n");
			if (text) tutor.push({ id: m.id, text });
			// Everything up to the hand-over was measuring, not teaching.
			if (blocks.some((b) => b.type === "toolCall" && b.name === "probe_done" && !failed.has(b.id))) { tutor = []; handedOver = true; }
		}
	}
	const probing = (chat.kind ?? "teach") === "teach" && !handedOver;
	const asking = probing ? tutor.at(-1)?.text : undefined;
	return { title: chat.title, learner, tutor: probing ? [] : tutor, probing, ...(asking ? { asking } : {}), plan: (chat.tree?.nodes ?? []).map((n) => n.title).filter((t) => typeof t === "string") };
}
const HELLO = /^(?:hello|hi|hey|yo|ok(?:ay|ej)?|cześć|czesc|hej(?:ka)?|siema|witaj|witam|dzień|dzien|dobry|dobra|start|zaczynamy|zaczynajmy|begin|ready|gotow[ya]?)$/i;
/** The learner has named something to learn, not only said hello. */
export const hasSubject = (lesson: Lesson): boolean => wordsOf(lesson.learner.join("\n")).some((w) => !HELLO.test(w.text));
/** The last `max` characters, starting at a paragraph where possible. */
export function tail(text: string, max: number): string {
	if (text.length <= max) return text;
	const cut = text.slice(-max), at = cut.indexOf("\n\n");
	return at > 0 && at < max / 3 ? cut.slice(at + 2) : cut;
}
