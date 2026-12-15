import { expect } from "@test/harness";
import { createStore } from "../interpreter/data-sync.js";
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";
const cfg = {
	carriers: FIXTURE_CARRIERS,
	local: { ui: "tab", options: "tab", output: "tab", candidates: "tab" },
	keys: { ui: "id", options: "id", output: "id", candidates: "id" },
	seed: {
		ui: [{ id: "the", phase: "closed", draft: "", active: "" }],
		options: [{
			id: "a",
			owner: "the",
			label: "Alpha",
			order: 1,
			disabled: false,
		}, { id: "b", owner: "the", label: "Beta", order: 2, disabled: true }],
		output: [{ id: "the", choice: "a", writes: 0 }],
	},
	interactions: {
		demo: {
			kind: "combobox",
			state: { table: "ui", id: "the" },
			options: { table: "options" },
			output: { table: "output", id: "the", field: "choice", writes: "writes" },
			optionPrefix: "option-",
			views: { options: "candidates" },
		},
	},
};
Deno.test("component projections read normal collections and reject derived writes", async () => {
	const store = createStore("", cfg);
	try {
		expect((await store.query("ui", null, {}))[0].choice).toBe("Alpha");
		expect(Object.keys((await store.query("ui", null, {}))[0].all[0]).sort())
			.toEqual(["disabled", "id", "label", "order", "owner"]);
		expect((await store.query("candidates", null, {})).length).toBe(2);
		await expect(
			store.patch("ui", [{ key: "the", changes: { choice: "fake" } }]),
		).rejects.toThrow("read-only");
		await expect(store.add("candidates", [{ id: "bad" }])).rejects.toThrow(
			"read-only",
		);
		await expect(store.upsertBy("output", { id: "the", choice: "b" })).rejects
			.toThrow("inadmissible");
		await store.patch("options", [{ key: "a", changes: { label: "Renamed" } }]);
		expect((await store.query("ui", null, {}))[0].choice).toBe("Renamed");
	} finally {
		await store.close();
	}
});
Deno.test("closing while component preparation is pending releases its subscription", async () => {
	const store = createStore("", cfg);
	const stop = store.subscribe("ui", () => {}, {});
	stop();
	await store.close();
});
Deno.test("component output still passes normal portable row validation", async () => {
	const store = createStore("", {
		...cfg,
		schema: {
			output: {
				fields: [{ name: "id", type: "string" }, {
					name: "choice",
					type: "string",
				}, { name: "writes", type: "int32" }],
			},
		},
	});
	try {
		await store.query("ui", null, {});
		await expect(
			store.upsertBy("output", { id: "the", choice: "a", writes: "invalid" }),
		).rejects.toThrow();
		expect((await store.query("output", null, {}))[0].writes).toBe(0);
	} finally {
		await store.close();
	}
});
Deno.test("multiselect retains removed membership and chip subscriptions invalidate the view", async () => {
	const store = createStore("", {
		...cfg,
		seed: {
			...cfg.seed,
			ui: [{
				id: "the",
				phase: "ready",
				active: "a",
				anchor: "a",
				current: "a",
			}],
			output: [{ id: "the", selected: ["a"], writes: 0 }],
			options: cfg.seed.options.map((row) => ({
				...row,
				group: "Group",
				groupOrder: 0,
			})),
		},
		interactions: {
			demo: {
				...cfg.interactions.demo,
				kind: "multiselect",
				output: {
					table: "output",
					id: "the",
					field: "selected",
					writes: "writes",
				},
				views: { groups: { candidates: "Group" }, chips: "chips" },
			},
		},
	});
	try {
		expect((await store.query("chips", null, {}))[0].label).toBe("Alpha");
		let invalidated: any = "not called";
		const stop = store.subscribe("chips", (changes: any) => {
			invalidated = changes;
		}, {});
		await store.drop("options", ["a"]);
		expect((await store.query("ui", null, {}))[0].selected).toEqual(["a"]);
		expect((await store.query("chips", null, {}))[0].label).toBe(
			"a (unavailable)",
		);
		await store.upsertBy("output", { id: "the", selected: ["a"] });
		await expect(store.upsertBy("output", { id: "the", selected: ["a", "b"] }))
			.rejects.toThrow("inadmissible");
		expect(invalidated).toBeUndefined();
		await expect(store.drop("chips", ["a"])).rejects.toThrow("read-only");
		stop();
	} finally {
		await store.close();
	}
});
Deno.test("admission refuses options outside the component owner and invalid source facts", async () => {
	const store = createStore("", cfg);
	try {
		await store.add("options", [{
			id: "other",
			owner: "elsewhere",
			label: "Other",
			order: 3,
			disabled: false,
		}]);
		await expect(store.upsertBy("output", { id: "the", choice: "other" }))
			.rejects.toThrow("inadmissible");
		await expect(
			store.patch("options", [{
				key: "a",
				changes: { label: "x".repeat(257) },
			}]),
		).rejects.toThrow("input shape");
		expect((await store.query("ui", null, {}))[0].choice).toBe("Alpha");
	} finally {
		await store.close();
	}
});

Deno.test("natural-key writes and filtered deletes validate resolved output identities", async () => {
	const store = createStore("", {
		...cfg, uniques: { output: [["slug"]] },
		seed: { ...cfg.seed, output: [
			{ id: "the", slug: "invoice", choice: "a" },
			{ id: "other", slug: "memo", choice: "" },
		] },
	});
	try {
		await expect(store.upsertBy("output", { slug: "invoice", choice: "b" })).rejects.toThrow("inadmissible");
		await store.upsertBy("output", { slug: "invoice", choice: "" });
		await expect(store.dropWhere("output", "slug=eq.invoice")).rejects.toThrow("requires row the");
		await expect(store.drop("output", ["other", "the"])).rejects.toThrow("requires row the");
		expect((await store.query("output")).length).toBe(2);
		await store.dropWhere("output", "slug=eq.memo");
		expect((await store.query("ui"))[0].choiceKey).toBe("");
	} finally {
		await store.close();
	}
});

Deno.test("a failed projection wakes subscribers and reports the same error on reads", async () => {
	const store = createStore("", {
		...cfg, seed: { ...cfg.seed, options: cfg.seed.options.map(row => ({ ...row, label: "" })) },
	});
	const failure = Promise.withResolvers<Error>();
	const stop = store.subscribe("ui", () => { throw Error("unexpected view readiness"); }, { onError: failure.resolve });
	try {
		expect((await failure.promise).message).toContain("input shape");
		expect(() => store.answer("ui")).toThrow("input shape");
		await expect(store.query("ui")).rejects.toThrow("input shape");
		stop();
		await store.patch("options", [
			{ key: "a", changes: { label: "Alpha" } }, { key: "b", changes: { label: "Beta" } },
		]);
		const ready = Promise.withResolvers<void>();
		const remounted = store.subscribe("ui", () => ready.resolve(), {});
		try {
			await ready.promise;
			expect(store.answer("ui")[0].choice).toBe("Alpha");
		} finally {
			remounted();
		}
	} finally {
		stop();
		await store.close();
	}
});
