import { bindValue } from '../../../components/ui-sdk/src/binding.js';

export function bindSearchField(
	screen,
	{ signal, store },
	field,
	{ source, event, decode, write, accepts, equal },
) {
	const read = () => store.answer('search')[0][field];
	return bindValue({
		signal,
		sources: [[source, event]],
		read,
		write,
		decode,
		accepts,
		equal,
		subscribe: (admit) => store.subscribe('search', admit, {}),
		commit: (value) => {
			if (read() === value) return;
			const bridge = screen.querySelector('#probe-commit');
			bridge.value = value;
			bridge.dispatchEvent(new Event('change', { bubbles: true }));
		},
	});
}
