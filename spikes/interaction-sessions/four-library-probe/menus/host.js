import { bindSearchField } from '../bind-search-field.js';
import { bindCommands } from '../../../../components/action-binding.js';
import { connect } from 'menu-adapter';

export default function mount(screen, { signal, store }) {
	const root = screen.querySelector('#candidate');
	const { action, choice, write, close } = connect(root);
	const cleanups = [];
	bindCommands(screen, {root, signal, onDispose: stop => cleanups.push(stop)}, {
		'toggle-saved': {source: 'favorite-action', target: 'menu-save'},
	}, action);
	const stop = bindSearchField(screen, { signal, store }, 'collection', {
		...choice,
		write,
		accepts: (value) => value === 'all' || value === 'saved',
	});
	root.dataset.probeReady = 'true';
	return () => {
		for (const stopAction of cleanups) stopAction();
		stop();
		close();
		delete root.dataset.probeReady;
	};
}
