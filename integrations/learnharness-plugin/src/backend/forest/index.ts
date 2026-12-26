import type { BackendModule, ForestApi } from "../module.ts";
import { notBuilt } from "../not-built.ts";

/** MCP client for the MindsetForest Archive. Owned by MIND. Scaffold: never connected. */
export const forest: BackendModule<"forest", ForestApi> = {
	activate(s) {
		const todo = notBuilt(s);
		return {
			api: { ready: () => false, search: todo, read: todo, profile: todo, save: todo },
			ops: {
				"forest.status": () => ({ endpoint: "", hasKey: false }),
				"forest.saveKey": todo, "forest.clearKey": todo, "forest.test": todo, "forest.search": todo,
			},
		};
	},
};
