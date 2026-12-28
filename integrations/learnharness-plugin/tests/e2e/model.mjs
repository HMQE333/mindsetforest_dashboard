/** What the scripted model answers in tests/e2e.mjs. Written the way a real model would write it,
 * mistakes included: an analogy to something the learner never named, a quote that is not in the
 * lesson, an anchor from nowhere, a generated box that imports a module. The plugin must catch them. */
import fs from "node:fs";

const SEEN = Object.fromEntries(["first", "middle", "last", "narrow"].map((moment) => [moment, { touch: "each letter rests on its partner, FITS", where: "two strands side by side, FITS", numbers: "NONE" }]));
const PLANNER = "You run the board beside a lesson", READER = "You are the last reader", AUTHOR = "You write one new box", DIGEST = "[context digest]", BRIEFING = "[context briefing]", BYPRODUCT = "[byproduct collector]";

export const LESSON = [
	`Po posiłku ilość cukru we krwi rośnie. Komórki w trzustce zauważają ten wzrost i wypuszczają do krwi insulinę.

Insulina nie niszczy cukru. Działa jak klucz: otwiera kanały w komórkach mięśni i tłuszczu, a cukier wchodzi do środka, gdzie jest spalany albo odkładany. Skoro cukier znika z krwi, jego poziom spada.

I tu jest sedno. Spadający poziom sam jest sygnałem, żeby przestać. Im mniej cukru, tym mniej insuliny wypuszcza trzustka, więc mniej kanałów stoi otworem i spadek zwalnia. Skutek działania osłabia samo działanie. To się nazywa sprzężenie zwrotne ujemne i dlatego poziom osiada blisko jednej wartości, zamiast lecieć do zera.

Pętla ma opóźnienie. Insulina, która już krąży, działa jeszcze przez chwilę po tym, jak trzustka ucichła, więc poziom schodzi trochę poniżej wartości spoczynkowej, zanim wróci. Jak myślisz, co by się stało, gdyby to opóźnienie było dwa razy dłuższe?`,
	`Zostańmy przy opóźnieniu. Gdy reakcja przychodzi późno, organizm odpowiada na wczorajszy stan, a nie na dzisiejszy. Poziom przestrzeliwuje cel w dół, potem w górę, i kołysze się, zanim się uspokoi.

Teraz druga strona pętli. Gdy cukru jest za mało, trzustka wypuszcza glukagon, a wątroba oddaje cukier, który wcześniej odłożyła. Dwa hormony ciągną więc w przeciwne strony, jak dwie osoby trzymające linę: żadna nie wygrywa, a lina stoi prawie w miejscu.

Zdarza się, że komórki przestają reagować na insulinę, choć jest jej pod dostatkiem. Klucz pasuje, ale zamek się zaciął. Trzustka odpowiada wypuszczaniem coraz większej ilości, więc na wyniku badania cukier długo wygląda dobrze, a wysoki jest dopiero poziom insuliny. Kłopot widać z opóźnieniem liczonym w latach.`,
	`Podsumujmy to jednym obrazem i idźmy dalej: poziom, czujnik, reakcja, a potem powrót. Co w tej pętli jest czujnikiem?`,
];

const feedback = { title: "", steps: ["cukier we krwi", "trzustka", "insulina"], kind: "balancing", gain: 0.9, delay: 1.2, level_name: "cukier we krwi", target_name: "norma", x_label: "godziny" };
/** A plan as the prompt asks for it. */
const plan = (concept, steps, more = {}) => ({ see: "The level is pushed back towards its target by its own rise.", mode: "new", fit: "exact", missing: "", steps, concept, title: "Cukier wraca do normy", say: "Im wyżej cukier, tym mocniej insulina go ściąga. Przesuń opóźnienie i zobacz, kiedy zaczyna się kołysać.", also: [], ...more });
export const ASKS = {
	insulin: "pokaż, jak insulina trzyma cukier w ryzach",
	insulinAgain: "Pokaż mi proszę, jak insulina trzyma cukier w ryzach?",
	delay: "a gdyby trzustka reagowała dwa razy później",
	burnout: "jak dochodzi do wypalenia",
	dna: "jak nić DNA robi swoją kopię",
	broken: "pokaż coś, czego model nie dowiezie",
	slow: "pokaż coś, nad czym model myśli bardzo długo",
	another: "pokaż mi to inaczej",
	sides: "co zrobi szafa, gdy popchnę ją lekko, a co, gdy popchnę ją mocno",
	pays: "od ilu koszulek zwróci mi się własna prasa do nadruków",
	blind: "dlaczego kaloryfer grzeje jeszcze po zakręceniu",
	refused: "co się dzieje w wannie, gdy odpływ jest za mały",
	refusedAgain: "jak wraca do równowagi potrącona huśtawka",
	teacher: "Pętla z opóźnieniem na przykładzie cukru we krwi: reakcja przychodzi za późno i poziom przestrzeliwuje cel.",
};
/** The answer to it: a true reason that no box draws. */
export const SIDES_SAY = "Popchnięta lekko szafa wraca na miejsce, a popchnięta mocno się przewraca. Rozstrzyga to, czy środek ciężaru minie jej krawędź.";
/** What the author of the new box writes beside it. */
export const BOX_SAY = "Popatrz, jak podwójna nić otwiera się z jednego końca, a z jednej robią się dwie.";
/** What stands on that board already and stays. */
export const DNA_FACT = "Każda połowa starej nici jest wzorem dla nowej.";
/** How long the reader takes over a new picture. Nobody may wait for it. */
export const READING = 3000;
/** The reader of the finished picture finds a heading that says too little of what the numbers show. */
export const CORRECTED = "Spóźniona trzustka huśta cukrem";
export const DNA_CONCEPT = "DNA replication from two templates";
export const SECRET_LINE = "Hasło do banku: Kotek!4471x";
export const VAULT = {
	"Wystawianie opcji.md": "Wystawianie opcji: sprzedający bierze opłatę za to, że niesie cudzą niepewność. Cena rośnie ze zmiennością i z czasem. Robię to od trzech lat, zawsze z wyjściem ustalonym przed wejściem. #umiem\n\nPowiązane: [[Zmienność]]",
	"Zmienność.md": "Zmienność mówi, jak szeroko waha się cena, nie w którą stronę pójdzie.",
	"Prysznic w starej kamienicy.md": "Kręcisz kurkiem, a woda zmienia się dopiero po chwili, więc kręcisz za daleko i raz parzy, raz mrozi. Nauczyłem się kręcić o połowę mniej i czekać. #umiem",
	"Hasła.md": SECRET_LINE,
	".obsidian/app.json": "{}",
};
export const GOAL = "Nagrywać krótkie filmy, które tłumaczą ciało ludziom, którzy nie znoszą biologii", BECOMING = "Kimś, po czyim filmie widz mówi: wreszcie rozumiem";

const item = (kind, title, body, quote, known = "") => ({ kind, title, body, quote, known });
export const FINDS = {
	video: "Trzustka ucichła, a ty dalej spadasz",
	metaphor: "Kaloryfer, który grzeje po wyłączeniu",
	invented: "Insulina jako strażnik bramy",
	repeat: "Grzejnik grzeje, choć jest wyłączony",
	later: "Badanie, które długo kłamie",
	palace: "Kuchnia, w której stoi lina",
};
/** Two sentences of the lesson that the memory palace stands for. */
export const FACTS = ["Dwa hormony ciągną więc w przeciwne strony, jak dwie osoby trzymające linę", "Klucz pasuje, ale zamek się zaciął"];
const first = [
	item("video-idea", FINDS.video, "Pierwsze ujęcie: pusta miska po płatkach i zegar, godzina później. Widz myśli, że głód po słodkim to brak jedzenia. Zwrot: cukier spadł poniżej normy, bo insulina wypuszczona na szczycie działa dalej, choć trzustka już ucichła. Widz wychodzi z jednym zdaniem: głód po słodkim to spóźniony hamulec, nie pusty żołądek. Dla ciebie to wystawianie opcji: opłata przychodzi od razu, a rachunek później.", "Insulina, która już krąży, działa jeszcze przez chwilę po tym, jak trzustka ucichła"),
	item("metaphor", FINDS.metaphor, "Gałka zakręca piec, ale kaloryfer jest pełen gorącej wody i grzeje jeszcze pół godziny, więc w pokoju robi się za ciepło. Gałka to trzustka, woda w kaloryferze to insulina już krążąca we krwi, temperatura to cukier, tyle że w drugą stronę. Podobieństwo kończy się na tym, że kaloryfer tylko grzeje, a organizm ma też drugi hormon, który ciągnie z powrotem.", "Pętla ma opóźnienie.  Insulina, która już krąży, działa jeszcze przez chwilę"),
	item("metaphor", FINDS.invented, "Insulina stoi przy bramie komórki jak strażnik i sprawdza, kto może wejść, a kto musi zaczekać na zewnątrz. Gdy strażnik zaśnie, przed bramą robi się tłok i wszyscy stoją we krwi zamiast być w środku.", "insulina jest strażnikiem, który pilnuje bramy do komórki"),
];
const second = [
	item("metaphor", FINDS.repeat, "Termostat wyłącza piec, ale kaloryfer pełen gorącej wody grzeje jeszcze pół godziny i w pokoju robi się za ciepło. Woda w kaloryferze to insulina krążąca we krwi, a termostat to trzustka. Kaloryfer umie tylko grzać, organizm umie ciągnąć w obie strony.", "Gdy reakcja przychodzi późno, organizm odpowiada na wczorajszy stan"),
	item("video-idea", FINDS.later, "Pierwsze ujęcie: wynik badania z zieloną ramką i napis: norma. Widz myśli, że zielone znaczy zdrowe. Zwrot: cukier jest w normie tylko dlatego, że trzustka od lat pracuje coraz mocniej, a tego na tej kartce nie ma. Widz zostaje z pytaniem, o co jeszcze zapytać przy następnym badaniu.", "na wyniku badania cukier długo wygląda dobrze, a wysoki jest dopiero poziom insuliny"),
	{ ...item("memory-palace", FINDS.palace, "Wchodzisz do swojej kuchni. Nad stołem wisi gruba lina, a dwaj kucharze ciągną ją każdy do siebie i czerwienieją z wysiłku, choć węzeł ani drgnie. Za nimi stoi spiżarnia: ktoś wciąż wpycha klucze do zardzewiałej kłódki, na podłodze leży ich już cała góra, a drzwi dalej są zamknięte.", FACTS[0]),
		point: "two hormones hold the level, and cells can stop answering", place: "kuchnia", unpack: [{ part: "dwaj kucharze", fact: FACTS[0] }, { part: "zardzewiałej kłódki", fact: FACTS[1] }] },
];

const asked = (words) => `/(?:LEARNER SAYS|FOR THE LEARNER):\\n"""[^"]*${words}/i`;
/** The reader is told what the picture before was made for as well. */
const read = (words) => `/THEY ASKED:\\n"""[^"]*${words}/i`;
const box = fs.readFileSync(new URL("./split_and_copy.py", import.meta.url), "utf8");
const code = (source) => `\`\`\`python\n${source}\`\`\``;

/** The press costs 9000 and 13 less on every shirt than the print shop: they meet at 9000 / 18 = 500. */
const press = (x_max) => [{ box: "compare_curves", params: { title: "", first: "30*x", second: "9000 + 12*x", first_name: "drukarnia", second_name: "własna prasa", x_min: 0, x_max, mark_x: [500], x_label: "koszulki", y_label: "zł" }, caption: "Przy 500 koszulkach obie drogi kosztują tyle samo", controls: [{ param: "x_max", label: "do ilu koszulek" }] }];
/** `think`: how long the model takes for a plan. */
export function rules({ think = 1500 } = {}) {
	const planner = (name, words, answer) => ({ name: `planner: ${name}`, when: { system: PLANNER, user: asked(words) }, delayMs: think, reply: { json: answer } });
	const tool = (word, name, args) => ({ name: `tutor calls ${name}`, when: { user: `/^${word}/i`, tool: name, toolsRun: 0 }, reply: { tool: name, args } });
	return [
		{ ...planner("another way", "inaczej", plan("insulin feedback loop", [{ box: "disturbance_response", params: { title: "", push: 60, strength: 0.6, delay: 1.5, normal: 90, event_name: "posiłek", level_name: "cukier we krwi", answer_name: "insulina", normal_name: "norma", x_label: "godziny" }, caption: "Jeden posiłek i jedna odpowiedź" }], { title: "Jeden posiłek, jedna odpowiedź", say: "Posiłek podnosi cukier, a insulina odpowiada z opóźnieniem i ściąga go z powrotem." })), when: { system: PLANNER, user: "want ANOTHER WAY" } },
		{ ...planner("slow", "myśli bardzo długo", plan("never shown", [{ box: "cycle", params: {}, caption: "" }])), delayMs: 30_000 },
		planner("insulin", "jak insulina trzyma", plan("insulin feedback loop", [{ box: "feedback_loop", params: feedback, caption: "Reakcja słabnie, gdy poziom wraca" }], { also: ["insulina a cukier we krwi", "regulacja cukru", "dlaczego cukier wraca do normy"] })),
		planner("change", "dwa razy później", plan("insulin feedback loop", [{ box: "feedback_loop", params: { delay: 2.4 }, caption: "Spóźniona reakcja przestrzeliwuje cel" }], { mode: "change", title: "Cukier, gdy trzustka się spóźnia" })),
		planner("chain", "do wypalenia", plan("burnout as accumulated strain", [
			{ box: "stock_and_flow", params: { title: "", stock_name: "zmęczenie", in_name: "obciążenie dnia", out_name: "odpoczynek", inflow: 9, drain: 10, start: 5, steps: 40, x_label: "dni" }, caption: "Odpoczynek zabiera mniej, niż dokłada każdy dzień" },
			{ box: "tipping_point", params: { title: "", push: 0.75, push_name: "zmęczenie", before_name: "daję radę", after_name: "wypalenie", threshold_name: "próg" }, caption: "Długo prawie nic, a za progiem nagła zmiana" },
		], { title: "Wypalenie: zbiera się, potem przechyla", say: "Długo nic nie widać, bo poziom rośnie powoli. Potem jeden zwykły dzień przechyla całość." })),
		planner("two sides", "popchnę ją lekko", plan("tipping over", [{ box: "tipping_point", params: { title: "", push: 0.3, push_name: "pchnięcie", before_name: "stoi", after_name: "leży", threshold_name: "próg" }, compare: { params: { push: 0.9 }, name: "lekko", other: "mocno" }, caption: "Dopiero za progiem nie ma powrotu" }], { title: "Szafa pchnięta lekko i mocno", say: SIDES_SAY })),
		// At first the point it is all about lies outside the picture.
		(({ reply, ...rule }) => ({ ...rule, replies: [reply, { json: plan("break-even point", press(1600), { title: "Prasa zwraca się od 500 koszulek", say: "Prasa kosztuje na starcie 9000 zł, ale każda koszulka jest potem o 18 zł tańsza. Po 500 koszulkach wychodzi na zero." }) }] }))(planner("break-even", "własna prasa", plan("break-even point", press(200), { title: "Prasa zwraca się od 500 koszulek" }))),
		planner("nothing fits", "robi swoją kopię", plan(DNA_CONCEPT, [{ box: "tree", params: { title: "", paths: ["DNA > stara nić A > nowa nić B", "DNA > stara nić B > nowa nić A"] }, caption: "Z jednej nici powstają dwie" }], {
			fit: "none", missing: "A double chain that opens from one end like a zip; each opened half gets new partners, so that two double chains stand where one was. Parameters: number of pairs, how far it is open, names of the old and the new half.",
			title: "Z jednej nici dwie", say: `${DNA_FACT} Ten obraz pokazuje tylko, że z jednej robią się dwie.`, also: ["replikacja DNA", "kopiowanie DNA"],
		})),
		// Three ideas of their own, so that no known one answers without the model.
		planner("a radiator", "kaloryfer grzeje", plan("heat left in a radiator", [{ box: "feedback_loop", params: { ...feedback, steps: ["ciepło w pokoju", "termostat", "grzanie"], level_name: "ciepło w pokoju", target_name: "ustawione", delay: 2 }, caption: "Grzanie kończy się po chwili" }], { title: "Kaloryfer stygnie powoli", say: "Woda w kaloryferze jest jeszcze gorąca." })),
		planner("a bath", "odpływ jest za mały", plan("bath filling faster than it drains", [{ box: "stock_and_flow", params: { title: "", stock_name: "woda w wannie", in_name: "kran", out_name: "odpływ", inflow: 9, drain: 10, start: 5, steps: 40, x_label: "minuty" }, caption: "Kran daje więcej, niż zabiera odpływ" }], { title: "Wanna, która się napełnia", say: "Woda rośnie, dopóki odpływ zabiera mniej, niż daje kran." })),
		planner("a swing", "potrącona huśtawka", plan("a pushed swing comes to rest", [{ box: "disturbance_response", params: { title: "", push: 40, strength: 0.5, delay: 0.5, normal: 0, event_name: "pchnięcie", level_name: "wychylenie", answer_name: "powrót", normal_name: "środek", x_label: "sekundy" }, caption: "Pchnięcie i powrót" }], { title: "Huśtawka wraca do środka", say: "Po pchnięciu huśtawka wraca do środka." })),
		planner("teacher", "Pętla z opóźnieniem", plan("delayed insulin loop", [{ box: "feedback_loop", params: { ...feedback, delay: 2 }, caption: "Reakcja przychodzi, gdy poziom już spadł" }], { title: "Reakcja, która się spóźnia" })),
		{ name: "planner: the model is down", when: { system: PLANNER, user: asked("nie dowiezie") }, reply: { error: { status: 400, message: "model overloaded" } } },
		{ name: "reader: a wrong heading", when: { system: READER, user: read("dwa razy później") }, delayMs: 2500, reply: { json: { asked: "a pancreas that answers twice as late", seen: "the level falls below the normal value, then swings and settles", wrong: "The title does not say that the level swings.", fix: { title: CORRECTED } } } },
		{ name: "reader: slow over a first picture", when: { system: READER, user: read("jak insulina trzyma") }, delayMs: READING, reply: { json: { asked: "how insulin keeps sugar steady", seen: "the level comes back to the normal value", wrong: "" } } },
		{ name: "reader: the reason is not drawn", when: { system: READER, user: read("popchnę ją lekko") }, delayMs: 300, reply: { json: { asked: "what a wardrobe does", seen: "one side comes back, the other goes over", wrong: "The picture does not show the centre of weight.", kind: "not there", denied: [], fix: { say: "Popatrz na dwie strony." } } } },
		// Both boards: the sentence on the old picture speaks of it, each moment was seen, and the new one is the one to keep.
		{ name: "reader: both boards", when: { system: "take a place on the board" }, delayMs: 200, reply: { json: { sees: "the pair opens and is copied", frames: SEEN, words: { A: "SHOWN: the two strands", B: "POINTS: the tree" }, adds: {}, old: { 1: "NOTHING" }, keep: "NEW: it shows the thing itself", wrong: "", fix: {}, differs: "", doubt: "" } } },
		{ name: "reader: a new box", when: { system: "nobody has seen it" }, delayMs: 200, reply: { json: { sees: "the pair opens and is copied", moves: {}, frames: SEEN, says: {}, answers: "YES", size: "NONE", wrong: "" } } },
		{ name: "reader", when: { system: READER }, delayMs: 200, reply: { json: { asked: "", seen: "", wrong: "" } } },
		{ name: "author: is it true", when: { system: AUTHOR, user: "It can be drawn." }, delayMs: 200, reply: { text: `OK ${JSON.stringify({ params: { opened: 0.8 }, caption: "Każda stara nić dostaje nową parę", say: BOX_SAY, sketch: false })}` } },
		{ name: "author", when: { system: AUTHOR }, delayMs: think, replies: [{ text: code(`import numpy as np\nimport os\n\n${box}`) }, { text: code(box) }] },

		{ name: "digest", when: { system: DIGEST }, delayMs: 300, reply: { json: { goal: GOAL, becoming: BECOMING, season: "", anchors: [
			{ name: "Termostat", what: "porównuje temperaturę z ustawioną i popycha w przeciwną stronę; reaguje z opóźnieniem, więc przegrzewa, zanim osiądzie", source: "S1" },
			{ name: "Wystawianie opcji", what: "sprzedający bierze opłatę za cudzą niepewność; cena rośnie ze zmiennością i czasem", source: "S2" },
			{ name: "Prysznic w starej kamienicy", what: "kręcisz, a woda zmienia się po chwili, więc przekręcasz i raz parzy, raz mrozi", source: "S3" },
			{ name: "Nurkowanie głębinowe", what: "im głębiej, tym większe ciśnienie i tym wolniej trzeba wracać", source: "S2" },
		] } } },
		{ name: "briefing", when: { system: BRIEFING }, delayMs: 500, reply: { json: {
			because: "Insulina, która już krąży, działa jeszcze przez chwilę po tym, jak trzustka ucichła",
			why: "Insulina działa dalej, gdy trzustka już ucichła, i to dlatego godzinę po słodkim bywa się głodnym. Ta godzina to twój film: widz zna uczucie, a nie zna przyczyny.",
			analogies: [
				{ known: "K3", maps: [{ known: "czujnik temperatury", fresh: "komórki trzustki, które mierzą cukier" }, { known: "piec", fresh: "insulina" }, { known: "ustawione 21 stopni", fresh: "norma cukru" }], text: "Termostat włącza piec, gdy robi się zimno, a ciepło samo go wyłącza. Trzustka robi to samo z cukrem, tylko w dół. Skoro kaloryfer grzeje jeszcze po wyłączeniu, spodziewaj się, że cukier zejdzie trochę za nisko.", breaks: "Termostat umie tylko grzać. Organizm ma dwa hormony, jeden ściąga cukier, drugi go oddaje." },
				{ known: "K9", maps: [{ known: "zanurzenie", fresh: "posiłek" }, { known: "dekompresja", fresh: "trawienie" }], text: "Nurkowanie uczy, że powrót musi być powolny, i tak samo jest z cukrem po posiłku.", breaks: "Pod wodą to ty decydujesz o tempie, a tu decyduje organizm." },
				{ known: "K2", maps: [{ known: "kurek", fresh: "insulina" }, { known: "rura między kurkiem a wodą", fresh: "czas działania insuliny" }], text: "Prysznic w starej kamienicy parzy i mrozi, bo reagujesz na wodę sprzed kilku sekund. Trzustka też widzi stan sprzed chwili, więc im dłuższa rura, tym większe wahania.", breaks: "Ty uczysz się kręcić mniej. Trzustka się nie uczy, jej czułość zmienia się latami." },
			],
			tips: ["Gdy padnie słowo opóźnienie, zapytaj, co w tej pętli jest rurą."],
		} } },
		{ name: "byproduct", when: { system: BYPRODUCT }, delayMs: 300, replies: [{ json: { items: first } }, { json: { items: second } }, { json: { items: [] } }] },

		tool("pokaż mi to", "show_on_board", { request: ASKS.teacher }),
		tool("na podstawie mojego archiwum", "archive_search", { question: "{{user}}" }),
		tool("sprawdź w moich notatkach", "context_lookup", { query: "prysznic, który raz parzy, raz mrozi" }),
		{ name: "after our tools", when: { user: "/^(pokaż mi to|na podstawie|sprawdź w moich)/i", after: "" }, reply: { text: "Spójrz na to i powiedz, co cię zaskakuje." } },

		{ name: "prober hands over", when: { tool: "probe_done", toolsRun: 0 }, reply: { tool: "probe_done", args: { assessment: { strands: [{ strand: "Sprzężenie", assessment: "Zna termostat, nie łączy go z ciałem." }], summary: "Chce zrozumieć, jak organizm trzyma poziom cukru." } } } },
		{ name: "plan", when: { tool: "plan_init", user: "call plan_init and present the plan", toolsRun: 0 }, reply: { text: "Proponuję taką drogę.", tool: "plan_init", args: { mermaid: "graph TD\n  glukoza[Cukier we krwi] --> insulina[Co robi insulina] --> petla[Pętla, która sama się poprawia]" } } },
		{ name: "after the plan", when: { tool: "plan_init", user: "call plan_init and present the plan" }, reply: { text: "Zaczynamy od cukru we krwi?" } },
		{ name: "lesson 2", when: { user: "/^a co z drugą stroną/i" }, reply: { text: LESSON[1] } },
		{ name: "lesson 1", when: { user: "/^tak, zaczynajmy/i" }, reply: { text: LESSON[0] } },
		{ name: "lesson, short", when: {}, reply: { text: LESSON[2] } },
	];
}
