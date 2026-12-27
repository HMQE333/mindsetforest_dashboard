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
	orbit: { center_name: "Słońce", body_name: "kometa", fast_name: "szybko", slow_name: "wolno", pull_name: "przyciąganie" },
	diffusion: { left_name: "wewnątrz komórki", right_name: "na zewnątrz" },
	compare_curves: { first_name: "stała praca", second_name: "procent składany", x_label: "lata", y_label: "wynik" },
	tangent_slope: { value_name: "położenie", slope_name: "prędkość", x_label: "czas" },
	area_under_curve: { x_label: "godziny", y_label: "km/h", sum_name: "droga z pasków", area_name: "prawdziwa droga" },
	wave_sum: { sum_name: "to, co słychać", first_name: "fala A", second_name: "fala B" },
	cycle: { stages: ["parowanie", "chmury", "deszcz", "rzeki"], center: "woda" },
	timeline: { events: ["Newton: grawitacja", "Maxwell: światło to fala", "Einstein: szczególna względność", "ogólna teoria względności"] },
	tree: { paths: ["zdrowie > sen > 8 godzin", "zdrowie > sen > bez ekranów", "zdrowie > jedzenie > białko", "zdrowie > ruch"] },
	bars: { names: ["auto", "pociąg", "samolot"], mean_name: "średnia", median_name: "mediana" },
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
	population_grid: { people_name: "ludzie", trait_name: "chorzy", other_name: "zdrowi", flag_name: "dodatni wynik" },
	values_mean_median: { extra_name: "szef", mean_name: "średnia", median_name: "mediana", unit: "tys." },
	selection_pressure: { ordinary_name: "zwykłe bakterie", tough_name: "odporne bakterie", pressure_name: "antybiotyk", x_label: "dni" },
	call_stack: { calls: ["silnia(4) = 4 · ?", "silnia(3) = 3 · ?", "silnia(2) = 2 · ?", "silnia(1) = 1"], waiting_name: "czeka", returns_name: "zwraca" },
	template_copy: { old_name: "stara nić", new_name: "nowa nić" },
	process_steps: { stages: ["usta", "żołądek", "jelito cienkie", "jelito grube"], changes: ["rozdrobniony i zwilżony", "kwas go rozkłada", "składniki idą do krwi", "woda wraca do ciała"], start_name: "kęs chleba", end_name: "to, co zostało", back_name: "ponownie" },
	disturbance_response: { event_name: "posiłek", level_name: "cukier we krwi, mg/dl", answer_name: "insulina", normal_name: "norma", x_label: "półgodziny" },
	moving_source: { source_name: "karetka", front_name: "z przodu wyższy ton", behind_name: "z tyłu niższy ton" },
	network_spread: { reached_name: "słyszeli plotkę" },
	route: { places: ["Lizbona", "Madryt", "Paryż", "Monachium", "Mediolan", "Wiedeń"], links: ["Lizbona - Madryt: 6", "Madryt - Paryż: 10", "Madryt - Mediolan: 16", "Paryż - Monachium: 8", "Mediolan - Wiedeń: 9", "Monachium - Wiedeń: 4", "Mediolan - Monachium: 5"], thing_name: "paczka jedzie", unit: "h" },
	exchange: { sides: ["telefon", "terminal", "bank"], messages: ["terminal > telefon: ile i dla kogo", "telefon > terminal: jednorazowy kod", "terminal > bank: czy mogę pobrać?", "bank > terminal: tak, są środki", "terminal > telefon: zapłacone"] },
	light_and_view: { source_name: "Słońce", body_name: "Księżyc", observer_name: "Ziemia", seen_name: "Księżyc na wieczornym niebie" },
	ray_at_border: { first_name: "woda", second_name: "powietrze" },
	thrown_body: { body_name: "piłka", x_label: "odległość, m", y_label: "wysokość, m" },
	flow_path: { places: ["serce", "płuca", "serce", "mięśnie"], drive_name: "tłoczy", carried_name: "tlen", unit: "ml/min" },
	generations: { one_name: "słyszeli plotkę", blocked_name: "nie podali dalej", x_label: "powtórzenia" },
	linked_records: { entries: ["zapieczętowano o 9:00", "zawieziono do laboratorium", "zważono: 12 g", "oddano do sądu"], new_text: "zważono: 2 g", mark_name: "pieczęć", copy_name: "odpis w laboratorium" },
	parts_of_whole: { wholes: ["autem", "pociągiem"], parts: ["pieszo", "czekanie", "jazda", "parkowanie"] },
	places_on_map: { places: ["Lizbona", "Wyspy Zielone", "Dobra Nadzieja", "Malindi", "Kalikat"], when: ["lipiec 1497", "lipiec", "listopad", "kwiecień 1498", "maj 1498"] },
	sun_height: { place_name: "Oslo", light_name: "światło w południe", day_name: "dzień" },
	lifted_parts: { profile_name: "klucz sąsiadki", part_name: "kołki", line_name: "linia obrotu", free_name: "zamek się obraca", stuck_name: "zamek stoi" },
	two_ways: { first_name: "lata po 12 księżyców", second_name: "lata słoneczne", gap_name: "spóźnienie", unit: "dni" },
	same_recipe: { first_text: "faktura: 900", second_text: "faktura: 900", added: "", then_name: "tak wysłano", now_name: "tak doszło", recipe_name: "młynek", same_name: "nietknięta", other_name: "ktoś ją zmienił" },
	samples: { motion_name: "szprycha koła", still_name: "klatki filmu", x_label: "sekundy" },
};
/** General words that boxes come with. They fit any subject, so nobody is asked to write them. */
const GENERAL: Record<string, string> = {
	"": "", // a text that the program fills by itself, such as `given`
	sketch: "szkic", "ends, magnified": "końce w powiększeniu", before: "przed", after: "po", target: "cel", steps: "kroki", seconds: "sekundy", stills: "zdjęcia", amount: "ilość", "real motion": "prawdziwy ruch", "drives it": "napędza", "others hold": "inni mają", mark: "znak", blocked: "odpadli", "new ones": "nowi",
	time: "czas", mean: "średnia", median: "mediana", waiting: "czeka", returns: "oddaje", fast: "szybko", slow: "wolno", pull: "przyciąganie", period: "okres",
	threshold: "próg", "area ×": "pole ×", comparisons: "porównania", height: "wysokość", speed: "prędkość", value: "wartość", slope: "nachylenie", strips: "suma pasków", exact: "dokładnie", gap: "różnica", then: "wtedy", now: "teraz", recipe: "przepis", "the same": "takie same", different: "różne", "light at noon": "światło w południe", day: "dzień", line: "linia", share: "część", again: "ponownie", "distance, m": "odległość, m", "height, m": "wysokość, m",
};
/** The box's own word in the language of the picture, when it is a general one. */
export const generalWord = (word: string, lang: Lang): string | undefined => (Object.hasOwn(GENERAL, word) ? lang === "en" ? word : GENERAL[word] : undefined);
export const exampleOf = (box: Manifest, lang: Lang): Params =>
	lang === "pl" && box.origin === "builtin" ? { ...Object.fromEntries(Object.entries(box.params).flatMap(([name, spec]) => { const word = spec.type === "text" ? generalWord(spec.default, lang) : undefined; return !word ? [] : [[name, word]]; })), ...box.example, ...EXAMPLES_PL[box.id] } : box.example;
