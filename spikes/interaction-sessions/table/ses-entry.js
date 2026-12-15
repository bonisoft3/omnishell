import { createTableSession } from "./table.js";
import { batch, createAtom } from "@tanstack/store";

const confinedReactivity = {
  createOptionsStore: true,
  wrapExternalAtoms: false,
  addSubscription: () => { throw new Error("subscriptions are outside this probe"); },
  unmount: () => { throw new Error("unmount is outside this probe"); },
  batch,
  schedule: (fn) => fn(),
  untrack: (fn) => fn(),
  createReadonlyAtom: (fn, options) => createAtom(() => fn(), { compare: options?.compare }),
  createWritableAtom: (value, options) => createAtom(value, { compare: options?.compare }),
};

const data = [
  { id: "a", name: "Ada", rank: 2 },
  { id: "b", name: "Bert", rank: 1 },
];

export function run() {
  const session = createTableSession(data, { pageSize: 1, reactivity: confinedReactivity });
  const proposal = session.proposal({ type: "sort", column: "rank" });
  session.commit(proposal);
  return {
    first: session.view().rows[0].id,
    ambient: [typeof document, typeof fetch, typeof window],
  };
}
