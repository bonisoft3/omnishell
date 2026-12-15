import { bindSearchField } from '../bind-search-field.js';
import { isCalendarDate } from '../../../../components/ui-sdk/src/calendar.js';

export default function mount(screen, environment) {
	const root = screen.querySelector('#candidate');
	let source = root,
		event = 'valuechange',
		decode = (e) => e.detail.value ?? '',
		write = (date) => {
			root.value = date || null;
		},
		close = () => {
			root.open = false;
		};
	if (CANDIDATE === 'basecoat') {
		window.basecoat.init('date-picker');
		if (!root.dataset.datePickerInitialized) throw Error('Date picker initialization failed');
		source = root.querySelector('[type=date]');
		event = 'change';
		const editor = root.querySelector('[data-date-format]');
		decode = () => editor.validity.valid ? source.value : undefined;
		write = (date) => {
			source.value = date;
			source.dispatchEvent(new Event('change'));
		};
		close = () => {
			const trigger = root.querySelector('.popover > button');
			if (trigger.getAttribute('aria-expanded') === 'true') trigger.click();
		};
	}
	const stop = bindSearchField(screen, environment, 'query', {
		source,
		event,
		decode,
		write,
		accepts: (value) => value === '' || isCalendarDate(value),
	});
	root.dataset.probeReady = 'true';
	return () => {
		stop();
		close();
		delete root.dataset.probeReady;
	};
}
