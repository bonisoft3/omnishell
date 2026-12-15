import { bindSearchField } from './bind-search-field.js';

export default function mount(screen, { store, signal }) {
	const widget = screen.querySelector('#candidate');
	const keyForLabel = (label) =>
		[...widget.querySelectorAll('[data-place]')].find((item) => item.textContent === label)?.dataset
			.place;
	const labelForKey = (key) =>
		[...widget.querySelectorAll('[data-place]')].find((item) => item.dataset.place === key)
			?.textContent ?? '';
	const adapters = {
		lion: {
			event: 'model-value-changed',
			decode: () => widget.modelValue,
			write: (key) => {
				widget.modelValue = key || '';
			},
			close: () => {
				widget.opened = false;
			},
		},
		spectrum: {
			event: 'change',
			decode: (event) =>
				event.composedPath().find((node) => node.localName === 'sp-menu')?.value ??
					keyForLabel(widget.value),
			write: (key) => {
				widget.value = labelForKey(key);
			},
			close: () => {
				widget.open = false;
			},
		},
		elix: {
			event: 'close',
			decode: () => widget.closeResult?.canceled ? undefined : widget.selectedItemValue,
			write: (key) => {
				widget.selectedItemValue = key;
			},
			close: () => widget.close({ canceled: true }),
		},
		basecoat: {
			event: 'change',
			decode: (event) => event.detail?.value,
			write: (key) => {
				widget.value = key;
			},
			close: () => widget.close(false),
		},
	};
	const adapter = adapters[CANDIDATE];
	if (CANDIDATE === 'basecoat') {
		window.basecoat.init('combobox');
		// The controller caches enabled choices while its popup is open.
		const observer = new MutationObserver(() => window.basecoat.refresh(widget));
		observer.observe(widget.querySelector('[role="listbox"]'), {
			childList: true,
			characterData: true,
			subtree: true,
			attributeFilter: ['aria-disabled', 'data-value'],
		});
		signal.addEventListener('abort', () => observer.disconnect(), { once: true });
		window.basecoat.refresh(widget);
	}
	const stop = bindSearchField(screen, { signal, store }, 'destination', {
		...adapter,
		source: widget,
		accepts: (key) =>
			typeof key === 'string' &&
			(key === '' || store.answer('places').some((row) => row.id === key && !row.disabled)),
	});
	widget.dataset.probeReady = 'true';
	return () => {
		stop();
		adapter.close();
		delete widget.dataset.probeReady;
	};
}
