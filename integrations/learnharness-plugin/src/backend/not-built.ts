import type { Services } from "./services/index.ts";

/** SCAFFOLD ONLY. For ops nobody has written yet: they fail loudly instead of pretending.
 * Delete this file when the last use is gone; a release must not contain "not-built". */
export const notBuilt = (s: Services) => (): never => {
	throw s.problem("not-built", { en: "This part of the plugin is not built yet.", pl: "Ta część wtyczki nie jest jeszcze gotowa." });
};
