import type { PluginFrontendContext } from "learnharness-plugin-api";
import { ProblemError } from "../shared/problem.ts";
import { MAX_CALL_INPUT, type Envelope, type OpIn, type OpName, type OpOut, type TopicName, type Topics } from "../shared/types.ts";

export interface Api {
	/** Rejects with ProblemError for expected failures (`error.problem` has message, fix, goTo). */
	call<K extends OpName>(name: K, ...input: Record<string, never> extends OpIn<K> ? [input?: OpIn<K>] : [input: OpIn<K>]): Promise<OpOut<K>>;
	/** Live hints. Returns unsubscribe. */
	on<K extends TopicName>(topic: K, listener: (payload: Topics[K]) => void): () => void;
	/** The connection was lost and is back: hints may be missing, read everything again. */
	onResync(listener: () => void): () => void;
}
export function createApi(ctx: Pick<PluginFrontendContext, "call" | "onNotification" | "onResync">): Api {
	return {
		async call(name, ...[input]) {
			if (input && JSON.stringify(input).length > MAX_CALL_INPUT) throw new ProblemError({ code: "bad-input", message: "Input is too large" });
			const reply = await ctx.call<Envelope<OpOut<typeof name>>>(name, input ?? {});
			if (!reply.ok) throw new ProblemError(reply.problem);
			return reply.value;
		},
		on: (topic, listener) => ctx.onNotification((event) => { if (event.topic === topic) listener(event.data as Topics[typeof topic]); }),
		onResync: (listener) => ctx.onResync(listener),
	};
}

/** Base64 from board.still / board.frame / board.video to a URL for <img> or <video>.
 * Revoke it when the element goes away or gets the next one. */
export function mediaUrl(base64: string, type: "image/jpeg" | "video/mp4"): string {
	const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
	return URL.createObjectURL(new Blob([bytes], { type }));
}
