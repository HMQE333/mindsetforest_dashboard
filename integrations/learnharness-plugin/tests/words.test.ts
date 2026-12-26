import assert from "node:assert/strict";
import test from "node:test";
import { goesOn, keyOf, languageOf, pointsElsewhere, slug } from "../src/backend/board/words.ts";

test("every sign, number and one-letter name of a formula is part of the key", () => {
	const different = ["narysuj y = x^2", "narysuj y = x + 2", "narysuj y = x - 2", "narysuj y = x / 2", "narysuj y = x * 2", "y = -x", "y = x", "x > 0", "x < 0", "draw Na+", "draw Na-", "sin(x)^2", "sin(x^2)", "2.5x", "25x", "i^2", "a^2", "A+B", "A-B", "(x+1)*2", "x+1*2"];
	const keys = different.map(keyOf);
	assert.equal(new Set(keys).size, different.length, keys.join("\n"));
	assert.ok(!keys.includes(""));
});
test("the same formula written another way, and a dash in a sentence, share a key", () => {
	for (const [a, b] of [["y = x^2", "narysuj y=x²"], ["pokaż y = x**2", "y = x^2"], ["2×3", "2 * 3"], ["y = 2,5x", "y=2.5 x"], ["insulina - co to jest", "insulina"], ["insulina — jak działa?", "pokaż insulinę"], ["x − 2", "x - 2"], ["Pokaż mi proszę, jak działa insulina", "insuliny"]]) assert.equal(keyOf(a!), keyOf(b!), `${a} / ${b}`);
	for (const [a, b] of [["pendulum with friction", "pendulum without friction"], ["heat to work", "work to heat"]]) assert.notEqual(keyOf(a!), keyOf(b!));
	assert.notEqual(slug("y = x^2"), slug("y = x + 2"));
	assert.equal(slug("insulin feedback loop"), "insulin-feedback-loop");
});
test("what only makes sense beside a picture", () => {
	for (const said of ["bez tarcia", "z tarciem", "a gdyby popyt spadł", "what if there is no friction", "without friction", "more people", "co jeśli pracuję wolniej", "no i bez tarcia"]) assert.ok(goesOn(said), said);
	for (const said of ["wahadło bez tarcia", "jak działa insulina", "supply and demand", "zegar", "zebra"]) assert.ok(!goesOn(said), said);
	assert.ok(pointsElsewhere("pokaż mi to"));
});
test("the language of a text, only where it shows", () => {
	for (const [text, lang] of [["pokaż mi co się dzieje z cukrem", "pl"], ["show me why average salary is a lie", "en"], ["Illustrative: 1 in 100 sick, test right 90% of the time", "en"], ["pokaż feedback loop in action, żebym to widział", "pl"], ["y = x^2", undefined], ["insulina", undefined], ["show me insulin", "en"], ["Połowa znika co pięć godzin", "pl"]] as const) assert.equal(languageOf(text), lang, text);
});
