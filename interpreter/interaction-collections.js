import {
	BasicIndex,
	createLiveQueryCollection,
	eq,
	toArray,
} from "./vendor/mecha-client.js";
import { compareBy, parseFilter, ProgramError } from "./fragment.js";

const indexedSources = new WeakSet();

const fields = {
	combobox: [
		"choice",
		"choiceKey",
		"candidateDraft",
		"activeDom",
		"expanded",
		"empty",
		"all",
		"candidates",
		"enabled",
		"writes",
	],
	multiselect: ["selected", "activeDom", "all", "writes"],
};

export function interactionCollections(
	declarations,
	collections,
	local,
	prepare,
) {
	const owners = new Map(), readonly = new Set(), projected = new Map();
	for (const [name, spec] of Object.entries(declarations ?? {})) {
		if (!Object.hasOwn(fields, spec.kind)) {
			throw new ProgramError(`interaction ${name}: unknown kind`);
		}
		const tables = [spec.state.table, spec.options.table, spec.output.table];
		if (tables.some((table) => local[table] !== "tab" || !collections[table])) {
			throw new ProgramError(
				`interaction ${name}: sources must be declared tab collections`,
			);
		}
		const views = spec.kind === "combobox"
			? [spec.views.options]
			: [...Object.keys(spec.views.groups), spec.views.chips];
		for (const table of [spec.state.table, ...views]) {
			if (owners.has(table)) {
				throw new ProgramError(
					`interaction projection ${table} has two owners`,
				);
			}
			owners.set(table, spec);
		}
		for (const table of views) readonly.add(table);
		projected.set(spec.state.table, new Set(fields[spec.kind]));
	}
	const validateOptions = (spec, rows) => {
		const own = rows.filter((row) => row.owner === spec.state.id),
			allowed = [
				"id",
				"owner",
				"label",
				"order",
				"disabled",
				...(spec.kind === "multiselect" ? ["group", "groupOrder"] : []),
				"$hasPendingWrites",
				"$origin",
				"$key",
				"$collectionId",
			];
		const string = (value) => typeof value === "string" && value.length <= 256;
		const integer = (value) =>
			Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
		if (
			own.length > 100 ||
			own.some((row) =>
				Object.keys(row).some((key) => !allowed.includes(key)) ||
				!string(row.id) || !/^[A-Za-z0-9_-]+$/.test(row.id) ||
				!string(row.owner) || !string(row.label) || row.label === "" ||
				!integer(row.order) || typeof row.disabled !== "boolean" ||
				(spec.kind === "multiselect" &&
					(!string(row.group) ||
						!Object.values(spec.views.groups).includes(row.group) ||
						!integer(row.groupOrder)))
			)
		) {
			throw new ProgramError(
				"interaction options violate their declared input shape",
			);
		}
		if (
			spec.kind === "combobox" &&
			new Set(own.map((row) => row.label)).size !== own.length
		) throw new ProgramError("combobox option labels must be unique");
	};
	const entries = new Map();
	let disposed = false;
	const open = async (spec) => {
		await Promise.all(
			[spec.state.table, spec.options.table, spec.output.table].map(prepare),
		);
		if (disposed) return { views: {}, close: async () => {} };
		const sourceUi = collections[spec.state.table],
			options = collections[spec.options.table],
			bound = collections[spec.output.table];
		validateOptions(spec, options.toArray);
		for (const source of [sourceUi, options, bound]) {
			if (indexedSources.has(source)) continue;
			source.createIndex((row) => row.id, { indexType: BasicIndex });
			indexedSources.add(source);
		}
		const owned = [],
			hold = (query) => {
				const view = createLiveQueryCollection({ query });
				owned.push(view);
				return view;
			};
		const ui = hold((q) =>
			q.from({ row: sourceUi }).where(({ row }) => eq(row.id, spec.state.id)).fn
				.select(({ row }) => ({ ...row, outputId: spec.output.id }))
		);
		const facts = (option) => ({
			id: option.id,
			owner: option.owner,
			label: option.label,
			order: option.order,
			disabled: option.disabled,
			...(spec.kind === "multiselect"
				? { group: option.group, groupOrder: option.groupOrder }
				: {}),
		});
		const ordered = (q) =>
			q.from({ option: options }).orderBy(({ option }) => option.order).orderBy(
				({ option }) => option.id,
			);
		const grouped = (q) =>
			q.from({ option: options }).orderBy(({ option }) => option.groupOrder)
				.orderBy(({ option }) => option.order).orderBy(({ option }) =>
					option.id
				);
		const joined = hold((q) =>
			q.from({ ui }).where(({ ui }) => eq(ui.id, spec.state.id)).join(
				{ bound },
				({ bound, ui }) => eq(bound.id, ui.outputId),
				"inner",
			).select(({ ui, bound }) => ({
				...ui,
				selection: bound[spec.output.field],
				writes: spec.output.writes ? bound[spec.output.writes] : 0,
				all: toArray(
					(spec.kind === "combobox" ? ordered : grouped)(q).where((
						{ option },
					) => eq(option.owner, ui.id)).select(({ option }) => facts(option)),
				),
			}))
		);
		const views = {};
		if (spec.kind === "combobox") {
			const visible = hold((q) =>
				q.from({ option: options }).join(
					{ ui },
					({ ui, option }) => eq(ui.id, option.owner),
					"inner",
				).fn.where(({ option, ui }) =>
					option.label.toLowerCase().includes(ui.draft.toLowerCase())
				).orderBy(({ option }) => option.order).orderBy(({ option }) =>
					option.id
				).join({ bound }, ({ bound, ui }) => eq(bound.id, ui.outputId), "inner")
					.fn.select(({ option, ui, bound }) => ({
						...facts(option),
						active: option.id === ui.active,
						selected: option.id === bound[spec.output.field],
					}))
			);
			views[spec.views.options] = visible;
			views[spec.state.table] = hold((q) =>
				q.from({ row: joined }).fn.select(({ row }) => {
					const { selection, outputId, ...state } = row;
					const candidates = row.all.filter((option) =>
						option.label.toLowerCase().includes(row.draft.toLowerCase())
					);
					return {
						...state,
						choiceKey: selection,
						choice: row.all.find((option) =>
							option.id === row.selection
						)?.label ?? "",
						candidateDraft: row.draft,
						candidates,
						enabled: candidates.filter((option) => !option.disabled),
						activeDom: row.active ? `${spec.optionPrefix}${row.active}` : "",
						expanded: row.phase === "open",
						empty: candidates.length === 0,
					};
				})
			);
		} else {
			views[spec.state.table] = hold((q) =>
				q.from({ row: joined }).fn.select(({ row }) => {
					const { selection, outputId, ...state } = row;
					return {
						...state,
						selected: selection,
						activeDom: row.active ? `${spec.optionPrefix}${row.active}` : "",
					};
				})
			);
			for (const [table, group] of Object.entries(spec.views.groups)) {
				views[table] = hold((q) =>
					grouped(q).join(
						{ ui },
						({ ui, option }) => eq(ui.id, option.owner),
						"inner",
					).join(
						{ bound },
						({ bound, ui }) => eq(bound.id, ui.outputId),
						"inner",
					).fn.where(({ option }) => option.group === group).fn.select((
						{ option, ui, bound },
					) => ({
						...facts(option),
						active: option.id === ui.active,
						selected: bound[spec.output.field].includes(option.id),
					}))
				);
			}
			// The bound selection supplies chip membership, including keys whose option disappeared.
			const chips = hold((q) =>
				q.from({ row: joined }).fn.select(({ row }) => ({
					id: row.id,
					items: row.selection.map((id) => ({
						id,
						label: row.all.find((option) => option.id === id)?.label ??
							`${id.replaceAll("-", " ")} (unavailable)`,
					})),
				}))
			);
			views[spec.views.chips] = {
				get toArray() {
					return chips.toArray.flatMap((row) => row.items);
				},
				subscribeChanges: (fn, opts) =>
					chips.subscribeChanges(() => fn(), opts),
			};
		}
		const holds = [];
		const close = async () => {
			for (const sub of holds) sub.unsubscribe();
			await Promise.all(owned.reverse().map((view) => view.cleanup()));
		};
		try {
			for (const view of owned) holds.push(view.subscribeChanges(() => {}, { includeInitialState: false }));
			await Promise.all(owned.map((view) => view.preload()));
		} catch (error) {
			await close();
			throw error;
		}
		return { views, close };
	};
	const get = (spec, retry = false) => {
		let entry = entries.get(spec);
		if (!entry || (retry && Object.hasOwn(entry, "error"))) {
			entry = {};
			entry.ready = open(spec).then(
				(value) => { entry.value = value; },
				(error) => { entry.error = error; },
			);
			entries.set(spec, entry);
		}
		return entry;
	};
	const select = (view, order, opts) => {
		if (opts.select) {
			throw new ProgramError(
				"interaction projections do not embed other tables",
			);
		}
		const parsed = parseFilter(opts.filter);
		if (opts.filter && parsed === null) {
			throw new ProgramError("unsupported interaction projection filter");
		}
		const predicates = parsed ?? [];
		return view.toArray.filter((row) =>
			predicates.every((predicate) => predicate(row))
		).sort(compareBy(order ?? opts.order));
	};
	const read = (entry, table, order, opts) => {
		if (Object.hasOwn(entry, "error")) throw entry.error;
		if (entry.value) return select(entry.value.views[table], order, opts);
	};
	return {
		has: (table) => owners.has(table),
		assertWritable(table) {
			if (readonly.has(table)) throw new ProgramError(`interaction projection ${table} is read-only`);
		},
		async query(table, order, opts = {}) {
			if (disposed) return [];
			const entry = get(owners.get(table), true);
			await entry.ready;
			return disposed ? [] : read(entry, table, order, opts);
		},
		answer(table, order, opts = {}) {
			if (!disposed) return read(get(owners.get(table)), table, order, opts);
		},
		subscribe(table, fn, onError) {
			let stopped = false, subscription;
			const entry = get(owners.get(table), true);
			entry.ready.then(() => {
				if (stopped || disposed) return;
				if (onError && Object.hasOwn(entry, "error")) return onError(entry.error);
				if (entry.value) subscription = entry.value.views[table].subscribeChanges(fn, {
					includeInitialState: false,
				});
				fn();
			});
			return () => {
				stopped = true;
				subscription?.unsubscribe();
			};
		},
		async admit(table, updates, removed = []) {
			for (const spec of Object.values(declarations ?? {})) {
				if (spec.options.table === table && updates.length) {
					await prepare(table);
					const proposed = new Map(
						collections[table].toArray.map((row) => [row.id, row]),
					);
					for (const row of updates) {
						proposed.set(row.id, { ...proposed.get(row.id), ...row });
					}
					validateOptions(spec, [...proposed.values()]);
				}
			}
			const derived = projected.get(table);
			if (
				derived &&
				updates.some((row) => Object.keys(row).some((key) => derived.has(key)))
			) {
				throw new ProgramError(
					`interaction derived columns of ${table} are read-only`,
				);
			}
			for (const spec of Object.values(declarations ?? {})) {
				if (spec.output.table === table) {
					if (removed.includes(spec.output.id)) throw new ProgramError(`interaction output ${table} requires row ${spec.output.id}`);
					if (!updates.length) continue;
					await Promise.all(
						[spec.options.table, spec.output.table].map(prepare),
					);
					const field = spec.output.field;
					const retained = collections[table].get(spec.output.id)?.[field] ?? [];
					const enabled = (id) => {
						const option = collections[spec.options.table].get(id);
						return option?.owner === spec.state.id && !option.disabled;
					};
					for (const row of updates) {
						if (row.id !== spec.output.id || !Object.hasOwn(row, field)) continue;
						const value = row[field];
						const valid = spec.kind === "combobox"
							? value === "" || enabled(value)
							: Array.isArray(value) && new Set(value).size === value.length &&
								value.every(id => retained.includes(id) || enabled(id));
						if (!valid) throw new ProgramError(`inadmissible ${spec.kind} selection`);
					}
				}
			}
		},
		async close() {
			disposed = true;
			await Promise.all(
				[...entries.values()].map(async (entry) => {
					await entry.ready;
					await entry.value?.close();
				}),
			);
		},
	};
}
