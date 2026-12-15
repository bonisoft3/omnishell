const escape = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
export function markup(widget) {
  const groups = [...new Set([...widget.options].sort((a, b) => a.order - b.order).map((option) => option.group))]
  return `<section data-screen="multi"><div data-live="ui" data-filter="id=eq.the" data-machine='${escape(JSON.stringify(widget.machine))}'><template data-item><div id="list" tabindex="0" role="listbox" aria-label="${escape(widget.label)}" aria-multiselectable="true" aria-activedescendant="{activeDom}">${groups.map((group, index) => `<section role="group" aria-labelledby="heading${index}"><h3 id="heading${index}">${escape(group)}</h3><div data-live="group${index}"><template data-item data-name="multi-option${index}"><button id="option-{id}" role="option" type="button" tabindex="-1" aria-selected="{selected}" aria-disabled="{disabled}" data-text="{label}"></button></template></div></section>`).join('')}</div></template></div></section>`
}
export const css =
  'body{font:16px system-ui;padding:24px} [role=listbox]{border:1px solid #aaa;width:320px;padding:12px} [role=option]{display:block;padding:8px;width:100%;text-align:left} [aria-selected=true]{background:#dceaff} [aria-disabled=true]{opacity:.4}'
