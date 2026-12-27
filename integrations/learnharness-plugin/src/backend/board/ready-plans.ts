import type { Lang, Params, PlanStep } from "../../shared/types.ts";
import type { Known } from "./graph.ts";
import { keyOf } from "./words.ts";

/** Pictures for the examples that the empty board offers (example1..3 in src/frontend/i18n.ts): the first click must not
 * depend on a model. A picture that the learner kept for the same idea goes before them. */

interface Ready { concept: string; box: string; numbers: Params; in: Record<Lang, { asks: string; title: string; say: string; caption: string; words: Params; controls: NonNullable<PlanStep["controls"]> }> }
export const READY: readonly Ready[] = [
	{
		concept: "thermostat feedback loop", box: "feedback_loop", numbers: { kind: "balancing", gain: 0.6, delay: 1.7 },
		in: {
			en: { asks: "How a thermostat keeps the temperature steady", title: "A thermostat undoes every change", say: "The room starts too warm, so the thermostat turns the heating down. The answer comes late, so the temperature slips below the target before it settles.", caption: "Watch it slip below the target and come back",
				words: { steps: ["temperature", "sensor", "heater"], level_name: "room temperature", target_name: "set temperature", x_label: "time" }, controls: [{ param: "delay", label: "How late it reacts" }, { param: "gain", label: "How hard it reacts" }] },
			pl: { asks: "Jak termostat utrzymuje stałą temperaturę", title: "Termostat cofa każdą zmianę", say: "Na początku jest za ciepło, więc termostat przykręca grzejnik. Reaguje z opóźnieniem, dlatego temperatura spada trochę za nisko, zanim się uspokoi.", caption: "Patrz, jak schodzi poniżej celu i wraca",
				words: { steps: ["temperatura", "czujnik", "grzejnik"], level_name: "temperatura w pokoju", target_name: "ustawiona", x_label: "czas" }, controls: [{ param: "delay", label: "Opóźnienie reakcji" }, { param: "gain", label: "Siła reakcji" }] },
		},
	},
	{
		concept: "compound versus simple interest", box: "compound_growth", numbers: { start: 100, rate: 8, periods: 30 },
		in: {
			en: { asks: "Why compound interest beats simple interest", title: "Interest that earns interest", say: "Simple interest adds the same 8 every year. Compound interest also pays on the interest from before, so the gap keeps widening.", caption: "Both start alike; watch the gap after year 10",
				words: { compound_name: "compound interest", linear_name: "simple interest", x_label: "years", y_label: "money" }, controls: [{ param: "rate", label: "Interest rate", unit: "%" }, { param: "periods", label: "How long", unit: "years" }] },
			pl: { asks: "Dlaczego procent składany wygrywa ze zwykłym", title: "Odsetki, które zarabiają odsetki", say: "Zwykły procent dodaje co roku tyle samo: 8. Składany płaci też od wcześniejszych odsetek, więc różnica rośnie coraz szybciej.", caption: "Początek mają podobny; patrz na różnicę po 10 latach",
				words: { compound_name: "procent składany", linear_name: "procent zwykły", x_label: "lata", y_label: "pieniądze" }, controls: [{ param: "rate", label: "Oprocentowanie", unit: "%" }, { param: "periods", label: "Jak długo", unit: "lat" }] },
		},
	},
	{
		concept: "sum of simple waves", box: "wave_sum", numbers: { height_a: 1, waves_a: 2, height_b: 0.5, waves_b: 6, phase: 0 },
		in: {
			en: { asks: "How a wave is built from simple waves", title: "Two simple waves make a new shape", say: "At every point the heights of the slow and the fast wave are added. The sum has a shape that neither of them has.", caption: "Watch both heights add up, point by point",
				words: { first_name: "slow wave", second_name: "fast wave", sum_name: "their sum" }, controls: [{ param: "height_b", label: "Height of the fast wave" }, { param: "waves_b", label: "How fast it repeats" }] },
			pl: { asks: "Jak złożyć falę z prostych fal", title: "Z dwóch prostych fal powstaje nowa", say: "W każdym punkcie dodają się wysokości wolnej i szybkiej fali. Suma ma kształt, którego nie ma żadna z nich.", caption: "Patrz, jak wysokości dodają się punkt po punkcie",
				words: { first_name: "wolna fala", second_name: "szybka fala", sum_name: "ich suma" }, controls: [{ param: "height_b", label: "Wysokość szybkiej fali" }, { param: "waves_b", label: "Jak gęsto się powtarza" }] },
		},
	},
];
const byKey = new Map(READY.flatMap((ready) => (["en", "pl"] as const).map((lang) => [keyOf(ready.in[lang].asks), { ready, lang }] as const)));

/** The ready picture for one of our own examples, clicked or said in the same words. */
export function readyPlan(text: string): Omit<Known, "conceptId"> | undefined {
	const hit = byKey.get(keyOf(text));
	if (!hit) return undefined;
	const { title, say, caption, words, controls } = hit.ready.in[hit.lang];
	return { label: hit.ready.concept, plan: { title, say, fit: "exact", steps: [{ box: hit.ready.box, params: { ...hit.ready.numbers, ...words }, caption, controls }] } };
}
