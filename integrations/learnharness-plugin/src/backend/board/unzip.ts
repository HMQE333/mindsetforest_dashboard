import { inflateRawSync } from "node:zlib";

/** One file out of a ZIP archive in memory; `undefined` when it is not there. Enough for a Python
 * wheel whose checksum we have already verified: no encryption, no ZIP64, stored or deflated. */
export function fileInZip(zip: Buffer, wanted: (name: string) => boolean): Buffer | undefined {
	let end = zip.length - 22;
	while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
	if (end < 0) throw new Error("not a ZIP archive");
	let at = zip.readUInt32LE(end + 16);
	for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
		if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("damaged ZIP archive");
		const method = zip.readUInt16LE(at + 10), packed = zip.readUInt32LE(at + 20);
		const nameLength = zip.readUInt16LE(at + 28), extra = zip.readUInt16LE(at + 30), comment = zip.readUInt16LE(at + 32);
		const local = zip.readUInt32LE(at + 42);
		if (wanted(zip.toString("utf8", at + 46, at + 46 + nameLength))) {
			const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
			const bytes = zip.subarray(start, start + packed);
			if (method === 0) return Buffer.from(bytes);
			if (method === 8) return inflateRawSync(bytes);
			throw new Error(`unknown ZIP method ${method}`);
		}
		at += 46 + nameLength + extra + comment;
	}
	return undefined;
}
