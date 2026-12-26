/** The upstream rules a built package must follow (docs/plugin-authoring.md, "Make one ZIP of
 * the built output", and src/server/community-plugin-zip.ts), in one place for build and pack. */
export const LIMITS = { zip: 16 * 1024 * 1024, expanded: 48 * 1024 * 1024, file: 16 * 1024 * 1024, entries: 768, segment: 128, path: 240, depth: 16, manifest: 32 * 1024 };
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const DEVICE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const SECRET = /^(?:\.env(?:\..*)?|auth\.json|credentials\.json|.*-credentials\.json.*)$/i;

/** Why this package path is not allowed, or undefined when it is fine. */
export function pathProblem(name) {
	const parts = name.split("/");
	if (name.length > LIMITS.path) return "path is longer than 240 characters";
	if (parts.length > LIMITS.depth) return "more than 16 folders deep";
	for (const part of parts) {
		if (part.length > LIMITS.segment) return "a name is longer than 128 characters";
		if (!SEGMENT.test(part) || part.endsWith(".")) return `"${part}" must start with a letter or digit and use only letters, digits, ".", "_" or "-"`;
		if (DEVICE.test(part)) return `"${part}" is a Windows device name`;
		if (part.toLowerCase() === "data" || part === "node_modules") return `a package may not contain "${part}"`;
	}
	if (SECRET.test(parts.at(-1))) return "looks like a credentials file";
	if (parts.length > 1 && parts[0] !== "assets") return "only root files and assets/ are installed";
	return undefined;
}

export function manifestProblem(m) {
	if (!m || typeof m !== "object" || Array.isArray(m)) return "manifest.json must be an object";
	if (m.apiVersion !== 1) return "apiVersion must be 1";
	if (typeof m.id !== "string" || m.id.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(m.id)) return "id must be lowercase words joined by hyphens, at most 80 characters";
	if (typeof m.name !== "string" || !m.name.trim() || m.name.length > 128) return "name is required, at most 128 characters";
	for (const key of ["version", "minAppVersion"]) if (typeof m[key] !== "string" || !/^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(m[key])) return `${key} must be a plain x.y.z`;
	if (m.author !== undefined && (typeof m.author !== "string" || m.author.length > 128)) return "author is at most 128 characters";
	if (m.description !== undefined && (typeof m.description !== "string" || m.description.length > 512)) return "description is at most 512 characters";
	for (const [key, ext] of [["main", ".js"], ["backend", ".cjs"], ["styles", ".css"]]) {
		if (m[key] !== undefined && (typeof m[key] !== "string" || !SEGMENT.test(m[key]) || !m[key].endsWith(ext))) return `${key} must name a root ${ext} file`;
	}
	if (!m.main && !m.backend) return "a plugin needs main or backend";
	if (m.styles && !m.main) return "styles requires main";
	return undefined;
}

/** All problems of a package given as a Map of path -> Buffer. */
export function packageProblems(files) {
	const problems = [];
	const folded = new Map();
	let total = 0;
	for (const [name, bytes] of files) {
		const why = pathProblem(name);
		if (why) problems.push(`${name}: ${why}`);
		if (bytes.length > LIMITS.file) problems.push(`${name}: larger than 16 MiB`);
		total += bytes.length;
		const parts = name.split("/");
		for (let n = 1; n <= parts.length; n++) {
			const spelling = parts.slice(0, n).join("/"), kind = n === parts.length ? "file" : "folder";
			const known = folded.get(spelling.toLowerCase());
			if (known && (known.spelling !== spelling || known.kind !== kind)) problems.push(`${name}: collides with ${known.spelling}`);
			folded.set(spelling.toLowerCase(), { spelling, kind });
		}
	}
	if (total > LIMITS.expanded) problems.push(`the package is ${total} bytes unpacked, over 48 MiB`);
	if (files.size > LIMITS.entries) problems.push(`${files.size} files, over 768`);
	const raw = files.get("manifest.json");
	if (!raw) return [...problems, "manifest.json is missing at the package root"];
	if (raw.length > LIMITS.manifest) problems.push("manifest.json is larger than 32 KiB");
	let manifest;
	try { manifest = JSON.parse(raw.toString("utf8")); } catch { return [...problems, "manifest.json is not valid JSON"]; }
	const why = manifestProblem(manifest);
	if (why) return [...problems, `manifest.json: ${why}`];
	for (const entry of [manifest.main, manifest.backend, manifest.styles]) if (entry && !files.get(entry)?.length) problems.push(`${entry}: declared in the manifest but missing or empty`);
	return problems;
}
