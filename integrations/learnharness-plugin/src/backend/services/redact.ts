/** Recognising secrets, for two uses: never log one, never read a note that holds one. */

/** Strings that are credentials wherever they appear. */
const TOKENS: RegExp[] = [
	/\bmfa_[A-Za-z0-9_-]{8,}/g, // MindsetForest agent key
	/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, // OpenAI, OpenRouter, Anthropic
	/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{12,}/g, // Stripe
	/\bgh[pousr]_[A-Za-z0-9]{20,}/g, /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
	/\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g, // Slack
	/\bAIza[A-Za-z0-9_-]{30,}/g, // Google
	/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, // AWS
	/\bsb(?:p|_secret|_publishable)_[A-Za-z0-9_-]{16,}/g, // Supabase
	/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
	/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
	/\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]+@/gi, // user:password@host
];
/** "password: x", "hasło do banku = x", "API key - x", a Markdown table cell, bold labels. */
const LABEL = String.raw`(?:password|passwd|passphrase|passcode|has[łl]o|has[łl]a|pin|api[ _-]?key|klucz api|secret(?:[ _-]?key)?|access[ _-]?token|auth[ _-]?token|refresh[ _-]?token|client[ _-]?secret|seed phrase|recovery (?:code|phrase)s?|kody? (?:zapasowe|odzyskiwania))`;
const LABELLED = new RegExp(String.raw`(^|[\s|>*_\-"'` + "`" + String.raw`(])(${LABEL}(?:\s+[\p{L}\d]+){0,4})(["'*_` + "`" + String.raw`]*\s*(?:[:=|]|\s-\s)["'*_\s` + "`" + String.raw`]*)([^\s"'` + "`" + String.raw`|*]{4,})`, "gimu");
const BEARER = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi;

/** A labelled value that is a secret and not a word of prose ("password: something you know"). */
function secretish(value: string): boolean {
	const v = value.replace(/[.,;:)\]]+$/, "");
	if (/^(?:https?:|\[\[|<|\$\{|\*+$|x{3,}$|\.{3})/i.test(v)) return false;
	return /\d/.test(v) || /[^\p{L}\d_-]/u.test(v) || (/\p{Ll}/u.test(v) && /\p{Lu}/u.test(v.slice(1))) || v.length >= 20;
}

/** Remove secrets from a text we are about to log or show. */
export function redact(text: string): string {
	let out = text;
	for (const pattern of TOKENS) out = out.replace(pattern, "[hidden]");
	return out.replace(BEARER, "$1 [hidden]")
		.replace(LABELLED, (all, before, label, between, value) => (secretish(value) ? `${before}${label}${between}[hidden]` : all));
}

const SECRET_NAME = /(?:^|[\s_./\\-])(?:passwords?|passwd|has[łl]a|has[łl]o|credentials?|secrets?|api[ _-]?keys?|klucze(?: api)?|seed[ _-]?phrase|recovery[ _-]?codes?|2fa|\.env|id_rsa)(?:$|[\s_.\-])/iu;

/** True when a note probably holds credentials and must not be read into a digest or shown to a
 * model. `name` is the file name or title. Prefers a false alarm to a leak: the caller lists the
 * note as skipped so that the learner sees why it is missing. */
export function looksLikeCredential(note: { name?: string; text: string }): boolean {
	if (note.name && SECRET_NAME.test(note.name.replace(/\.md$/i, ""))) return true;
	return redact(note.text) !== note.text;
}
