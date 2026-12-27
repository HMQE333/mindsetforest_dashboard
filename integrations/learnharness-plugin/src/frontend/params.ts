import type { PluginUi } from "learnharness-plugin-api";
import { frontControls, labelOf } from "../shared/picture.ts";
import type { Control, Lang, Manifest, Param, Params, ParamValue } from "../shared/types.ts";
import { h, type Life } from "./dom.ts";
import { getLang, optionName, t } from "./i18n.ts";

type Range = Extract<Param, { min: number }> & { type: "number" | "int" };
/** A slider stands only on its own grid, and a plan can hold any number. */
export function onGrid(value: number, p: Pick<Range, "min" | "max" | "step">): number {
	const step = p.step > 0 ? p.step : (p.max - p.min) / 100 || 1;
	const last = Math.floor((p.max - p.min) / step + 1e-9);
	const n = Math.max(0, Math.min(last, Math.round((value - p.min) / step)));
	return Number((p.min + n * step).toPrecision(12));
}
const upTo = (value: number): number => { const ten = 10 ** Math.floor(Math.log10(value)); return Number(([1, 2, 5, 10].find((n) => n * ten >= value * (1 - 1e-9))! * ten).toPrecision(12)); };
/** What a slider covers. A `wide` range is there for true values in any unit (up to 100,000): its slider spans about
 * four times the value it stands at, in steps on which that value lies; on both sides of zero where the range goes below it.
 * `beside` is the largest other wide number of the picture: the end of an axis tells how far its start may move from 0. */
export function spanOf(p: Range, value: number, beside = 0): Pick<Range, "min" | "max" | "step"> {
	const both = p.min < 0, size = both ? Math.abs(value) : Math.max(value, 0);
	const reach = size ? size * 4 : (both && beside) || (Math.abs(p.default) || 10) * 4;
	if (!p.wide || reach >= p.max) return { min: p.min, max: p.max, step: p.step > 0 ? p.step : 1 };
	const max = Math.min(p.max, upTo(reach)), whole = p.type === "int" ? 1 : 0;
	const fine = Math.max(whole, upTo(max / 200)), steps = [fine, fine / 2, fine / 5, fine / 10, fine / 100].filter((n) => n >= whole);
	const step = steps.find((n) => Math.abs(size / n - Math.round(size / n)) < 1e-6) ?? fine;
	// The slider counts from its lowest value, so that one has to lie on the steps too.
	return { min: both ? Math.min(0, Math.ceil(Math.max(p.min, -max) / step - 1e-9) * step) + 0 : Math.min(p.min, max), max, step };
}
/** A number the way the picture beside it writes it: 12,5 and 109 200 in Polish, 12.5 and 109,200 in English. */
export function showNumber(value: number, step: number, lang: Lang = getLang()): string {
	const digits = Math.min(4, Math.max(0, -Math.floor(Math.log10(step || 1) + 1e-9)));
	const [whole, part] = value.toFixed(digits).replace("-", "\u2212").split(".") as [string, string?];
	const grouped = Math.abs(value) >= 1e4 ? whole.replace(/\B(?=(\d{3})+$)/g, lang === "pl" ? "\u202f" : ",") : whole;
	return part ? grouped + (lang === "pl" ? "," : ".") + part : grouped;
}
/** What a list field holds, one item per line (numbers may also be split by ; or spaces). */
export function readList(text: string, p: Extract<Param, { type: "list" }>): string[] | number[] | null {
	const parts = (p.item === "number" ? text.split(/[\s;]+/) : text.split("\n")).map((s) => s.trim()).filter(Boolean).slice(0, p.maxItems);
	if (parts.length < p.minItems) return null;
	if (p.item === "text") return parts;
	const numbers = parts.map((s) => Number(s.replace(",", ".").replace("\u2212", "-")));
	return numbers.every(Number.isFinite) ? numbers : null;
}

/** Whether "more settings" stands open, for the whole page: a new picture must not close it. */
let moreOpen = false;
/** Sliders and fields made from the box's own description. The one to three the plan chose stay in front,
 * in the words of the subject; the rest folds away. `drag` while a value moves, `settle` when it stops. */
export function mountParams(root: HTMLElement, ui: PluginUi, life: Life, manifest: Manifest, start: Params, controls: readonly Control[] | undefined, on: { drag(params: Params): void; settle(params: Params): void }) {
	let values: Params = { ...start };
	const front = frontControls(manifest, controls);
	const updates = new Map<string, (value: ParamValue) => void>();
	/** A label can hold a word of the picture ("{in_name} per step"), so it follows that word. */
	const naming = new Map<string, (label: string) => void>();
	const nameOf = (key: string) => labelOf(manifest, key, values, getLang(), controls);
	let settle = () => {}, touched = false;
	const change = (key: string, value: ParamValue, wait: number) => {
		values = { ...values, [key]: value }; touched = true;
		on.drag(values);
		settle(); settle = life.after(wait, () => { touched = false; on.settle(values); });
	};
	const settleNow = () => { if (!touched) return; settle(); touched = false; on.settle(values); };

	const main = h("div", { class: "mfc-params mfc-front" }), rest = h("div", { class: "mfc-params" }), words = h("div", { class: "mfc-params" });
	const order = [...front, ...Object.keys(manifest.params).filter((key) => !front.includes(key))];
	for (const key of order) {
		const p = manifest.params[key]!, { label, unit } = nameOf(key), initial = values[key] ?? p.default;
		const movers = front.includes(key) ? main : rest;
		const field = h("div", { class: "mfc-param", data: { param: key } });
		if (p.type === "number" || p.type === "int") {
			const beside = (now: Params) => Math.max(0, ...Object.entries(manifest.params).map(([other, q]) => other !== key && q.type === "number" && q.wide ? Math.abs(Number(now[other] ?? q.default)) || 0 : 0));
			let span = spanOf(p, Number(initial), beside(values));
			const shown = (v: number) => `${showNumber(v, span.step)}${unit ? `${/^[%°]/.test(unit) ? "" : "\u00a0"}${unit}` : ""}`;
			let value = onGrid(Number(initial), span);
			// The app's own slider writes name and number small and pale; these are read at a glance.
			const name = h("span", { class: "mfc-param-name" }, label), number = h("span", { class: "mfc-param-value", aria: { hidden: "true" } });
			const line = h("input", { type: "range", class: "mfc-slider mfc-range", aria: { label } });
			const range = () => Object.assign(line, { min: String(span.min), max: String(span.max), step: String(span.step) });
			const put = (next: number) => { value = next; if (Number(line.value) !== next) line.value = String(next); number.textContent = shown(next); line.setAttribute("aria-valuetext", shown(next)); line.style.setProperty("--at", String((next - span.min) / (span.max - span.min || 1))); };
			line.addEventListener("input", () => { put(Number(line.value)); change(key, value, 3000); }, { signal: life.signal });
			// Letting go is the browser's own "change".
			line.addEventListener("change", () => { settle(); settle = life.after(120, () => { touched = false; on.settle(values); }); }, { signal: life.signal });
			range(); put(value); field.append(h("div", { class: "mfc-param-head" }, name, number), line);
			updates.set(key, (v) => {
				if (Number(v) > span.max || Number(v) < span.min) { span = spanOf(p, Number(v), beside(values)); range(); }
				put(onGrid(Number(v), span));
			});
			naming.set(key, (next) => { name.textContent = next; line.setAttribute("aria-label", next); });
			movers.append(field);
		} else if (p.type === "bool") {
			const slot = h("span");
			field.classList.add("mfc-param-row"); const name = h("span", { class: "mfc-param-name" }, label); field.append(name, slot); naming.set(key, (next) => { name.textContent = next; });
			const handle = ui.mountToggle(slot, { label, checked: Boolean(initial), onChange(next) { handle.update({ checked: next }); change(key, next, 120); } }, { signal: life.signal });
			updates.set(key, (v) => handle.update({ checked: Boolean(v) }));
			movers.append(field);
		} else if (p.type === "choice") {
			const slot = h("span");
			field.classList.add("mfc-param-row"); const name = h("span", { class: "mfc-param-name" }, label); field.append(name, slot); naming.set(key, (next) => { name.textContent = next; });
			const known = (v: unknown) => p.options.includes(String(v)) ? String(v) : p.default;
			const handle = ui.mountSelect(slot, { label, value: known(initial), options: p.options.map((o) => ({ value: o, label: optionName(o, manifest.option_names) })), onChange(next) { handle.update({ value: next }); change(key, next, 120); } }, { signal: life.signal });
			updates.set(key, (v) => handle.update({ value: known(v) }));
			movers.append(field);
		} else if (p.type === "text") {
			const input = h("input", { type: "text", class: "mfc-input", value: String(initial), maxLength: p.max, aria: { label }, on: {
				input: () => change(key, input.value, 900), blur: settleNow, keydown: (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); settleNow(); } },
			} });
			field.append(h("label", { class: "mfc-param-name" }, label, input));
			updates.set(key, (v) => { if (document.activeElement !== input) input.value = String(v); });
			words.append(field);
		} else if (p.type === "list") {
			const text = (v: unknown) => (Array.isArray(v) ? v : p.default).join("\n");
			const hint = h("span", { class: "mfc-hint" });
			const area = h("textarea", { class: "mfc-input", value: text(initial), rows: Math.min(6, Math.max(2, (Array.isArray(initial) ? initial : p.default).length)), aria: { label }, on: {
				input() {
					const list = readList(area.value, p);
					area.setAttribute("aria-invalid", String(!list));
					hint.textContent = list ? "" : t(p.item === "number" ? "listNumbers" : "listShort", { min: p.minItems, max: p.maxItems });
					if (list) change(key, list, 900);
				},
				blur: settleNow,
			} });
			field.append(h("label", { class: "mfc-param-name" }, h("span", {}, label, h("small", {}, ` ${t("onePerLine")}`)), area), hint);
			updates.set(key, (v) => { if (document.activeElement !== area) area.value = text(v); });
			words.append(field);
		}
	}
	if (main.childElementCount) root.append(main);
	if (rest.childElementCount || words.childElementCount) {
		root.append(h("details", { class: "mfc-details mfc-more", open: moreOpen, on: { toggle: (e: Event) => { moreOpen = (e.currentTarget as HTMLDetailsElement).open; } } }, h("summary", {}, t(rest.childElementCount ? "moreSettings" : "wordsInPicture")),
			rest.childElementCount > 0 && rest, rest.childElementCount > 0 && words.childElementCount > 0 && h("p", { class: "mfc-hint mfc-more-words" }, t("wordsInPicture")), words.childElementCount > 0 && words));
	}
	const rename = () => { for (const [key, say] of naming) say(nameOf(key).label); };
	return {
		get values() { return values; },
		get touched() { return touched; },
		/** New values from outside (a spoken change). A drag in progress wins. */
		set(next: Params) {
			if (touched) return;
			for (const [key, apply] of updates) {
				const value = next[key] ?? manifest.params[key]!.default;
				if (JSON.stringify(value) !== JSON.stringify(values[key])) apply(value);
			}
			values = { ...next }; rename();
		},
	};
}
