const row = ({ context }) => context.items[0];
const admissible = (event) => !event.altKey && !event.ctrlKey && !event.metaKey;
const navigation = (event) =>
	["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) &&
	admissible(event);
export const destination = (input) => {
	const value = row(input),
		items = value.all.filter((item) => !item.disabled),
		index = items.findIndex((item) => item.id === value.active),
		key = input.event.key;
	return (
		items[
			key === "Home"
				? 0
				: key === "End"
				? items.length - 1
				: key === "ArrowDown"
				? Math.min(index + 1, items.length - 1)
				: index < 0
				? items.length - 1
				: Math.max(0, index - 1)
		]?.id ?? ""
	);
};
export const navKey = (input) =>
	navigation(input.event) && !input.event.shiftKey && destination(input) !== "";
export const rangeKey = (input) =>
	navigation(input.event) && input.event.shiftKey && destination(input) !== "";
export const rangeChanged = (input) =>
	rangeKey(input) &&
	(range(input).length !== row(input).selected.length ||
		range(input).some((id) => !row(input).selected.includes(id)));
export const spaceKey = (input) =>
	input.event.key === " " &&
	!input.event.modified &&
	row(input).all.some((item) =>
		item.id === row(input).active && !item.disabled
	);
export const clicked = (input) =>
	input.event.type === "click"
		? input.event.from.slice(
			input.event.from.startsWith("remove-")
				? "remove-".length
				: "option-".length,
		)
		: row(input).active;
export const validClick = (input) =>
	row(input).selected.some((id) => `remove-${id}` === input.event.from) ||
	row(input).all.some((item) =>
		`option-${item.id}` === input.event.from && !item.disabled
	);
export const toggle = (input) => {
	const value = row(input),
		key = clicked(input);
	return value.selected.includes(key)
		? value.selected.filter((id) => id !== key)
		: [...value.selected, key];
};
export const toggleAnchor = (input) =>
	row(input).selected.includes(clicked(input))
		? row(input).anchor
		: clicked(input);
export const toggleCurrent = (input) =>
	row(input).selected.includes(clicked(input))
		? row(input).current
		: clicked(input);
export const rangeAnchor = (input) => row(input).anchor || destination(input);
export const range = (input) => {
	const value = row(input),
		anchor = rangeAnchor(input),
		target = destination(input);
	const index = (id) => value.all.findIndex((item) => item.id === id);
	const between = (a, b) =>
		index(a) < 0 || index(b) < 0 ? [] : value.all.slice(
			Math.min(index(a), index(b)),
			Math.max(index(a), index(b)) + 1,
		).map((item) => item.id);
	const previousRange = between(anchor, value.current || target);
	const retained = value.selected.filter((id) => !previousRange.includes(id));
	const added = between(anchor, target).filter(
		(id) =>
			!retained.includes(id) &&
			!value.all.find((item) => item.id === id).disabled,
	);
	return [...retained, ...added];
};
export const lostActive = (input) =>
	row(input).active !== "" &&
	!row(input).all.some((item) =>
		item.id === row(input).active && !item.disabled
	);

export const nextWrite = ({ context }) => context.items[0].writes + 1;
