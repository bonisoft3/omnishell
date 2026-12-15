export default function (screen, { store, signal }) {
	const stops = [];
	for (const widget of screen.querySelectorAll("[data-component-kind]")) {
		if (widget.dataset.componentKind === "combobox") {
			const table = widget.querySelector("[data-machine]").dataset.live;
			const sync = () => {
				const row = store.answer(table)?.[0],
					input = widget.querySelector("[data-component-role=input]");
				if (row && input && input.value !== row.draft) input.value = row.draft;
			};
			stops.push(store.subscribe(table, sync, {}));
			sync();
			widget.addEventListener("pointerdown", (event) => {
				if (event.target.closest("button")) event.preventDefault();
			}, { signal });
			widget.addEventListener("click", (event) => {
				if (event.target.closest("button")) {
					widget.querySelector("[data-component-role=input]").focus();
				}
			}, { capture: true, signal });
			const outside = () =>
				widget.querySelector("[data-machine]").dispatchEvent(
					new Event("outside", { bubbles: true }),
				);
			screen.addEventListener("pointerdown", (event) => {
				if (!widget.contains(event.target)) outside();
			}, { signal });
			widget.addEventListener("focusout", (event) => {
				if (!widget.contains(event.relatedTarget)) outside();
			}, { signal });
		} else {
			widget.addEventListener("pointerdown", (event) => {
				if (event.target.closest("button")) event.preventDefault();
			}, { signal });
			widget.addEventListener(
				"click",
				() => widget.querySelector("[data-component-role=list]").focus(),
				{ capture: true, signal },
			);
		}
	}
	return () => stops.forEach((stop) => stop());
}
