// make-index.js <outdir> <base-url> <api-level> <sequence> <keyfile> <id> <version> <archive> [<id> <version>
// <archive>]...: writes a signed pack index (index.json and index.json.sig) into <outdir> for the CLI's end-to-end
// cases (tools/run-cli-ts-tests.sh). Run by the launcher as a plain .js file: `retroplug-cli make-index.js <args>`.
//
// <keyfile> holds the signing key as two lines, the PKCS#8 private key and the raw public key, both base64. A file
// that exists is read, so a case can sign a second index with the same key; otherwise a pair is made and written
// there. Each archive's size and SHA-256 are read from the file, and its URL is <base-url>/<archive's file name>
// under all four platforms. Prints `key <base64 raw public key>`, the value RETROPLUG_PACK_INDEX_KEY takes.
//
// An archive with a `<archive>.pack.json` beside it (a copy of the pack's own pack.json) gives its version the pack's
// `provides.platforms`, `requires.platforms`, `requires.packs`, `romRules` and `roms` (each ROM's name and
// license), as the real index carries them, and the entry its `name`; without one, a version has none of them
// and the entry's name is the id.
const PLATFORMS = ["linux-x64", "linux-arm64", "macos-universal", "windows-x64"];

// The launcher's arguments, as cli/session.ts hostArgs() reads them.
const args = (globalThis[Symbol.for("plugin")] && globalThis[Symbol.for("plugin")].args) || [];

const b64 = (bytes) => {
	let s = "";
	for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
	return btoa(s);
};
const unb64 = (text) => Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

async function loadOrMakeKey(file) {
	let text;
	try {
		text = new TextDecoder().decode(await tjs.readFile(file));
	} catch {
		const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
		const priv = b64(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
		const pub = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
		await tjs.writeFile(file, `${priv}\n${pub}\n`);
		return { priv, pub };
	}
	const [priv, pub] = text.split("\n");
	return { priv, pub };
}

async function main() {
	const [outdir, base, apiLevel, sequence, keyfile, ...triples] = args;
	if (!outdir || !base || !keyfile || triples.length === 0 || triples.length % 3 !== 0)
		throw new Error(
			"usage: make-index.js <outdir> <base-url> <api-level> <sequence> <keyfile> (<id> <version> <archive>)...",
		);
	const { priv, pub } = await loadOrMakeKey(keyfile);
	const entries = new Map();
	for (let i = 0; i < triples.length; i += 3) {
		const [id, version, file] = triples.slice(i, i + 3);
		const bytes = await tjs.readFile(file);
		const archive = {
			url: `${base}/${file.split("/").pop()}`,
			sha256: hex(await crypto.subtle.digest("SHA-256", bytes)),
			size: bytes.length,
		};
		let metaText = null;
		try {
			metaText = new TextDecoder().decode(await tjs.readFile(`${file}.pack.json`));
		} catch {
			// no pack.json copy beside the archive; a copy that does not parse fails below
		}
		const meta = metaText === null ? null : JSON.parse(metaText);
		if (!entries.has(id)) {
			entries.set(id, {
				id,
				name: (meta && meta.name) || id,
				description: "fixture",
				license: "MIT",
				source: "https://github.com/retroplug/fixture",
				versions: [],
			});
		}
		const v = {
			version,
			apiLevel: Number(apiLevel),
			archives: Object.fromEntries(PLATFORMS.map((p) => [p, archive])),
		};
		if (meta) {
			if (meta.provides && meta.provides.platforms) v.provides = { platforms: meta.provides.platforms };
			const req = {};
			if (meta.requires && meta.requires.platforms) req.platforms = meta.requires.platforms;
			if (meta.requires && meta.requires.packs) req.packs = meta.requires.packs;
			if (Object.keys(req).length > 0) v.requires = req;
			if (meta.romRules) v.romRules = meta.romRules;
			if (meta.roms) v.roms = meta.roms.map((r) => ({ name: r.name, license: r.license }));
		}
		entries.get(id).versions.push(v);
	}
	const index = { schema: 1, sequence: Number(sequence), packs: Array.from(entries.values()) };
	const text = JSON.stringify(index, null, 2) + "\n";
	const key = await crypto.subtle.importKey("pkcs8", unb64(priv), { name: "Ed25519" }, false, ["sign"]);
	const sig = await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(text));
	await tjs.makeDir(outdir, { recursive: true });
	await tjs.writeFile(`${outdir}/index.json`, text);
	await tjs.writeFile(`${outdir}/index.json.sig`, b64(sig) + "\n");
	console.log(`key ${pub}`);
}

main().then(
	() => tjs.exit(0),
	(e) => {
		console.error(String((e && e.stack) || e));
		tjs.exit(1);
	},
);
