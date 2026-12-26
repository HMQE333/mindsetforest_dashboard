import { redact } from "./redact.ts";

export interface Logger {
	info(message: string): void;
	warn(message: string, error?: unknown): void;
	/** A logger whose lines name the module. */
	in(module: string): Logger;
}
const describe = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));

/** Goes to the app's server log. Lesson text, notes, prompts and keys do not belong here;
 * known secret shapes are removed anyway and lines are short. */
export function createLogger(name: string): Logger {
	const line = (message: string) => `[${name}] ${redact(message).replace(/\s*\n\s*/g, " | ").slice(0, 1000)}`;
	return {
		info: (message) => console.log(line(message)),
		warn: (message, error) => console.warn(line(error === undefined ? message : `${message} (${describe(error)})`)),
		in: (module) => createLogger(`${name}/${module}`),
	};
}
