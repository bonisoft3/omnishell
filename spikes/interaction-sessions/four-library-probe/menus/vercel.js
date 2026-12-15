import {menuCommand} from '../../../../components/ui-sdk/src/command-profiles.js';
export function connect(root) {
	const group = root.querySelector('ui-menu-radio-group');
	return {
		action: menuCommand,
		choice: {
			source: group,
			event: 'valuechange',
			decode: (e) => e.detail.value,
			equal: (previous, next) => previous === next && group.value === next,
		},
		write: (value) => {
			group.value = value;
		},
		close: () => {
			root.open = false;
		},
	};
}
