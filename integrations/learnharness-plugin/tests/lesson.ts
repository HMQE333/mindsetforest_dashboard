/** Sessions as the app saves them, for unit tests. */
import type { ChatRecord } from "learnharness-plugin-api";

let n = 0;
const base = () => ({ id: `m${++n}`, timestamp: n });
export const user = (text: string) => ({ ...base(), role: "user", content: text });
export const tutor = (text: string, call?: { name: string; arguments?: object }) => ({ ...base(), role: "assistant", stopReason: "stop", content: [{ type: "thinking", thinking: "SECRET THOUGHT" }, { type: "text", text }, ...(call ? [{ type: "toolCall", id: `t${n}`, arguments: {}, ...call }] : [])] });
export const session = (title: string, messages: object[], more: object = {}): Partial<ChatRecord> => ({ title, createdAt: "", updatedAt: "", messages: messages as ChatRecord["messages"], ...more });

export const INSULIN = [
	"After a meal the amount of sugar in the blood rises. Cells in the pancreas notice the rise and release insulin into the blood.\n\nInsulin does not destroy sugar. It works like a key: it opens channels in muscle and fat cells, and sugar moves inside, where it is burned or stored. Because sugar leaves the blood, its level falls again.",
	"The falling level is itself the signal to stop. As sugar comes down, the pancreas releases less insulin, so fewer channels stay open and the fall slows. The result of the action **weakens the action**. This is called negative feedback, and it is why the level settles near one value instead of racing to zero.\n\nThe loop has a delay. Insulin that is already in the blood keeps working for a while after the pancreas has gone quiet, so the level dips slightly below its resting value before it comes back.",
	"A loop with a longer delay would swing more widely, and one with a very long delay might never settle. When cells stop reacting to insulin, the pancreas answers by releasing more of it, and for years the sugar level looks normal while the effort behind it grows. That is why a normal reading can hide a loop that is already straining, and why doctors sometimes measure insulin as well as sugar.",
];
/** Probe, hand-over, then the lesson. */
export const lesson = () => session("Insulin", [
	user("Teach me how insulin keeps blood sugar level"), tutor("Before we start, one question about thermostats and how they decide."), user("They switch on when it is cold"),
	tutor("", { name: "probe_done", arguments: { assessment: {} } }), ...INSULIN.map((t) => tutor(t)),
]);
/** Wait until something becomes true, at most two seconds. */
export async function until<T>(check: () => T | Promise<T>): Promise<Exclude<T, false | null | undefined>> {
	for (let i = 0; i < 200; i++) { const v = await check(); if (v) return v as Exclude<T, false | null | undefined>; await new Promise((r) => setTimeout(r, 10)); }
	throw new Error("It did not happen");
}
