import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { TOOL, type Board, type ToolDetails, type ToolInputs } from "../../shared/types.ts";
import { labelOf } from "../../shared/picture.ts";
import { ProblemError } from "../../shared/problem.ts";
import type { Services } from "../services/index.ts";
import type { Boards } from "./boards.ts";

/** The tutor's hand on the board. Offered to the teacher and in free sessions. Not to the prober and
 * not in practice: there the learner shows what they can do alone, and a picture gives it away. */

/** How long the tutor waits for the plan, so that it can talk about what is really there. It never
 * waits for the drawing. */
const PLAN_MS = 12_000;
/** Longer than that it does not wait for the numbers of the picture, and for its words to be read against them. */
const FACTS_MS = 1000, READ_MS = 4000;

export const INSTRUCTIONS = `## The animated board (${TOOL.show})

Beside this conversation is a board that turns one sentence into an animated picture with sliders, within seconds. Use it when seeing beats reading: something moves, feeds back, accumulates, competes, spreads or depends on a quantity, and the learner is about to build a mental picture that words would leave vague. Good moments: right after you introduce a mechanism, when they mix up cause and effect or over- and underestimate a rate, or when they ask to see it.

- Ask for one idea per call, in one or two sentences: what happens, with the concrete things of this lesson and real numbers if you know them, and what the learner should notice. Say what is to be seen, not how to draw it.
- To change the picture that is there, say only the change: "the same with a longer delay".
- The result tells you which boxes went up and what they show. Speak about that, and take numbers only from "Computed from this picture". Point to one thing to watch or one slider to move, and ask what they expect before they move it. Do not describe details the result does not mention.
- Not for definitions, lists, plain facts, or decoration, and at most once in a message. Do not put the answer to an open question on the board.
- Use mermaid for a static structure and the demo tool for a custom instrument that is worth waiting for. If the board cannot show it, teach on without it.`;

export function boardTool(s: Services, boards: Boards, chatId: string): AgentTool<any> {
	const schema = {
		type: "object", additionalProperties: false, required: ["request"],
		properties: {
			request: { type: "string", minLength: 3, maxLength: 1000, description: "What the learner should see, in one or two sentences, with the names and numbers of this lesson. Or a change to the picture that is on the board." },
			about: { type: "string", maxLength: 3000, description: "Optional: the passage of the lesson that the picture belongs to, when the request alone would be ambiguous." },
		},
	};
	type Details = ToolDetails["show_on_board"];
	const details = (board: Board | undefined, more: Partial<Details> = {}): Details => ({
		scope: board?.scope ?? chatId, title: board?.title ?? "", say: board?.say ?? "", boxes: board?.steps.map(({ box, caption, look }) => ({ box, caption, ...(look ? { look } : {}) })) ?? [], ...(board ? { boardId: board.id } : {}), ...more,
	});
	const reply = (text: string, d: Details): AgentToolResult<Details> => ({ content: [{ type: "text", text }], details: d });
	const failed = (error: unknown) => {
		const problem = error instanceof ProblemError ? error.problem : { code: "internal" as const, message: s.say({ en: "The board could not show this.", pl: "Tablica nie mogła tego pokazać." }) };
		return reply(`The board could not show this (${problem.message}). Teach on without the picture; mention the problem only if the learner asked for a picture.`, details(undefined, { problem }));
	};
	return {
		name: TOOL.show, label: s.say({ en: "Show on the board", pl: "Pokaż na tablicy" }),
		description: "Put an animated, adjustable picture of an idea on the board beside the lesson, or change the one that is there. Returns within seconds with what is being shown; the drawing goes on by itself.",
		parameters: schema as unknown as AgentTool<any>["parameters"],
		async execute(_id, input: ToolInputs["show_on_board"], signal, onUpdate) {
			const text = String(input.request ?? "").trim();
			if (!text) return reply("The request was empty: say what the learner should see.", details(undefined));
			const busy = boards.running(chatId);
			const now = boards.get(chatId);
			if (busy && busy.source !== "teacher" && now?.phase === "thinking") return reply(`The learner has just asked the board for something: "${now.asked}". Leave the board to them for now.`, details(undefined));
			// A picture of the learner's own stays where it is; the tutor then draws beside it.
			const place = boards.tutorPlace(chatId);
			let run;
			try { run = boards.ask({ ...place, text: text.slice(0, 1000), source: "teacher", about: String(input.about ?? "").slice(0, 3000) }); } catch (error) { return failed(error); }
			onUpdate?.(reply("", details(undefined, { scope: place.scope })));
			let timer: NodeJS.Timeout | undefined;
			const late = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), PLAN_MS) as unknown as NodeJS.Timeout; signal?.addEventListener("abort", () => resolve(undefined), { once: true }); });
			try {
				const board = await Promise.race([run.planned, late]);
				if (!board) return reply("The picture is being prepared and will appear on the board by itself. Go on teaching; do not describe it, because you do not know yet what it shows.", details(undefined, { scope: place.scope }));
				await Promise.race([boards.facts(board), new Promise((resolve) => setTimeout(resolve, FACTS_MS).unref())]);
				// The words may still be corrected against the numbers; what the tutor says should be the better ones.
				await Promise.race([run.read, new Promise((resolve) => setTimeout(resolve, READ_MS).unref())]);
				const shown = board.steps.map((step, i) => {
					const sliders = Object.entries(step.manifest.params).filter(([, spec]) => spec.type === "number" || spec.type === "int").map(([name, spec]) => `${labelOf(step.manifest, name, step.params, s.lang(), step.controls).label} = ${step.params[name]} (${"min" in spec ? `${spec.min}..${spec.max}` : ""})`);
					const numbers = Object.entries(step.facts ?? {}).map(([name, value]) => { const spec = step.manifest.facts?.[name]; return `${spec?.label.en ?? name}: ${value === null ? "never" : value}${spec?.unit && value !== null ? ` ${spec.unit}` : ""}`; });
					return `${i + 1}. ${step.manifest.title.en}: ${step.manifest.says.en}${step.caption ? ` Caption: "${step.caption}"` : ""}${step.look ? ` They are told: "${step.look}"` : ""}${step.compare ? ` It is compared: "${step.compare.name}" with "${step.compare.other}".` : ""}${sliders.length ? ` Sliders: ${sliders.join("; ")}.` : ""}${numbers.length ? ` Computed from this picture: ${numbers.join("; ")}.` : ""}`;
				}).join("\n");
				const honest = board.fit === "exact" ? "" : ` It is only ${board.fit === "stretch" ? "an approximation" : "the nearest thing the board has"}: say so, and explain in words what it leaves out.`;
				return reply(`On the board now, beginning to move: "${board.title}". ${board.say}\n${shown}\n${honest}`.trim(), details(board));
			} catch (error) { return failed(error); } finally { clearTimeout(timer); }
		},
	};
}
