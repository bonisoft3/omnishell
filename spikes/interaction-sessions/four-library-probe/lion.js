import { LionCombobox } from '@lion/ui/combobox.js';
class DestinationCombobox extends LionCombobox {
	_getTextboxValueFromOption(option) {
		return option ? option.textContent : super._getTextboxValueFromOption(option);
	}
}
customElements.define('destination-combobox', DestinationCombobox);
