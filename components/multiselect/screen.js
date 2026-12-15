const escape = (text) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(
		'"',
		"&quot;",
	).replaceAll("'", "&#39;");
export function markup(widget) {
	const groups = [
		...new Set(
			[...widget.options].sort((a, b) =>
				a.groupOrder - b.groupOrder || a.order - b.order ||
				a.id.localeCompare(b.id)
			).map((option) => option.group),
		),
	];
	return `<section data-screen="multi"><div data-live="ui" data-filter="id=eq.the" data-machine='${
		escape(JSON.stringify(widget.machine))
	}'><template data-item><div id="list" tabindex="0" role="listbox" aria-label="${
		escape(widget.label)
	}" aria-multiselectable="true" aria-activedescendant="{activeDom}">${
		groups.map((group, index) =>
			`<section role="group" aria-labelledby="heading${index}"><h3 id="heading${index}">${
				escape(group)
			}</h3><div data-live="group${index}"><template data-item data-name="multi-option${index}"><button id="option-{id}" role="option" aria-label="{label}" type="button" tabindex="-1" data-active="{active}" aria-selected="{selected}" aria-disabled="{disabled}" data-text="{label}"></button></template></div></section>`
		).join("")
	}</div></template></div></section>`;
}
