import type { Lang, Manifest, Params } from "../../shared/types.ts";

/** The words of the built-in boxes' examples in Polish, for the gallery and for a box opened by hand.
 * Numbers stay as the box has them. tests/board-engine.test.ts checks every entry against the engine. */
export const EXAMPLES_PL: Record<string, Params> = {
	bell_curve: { x_label: "wynik testu", share_name: "lepiej niż 120" },
	sampling_bell: { source_name: "jeden wyborca", result_name: "średnia z 10 wyborców" },
	memory_palace: { title: "Planety według odległości od Słońca", places: ["drzwi", "korytarz", "kuchnia", "ogród"], images: ["termometr, który pękł", "Wenus na łyżwach", "globus w zlewie", "czerwona czekolada"], facts: ["Merkury", "Wenus", "Ziemia", "Mars"] },
	analogy_bridge: { known: "trening mięśnia", new: "nauka języka", known_parts: ["ciężar", "odpoczynek", "zakwasy"], new_parts: ["trudne zdania", "sen", "zagubienie"], links: ["bodziec", "tu rośnie", "znak pracy"], breaks: "zakwasy mijają po kilku dniach, tygodnie zagubienia to nie postęp" },
	oscillator: { y_label: "nastrój po złej wiadomości", x_label: "dni" },
	pendulum: { height_name: "energia potencjalna", speed_name: "energia kinetyczna", period_name: "okres" },
	flow_field: { x_label: "kąt", y_label: "prędkość" },
	matrix_transform: { title: "Ćwierć obrotu", area_name: "pole ×" },
	orbit: { center_name: "Słońce", body_name: "kometa", fast_name: "szybko", slow_name: "wolno" },
	diffusion: { left_name: "wewnątrz komórki", right_name: "na zewnątrz" },
	compare_curves: { first_name: "stała praca", second_name: "procent składany", x_label: "lata", y_label: "wynik" },
	tangent_slope: { value_name: "położenie", slope_name: "prędkość", x_label: "czas" },
	area_under_curve: { x_label: "godziny", y_label: "km/h", sum_name: "droga z pasków", area_name: "prawdziwa droga" },
	wave_sum: { sum_name: "to, co słychać", first_name: "fala A", second_name: "fala B" },
	cycle: { stages: ["parowanie", "chmury", "deszcz", "rzeki"], center: "woda" },
	timeline: { events: ["Newton: grawitacja", "Maxwell: światło to fala", "Einstein: szczególna teoria względności", "ogólna teoria względności"] },
	tree: { paths: ["zdrowie > sen > 8 godzin", "zdrowie > sen > bez ekranów", "zdrowie > jedzenie > białko", "zdrowie > ruch"] },
	bars: { names: ["auto", "pociąg", "samolot"] },
	layers: { names: ["surowe dane", "sygnały", "wzorce", "decyzja"] },
	sets_overlap: { left: "stres", right: "ekscytacja", only_left: ["zagrożenie", "unikaj"], both: ["szybkie serce", "czujność"], only_right: ["szansa", "podejdź"] },
	sorting: { steps_name: "porównania" },
	stack_or_queue: { items: ["Ania", "Bartek", "Ewa", "Tomek"], in_name: "w kolejce", out_name: "obsłużeni" },
	quadrants: { things: ["sen", "zeznanie podatkowe", "wiadomości", "telefon"], x_name: "pilne", y_name: "ważne", corners: ["zaplanuj", "zrób teraz", "odpuść", "zleć"] },
	scale_ladder: { names: ["atom", "wirus", "włos", "człowiek", "Ziemia"] },
	feedback_loop: { steps: ["cukier we krwi", "trzustka", "insulina"], level_name: "cukier we krwi", target_name: "norma", x_label: "czas" },
	bottleneck: { steps: ["pomysły", "scenariusz", "montaż", "publikacja"], result_name: "gotowe filmy", unit: "na tydzień" },
	stock_and_flow: { stock_name: "kofeina we krwi", in_name: "kawa", out_name: "wątroba", x_label: "godziny" },
	balance_point: { falling_name: "reszta energii", rising_name: "presja terminu", x_label: "godziny pracy", y_label: "siła" },
	tipping_point: { push_name: "stres", before_name: "daję radę", after_name: "wypalenie", threshold_name: "próg" },
	compound_growth: { compound_name: "codziennie trochę lepiej", linear_name: "ten sam wysiłek, bez pamięci", x_label: "dni", y_label: "umiejętność" },
	network_spread: { reached_name: "słyszeli plotkę" },
};
export const exampleOf = (box: Manifest, lang: Lang): Params =>
	lang === "pl" && box.origin === "builtin" ? { ...box.example, ...EXAMPLES_PL[box.id] } : box.example;
