/** Small checks for op inputs. A failure is a "bad-input" Problem. */
import { ProblemError } from "../shared/problem.ts";

const bad = (message: string): never => { throw new ProblemError({ code: "bad-input", message }); };

/** Trimmed text of 1..max characters. */
export function needText(value: unknown, name: string, max = 4000): string {
	if (typeof value !== "string" || !value.trim()) return bad(`${name} is required`);
	const text = value.trim();
	return text.length > max ? bad(`${name} is longer than ${max} characters`) : text;
}
/** Like needText, but "" when absent. */
export const optionalText = (value: unknown, name: string, max = 4000): string =>
	value === undefined || value === null || (typeof value === "string" && !value.trim()) ? "" : needText(value, name, max);
/** An id: letters, digits, "_", ".", ":" and "-"; safe as an object key and in a file name after encoding. */
export function needId(value: unknown, name: string): string {
	return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value) ? value : bad(`${name} is not a valid id`);
}
export function oneOf<T extends string>(value: unknown, name: string, allowed: readonly T[]): T {
	return allowed.includes(value as T) ? (value as T) : bad(`${name} must be one of: ${allowed.join(", ")}`);
}
/** A whole number clamped to a range; `or` when absent or not a number. */
export const count = (value: unknown, or: number, min: number, max: number): number =>
	typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : or;
export const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
