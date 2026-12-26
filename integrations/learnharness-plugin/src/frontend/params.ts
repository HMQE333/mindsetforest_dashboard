import type { PluginUi } from "learnharness-plugin-api";
import type { Manifest, Param, Params, ParamValue } from "../shared/types.ts";
import { h, type Life } from "./dom.ts";
import { optionName, pick, t } from "./i18n.ts";

type Range = Extract<Param, { min: number }> & { type: "number" | "int" };
/** The app's slider refuses a value that is not on its grid, and a plan can hold any number. */
export function onGrid(value: number, p: Pick<Range, "min" | "max" | "step">): number {
	const step = p.step > 0 ? p.step : (p.max - p.min) / 100 || 1;
	const last = Math.floor((p.max - p.min) / step + 1e-9);
	const n = Math.max(0, Math.min(last, Math.round((value - p.min) / step)));
	return Number((p.min + n * step).toPrecision(12));
}
export function showNumber(value: number, step: number): string {
	const digits = Math.min(4, Math.max(0, -Math.floor(Math.log10(step || 1) + 1e-9)));
	return value.toFixed(digits).replace("-", "\u2212");
}
/** What a list field holds, one item per line (numbers may also be split by ; or spaces). */
export function readList(text: string, p: Extract<Param, { type: "list" }>): string[] | number[] | null {
	const parts = (p.item === "number" ? text.split(/[\s;]+/) : text.split("\n")).map((s) => s.trim()).filter(Boolean).slice(0, p.maxItems);
	if (parts.length < p.minItems) return null;
	if (p.item === "text") return parts;
	const numbers = parts.map((s) => Number(s.replace(",", ".").replace("\u2212", "-")));
	return numbers.every(Number.isFinite) ? numbers : null;
}

/** Sliders and fields made from the box's own description. `drag` while a value moves, `settle` when it stops. */
export function mountParams(root: HTMLElement, ui: PluginUi, life: Life, manifest: Manifest, start: Params, on: { drag(params: Params): void; settle(params: Params): void }) {
	let values: Params = { ...start };
	const updates = new Map<string, (value: ParamValue) => void>();
	let settle = () => {}, touched = false;
	const change = (key: string, value: ParamValue, wait: number) => {
		values = { ...values, [key]: value }; touched = true;
		on.drag(values);
		settle(); settle = life.after(wait, () => { touched = false; on.settle(values); });
	};
	const settleNow = () => { if (!touched) return; settle(); touched = false; on.settle(values); };

	const movers = h("div", { class: "mfc-params" }), words = h("div", { class: "mfc-params" });
	for (const [key, p] of Object.entries(manifest.params)) {
		const label = pick(p.label), initial = values[key] ?? p.default;
		const field = h("div", { class: "mfc-param", data: { param: key } });
		if (p.type === "number" || p.type === "int") {
			const step = p.step > 0 ? p.step : 1, shown = (v: number) => showNumber(v, step);
			let value = onGrid(Number(initial), p);
			const handle = ui.mountSlider(field, {
				label, value, min: p.min, max: p.max, step, display: shown(value),
				// The host slider reports every move; letting go is the browser's own "change" event below.
				onChange(next) { value = next; handle.update({ value: next, display: shown(next) }); change(key, next, 3000); },
			}, { signal: life.signal });
			field.addEventListener("change", () => { settle(); settle = life.after(120, () => { touched = false; on.settle(values); }); }, { signal: life.signal });
			updates.set(key, (v) => { value = onGrid(Number(v), p); handle.update({ value, display: shown(value) }); });
			movers.append(field);
		} else if (p.type === "bool") {
			const slot = h("span");
			field.classList.add("mfc-param-row"); field.append(h("span", { class: "mfc-param-name" }, label), slot);
			const handle = ui.mountToggle(slot, { label, checked: Boolean(initial), onChange(next) { handle.update({ checked: next }); change(key, next, 120); } }, { signal: life.signal });
			updates.set(key, (v) => handle.update({ checked: Boolean(v) }));
			movers.append(field);
		} else if (p.type === "choice") {
			const slot = h("span");
			field.classList.add("mfc-param-row"); field.append(h("span", { class: "mfc-param-name" }, label), slot);
			const known = (v: unknown) => p.options.includes(String(v)) ? String(v) : p.default;
			const handle = ui.mountSelect(slot, { label, value: known(initial), options: p.options.map((o) => ({ value: o, label: optionName(o) })), onChange(next) { handle.update({ value: next }); change(key, next, 120); } }, { signal: life.signal });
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
	if (movers.childElementCount) root.append(movers);
	if (words.childElementCount) {
		root.append(h("details", { class: "mfc-details", open: !movers.childElementCount }, h("summary", {}, t("wordsInPicture")), words));
	}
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
			values = { ...next };
		},
	};
}
