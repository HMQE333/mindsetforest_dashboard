import type { BackendModule, ContextApi } from "../module.ts";
import { notBuilt } from "../not-built.ts";

/** Packs, sources, digests, tutor instructions, briefing. Owned by MIND.
 * Scaffold: no packs, everything else says it is not built. */
export const context: BackendModule<"context", ContextApi> = {
	activate(s) {
		const todo = notBuilt(s);
		return {
			api: { active: () => [], anchors: () => [], saveToVault: todo },
			ops: {
				"context.list": () => ({ packs: [] }),
				"context.briefing": ({ chatId }) => ({ chatId, state: "none", analogies: [], packs: [] }),
				"context.save": todo, "context.delete": todo, "context.toggle": todo, "context.redigest": todo,
				"context.testFolder": todo, "context.vaults": todo,
			},
		};
	},
};
