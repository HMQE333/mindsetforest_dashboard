import type { BackendModule, BoardApi } from "../module.ts";
import { notBuilt } from "../not-built.ts";

/** Planner, box registry, graph, engine workers, setup and author. Owned by BOARD.
 * Scaffold: reads answer "nothing here", everything else says it is not built. */
export const board: BackendModule<"board" | "setup", BoardApi> = {
	activate(s) {
		const todo = notBuilt(s);
		return {
			api: { ask: todo },
			ops: {
				"setup.status": () => ({ state: "unknown", log: [] }),
				"setup.install": todo, "setup.cancel": todo, "setup.remove": todo,
				"board.get": () => null,
				"board.history": () => ({ boards: [] }),
				"board.boxes": () => ({ boxes: [] }),
				"board.graph": () => ({ nodes: [], edges: [] }),
				"board.ask": todo, "board.show": todo, "board.still": todo, "board.frame": todo, "board.set": todo, "board.render": todo,
				"board.video": todo, "board.judge": todo, "board.author": todo, "board.open": todo, "board.delete": todo,
				"board.removeBox": todo, "board.prune": todo,
			},
		};
	},
};
