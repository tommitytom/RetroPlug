// serve.js <dir> <portfile>: a file server for the CLI's end-to-end cases (tools/run-cli-ts-tests.sh), run by the
// launcher as a plain .js file: `retroplug-cli serve.js <dir> <portfile>`. Answers GET /<path> with that file of <dir>
// (404 for anything missing, and for a path with a `..` segment), on 127.0.0.1 and an ephemeral port. The port is
// written to <portfile>, then `ready` is printed. It runs until it is killed.
const args = (globalThis[Symbol.for("plugin")] && globalThis[Symbol.for("plugin")].args) || [];
const [dir, portfile] = args;
if (!dir || !portfile) {
	console.error("usage: serve.js <dir> <portfile>");
	tjs.exit(2);
}

globalThis.__rp_keepAlive();
const server = tjs.serve({
	port: 0,
	listenIp: "127.0.0.1",
	fetch: async (req) => {
		const path = decodeURIComponent(req.url.replace(/^[a-z]+:\/\/[^/]*/, "").split("?")[0]);
		if (!path.startsWith("/") || path.split("/").includes("..")) return new Response("not found", { status: 404 });
		try {
			return new Response(await tjs.readFile(`${dir}${path}`), { status: 200 });
		} catch {
			return new Response("not found", { status: 404 });
		}
	},
});
tjs.writeFile(portfile, String(server.port)).then(() => console.log("ready"));
