import { renderDocuments } from "../../render-documents.ts"
import { loadShell } from "../../load-shell.ts"

const app = new URL("../../../../apps/esocial2/", import.meta.url)
const shell = await loadShell(app, { inlineSeed: false })
const session = {
	token: "fixture." +
		btoa(JSON.stringify({ sub: "reader", role: "app_user", acr: "1", iss: "mecha:stack" })) + ".fixture",
	user: { id: "reader", name: "Reader" },
}
const scripts = {
	"/shell/boot.js": `
    import { createShell } from "/omnishell/interpreter/shell.js"
    createShell({ config: "./shell.json", mount: document.getElementById("app") })
  `,
	"/omnishell/interpreter/vendor/mecha-client.js": "",
	"/omnishell/interpreter/data-sync.js": `
    import { fixtureStore } from "./storybook.js"
    export function createStore() {
      const store = fixtureStore("empty")
      store.answer = () => []
      store.query = async table => {
        if (table !== "document") return []
        await new Promise(resolve => setTimeout(resolve, 700))
        return location.search.includes("empty") ? [] : [{
          id: "doc", kind: "archive_kind_dae", title: "Fixture title",
          competency_label: "December", amount_display: "100", blob_url: "/fixture.pdf"
        }]
      }
      return store
    }
  `,
}
const response = (body, type) => new Response(body, { headers: { "content-type": type + "; charset=utf-8" } })
const types = {
	css: "text/css",
	js: "text/javascript",
	html: "text/html",
	json: "application/json",
	svg: "image/svg+xml",
}
const origin = "http://127.0.0.1:8731"
const pages = await renderDocuments(app, origin)
Deno.serve({ hostname: "127.0.0.1", port: 8731 }, async (req) => {
	const { pathname: path, searchParams } = new URL(req.url)
	if (path === "/archive" || path === "/en/archive") {
		return response(searchParams.has("spa") ? await Deno.readTextFile(new URL("shell/index.html", app)) : pages.get(path), types.html)
	}
	const state = req.headers.get("x-fixture")
	if (path === "/setup") return response("<p>Setup</p>", types.html)
	if (path === "/auth/session") {
		return state === "revoked" ? new Response(null, { status: 401 }) : Response.json(session)
	}
	if (path === "/auth/oidc") return Response.json({ providers: [], credential: {} })
	if (path === "/auth/login/start") return Response.json({})
	if (path === "/auth/ways") return new Response(null, { status: 401 })
	if (path === "/crud/app_user") return Response.json([{ id: "reader" }])
	if (path === "/crud/rpc/esocial2_access_role") {
		return Response.json(state === "denied" ? "worker" : "employer")
	}
	if (path === "/static/household/index.html") return response('<h1 id="redirect">Household</h1>', types.html)
	if (path === "/shell/shell.json") return Response.json(shell)
	if (Object.hasOwn(scripts, path)) return response(scripts[path], types.js)
	const match = /^\/(omnishell\/interpreter|shell|messages|pictures)\/[\w./-]+\.(js|css|html|json|svg)$/.exec(
		path,
	)
	if (!match) return new Response(null, { status: 404 })
	const file = path.startsWith("/omnishell/")
		? new URL("../.." + path.slice(10), import.meta.url)
		: new URL(path.slice(1), app)
	return response(await Deno.readFile(file), types[match[2]])
})
