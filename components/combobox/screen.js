const escape = (text) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(
		'"',
		"&quot;",
	).replaceAll("'", "&#39;");
export const createMarkup = (program) =>
	`<section class="screen" data-screen="published"><div class="picker" data-live="ui" data-filter="id=eq.the" data-project='{"popupHidden":{"eq":["expanded","false"]},"emptyHidden":{"eq":["empty","false"]}}' data-machine='${
		escape(JSON.stringify(program.machine))
	}'>
<template data-item><div class="control" data-phase="{phase}" data-no-results="{empty}">
<label for="picker-input">${
		escape(program.label)
	}</label><input id="picker-input" role="combobox" autocomplete="off" value="{draft}" aria-expanded="{expanded}" aria-controls="picker-list" aria-activedescendant="{activeDom}"><button type="button" id="picker-trigger" tabindex="-1" aria-label="Open destinations">▼</button>
<div class="popup" hidden="{popupHidden}"><p class="empty" hidden="{emptyHidden}">No options found.</p><div role="listbox" id="picker-list" data-live="candidates" data-order="order.asc"><template data-item><button type="button" id="option-{id}" role="option" aria-label="{label}" tabindex="-1" aria-selected="{selected}" aria-disabled="{disabled}" data-active="{active}" data-text="{label}"></button></template></div></div>
<output data-text="{choice}"></output></div></template></div></section>`;
