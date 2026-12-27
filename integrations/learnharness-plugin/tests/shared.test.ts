import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { commandIn, nextSpeed } from "../src/shared/commands.ts";
import { allWords } from "../src/frontend/i18n.ts";
import { aspectOf, compareMode, frontControls, labelOf, viewFor } from "../src/shared/picture.ts";
import type { Manifest } from "../src/shared/types.ts";

test("a whole sentence can be a command; the same word about the subject is not", () => {
	for (const [said, command] of [["Wolniej.", "slower"], ["trochę wolniej, proszę", "slower"], ["Szybciej!", "faster"], ["jeszcze raz", "replay"], ["Pokaż to inaczej", "another"], ["Nie rozumiem tego obrazka", "another"], ["no dobra, pokaż mi to jakoś inaczej", "another"], ["czy możesz pokazać inaczej", "another"], ["Możesz to zrobić inaczej?", "another"], ["Pokaż to w inny sposób", "another"], ["hmm, inny obrazek proszę", "another"], ["Could you show it differently?", "another"],
		["I don't understand this picture", "another"], ["wróć", "back"], ["Cofnij to", "back"], ["porównaj z tym, co było", "compare"], ["stop", "stop"], ["powiększ", "bigger"]] as const) assert.equal(commandIn(said), command, said);
	for (const said of ["niech cząsteczki poruszają się wolniej", "a gdyby trzustka reagowała wolniej", "dlaczego spadek jest szybszy", "pokaż insulinę", "y = x + 2", "", "porównaj insulinę z termostatem", "jeszcze raz o insulinie", "pokaż insulinę inaczej", "czemu kobiety reagują inaczej", "in another country", "show me another planet", "nie rozumiem insuliny"]) assert.equal(commandIn(said), undefined, said);
	assert.deepEqual([nextSpeed(1, "slower"), nextSpeed(0.5, "slower"), nextSpeed(1, "faster"), nextSpeed(2, "faster")], [0.5, 0.5, 2, 2]);
});

test("every word that stands on a button of the picture is understood when it is said (ux1)", () => {
	const buttons: Record<string, string> = { undoPicture: "back", redoPicture: "forward", compareBefore: "compare", compareOff: "uncompare", bigger: "bigger", smaller: "smaller", fullScreen: "fullscreen", play: "play", playFilm: "play", playAgain: "replay", pause: "stop", good: "keep", kept: "keep", anotherWay: "another" };
	for (const [key, command] of Object.entries(buttons)) for (const lang of ["en", "pl"] as const) assert.equal(commandIn(allWords[key]![lang]), command, `${key}, ${lang}: ${allWords[key]![lang]}`);
	// A button that is new on the picture has to be added here, and so becomes a command.
	for (const file of ["player.ts", "stage.ts"]) for (const [, key] of fs.readFileSync(new URL(`../src/frontend/${file}`, import.meta.url), "utf8").matchAll(/button\(\{ label: t\("(\w+)"/g)) assert.ok(key! in buttons, `${file}: ${key}`);
	for (const [said, command] of [["zmniejsz", "smaller"], ["Pomniejsz.", "smaller"], ["dalej", "play"], ["normalnie", "normal"], ["normalne tempo", "normal"], ["bez porównania", "uncompare"], ["na pełny ekran", "fullscreen"]] as const) assert.equal(commandIn(said), command, said);
	for (const said of ["zmniejsz tarcie", "make the angle smaller", "co dalej z insuliną", "normalny rozkład", "normal distribution", "porównanie bez tarcia", "obraz pełny ludzi"]) assert.equal(commandIn(said), undefined, said);
});

const words = (en: string, pl: string) => ({ en, pl });
const box: Manifest = { id: "stock", title: words("a", "a"), says: words("a", "a"), good_for: ["x"], shape: ["x"], example: {}, origin: "builtin", ghost: ["inflow"], params: {
	title: { type: "text", max: 70, default: "", label: words("Title", "Tytuł") },
	in_name: { type: "text", max: 40, default: "inflow", label: words("Name of the inflow", "Nazwa dopływu") },
	inflow: { type: "number", min: 0, max: 20, step: 1, default: 8, label: words("{in_name} per step", "{in_name} na krok") },
	drain: { type: "number", min: 0, max: 20, step: 1, default: 8, label: words("Drain", "Ubywa") },
} };
test("which view, how a comparison is drawn, and what a slider is called", () => {
	assert.deepEqual([viewFor(326), viewFor(519), viewFor(520), viewFor(600, true), viewFor(700, true)], ["compact", "compact", "wide", "compact", "wide"]);
	assert.deepEqual([compareMode(box, undefined), compareMode(box, { params: { inflow: 2 } }), compareMode(box, { params: { inflow: 2, drain: 1 } }), compareMode({}, { params: { inflow: 2 } })], [undefined, "ghost", "halves", "halves"]);
	assert.ok(Math.abs(aspectOf("compact") - 1.2) < 1e-9 && aspectOf("compact", true) < 1 && aspectOf("wide", true) > 2);
	assert.deepEqual(labelOf(box, "inflow", { in_name: "kawa" }, "pl"), { label: "Kawa na krok", unit: "" });
	assert.deepEqual(labelOf(box, "inflow", {}, "en"), { label: "Inflow per step", unit: "" });
	assert.deepEqual(labelOf(box, "inflow", {}, "pl", [{ param: "inflow", label: "kawa na godzinę", unit: "mg" }]), { label: "kawa na godzinę", unit: "mg" });
	assert.deepEqual([frontControls(box, undefined), frontControls(box, [{ param: "drain", label: "x" }, { param: "gone", label: "x" }]), frontControls({ ...box, main: ["drain"] }, [])], [["inflow", "drain"], ["drain"], ["drain"]]);
});
