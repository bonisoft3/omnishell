import {menuCommand} from '../../../../components/basecoat/command-profile.js';
export function connect(root) {
	window.basecoat.init('dropdown-menu');
	const menu = root.querySelector('[role=menu]');
	const choices = [...menu.querySelectorAll('[role=menuitemradio]')];
	return {
		action: menuCommand,
		choice: {
			source: menu.querySelector('[role=group]'),
			event: 'click',
			decode: (e) => e.target.closest('[role=menuitemradio]')?.dataset.value,
		},
		write(value) {
			for (const choice of choices) {
				choice.setAttribute('aria-checked', String(choice.dataset.value === value));
			}
		},
		close: () => root.close(false),
	};
}
