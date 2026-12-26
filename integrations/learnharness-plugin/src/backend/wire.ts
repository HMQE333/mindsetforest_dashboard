import type { PluginBackendContext } from "learnharness-plugin-api";
import { ProblemError } from "../shared/problem.ts";
import { MAX_CALL_INPUT, type Envelope, type OpIn, type OpName, type OpOut } from "../shared/types.ts";
import { isObject } from "./input.ts";
import type { Handler } from "./module.ts";
import type { Logger } from "./services/log.ts";
import { redact } from "./services/redact.ts";
import type { Speaker } from "./services/i18n.ts";

/** Put typed handlers on the host's call bridge. Problems travel as data, because the host
 * passes on only an exception's message. */
export function serve(ctx: Pick<PluginBackendContext, "handle">, ops: Partial<{ [K in OpName]: Handler<K> }>, s: Speaker & { log: Logger }): void {
	for (const [name, handler] of Object.entries(ops) as [OpName, Handler<OpName>][]) {
		ctx.handle(name, async (raw): Promise<Envelope<OpOut<OpName>>> => {
			try {
				if (raw !== undefined && raw !== null && !isObject(raw)) throw new ProblemError({ code: "bad-input", message: "Input must be an object" });
				if (raw && JSON.stringify(raw).length > MAX_CALL_INPUT) throw new ProblemError({ code: "bad-input", message: "Input is too large" });
				return { ok: true, value: await handler((raw ?? {}) as OpIn<OpName>) };
			} catch (error) {
				if (error instanceof ProblemError) return { ok: false, problem: error.problem };
				s.log.warn(`${name} failed`, error);
				const why = redact(error instanceof Error ? error.message : String(error)).slice(0, 300);
				return { ok: false, problem: s.problem("internal", { en: "Something went wrong: {why}", pl: "Coś poszło nie tak: {why}" }, { values: { why } }).problem };
			}
		});
	}
}
