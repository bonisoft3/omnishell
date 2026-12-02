import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";
for (const parallel of [false, true]) Deno.test(`${parallel ? "parallel" : "single-worker"} serving listens before its door answers and overlaps document assets`, async () => {
	const root = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
	const entry = await Deno.makeTempFile({ suffix: ".html" });
	await Deno.writeTextFile(
		entry,
		'<html><head><title>Probe</title></head><body><main id="app"></main><script type="module" src="/boot.js"></script></body></html>',
	);
	let active = 0, peak = 0, boots = 0, minted = 0;
	const starting = Promise.withResolvers<void>();
	let sawStarting = false;
	const routes = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => ({
		screen: id,
		path: `/${id}`,
		ssr: "ssr",
		nav: { strip: false },
		files: { html: `/${id}.html`, css: `/${id}.css`, handlers: [] },
	}));
	const door = Deno.serve(
		{ port: 0, hostname: "127.0.0.1", onListen() {} },
		async (req) => {
			const url = new URL(req.url);
			if (url.pathname === "/shell/shell.json") {
				boots++;
				await starting.promise;
				return Response.json({
					app: "Probe",
					routes,
					tables: [],
					schema: {},
					carriers: FIXTURE_CARRIERS,
				});
			}
			if (url.pathname === "/auth/guest") {
				minted++;
				return Response.json({ token: "probe", refresh_token: "probe" });
			}
			if (url.pathname.endsWith(".css")) return new Response("");
			if (url.pathname.endsWith(".html")) {
				peak = Math.max(peak, ++active);
				await new Promise((r) => setTimeout(r, 250));
				active--;
				const id = url.pathname.slice(1, -5);
				return new Response(
					`<section class="screen" data-screen="${id}"><h1>${id}</h1></section>`,
				);
			}
			throw new Error(`Unexpected ${url}`);
		},
	);
	const listener = Deno.listen({ port: 0, hostname: "127.0.0.1" });
	const port = listener.addr.port;
	listener.close();
	const child = new Deno.Command(Deno.execPath(), {
		args: [
			...(parallel ? ["serve", "--parallel", `--port=${port}`, "--host=127.0.0.1"] : ["run"]),
			"--config",
			`${root}/server/deno.json`,
			"--allow-net",
			"--allow-env",
			"--allow-read",
			`${root}/server/${parallel ? "parallel" : "render"}.ts`,
		],
		env: {
			DENO_JOBS: "2",
			PORT: String(port),
			SAYT_PLATFORM: "host",
			DOOR: `http://127.0.0.1:${door.addr.port}`,
			ORIGIN: "https://probe.test",
			ENTRY: entry,
			DOOR_TIMEOUT_MS: "5000",
			DOOR_START_MS: "5000",
			RENDER_CONCURRENCY: "4",
		},
		cwd: root,
		stdout: "null",
		stderr: "inherit",
	}).spawn();
	let exited = false;
	const output = child.status.then((status) => {
		exited = true;
		return status;
	});
	try {
		for (let i = 0; i < 100; i++) {
			try {
				const res = await fetch(`http://127.0.0.1:${port}/health`, {
					signal: AbortSignal.timeout(2000),
				});
				const body = await res.text();
				if (res.status === 503 && body === "syncing\n") {
					sawStarting = true;
					starting.resolve();
				}
				if (res.ok) break;
			} catch (e) {
				if (
					!(e instanceof TypeError) &&
					!(e instanceof DOMException && e.name === "TimeoutError")
				) throw e;
			}
			await new Promise((r) => setTimeout(r, 100));
		}

		if (!sawStarting) throw new Error("Renderer did not listen before its door answered");
		await Promise.all(routes.map(async (r) => {
			const res = await fetch(`http://127.0.0.1:${port}${r.path}`);
			const html = await res.text();
			if (res.status !== 200 || !html.includes(`<h1>${r.screen}</h1>`)) {
				throw new Error(`${r.path}: ${res.status} ${html}`);
			}
			return r.path;
		}));

		if (minted !== 0) {
			throw new Error(`Expected 0 /auth/guest calls on SSR startup, got ${minted}`);
		}
		if (boots !== (parallel ? 2 : 1) || peak < 2) {
			throw new Error("Parallel serving not demonstrated");
		}
	} finally {
		starting.resolve();
		if (!exited) child.kill("SIGKILL");
		await output;
		await door.shutdown();
		await Deno.remove(entry);
	}
});
