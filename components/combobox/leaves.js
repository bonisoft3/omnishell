export const key = ({ event }, params) =>
	event.key === params.key && !event.modified;
export const choice = ({ context }) => context.items[0].choice;
export const clickedValid = ({ context, event }) =>
	context.items[0].enabled.some((option) =>
		`option-${option.id}` === event.from
	);
export const clickedLabel = ({ context, event }) =>
	context.items[0].enabled.find((option) =>
		`option-${option.id}` === event.from
	).label;
export const enterValid = ({ context, event }) =>
	key({ event }, { key: "Enter" }) &&
	context.items[0].enabled.some((option) =>
		option.id === context.items[0].active
	);
export const activeLabel = ({ context }) =>
	context.items[0].enabled.find((option) =>
		option.id === context.items[0].active
	).label;
export const lostActive = ({ context }) =>
	context.items[0].draft === context.items[0].candidateDraft &&
	context.items[0].active !== "" && !context.items[0].enabled.some((option) =>
		option.id === context.items[0].active
	);
export const move = ({ context }, params) => {
	const row = context.items[0],
		items = row[params.source].filter((option) => !option.disabled),
		index = items.findIndex((option) => option.id === row.active);
	return items[
		params.edge === "first"
			? 0
			: params.edge === "last"
			? items.length - 1
			: params.direction === 1
			? Math.min(items.length - 1, index + 1)
			: index < 0
			? items.length - 1
			: Math.max(0, index - 1)
	]?.id ?? "";
};
export const clickedKey = ({ context, event }) =>
	context.items[0].enabled.find((option) =>
		`option-${option.id}` === event.from
	).id;
export const activeKey = ({ context }) => context.items[0].active;

export const clickedChanged = (input) =>
	clickedValid(input) && clickedKey(input) !== input.context.items[0].choiceKey;
export const enterChanged = (input) =>
	enterValid(input) && activeKey(input) !== input.context.items[0].choiceKey;
export const nextWrite = ({ context }) => context.items[0].writes + 1;
