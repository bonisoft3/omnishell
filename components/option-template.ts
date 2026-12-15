import { parseFragment, serialize } from "npm:parse5@7.3.0";

const phrasing = new Set(["span", "strong", "small", "em"]);
const children = (node: any): any[] =>
	node.content?.childNodes ?? node.childNodes ?? [];
const attribute = (node: any, name: string): string | undefined =>
	node.attrs?.find((entry: any) => entry.name === name)?.value;
function visit(node: any, action: (node: any) => void) {
	action(node);
	for (const child of children(node)) visit(child, action);
}

export function compileOptionTemplate(source: string): string {
	const errors: unknown[] = [];
	const fragment = parseFragment(source, {
		onParseError: (error) => errors.push(error),
	});
	if (errors.length || serialize(fragment) !== source) {
		throw new Error("Option template must be canonical, well-formed HTML");
	}
	if (/[{}]/.test(source)) {
		throw new Error("Option template bindings must use the named label slot");
	}
	let labels = 0;
	visit(fragment, (node) => {
		if (node.nodeName === "#document-fragment" || node.nodeName === "#text") {
			return;
		}
		if (node.namespaceURI !== "http://www.w3.org/1999/xhtml") {
			throw new Error("Option template permits ordinary HTML phrasing only");
		}
		if (node.tagName === "slot") {
			if (
				node.attrs.length !== 1 || attribute(node, "name") !== "label" ||
				children(node).length
			) {
				throw new Error("Option template requires an empty slot named label");
			}
			labels++;
			node.nodeName = node.tagName = "span";
			node.attrs = [{ name: "data-text", value: "{label}" }];
		} else if (
			!phrasing.has(node.tagName) ||
			node.attrs.some((entry: any) => !["class", "title"].includes(entry.name))
		) {
			throw new Error(
				"Option decoration permits span, strong, small and em with class/title only",
			);
		}
	});
	if (labels !== 1) {
		throw new Error("Option template needs exactly one label slot");
	}
	return serialize(fragment);
}

export function applyOptionTemplate(
	markup: string,
	decoration: string,
): string {
	const fragment = parseFragment(markup);
	let count = 0;
	visit(fragment, (node) => {
		if (attribute(node, "role") !== "option") return;
		if (attribute(node, "data-text") !== "{label}") {
			throw new Error(
				"Packaged option no longer satisfies its label template contract",
			);
		}
		node.attrs = node.attrs.filter((entry: any) => entry.name !== "data-text");
		node.childNodes = parseFragment(decoration).childNodes;
		for (const child of node.childNodes) child.parentNode = node;
		count++;
	});
	if (!count) throw new Error("Component has no option template to decorate");
	return serialize(fragment);
}
