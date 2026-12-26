import type { PluginSessionViewContext } from "learnharness-plugin-api";

export interface Lesson { title: string; /** What the tutor said last. */ now: string; /** Parts of the lesson plan, the current one first. */ topics: string[] }
type View = Pick<PluginSessionViewContext, "title" | "transcript">;
interface Node { id?: unknown; title?: unknown; status?: unknown }

/** What the board can offer to draw in this lesson. No model: only what already stands in it. */
export function lessonNow(view: View): Lesson {
	let now = "", nodes: Node[] = [], current: unknown;
	for (const message of view.transcript) {
		const text: string[] = [];
		for (const part of message.parts) {
			if (part.type === "text" && typeof part.text === "string") text.push(part.text);
			else if (part.type === "data-plan-block") { const data = part.data as { nodes?: Node[]; current?: unknown } | undefined; if (Array.isArray(data?.nodes)) { nodes = data.nodes; current = data.current; } }
		}
		const said = text.join("\n\n").trim();
		if (message.role === "assistant" && said) now = said;
	}
	const at = nodes.findIndex((n) => n.id === current), order = at === -1 ? nodes : [...nodes.slice(at), ...nodes.slice(0, at)];
	const topics = order.map((n) => typeof n.title === "string" ? n.title.trim() : "").filter((title) => title && title.length <= 120 && title.toLowerCase() !== view.title.trim().toLowerCase());
	return { title: view.title.trim(), now: now.slice(-6000), topics: [...new Set(topics)] };
}
