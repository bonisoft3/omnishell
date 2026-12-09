const [bundle, app, portText] = Deno.args;
const port = Number(portText);
if (!bundle || !app || !Number.isInteger(port) || port < 1024 || port > 65535) {
	throw Error("bundle-directory app-directory port required");
}
const types: Record<string, string> = {
	html: "text/html",
	js: "text/javascript",
	json: "application/json",
	css: "text/css",
	svg: "image/svg+xml",
	png: "image/png",
	woff2: "font/woff2",
	wasm: "application/wasm",
};
Deno.serve({ hostname: "127.0.0.1", port }, async (request) => {
	const path = decodeURIComponent(new URL(request.url).pathname);
	if (path.split("/").includes("..")) {
		return new Response("invalid path", { status: 400 });
	}
	const file = path === "/" || !path.split("/").at(-1)!.includes(".")
		? `${bundle}/index.html`
		: `${app}${path}`;
	try {
		return new Response(await Deno.readFile(file), {
			headers: {
				"content-type": types[file.split(".").at(-1)!] ??
					"application/octet-stream",
				"cache-control": "no-store",
			},
		});
	} catch (error) {
		if (error instanceof Deno.errors.NotFound) {
			return new Response("not found", { status: 404 });
		}
		throw error;
	}
});
