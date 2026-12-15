import { replayEarlyGestures } from "../../../interpreter/early-replay.js";
import { interpretScreen } from "../../../interpreter/screen.js";
import { fixtureStore, route } from "./fixture.js";

const fixture = fixtureStore();
const mount = document.querySelector(".shell-screen[data-served]");
const screen = mount.querySelector(".screen");
const before = [...screen.querySelectorAll("tbody tr")];
const cas = document.querySelector('meta[name="pronto-cas"]').content;
const handle = await interpretScreen(mount, location.href, route, fixture.store, {}, {
  routes: [route],
  served: { screen, cas },
});

const refreshControls = () => {
  const view = fixture.session.view();
  document.querySelector("#page-state").textContent = `Page ${view.state.pagination.pageIndex + 1} of ${view.pageCount}`;
  document.querySelector("#previous-page").disabled = !view.canPreviousPage;
  document.querySelector("#next-page").disabled = !view.canNextPage;
  document.querySelector("#sort-rank").setAttribute("aria-pressed", view.sort.rank === false ? "false" : "true");
};
const command = async (next) => {
  await fixture.command(next);
  await handle.settle();
  refreshControls();
};

const filter = event => command({ type: "filter", column: "name", value: event.currentTarget.value });
const sort = () => command({ type: "sort", column: "rank" });
const previous = () => command({ type: "previousPage" });
const next = () => command({ type: "nextPage" });
const select = event => {
  const button = event.target.closest("button[data-row-id]");
  if (button) command({ type: "toggleSelection", id: button.dataset.rowId });
};
const filterInput = document.querySelector("#name-filter");
const sortButton = document.querySelector("#sort-rank");
const previousButton = document.querySelector("#previous-page");
const nextButton = document.querySelector("#next-page");
const body = document.querySelector("tbody");
filterInput.addEventListener("input", filter);
sortButton.addEventListener("click", sort);
previousButton.addEventListener("click", previous);
nextButton.addEventListener("click", next);
body.addEventListener("click", select);

await replayEarlyGestures(document, () => handle.settle());
refreshControls();
window.spike = {
  fixture,
  handle,
  retained: before.every((node, index) => node === screen.querySelectorAll("tbody tr")[index]),
  replace: async next => { await fixture.replace(next); await handle.settle(); refreshControls(); },
  dispose: () => {
    filterInput.removeEventListener("input", filter);
    sortButton.removeEventListener("click", sort);
    previousButton.removeEventListener("click", previous);
    nextButton.removeEventListener("click", next);
    body.removeEventListener("click", select);
    handle.stop();
  },
};
