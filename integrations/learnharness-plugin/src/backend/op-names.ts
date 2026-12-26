import type { OpName } from "../shared/types.ts";

/** The names in `Ops` as values. The record makes a missing or extra one a compile error. */
const names: Record<OpName, true> = {
	"settings.get": true, "settings.save": true,
	"setup.status": true, "setup.install": true, "setup.cancel": true, "setup.remove": true, "setup.softwareGl": true,
	"board.get": true, "board.ask": true, "board.show": true, "board.still": true, "board.frame": true, "board.set": true,
	"board.render": true, "board.video": true, "board.judge": true, "board.author": true, "board.history": true, "board.open": true,
	"board.delete": true, "board.boxes": true, "board.thumb": true, "board.removeBox": true, "board.graph": true, "board.prune": true,
	"board.cancel": true, "board.back": true, "board.forward": true, "board.compare": true,
	"context.list": true, "context.save": true, "context.delete": true, "context.toggle": true, "context.redigest": true,
	"context.testFolder": true, "context.vaults": true, "context.briefing": true,
	"byproduct.get": true, "byproduct.wishes": true, "byproduct.seen": true, "byproduct.mark": true, "byproduct.save": true,
	"byproduct.pinned": true, "byproduct.run": true,
	"forest.status": true, "forest.saveKey": true, "forest.clearKey": true, "forest.test": true, "forest.search": true,
};
export const OP_NAMES = Object.keys(names) as OpName[];
