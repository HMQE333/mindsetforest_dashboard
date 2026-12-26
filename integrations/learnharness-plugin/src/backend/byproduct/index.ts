import type { BackendModule, ByproductApi } from "../module.ts";
import { notBuilt } from "../not-built.ts";
import type { Wishes } from "../../shared/types.ts";

/** The quiet collector. Owned by MIND. Scaffold: off, empty, and it cannot be switched on. */
export const byproduct: BackendModule<"byproduct", ByproductApi> = {
	activate(s) {
		const todo = notBuilt(s);
		const wishes: Wishes = { on: false, kinds: [], text: "", useContext: true };
		return {
			api: {},
			ops: {
				"byproduct.get": ({ chatId }) => ({ chatId, wishes, items: [], fresh: 0, working: false }),
				"byproduct.wishes": ({ wishes: change }) => (change ? todo() : wishes),
				"byproduct.pinned": () => ({ items: [] }),
				"byproduct.seen": todo, "byproduct.mark": todo, "byproduct.save": todo, "byproduct.run": todo,
			},
		};
	},
};
