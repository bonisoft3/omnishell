import assert from "node:assert/strict";
import { parseFragment, serialize } from "npm:parse5@7.3.0";
import {
	applyOptionTemplate,
	compileOptionTemplate,
} from "../components/option-template.ts";
const source =
	'<span class="icon">↗</span><strong><slot name="label"></slot></strong><small>Explore</small>';
Deno.test("option decoration preserves machine, attributes and nested label binding", () => {
	const markup =
		'<section data-machine="contract"><div data-live="options"><template data-item><button type="button" id="option-{id}" role="option" aria-label="{label}" aria-selected="{selected}" data-text="{label}"></button></template></div></section>';
	const compiled = compileOptionTemplate(source);
	assert.equal(
		compiled,
		source.replace(
			'<slot name="label"></slot>',
			'<span data-text="{label}"></span>',
		),
	);
	const output = applyOptionTemplate(markup, compiled);
	assert.equal(
		output,
		serialize(
			parseFragment(
				markup.replace(' data-text="{label}"', "").replace(
					"</button>",
					compiled + "</button>",
				),
			),
		),
	);
	assert.equal(applyOptionTemplate(markup, compiled), output);
});
Deno.test("authors cannot replace protected semantics or introduce effects through option decoration", () => {
	for (
		const invalid of [
			"",
			"<strong>Missing</strong>",
			'<slot name="label"></slot><slot name="label"></slot>',
			'<slot name="unknown"></slot>',
			'<slot name="label">Fallback</slot>',
			'<slot name="label" class="x"></slot>',
			'<button><slot name="label"></slot></button>',
			'<a href="/x"><slot name="label"></slot></a>',
			'<span onclick="evil()"><slot name="label"></slot></span>',
			'<span id="option-x"><slot name="label"></slot></span>',
			'<span role="option"><slot name="label"></slot></span>',
			'<span data-live="other"><slot name="label"></slot></span>',
			'<span aria-selected="true"><slot name="label"></slot></span>',
			'<span title="{selected}"><slot name="label"></slot></span>',
			'<span style="display:none"><slot name="label"></slot></span>',
			'<span><slot name="label"></slot>',
			'<!--hidden--><slot name="label"></slot>',
			'<svg><slot name="label"></slot></svg>',
		]
	) assert.throws(() => compileOptionTemplate(invalid), Error, invalid);
	assert.throws(
		() =>
			applyOptionTemplate(
				'<button role="option"></button>',
				compileOptionTemplate(source),
			),
		/contract/,
	);
	assert.throws(
		() => applyOptionTemplate("<div></div>", compileOptionTemplate(source)),
		/no option/,
	);
});
