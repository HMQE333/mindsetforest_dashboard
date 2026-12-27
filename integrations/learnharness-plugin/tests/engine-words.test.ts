import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleOf } from "../src/backend/board/examples-pl.ts";
import { boxLine } from "../src/backend/board/planner.ts";
import type { Manifest, Param } from "../src/shared/types.ts";

const both = (text: string) => ({ en: text, pl: text });
const text = (value: string, used?: Param["used_when"]): Param => ({ type: "text", max: 40, default: value, label: both("Words"), ...(used ? { used_when: used } : {}) });

test("a text that the program fills by itself is not asked of the planner, nor written into an example", () => {
	const box: Manifest = { id: "curves", title: both("Curves"), says: both("Two curves."), good_for: [], shape: [], origin: "builtin", example: { x_label: "years" }, facts: {}, main: [], ghost: [],
		params: { title: text(""), x_label: text("x"), sketch: { type: "bool", default: false, label: both("Sketch") }, given: text("", { sketch: [true] }), sketch_name: text("sketch", { sketch: [true] }) } } as Manifest;
	assert.match(boxLine(box), /x_label/);
	assert.doesNotMatch(boxLine(box), /given|sketch_name/);
	assert.deepEqual(exampleOf(box, "pl"), { sketch_name: "szkic", x_label: "years" });
});
