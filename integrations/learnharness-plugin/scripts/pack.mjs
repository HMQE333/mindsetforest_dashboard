/** Release ZIP of dist/ contents: release/<id>-<version>.zip, then a self-check that reads
 * the written archive back. Plain deflate, no directory entries, no ZIP64, forward slashes. */
import fs from "node:fs";
import path from "node:path";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LIMITS, packageProblems } from "./package-rules.mjs";

export function writeZip(files) {
	const local = [], central = [];
	let offset = 0;
	for (const [name, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
		const raw = Buffer.from(name, "ascii"), packed = deflateRawSync(bytes, { level: 9 });
		const [method, body] = packed.length < bytes.length ? [8, packed] : [0, bytes];
		const sizes = Buffer.alloc(12);
		sizes.writeUInt32LE(crc32(bytes), 0); sizes.writeUInt32LE(body.length, 4); sizes.writeUInt32LE(bytes.length, 8);
		// A fixed date (1980-01-01) makes the same dist/ produce the same bytes.
		const shared = Buffer.alloc(8);
		shared.writeUInt16LE(0, 0); shared.writeUInt16LE(method, 2); shared.writeUInt16LE(0, 4); shared.writeUInt16LE(0x21, 6);
		const head = Buffer.alloc(6); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4);
		const lengths = Buffer.alloc(4); lengths.writeUInt16LE(raw.length, 0);
		local.push(head, shared, sizes, lengths, raw, body);
		const entry = Buffer.alloc(8); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
		const tail = Buffer.alloc(18); tail.writeUInt16LE(raw.length, 0); tail.writeUInt32LE(offset, 14);
		central.push(entry, shared, sizes, tail, raw);
		offset += 30 + raw.length + body.length;
	}
	const directory = Buffer.concat(central), end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.size, 8); end.writeUInt16LE(files.size, 10);
	end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
	return Buffer.concat([...local, directory, end]);
}

/** Read an archive produced by writeZip, checking every size and checksum. */
export function readZip(zip) {
	const end = zip.length - 22, files = new Map();
	if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw new Error("no end record");
	let at = zip.readUInt32LE(end + 16);
	for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
		if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("bad directory record");
		const method = zip.readUInt16LE(at + 10), crc = zip.readUInt32LE(at + 16), packed = zip.readUInt32LE(at + 20), size = zip.readUInt32LE(at + 24);
		const length = zip.readUInt16LE(at + 28), offset = zip.readUInt32LE(at + 42), name = zip.toString("ascii", at + 46, at + 46 + length);
		if (files.has(name)) throw new Error(`duplicate ${name}`);
		if (zip.readUInt32LE(offset) !== 0x04034b50 || zip.toString("ascii", offset + 30, offset + 30 + length) !== name) throw new Error(`bad local header for ${name}`);
		const body = zip.subarray(offset + 30 + length, offset + 30 + length + packed);
		const bytes = method === 8 ? inflateRawSync(body) : Buffer.from(body);
		if (bytes.length !== size || crc32(bytes) !== crc) throw new Error(`corrupt ${name}`);
		files.set(name, bytes);
		at += 46 + length;
	}
	return files;
}

/** Problems of a finished archive; empty means it follows the upstream layout rules. */
export function zipProblems(zip, filename) {
	const problems = [];
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/.test(filename) || filename.length > 128) problems.push(`bad archive name: ${filename}`);
	if (zip.length > LIMITS.zip) problems.push(`the ZIP is ${zip.length} bytes, over 16 MiB`);
	try { problems.push(...packageProblems(readZip(zip))); } catch (error) { problems.push(`unreadable ZIP: ${error.message}`); }
	return problems;
}

function collect(directory, prefix = "", files = new Map()) {
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const file = path.join(directory, entry.name);
		if (entry.isSymbolicLink()) throw new Error(`Refusing a link: ${file}`);
		if (entry.isDirectory()) collect(file, `${prefix}${entry.name}/`, files);
		else files.set(prefix + entry.name, fs.readFileSync(file));
	}
	return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const root = fileURLToPath(new URL("../", import.meta.url)), dist = path.join(root, "dist");
	if (!fs.existsSync(path.join(dist, "manifest.json"))) throw new Error("Run npm run build first.");
	const files = collect(dist), manifest = JSON.parse(files.get("manifest.json"));
	const name = `${manifest.id}-${manifest.version}.zip`, zip = writeZip(files), problems = zipProblems(zip, name);
	if (!files.get("assets/engine/worker.py")) problems.push("assets/engine/worker.py is missing: a release without the engine cannot draw");
	if (!files.get("assets/engine/THIRD_PARTY.md")) problems.push("assets/engine/THIRD_PARTY.md is missing: the notices of the ported works must go along");
	if (problems.length) { console.error(`[pack] not a valid release:\n  ${problems.join("\n  ")}`); process.exit(1); }
	fs.mkdirSync(path.join(root, "release"), { recursive: true });
	fs.writeFileSync(path.join(root, "release", name), zip);
	console.log(`[pack] release/${name}: ${zip.length} bytes, ${files.size} files, layout rules passed`);
}
