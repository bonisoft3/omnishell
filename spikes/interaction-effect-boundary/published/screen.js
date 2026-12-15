import program from './program.json' with {type:'json'};
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('\"','&quot;').replaceAll("'",'&#39;');
export const createMarkup=program=>`<section class="screen" data-screen="published"><div class="picker" data-live="ui" data-filter="id=eq.the" data-machine='${escape(JSON.stringify(program.machine))}'>
<template data-item><div class="control" data-phase="{phase}" data-no-results="{empty}">
<label for="picker-input">${escape(program.label)}</label><input id="picker-input" role="combobox" autocomplete="off" value="{draft}" aria-expanded="{expanded}" aria-controls="picker-list" aria-activedescendant="{activeDom}"><button type="button" id="picker-trigger" aria-label="Show ${escape(program.label)}">▼</button>
<div class="popup"><p class="empty">No options found.</p><div role="listbox" id="picker-list" data-live="candidates" data-order="order.asc"><template data-item><button type="button" id="option-{id}" role="option" tabindex="-1" aria-selected="{selected}" aria-disabled="{disabled}" data-active="{active}" data-text="{label}"></button></template></div></div>
<output data-text="{choice}"></output></div></template></div></section>`;
export const css=`body{font:16px system-ui;padding:24px}.control{max-width:320px}.popup{border:1px solid #aaa;padding:8px}.control:not([data-phase=open]) .popup{display:none}.control[data-no-results=false] .empty{display:none}[role=option]{display:block;width:100%;text-align:left;padding:8px}[data-active=true]{background:#dceaff}[aria-disabled=true]{opacity:.5}output{display:block;margin-top:12px}`;

export const markup=createMarkup(program);
