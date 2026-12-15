import assert from "node:assert/strict";
import { parseHTML } from "npm:linkedom@0.18.4";
import { interpretScreen } from "./screen.js";

Deno.test("a command follows its accepted writes and its own effect acknowledgement through failure and retry", async () => {
	const { document, Event } = parseHTML(
		"<html><head></head><body><main></main></body></html>",
	);
	const saved = { document: globalThis.document, fetch: globalThis.fetch };
	const chart = {
		field: "phase",
		initial: "ready",
		states: {
			ready: { on: { "command-pin": "pinned" } },
			pinned: {
				on: {
					"command-save": {
						target: "saving",
						effect: { op: "create", entity: "jobs", values: { id: "job" } },
					},
				},
			},
			interrupted: { on: { sync_ack: "saved", refused: "error" } },
			saving: { on: { interrupt: "interrupted", sync_ack: "saved", refused: "error" } },
			error: {
				on: {
					"command-save": {
						target: "saving",
						effect: { op: "create", entity: "jobs", values: { id: "job" } },
					},
				},
			},
			saved: {
				on: {
					"command-save": {
						target: "saving",
						effect: { op: "create", entity: "jobs", values: { id: "job" } },
					},
				},
			},
		},
	};
	const html =
		`<section data-screen="test"><div id="seat" data-live="draft" data-filter="id=eq.one" data-machine='${
			JSON.stringify(chart)
		}'></div></section>`;
	const row = { id: "one", phase: "ready" };
	let writing, acceptance, effect, called = 0;
	const store = {
		subscribe: () => () => {},
		query: async () => [{ ...row }],
		answer: () => [{ ...row }],
		async write(_table, entries, _refused, applied) {
			if (writing) await writing.promise;
			Object.assign(row, entries[0].row);
			applied?.();
			if (acceptance && row.phase === "saving") await acceptance.promise;
		},
		async add() {
			called++;
			await effect.promise;
		},
	};
	let handle;
	try {
		globalThis.document = document;
		globalThis.fetch = async (url) =>
			new Response(String(url).endsWith(".css") ? "" : html);
		handle = await interpretScreen(
			document.querySelector("main"),
			"http://localhost/",
			{
				screen: "test",
				files: { html: "test.html", css: "test.css", handlers: [] },
			},
			store,
		);
		const send = (name, completion) => {
			const ev = Object.assign(new Event("command-" + name), {
				commandResult: null,
				detail: { completion },
			});
			document.querySelector("#seat").dispatchEvent(ev);
			assert.ok(ev.commandResult instanceof Promise);
			return ev.commandResult;
		};
		const completion = { success: "saved", failure: "error" };
		writing = Promise.withResolvers();
		let settled = false;
		const pin = send("pin").then((outcome) => {
			settled = true;
			return outcome;
		});
		await Promise.resolve();
		assert.equal(settled, false);
		assert.equal(row.phase, "ready");
		writing.resolve();
		assert.equal((await pin).status, "succeeded");
		assert.equal(row.phase, "pinned");
		assert.equal((await send("pin")).status, "declined");
		writing = undefined;
		effect = Promise.withResolvers();
		const saving = send("save", completion);
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.equal(called, 1);
		assert.equal((await send("save", completion)).status, "declined");
		effect.reject(new Error("offline"));
		assert.equal((await saving).status, "failed");
		assert.equal(row.phase, "error");
		effect = Promise.withResolvers();
		const retry = send("save", completion);
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.equal(called, 2);
		writing = Promise.withResolvers();
		effect.resolve();
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.equal(row.phase, "saving");
		writing.resolve();
		assert.equal((await retry).status, "succeeded");
		assert.equal(row.phase, "saved");
		writing = undefined;
		effect = Promise.withResolvers();
		const old = send("save", completion);
		await new Promise((resolve) => setTimeout(resolve, 0));
		const originalEffect = effect;
		const draining = handle.pause();
		assert.equal((await old).status, "canceled");
		row.phase = "saved";
		await handle.resume();
		assert.equal(called, 3);
		effect = Promise.withResolvers();
		const newer = send("save", completion);
		await new Promise((resolve) => setTimeout(resolve, 0));
		originalEffect.resolve();
		await draining;
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.equal(row.phase, "saving");
		assert.equal(called, 4);
		effect.resolve();
		assert.equal((await newer).status, "succeeded");
		for (const refused of [false, true]) {
			acceptance = Promise.withResolvers();
			effect = Promise.withResolvers();
			const before = called;
			const command = send("save", completion);
			await new Promise(resolve => setTimeout(resolve, 0));
			assert.equal(row.phase, "saving");
			document.querySelector("#seat").dispatchEvent(new Event("interrupt"));
			assert.equal((await command).status, "canceled");
			assert.equal(row.phase, "interrupted");
			assert.equal(called, before);
			acceptance.resolve();
			await new Promise(resolve => setTimeout(resolve, 0));
			assert.equal(called, before + 1);
			if (refused) effect.reject(new Error("offline"));
			else effect.resolve();
			await new Promise(resolve => setTimeout(resolve, 0));
			assert.equal(row.phase, refused ? "error" : "saved");
		}
	} finally {
		acceptance?.resolve();
		writing?.resolve();
		effect?.resolve();
		handle?.stop();
		Object.assign(globalThis, saved);
	}
});
