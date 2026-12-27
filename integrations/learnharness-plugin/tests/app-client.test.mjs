import assert from "node:assert/strict";
import { test } from "node:test";
import { press } from "./app-client.mjs";

/** A page whose first `misses` presses meet a button that has just been rebuilt. */
const pageWith = (misses, message = "Node is either not clickable or not an Element") => {
	const page = { tried: 0, pressed: 0, $eval: async () => {}, click: async () => { if (++page.tried <= misses) throw new Error(message); page.pressed++; } };
	return page;
};

test("a button rebuilt under the finger is pressed again, and only once", async () => {
	const page = pageWith(2);
	await press(page, "button");
	assert.deepEqual([page.tried, page.pressed], [3, 1]);
});

test("a button that never holds still, and any other error, is a failure", async () => {
	await assert.rejects(press(pageWith(Infinity), "button", 250), /not clickable/);
	const page = pageWith(Infinity, "Target closed");
	await assert.rejects(press(page, "button"), /Target closed/);
	assert.equal(page.tried, 1);
});
