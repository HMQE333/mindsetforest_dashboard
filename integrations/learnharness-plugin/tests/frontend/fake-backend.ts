/** Stands in for our backend inside the real app's page: it answers the calls our frontend makes and
 * sends live topics, so every state of the interface can be looked at without an engine, a model or
 * a key. Bundled and injected before the page loads by shots.mjs. Never part of the plugin. */
import type { AuthorJob, Board, BoardStep, BoxInfo, Briefing, ByproductItem, ByproductState, ForestStatus, Graph, Manifest, OpIn, OpName, OpOut, Pack, Params, Plan, Problem, SettingsView, SetupStatus, TopicName, Topics } from "../../src/shared/types.ts";

export interface Scenario {
	lang?: "pl" | "en";
	setup?: SetupStatus["state"];
	/** Milliseconds: plan, first picture, film, live frame. */
	speed?: { plan: number; still: number; film: number; frame: number };
	steps?: 1 | 2 | 3;
	fit?: Plan["fit"];
	author?: AuthorJob["state"];
	boardFails?: Problem;
	startWithBoard?: boolean;
	packs?: "none" | "off" | "on" | "making" | "failed";
	briefing?: Briefing["state"];
	wishes?: boolean;
	finds?: number;
	forest?: "none" | "key" | "bad";
	noModel?: boolean;
	emptyLibrary?: boolean;
	/** This op, or all of them, throws like a dead backend. */
	dead?: OpName | "all";
	mp4?: string;
}
declare global { interface Window { __mfcScenario?: Scenario; __mfc?: { emit<K extends TopicName>(topic: K, data: Topics[K]): void; calls: { op: string; input: unknown; at: number }[]; addFind(): void; author(state: AuthorJob["state"]): void } } }

const s: Scenario = window.__mfcScenario ?? {}, pl = s.lang !== "en";
const say = (en: string, polish: string) => pl ? polish : en;
const speed = s.speed ?? { plan: 700, still: 350, film: 1200, frame: 45 };
const now = () => new Date().toISOString();
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const sources = new Set<EventTarget>();
const Real = window.EventSource;
window.EventSource = class extends Real { constructor(url: string | URL, init?: EventSourceInit) { super(url, init); sources.add(this); } } as typeof EventSource;
const emit = <K extends TopicName>(topic: K, data: Topics[K]) => { for (const source of sources) source.dispatchEvent(new MessageEvent("plugin-message", { data: JSON.stringify({ pluginId: "mindsetforest-companion", topic, data }) })); };

// -------------------------------------------------------------------- boxes
const num = (min: number, max: number, step: number, def: number, en: string, polish: string) => ({ type: "number" as const, min, max, step, default: def, label: { en, pl: polish } });
const boxes: Manifest[] = [
	{ id: "feedback_loop", title: { en: "Feedback loop", pl: "Pętla sprzężenia" }, says: { en: "How a system pulls itself back to a target.", pl: "Jak układ sam wraca do celu." }, good_for: ["insulin", "thermostat"], shape: ["feedback"], origin: "builtin", example: {},
		params: { target: num(0, 10, 0.5, 5, "Target", "Cel"), gain: num(0, 2, 0.05, 0.8, "Strength of the reaction", "Siła reakcji"), delay: num(0, 5, 0.5, 1, "Delay", "Opóźnienie"), overshoot: { type: "bool", default: true, label: { en: "Show the overshoot", pl: "Pokaż przeregulowanie" } }, sign: { type: "choice", options: ["negative", "positive"], default: "negative", label: { en: "Kind of feedback", pl: "Rodzaj sprzężenia" } }, nodes: { type: "list", item: "text", minItems: 2, maxItems: 5, default: ["cukier", "trzustka", "insulina", "komórki"], label: { en: "Parts of the loop", pl: "Części pętli" } }, unit: { type: "text", max: 20, default: "mg/dl", label: { en: "Unit", pl: "Jednostka" } } } },
	...([["function_plot", "Function plot", "Wykres funkcji", "How one value depends on another.", "Jak jedna wartość zależy od drugiej.", "function"], ["compare_bars", "Compare amounts", "Porównanie wielkości", "Which one is bigger, and by how much.", "Co jest większe i o ile.", "comparison"], ["steps_flow", "Steps in a row", "Kroki po kolei", "What happens first, next and last.", "Co dzieje się najpierw, potem i na końcu.", "sequence"], ["analogy_bridge", "Analogy bridge", "Most analogii", "What you know on the left, the new thing on the right.", "Po lewej to, co znasz, po prawej nowe.", "analogy"], ["distribution", "Distribution", "Rozkład", "How often each value comes up.", "Jak często trafia się każda wartość.", "distribution"], ["network", "Network", "Sieć", "Who is connected with whom.", "Kto jest z kim połączony.", "network"], ["wave_sum", "Sum of waves", "Suma fal", "Many simple waves make a complicated one.", "Z prostych fal powstaje złożona.", "wave"]] as const).map(([id, en, polish, saysEn, saysPl, shape]): Manifest => ({ id, title: { en, pl: polish }, says: { en: saysEn, pl: saysPl }, good_for: [], shape: [shape], origin: id === "wave_sum" ? "user" : "builtin", example: {}, params: { amount: num(1, 9, 1, 4, "How many", "Ile"), speed: num(0.5, 3, 0.1, 1, "Speed", "Tempo") } })),
];
const defaults = (m: Manifest): Params => Object.fromEntries(Object.entries(m.params).map(([k, p]) => [k, p.default]));
function draw(m: Manifest, p: Params, width = 640): string {
	const c = document.createElement("canvas"), w = c.width = width, H = c.height = Math.round(width * 9 / 16), g = c.getContext("2d")!, u = w / 640;
	g.fillStyle = "#101318"; g.fillRect(0, 0, w, H); g.scale(u, u); g.font = "18px sans-serif"; g.textAlign = "center"; g.lineWidth = 3;
	const nodes = Array.isArray(p.nodes) ? p.nodes : ["A", "B", "C", "D"].slice(0, Number(p.amount ?? 4));
	const r = 110 + Number(p.gain ?? 0.5) * 20;
	nodes.forEach((name, i) => {
		const a = i / nodes.length * Math.PI * 2 - Math.PI / 2, x = 200 + Math.cos(a) * r, y = 180 + Math.sin(a) * r * 0.85, b = (i + 0.8) / nodes.length * Math.PI * 2 - Math.PI / 2, from = a + 0.35;
		g.strokeStyle = "#8E99A8"; g.beginPath(); g.ellipse(200, 180, r, r * 0.85, 0, from, b); g.stroke();
		g.fillStyle = "#1B212B"; g.strokeStyle = ["#58C4DD", "#FFD35C", "#83C167", "#FC6255", "#B58BD9"][i % 5]!; g.beginPath(); g.roundRect(x - 48, y - 18, 96, 36, 8); g.fill(); g.stroke(); g.fillStyle = "#E8ECF2"; g.fillText(String(name), x, y + 6);
	});
	g.strokeStyle = "#333C49"; g.beginPath(); g.moveTo(380, 60); g.lineTo(380, 300); g.lineTo(610, 300); g.stroke();
	const target = 300 - Number(p.target ?? p.amount ?? 5) * 20, k = Number(p.gain ?? 0.6), d = Number(p.delay ?? p.speed ?? 1);
	g.strokeStyle = "#8E99A8"; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(380, target); g.lineTo(610, target); g.stroke(); g.setLineDash([]);
	g.strokeStyle = "#FFD35C"; g.beginPath(); for (let x = 0; x < 230; x += 3) { const y = target - 90 * Math.exp(-x * (0.005 + k * 0.012)) * Math.cos(x * 0.03 * (1 + d)); if (x) g.lineTo(380 + x, y); else g.moveTo(380, y); } g.stroke();
	g.fillStyle = "#8E99A8"; g.fillText(m.title[pl ? "pl" : "en"], 495, 40);
	return c.toDataURL("image/jpeg", 0.85).split(",")[1]!;
}

// -------------------------------------------------------------------- state
let board: Board | null = null, serial = 0;
const pictures = new Map<string, string>();
const setup: SetupStatus = {
	unknown: { state: "unknown", log: [] }, missing: { state: "missing", log: [], problem: { code: "no-python", message: "" } },
	installing: { state: "installing", step: "install-packages", progress: 0.42, log: ["Downloading Python 3.12.8 (31 MB)", "Python 3.12.8 is ready", "Collecting manimgl==1.7.2", "Downloading numpy-2.2.1 (16.1 MB)", "Downloading moderngl-5.12.0"] },
	ready: { state: "ready", manim: "1.7.2", boxes: 24, log: [], python: { path: "C:\\Users\\ja\\AppData\\Local\\LearnHarness\\plugins\\mindsetforest-companion\\data\\engine\\python.exe", version: "3.12.8", origin: "private" } },
	failed: { state: "failed", step: "install-packages", log: ["Collecting manimgl==1.7.2", "ERROR: Could not find a version that satisfies the requirement"], problem: { code: "install-failed", message: say("The internet connection was lost while installing.", "Podczas instalacji zerwało się połączenie z internetem."), fix: say("Check the connection and try again. Finished steps are kept.", "Sprawdź połączenie i spróbuj ponownie. Ukończone kroki zostają.") } },
}[s.setup ?? "ready"] as SetupStatus;
function step(m: Manifest, caption: string, params: Params = {}): BoardStep {
	const id = `s${++serial}`, all = { ...defaults(m), ...params };
	return { id, box: m.id, params: all, caption, manifest: m, still: 0, films: { wide: { state: "none" }, compact: { state: "none" } } };
}
const bump = () => { if (board) { board = { ...board, steps: board.steps.map((x) => ({ ...x })), revision: board.revision + 1, updatedAt: now() }; emit("board.changed", { scope: board.scope, boardId: board.id, revision: board.revision, phase: board.phase }); } };
const jobOf = (state: AuthorJob["state"]): AuthorJob => ({ missing: say("receptors opening on the cell", "receptory otwierające się na komórce"), state, attempt: state === "repairing" ? 2 : 1, ...(state === "ready" ? { box: { ...boxes[7]!, title: { en: "Receptor gate", pl: "Bramka receptora" }, says: { en: "A key opens a gate and lets things in.", pl: "Klucz otwiera bramkę i wpuszcza to, co czeka." } } } : {}) });
async function pictureFlow(id: string) {
	for (const x of board!.steps) { await wait(speed.still); if (board?.id !== id) return; const mine = board.steps.find((y) => y.id === x.id)!; mine.still++; mine.films.wide = { state: "rendering" }; pictures.set(x.id, draw(x.manifest, x.params)); bump(); }
	for (const x of [...board!.steps]) { await wait(speed.film); if (board?.id !== id) return; const mine = board.steps.find((y) => y.id === x.id)!; mine.films.wide = { state: "ready", params: mine.params, seconds: 3 }; bump(); }
	if (board?.id !== id) return;
	board.phase = "ready"; if (s.author) board.author = jobOf(s.author); bump();
}
function newBoard(scope: string, asked: string, source: Board["source"], steps: BoardStep[], title: string, text: string): Board {
	return { id: `b${++serial}`, scope, revision: 1, phase: "thinking", asked, source, planBy: source === "example" ? "graph" : "model", title, say: text, concept: "blood sugar regulation", fit: s.fit ?? "exact", steps, timing: {}, createdAt: now(), updatedAt: now() };
}
function plan(scope: string, asked: string, source: Board["source"]): Board {
	const all = [step(boxes[0]!, say("Sugar goes up, insulin brings it back.", "Cukier rośnie, insulina sprowadza go z powrotem.")), step(boxes[1]!, say("The faster the reaction, the smaller the peak.", "Im szybsza reakcja, tym niższy szczyt.")), step(boxes[2]!, say("With and without insulin.", "Z insuliną i bez niej."))].slice(0, s.steps ?? 1);
	return newBoard(scope, asked, source, all, say("Insulin keeps sugar near its target", "Insulina trzyma cukier blisko celu"), say("When sugar rises above the target, the pancreas answers with insulin, and cells take sugar in.", "Gdy cukier rośnie ponad cel, trzustka odpowiada insuliną, a komórki wciągają cukier."));
}
async function think(id: string) { await wait(speed.plan); if (board?.id !== id) return; if (s.boardFails) { board.phase = "failed"; board.problem = s.boardFails; board.steps = []; bump(); return; } board.phase = "drawing"; bump(); void pictureFlow(id); }
function finished(scope: string): Board { const b = plan(scope, say("how insulin works", "jak działa insulina"), "typed"); b.phase = "ready"; for (const x of b.steps) { x.still = 1; x.films.wide = { state: "ready", params: x.params, seconds: 3 }; pictures.set(x.id, draw(x.manifest, x.params)); } if (s.author) b.author = jobOf(s.author); return b; }

const pack = (over: Partial<Pack>): Pack => ({ id: "p1", name: say("Trading and health", "Trading i zdrowie"), goal: say("Understand my body well enough to stop guessing about food", "Rozumieć swoje ciało na tyle, żeby przestać zgadywać, co jeść"), becoming: say("A calm trader who explains things simply", "Spokojny trader, który prosto tłumaczy"), knows: "Trading: stop loss", sources: [{ id: "x1", kind: "obsidian", folder: "C:\\Users\\ja\\Obsidian\\Trading" }], on: true, digestState: "ready", updatedAt: now(),
	digest: { goal: say("Stop guessing about food", "Przestać zgadywać, co jeść"), becoming: say("A calm trader", "Spokojny trader"), season: say("Preparing for a funded account", "Przygotowania do konta z finansowaniem"), by: "model", contentHash: "h", madeAt: now(), anchors: [{ id: "a1", name: "Stop loss", what: say("A limit set before the trade that cuts a loss without a decision in the moment.", "Granica ustalona przed transakcją, która ucina stratę bez decyzji w emocjach."), from: "Trading/Ryzyko.md" }, { id: "a2", name: say("Thickening a sauce", "Zagęszczanie sosu"), what: say("Slow at first, then suddenly thick.", "Najpierw powoli, potem nagle gęsto."), from: "typed" }], skipped: [{ name: "Hasła.md", why: "looks-secret" }] }, ...over });
let packs: Pack[] = s.packs === "none" ? [] : s.packs === "off" ? [pack({ on: false })] : s.packs === "making" ? [pack({ digestState: "making", digest: undefined })] : s.packs === "failed" ? [pack({ digestState: "failed", digest: undefined, problem: { code: "vault-unreadable", message: say("The folder C:\\Users\\ja\\Obsidian\\Trading cannot be read.", "Nie da się odczytać folderu C:\\Users\\ja\\Obsidian\\Trading."), fix: say("Check that it still exists.", "Sprawdź, czy nadal istnieje.") } })] : [pack({}), pack({ id: "p2", on: false, name: say("Conference talk", "Prezentacja na konferencję"), goal: "", becoming: say("A speaker people remember", "Mówca, którego się pamięta"), digest: undefined, digestState: "none" })];
const briefing = (chatId: string): Briefing => {
	const state = s.briefing ?? "ready";
	if (state !== "ready") return { chatId, state, analogies: [], packs: [], ...(state === "failed" ? { problem: { code: "model-failed" as const, message: say("The model did not answer in time.", "Model nie odpowiedział na czas.") } } : {}) };
	return { chatId, state, why: say("Insulin is the reason a sweet lunch makes you sleepy at the charts. Knowing the loop, you can plan meals around trading hours.", "To przez insulinę po słodkim obiedzie robisz się senny przy wykresach. Znając tę pętlę, ułożysz posiłki pod godziny handlu."), packs: [{ id: "p1", name: packs[0]?.name ?? "" }], madeAt: now(), tips: [say("Watch for the delay between eating and the peak.", "Zwróć uwagę na opóźnienie między posiłkiem a szczytem."), say("Ask what happens when the reaction stops working.", "Zapytaj, co się dzieje, gdy reakcja przestaje działać.")],
		analogies: [{ anchorId: "a1", anchorName: "Stop loss", text: say("Insulin works like a stop loss: a level is set in advance, and crossing it starts a reaction by itself.", "Insulina działa jak stop loss: poziom jest ustalony z góry, a jego przekroczenie samo uruchamia reakcję."), maps: [{ known: say("price level", "poziom ceny"), fresh: say("target sugar level", "docelowy poziom cukru") }, { known: say("automatic sell order", "automatyczne zlecenie sprzedaży"), fresh: say("release of insulin", "wyrzut insuliny") }], breaks: say("A stop loss closes the position once. Insulin keeps correcting, all day.", "Stop loss zamyka pozycję raz. Insulina koryguje bez przerwy, cały dzień.") }, { anchorId: "a2", anchorName: say("Thickening a sauce", "Zagęszczanie sosu"), text: say("The effect comes with a delay, so it is easy to add too much.", "Efekt przychodzi z opóźnieniem, więc łatwo przesadzić."), maps: [{ known: say("adding flour", "dosypywanie mąki"), fresh: say("eating more sugar", "dojadanie cukru") }], breaks: say("A sauce does not thin itself out again.", "Sos sam z powrotem się nie rozrzedzi.") }] };
};
const wishes: ByproductState["wishes"] = { on: s.wishes ?? true, kinds: s.wishes === false ? [] : ["video-idea", "metaphor", "memory-palace"], text: "", useContext: true };
const find = (i: number, chatId: string): ByproductItem => {
	const all: Partial<ByproductItem>[] = [
		{ kind: "video-idea", title: say("Why you get sleepy after lunch, in 40 seconds", "Dlaczego po obiedzie chce ci się spać, w 40 sekund"), body: say("Open on a trader yawning at 14:00. Show the sugar curve over the price chart. Turn: the dip comes from insulin, not from laziness.", "Zacznij od tradera, który ziewa o 14:00. Nałóż krzywą cukru na wykres ceny. Zwrot: spadek robi insulina, nie lenistwo."), quote: say("the drop after the peak is what you feel as tiredness", "spadek po szczycie odczuwasz jako zmęczenie"), anchorName: say("Trading sessions", "Sesje handlowe") },
		{ kind: "memory-palace", title: say("The pancreas as a doorman", "Trzustka jako portier"), body: say("At your front door stands a doorman with a bunch of keys. Each sugar cube that rings gets one key and one room.", "Przy twoich drzwiach stoi portier z pękiem kluczy. Każda kostka cukru, która dzwoni, dostaje jeden klucz i jeden pokój."), quote: say("insulin is the key that opens the cell", "insulina to klucz, który otwiera komórkę") },
		{ kind: "metaphor", title: say("A tide, not a tap", "Przypływ, nie kran"), body: say("Sugar does not switch on and off. It comes in and goes out like a tide.", "Cukier nie włącza się i nie wyłącza. Przychodzi i odpływa jak morze."), quote: say("levels rise and fall over about two hours", "poziom rośnie i opada przez około dwie godziny"), saved: [{ to: "obsidian", where: "LearnHarness/Insulina.md", at: now() }] },
	];
	return { id: `f${i}`, chatId, kind: "metaphor", title: "", body: "", quote: "", state: i === 1 ? "pinned" : "new", createdAt: now(), ...all[i % 3], ...(i > 2 ? { title: `${all[i % 3]!.title} (${i})` } : {}) };
};
let finds: ByproductItem[] = [], ready = false;
const product = (chatId: string): ByproductState => { if (!ready) { ready = true; finds = Array.from({ length: s.finds ?? 3 }, (_, i) => find(i, chatId)); } return { chatId, wishes: { ...wishes }, items: finds.filter((f) => f.state !== "dismissed"), fresh: finds.filter((f) => f.state === "new").length, working: false }; };
const forest: ForestStatus = { endpoint: "https://example.supabase.co/functions/v1/mcp", hasKey: s.forest === "key" || s.forest === "bad", ...(s.forest === "key" ? { agent: "LearnHarness", scopes: ["archive:read", "archive:write"], canSave: true, checkedAt: now() } : {}), ...(s.forest === "bad" ? { problem: { code: "key-refused" as const, message: say("MindsetForest refused this key.", "MindsetForest odrzucił ten klucz."), fix: say("Create a new one and replace it here.", "Utwórz nowy i zmień go tutaj.") } } : {}) };
const model = s.noModel ? null : { provider: "custom", id: "fake-cheap", from: "cheap" as const };
const view: SettingsView = { settings: { language: "auto", models: {}, board: { quality: "draft", tutorDraws: true, growLibrary: true }, obsidian: { vault: "", folder: "LearnHarness" }, python: "" }, lang: pl ? "pl" : "en", models: { planner: model, author: model && { ...model, id: "fake-strong", from: "strong" }, digest: model, byproduct: model }, version: "0.1.0" };
let graph: Graph = { nodes: [], edges: [] };
if (!s.emptyLibrary) {
	const names = [["Regulacja cukru we krwi", 0, 5], ["Termostat", 0, 3], ["Procent składany", 1, 4], ["Inflacja a oszczędności", 2, 2], ["Rozkład wzrostu", 5, 1], ["Kto komu ufa", 6, 1], ["Dźwięk skrzypiec", 7, 6], ["Fotosynteza krok po kroku", 3, 2]] as const;
	graph = { nodes: [...names.map(([label, , uses], i) => ({ id: `c${i}`, kind: "concept" as const, label, wordings: [`jak działa: ${label.toLowerCase()}`], uses, lastUsed: new Date(Date.now() - i * 1e6).toISOString() })), ...boxes.map((b) => ({ id: `x${b.id}`, kind: "box" as const, label: b.title, boxId: b.id, origin: b.origin, uses: names.filter((n) => boxes[n[1]] === b).length, lastUsed: now() }))],
		edges: [...names.map(([, box, uses], i) => ({ id: `e${i}`, from: `c${i}`, to: `x${boxes[box]!.id}`, order: 0, params: {}, caption: "Cukier rośnie, insulina sprowadza go z powrotem.", uses, kept: i % 3 ? 0 : 2, rejected: i === 3 ? 2 : 0, lastUsed: now() })), { id: "e90", from: "c0", to: "xfunction_plot", order: 1, params: {}, caption: "Im szybsza reakcja, tym niższy szczyt.", uses: 2, kept: 0, rejected: 0, lastUsed: now() }] };
}
class Refused extends Error { problem: Problem; constructor(problem: Problem) { super(problem.message); this.problem = problem; } }
const own = () => { if (!board) throw new Refused({ code: "not-found", message: "no board" }); return board; };

const ops: { [K in OpName]: (input: OpIn<K>) => OpOut<K> | Promise<OpOut<K>> } = {
	"settings.get": () => view,
	"settings.save": ({ patch, clearModels }) => { for (const [k, v] of Object.entries(patch ?? {})) { const target = view.settings as unknown as Record<string, unknown>; target[k] = v && typeof v === "object" ? { ...(target[k] as object), ...v } : v; } for (const use of clearModels ?? []) delete view.settings.models[use]; for (const use of ["planner", "author", "digest", "byproduct"] as const) { const chosen = view.settings.models[use]; view.models[use] = chosen ? { ...chosen, from: "settings" } : model; } return structuredClone(view); },
	"setup.status": () => setup, "setup.install": () => { Object.assign(setup, { state: "installing", step: "find-python", progress: 0.02, problem: undefined, log: ["..."] }); emit("setup.changed", setup); return setup; }, "setup.cancel": () => { setup.state = "missing"; emit("setup.changed", setup); return setup; }, "setup.remove": () => { setup.state = "missing"; return setup; },
	"board.get": ({ scope }) => { if (!board && s.startWithBoard) board = finished(scope); return board; },
	"board.ask": ({ scope, text, source }) => { if (s.noModel) throw new Refused({ code: "no-model", message: say("No model is set up to plan pictures.", "Nie ustawiono modelu, który planuje obrazy."), fix: say("Boxes from the library still work without one.", "Klocki z biblioteki działają i bez niego."), goTo: "models" }); board = plan(scope, text, source); void think(board.id); return structuredClone(board); },
	"board.show": ({ scope, steps, title }) => { board = newBoard(scope, "", "example", steps.map((x) => { const m = boxes.find((b) => b.id === x.box) ?? boxes[0]!; return step(m, x.caption ?? "", x.params); }), title ?? "", ""); board.phase = "drawing"; board.planBy = "learner"; void pictureFlow(board.id); return structuredClone(board); },
	"board.still": ({ stepId }) => ({ still: own().steps.find((x) => x.id === stepId)!.still, jpeg: pictures.get(stepId)! }),
	"board.frame": async ({ stepId, params, width }) => { await wait(speed.frame); return { jpeg: draw(own().steps.find((x) => x.id === stepId)!.manifest, params, width), params, ms: speed.frame }; },
	"board.set": async ({ stepId, params }) => { const x = own().steps.find((y) => y.id === stepId)!; x.params = params; x.still++; x.films.wide = { state: "rendering", ...(x.films.wide.params ? { params: x.films.wide.params } : {}) }; pictures.set(stepId, draw(x.manifest, params)); bump(); const at = x.still, id = board!.id; void wait(speed.film).then(() => { const y = board?.id === id && board.steps.find((z) => z.id === stepId); if (y && y.still === at) { y.films.wide = { state: "ready", params, seconds: 3 }; bump(); } }); return structuredClone(board!); },
	"board.render": () => structuredClone(own()),
	"setup.softwareGl": () => setup, "board.cancel": () => board, "board.back": () => own(), "board.forward": () => own(), "board.compare": () => own(),
	"board.video": ({ stepId }) => s.mp4 ? { mp4: s.mp4, seconds: 3, params: own().steps.find((x) => x.id === stepId)!.params } : null,
	"board.judge": ({ verdict }) => { own().verdict = verdict ?? undefined; bump(); return structuredClone(board!); },
	"board.author": ({ action }) => { const b = own(); if (action === "accept" && b.author?.box) { b.steps = [step(b.author.box, "")]; delete b.author; b.fit = "exact"; b.phase = "drawing"; void pictureFlow(b.id); } else b.author = action === "start" ? jobOf("writing") : { ...jobOf("cancelled") }; bump(); return structuredClone(board!); },
	"board.history": () => ({ boards: s.emptyLibrary ? [] : ["Insulina trzyma cukier blisko celu", "Procent składany wygrywa z czasem", "Fala z prostych fal"].map((title, i) => ({ id: `h${i}`, scope: "home", title, concept: "x", asked: title, boxes: ["feedback_loop"], updatedAt: new Date(Date.now() - i * 9e7).toISOString(), ...(i ? {} : { verdict: "kept" as const }) })) }),
	"board.open": ({ scope }) => { board = finished(scope); return structuredClone(board); }, "board.delete": () => ({ ok: true }),
	"board.boxes": () => ({ boxes: s.emptyLibrary ? [] : boxes.map((b, i): BoxInfo => ({ ...b, uses: [5, 4, 2, 0, 0, 1, 0, 6][i]!, kept: 0, rejected: 0 })) }),
	"board.thumb": async ({ box }) => { await wait(60); if (box === "network") throw new Error("no picture"); return { jpeg: draw(boxes.find((b) => b.id === box)!, defaults(boxes.find((b) => b.id === box)!), 320) }; },
	"board.removeBox": () => ({ ok: true }), "board.graph": () => graph,
	"board.prune": ({ nodes = [], edges = [] }) => { graph = { nodes: graph.nodes.filter((n) => !nodes.includes(n.id)), edges: graph.edges.filter((e) => !edges.includes(e.id) && !nodes.includes(e.from) && !nodes.includes(e.to)) }; return graph; },
	"context.list": () => ({ packs }), "context.save": ({ id, pack: input }) => { const saved = pack({ ...input, id: id ?? `p${++serial}`, on: packs.find((p) => p.id === id)?.on ?? false }); packs = id ? packs.map((p) => p.id === id ? saved : p) : [...packs, saved]; return saved; }, "context.delete": ({ id }) => { packs = packs.filter((p) => p.id !== id); return { ok: true }; },
	"context.toggle": ({ id, on }) => { packs = packs.map((p) => p.id === id ? { ...p, on } : p); emit("context.changed", { packId: id, anyOn: packs.some((p) => p.on) }); return packs.find((p) => p.id === id)!; }, "context.redigest": ({ id }) => packs.find((p) => p.id === id)!,
	"context.testFolder": ({ folder }) => { if (!folder) throw new Refused({ code: "no-vault", message: say("There is no such folder.", "Nie ma takiego folderu.") }); return { folder, isVault: true, notes: 132, skipped: 3, sample: ["Ryzyko", "Plan sesji", "Dziennik transakcji"] }; }, "context.vaults": () => ({ vaults: [{ name: "Trading", folder: "C:\\Users\\ja\\Obsidian\\Trading" }, { name: "Dziennik", folder: "C:\\Users\\ja\\Obsidian\\Dziennik" }] }),
	"context.briefing": ({ chatId }) => briefing(chatId),
	"byproduct.get": ({ chatId }) => product(chatId), "byproduct.wishes": ({ wishes: change }) => Object.assign(wishes, change), "byproduct.seen": ({ chatId }) => { finds = finds.map((f) => f.state === "new" ? { ...f, state: "seen" } : f); return product(chatId); },
	"byproduct.mark": ({ chatId, itemId, as }) => { finds = finds.map((f) => f.id === itemId ? { ...f, state: as } : f); return product(chatId); }, "byproduct.save": ({ itemId, to }) => { if (to === "archive" && s.forest !== "key") throw new Refused({ code: "no-key", message: say("MindsetForest is not connected.", "MindsetForest nie jest połączony."), goTo: "forest" }); finds = finds.map((f) => f.id === itemId ? { ...f, saved: [...(f.saved ?? []), { to, where: "LearnHarness/Insulina.md", at: now() }] } : f); return finds.find((f) => f.id === itemId)!; }, "byproduct.pinned": () => ({ items: [find(1, "other")] }), "byproduct.run": ({ chatId }) => ({ ...product(chatId), working: true }),
	"forest.status": () => forest, "forest.saveKey": () => { forest.hasKey = true; return forest; }, "forest.clearKey": () => { forest.hasKey = false; return forest; }, "forest.test": () => { Object.assign(forest, { agent: "LearnHarness", scopes: ["archive:read"], canSave: false, checkedAt: now() }); return forest; }, "forest.search": () => ({ notes: [] }),
};

const calls: { op: string; input: unknown; at: number }[] = [];
const real = window.fetch;
window.fetch = async (where, init) => {
	const url = String(where instanceof Request ? where.url : where);
	if (!url.includes("/api/plugins/mindsetforest-companion/call")) return real(where, init);
	const { operation, input } = JSON.parse(String(init!.body)) as { operation: OpName; input: never };
	calls.push({ op: operation, input, at: performance.now() });
	await wait(8);
	if (s.dead === "all" || s.dead === operation) return new Response(JSON.stringify({ error: "gone" }), { status: 500, headers: { "content-type": "application/json" } });
	let result: unknown;
	try { result = { ok: true, value: await ops[operation](input) }; } catch (error) { if (!(error instanceof Refused)) return new Response(JSON.stringify({ error: String(error) }), { status: 500, headers: { "content-type": "application/json" } }); result = { ok: false, problem: error.problem }; }
	return new Response(JSON.stringify({ result }), { headers: { "content-type": "application/json" } });
};
window.__mfc = { emit, calls, addFind() { finds = [find(finds.length + 3, finds[0]?.chatId ?? ""), ...finds]; emit("byproduct.changed", { chatId: finds[1]?.chatId ?? "", fresh: finds.filter((f) => f.state === "new").length, working: false }); }, author(state) { if (board) { board.author = jobOf(state); bump(); } } };
