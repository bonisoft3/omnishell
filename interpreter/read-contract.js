// Shared by region replacement and release preparation; neither interprets a
// declaration against a row before the region has its runtime scope.
const READ_ATTRS = new Set([
  "data-live", "data-template", "data-filter", "data-select", "data-order", "data-display-order", "data-project",
  "data-exit-motion", "data-machine", "data-cortex", "data-empty-row", "data-reads", "data-handler", "data-on-mutation",
]);

export const readAttributes = (el) => Object.fromEntries(
  [...el.attributes]
    .filter(({ name }) => READ_ATTRS.has(name) || name.startsWith("data-read-"))
    .map(({ name, value }) => [name, value])
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
);

export const readOf = (el) => Object.entries(readAttributes(el))
  .map(([name, value]) => `${name}=${value}`).join("\n");
