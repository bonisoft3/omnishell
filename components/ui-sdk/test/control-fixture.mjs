export const values = {
  checkbox: false, switch: false, toggle: false, 'radio-group': 'one', 'segmented-control': 'one', tabs: 'one', accordion: ['one'], collapsible: false,
  'number-input': 1, slider: 5, rating: 2, pagination: 1, input: 'hello', textarea: 'notes', 'password-input': 'secret', 'otp-input': '12', listbox: 'ana', select: 'ana', progress: 0.5, meter: 0.5,
};

export const changed = {
  checkbox: true, switch: true, toggle: true, 'radio-group': 'two', 'segmented-control': 'two', tabs: 'two', accordion: ['two'], collapsible: true,
  'number-input': 2, slider: 6, rating: 3, pagination: 2, input: 'goodbye', textarea: 'more notes', 'password-input': 'new secret', 'otp-input': '34', listbox: 'bea', select: 'bea',
};

const writable = Object.keys(changed);

export const markup = `<style>ui-checkbox,ui-switch{display:block;width:24px;height:24px}</style><section id="screen">
<ui-checkbox id="checkbox" aria-label="Checkbox"></ui-checkbox><ui-switch id="switch" aria-label="Switch"></ui-switch><ui-toggle id="toggle"><button>Toggle</button></ui-toggle>
<ui-radio-group id="radio-group"><ui-radio value="one">One</ui-radio><ui-radio value="two">Two</ui-radio></ui-radio-group>
<ui-segmented-control id="segmented-control"><ui-segmented-control-item value="one">One</ui-segmented-control-item><ui-segmented-control-item value="two">Two</ui-segmented-control-item></ui-segmented-control>
<ui-tabs id="tabs"><ui-tabs-list><ui-tabs-tab value="one"><button>One</button></ui-tabs-tab><ui-tabs-tab value="two"><button>Two</button></ui-tabs-tab></ui-tabs-list><ui-tabs-panel value="one">One panel</ui-tabs-panel><ui-tabs-panel value="two">Two panel</ui-tabs-panel></ui-tabs>
<ui-accordion id="accordion" multiple><ui-accordion-item value="one"><ui-accordion-header><ui-accordion-trigger><button>One</button></ui-accordion-trigger></ui-accordion-header><ui-accordion-panel>One panel</ui-accordion-panel></ui-accordion-item><ui-accordion-item value="two"><ui-accordion-header><ui-accordion-trigger><button>Two</button></ui-accordion-trigger></ui-accordion-header><ui-accordion-panel>Two panel</ui-accordion-panel></ui-accordion-item></ui-accordion>
<ui-collapsible id="collapsible"><ui-collapsible-trigger><button>More</button></ui-collapsible-trigger><ui-collapsible-panel>More panel</ui-collapsible-panel></ui-collapsible>
<ui-number-input id="number-input"><ui-number-input-control><input></ui-number-input-control><ui-number-input-increment><button>+</button></ui-number-input-increment><ui-number-input-decrement><button>-</button></ui-number-input-decrement></ui-number-input>
<ui-slider id="slider"><ui-slider-control><ui-slider-track><ui-slider-indicator></ui-slider-indicator></ui-slider-track><ui-slider-thumb aria-label="Value"></ui-slider-thumb></ui-slider-control><ui-slider-value></ui-slider-value></ui-slider>
<ui-rating id="rating"><template><ui-rating-item><ui-rating-radio></ui-rating-radio></ui-rating-item></template></ui-rating>
<ui-pagination id="pagination" page-count="3"><ui-pagination-list><template><ui-pagination-item><ui-pagination-link><button></button></ui-pagination-link></ui-pagination-item></template><template data-ellipsis><ui-pagination-item>…</ui-pagination-item></template></ui-pagination-list></ui-pagination>
<ui-input id="input"><input></ui-input><ui-textarea id="textarea"><textarea></textarea></ui-textarea><ui-password-input id="password-input"><input type="password"><ui-password-input-toggle><button>Show</button></ui-password-input-toggle></ui-password-input><ui-otp-input id="otp-input"><ui-otp-input-control><input></ui-otp-input-control><ui-otp-input-group><ui-otp-input-slot index="0"></ui-otp-input-slot><ui-otp-input-slot index="1"></ui-otp-input-slot></ui-otp-input-group></ui-otp-input>
<ui-listbox id="listbox" aria-label="People"><div data-live="people" data-order="id.asc" class="people-options"><template data-item><ui-listbox-item value="{id}"><strong data-text="{label}"></strong><small data-text="{badge}"></small><ui-listbox-item-indicator aria-hidden="true">✓</ui-listbox-item-indicator></ui-listbox-item></template></div></ui-listbox>
<ui-select id="select"><ui-select-label>People</ui-select-label><ui-select-trigger><button><ui-select-value></ui-select-value></button></ui-select-trigger><ui-select-content><div data-live="people" data-order="id.asc" class="people-options"><template data-item><ui-select-item value="{id}"><strong data-text="{label}"></strong><small data-text="{badge}"></small><ui-select-item-indicator aria-hidden="true">✓</ui-select-item-indicator></ui-select-item></template></div></ui-select-content></ui-select>
<ui-progress id="progress"><ui-progress-value></ui-progress-value></ui-progress><ui-meter id="meter"><ui-meter-value></ui-meter-value></ui-meter>
${writable.map(family => `<input id="interaction-${family}-commit">`).join('')}</section>`;
