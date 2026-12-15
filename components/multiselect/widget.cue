package terminal

import "list"

#MultiSelect: {
	label:             string
	options:           list.MinItems(1) & list.MaxItems(100) & [...{id: string & =~"^[A-Za-z0-9_-]+$", label: string & !="", group: string & !="", groupOrder: number, disabled: bool, order: number, owner?: string}]
	selected:          [...string] & list.UniqueItems()
	selectionMode:     "multiple"
	selectionBehavior: "toggle"
	output:            {entity: string & =~"^[A-Za-z][A-Za-z0-9_]*$" & !="ui", id: string & =~"^[A-Za-z0-9_-]+$", field: string & =~"^[A-Za-z][A-Za-z0-9_]*$" & !="id"}
	_ids:              true & list.UniqueItems([for option in options {option.id}])
	for key in selected {_member: (key): true & list.Contains([for option in options {option.id}], key)}
	machine: #Machine & {
		field:   "phase"
		initial: "ready"
		states: ready: {
			always: {guard: "lostActive", assign: active: ""}
			on: {
				click: {guard: "validClick", assign: {active: "clicked", anchor: "toggleAnchor", current: "toggleCurrent"}, effect: {op: "upsert", entity: output.entity, values: {id: output.id, (output.field): "toggle", writes: "nextWrite"}}}
				"keydown@list": [
					{guard: "rangeChanged", assign: {active: "destination", anchor: "rangeAnchor", current: "destination"}, effect: {op: "upsert", entity: output.entity, values: {id: output.id, (output.field): "range", writes: "nextWrite"}}},
					{guard: "rangeKey", assign: active: "destination"},
					{guard: "navKey", assign: active: "destination"},
					{guard: "spaceKey", assign: {anchor: "toggleAnchor", current: "toggleCurrent"}, effect: {op: "upsert", entity: output.entity, values: {id: output.id, (output.field): "toggle", writes: "nextWrite"}}},
				]
			}
		}
	}
}
