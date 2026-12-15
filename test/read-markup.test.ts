// The markup reader's own claims, run by the test verb rather than by hand:
// read-markup.ts is a command, not a suite, and its output is a published
// contract, so the shape it prints reaches CI only through this file.
import assert from "node:assert/strict";
import { projectScreen, selfTest } from "../read-markup.ts";

Deno.test({
	name: "read-markup self-test",
	fn() {
		const { failures } = selfTest();
		if (failures.length > 0) throw new Error(failures.join("\n"));
	},
});

Deno.test("screen shortcuts reject ambiguous platform chords and dynamic targets at generation", () => {
	const project = (markup: string) =>
		projectScreen('<section class="screen">' + markup + "</section>");
	const trigger =
		'<ui-dialog><ui-dialog-trigger shortcut="mod+shift+k"><button>Open</button></ui-dialog-trigger></ui-dialog>';
	for (const chord of ["shift+cmd+k", "Control+Shift+K"]) {
		assert.throws(
			() =>
				project(trigger + '<button shortcut="' + chord + '">Other</button>'),
			/Conflicting screen shortcut/,
		);
	}
	for (
		const markup of [
			'<button shortcut="k">Type</button>',
			'<div shortcut="mod+k"></div>',
			'<div data-live="rows"><button shortcut="alt+s"></button></div>',
			'<template><template><button shortcut="alt+s"></button></template></template>',
		]
	) assert.throws(() => project(markup), /shortcut/i);
	const palette =
		'<ui-command><ui-command-list><ui-command-item value="profile" shortcut="alt+k">Profile</ui-command-item></ui-command-list></ui-command>';
	project(trigger + palette);
	assert.throws(
		() => project(palette + '<button shortcut="alt+k">Other</button>'),
		/Conflicting screen shortcut/,
	);
	assert.throws(
		() => project('<ui-command-item shortcut="alt+k">Orphan</ui-command-item>'),
		/palette list/,
	);
});
