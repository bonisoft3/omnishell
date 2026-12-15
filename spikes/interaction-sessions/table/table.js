import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  constructTable,
  filterFn_includesString,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
} from "@tanstack/table-core";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";
import { createAtom } from "@tanstack/store";

function featuresFor(reactivity) {
  return tableFeatures({
    coreReactivityFeature: reactivity,
    columnFilteringFeature,
    rowSortingFeature,
    rowPaginationFeature,
    rowSelectionFeature,
    filteredRowModel: createFilteredRowModel(),
    sortedRowModel: createSortedRowModel(),
    paginatedRowModel: createPaginatedRowModel(),
    filterFns: { includesString: filterFn_includesString },
    sortFns: { alphanumeric: sortFn_alphanumeric },
  });
}

const helper = createColumnHelper();
const columns = helper.columns([
  helper.accessor("name", { filterFn: "includesString", sortFn: "alphanumeric" }),
  helper.accessor("rank", { sortFn: "alphanumeric" }),
]);

const clone = (value) => JSON.parse(JSON.stringify(value));
const initialState = (pageSize) => ({
  columnFilters: [],
  sorting: [],
  pagination: { pageIndex: 0, pageSize },
  rowSelection: {},
});

function tableFor(data, state, reactivity) {
  const atoms = Object.fromEntries(Object.entries(state).map(([key, value]) => [key, createAtom(clone(value))]));
  const table = constructTable({
    features: featuresFor(reactivity),
    columns,
    data,
    atoms,
    getRowId: (row) => row.id,
    enableSortingRemoval: false,
    autoResetPageIndex: false,
  });
  return { table, atoms };
}

function run(table, command) {
  if (command.type === "sort") {
    const column = table.getColumn(command.column);
    if (!column) throw new Error(`unknown sort column ${command.column}`);
    column.toggleSorting();
    return;
  }
  if (command.type === "filter") {
    const column = table.getColumn(command.column);
    if (!column) throw new Error(`unknown filter column ${command.column}`);
    column.setFilterValue(command.value);
    table.setPageIndex(0);
    return;
  }
  if (command.type === "nextPage") {
    table.nextPage();
    return;
  }
  if (command.type === "previousPage") {
    table.previousPage();
    return;
  }
  if (command.type === "toggleSelection") {
    const row = table.getRow(command.id);
    if (!row) throw new Error(`unknown row ${command.id}`);
    row.toggleSelected();
    return;
  }
  throw new Error(`unknown table command ${command.type}`);
}

function stateOf(atoms) {
  return Object.fromEntries(Object.entries(atoms).map(([key, atom]) => [key, clone(atom.get())]));
}

/**
 * TanStack owns the pipeline. This adapter only turns an explicit command into
 * a proposed state and projects the final row model into renderer input rows.
 */
export function createTableSession(rows, { pageSize = 5, reactivity = storeReactivityBindings() } = {}) {
  let source = rows;
  const current = tableFor(source, initialState(pageSize), reactivity);

  const snapshot = () => stateOf(current.atoms);
  const proposal = (command) => {
    const draft = tableFor(source, snapshot(), reactivity);
    run(draft.table, command);
    return Object.freeze({ command: clone(command), state: stateOf(draft.atoms) });
  };
  const commit = (next) => {
    if (!next || typeof next !== "object" || !next.state) throw new Error("table commit requires a proposal");
    for (const [key, atom] of Object.entries(current.atoms)) {
      if (!(key in next.state)) throw new Error(`table proposal omitted ${key}`);
      atom.set(clone(next.state[key]));
    }
  };
  const updateSource = (next) => {
    source = next;
    current.table.options = { ...current.table.options, data: source };
  };
  const view = () => {
    const model = current.table.getRowModel();
    return {
      rows: model.rows.map((row) => ({
        id: row.id,
        name: row.getValue("name"),
        rank: String(row.getValue("rank")),
        pressed: row.getIsSelected() ? "true" : "false",
      })),
      state: snapshot(),
      pageCount: current.table.getPageCount(),
      canNextPage: current.table.getCanNextPage(),
      canPreviousPage: current.table.getCanPreviousPage(),
      selectedIds: current.table.getSelectedRowIds(),
      sort: {
        name: current.table.getColumn("name").getIsSorted(),
        rank: current.table.getColumn("rank").getIsSorted(),
      },
    };
  };
  return Object.freeze({ proposal, commit, updateSource, view });
}
