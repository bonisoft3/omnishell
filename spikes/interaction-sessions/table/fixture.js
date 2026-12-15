import { createTableSession } from "./table.js";

export const route = {
  path: "/",
  screen: "table",
  nav: { label: "Table" },
  files: { html: "screen.html", css: "screen.css", handlers: [] },
};

export function rows(count = 41) {
  return Array.from({ length: count }, (_, index) => ({
    id: `row-${String(index + 1).padStart(2, "0")}`,
    name: `Item ${String(index + 1).padStart(2, "0")}`,
    rank: count - index,
  }));
}

export function fixtureStore(source = rows()) {
  const session = createTableSession(source);
  const listeners = new Set();
  const store = {
    query: async (table) => {
      if (table !== "table_row") throw new Error(`unexpected table ${table}`);
      return session.view().rows;
    },
    subscribe: (table, listener) => {
      if (table !== "table_row") throw new Error(`unexpected subscription ${table}`);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    create: async () => { throw new Error("table fixture is read-only"); },
    update: async () => { throw new Error("table fixture is read-only"); },
    remove: async () => { throw new Error("table fixture is read-only"); },
  };
  const wake = async () => { await Promise.all([...listeners].map(listener => listener())); };
  return {
    store,
    session,
    commits: [],
    subscribers: () => listeners.size,
    async command(command) {
      const proposal = session.proposal(command);
      session.commit(proposal);
      this.commits.push(proposal);
      await wake();
      return proposal;
    },
    async replace(next) {
      session.updateSource(next);
      await wake();
    },
  };
}
