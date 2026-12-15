package terminal

program: #MultiSelect & {
	label: "Tools"
	options: [
		{id: "draw", label: "Draw", group: "Create", disabled: false, order: 10},
		{id: "paint", label: "Paint", group: "Create", disabled: true, order: 20},
		{id: "write", label: "Write", group: "Create", disabled: false, order: 30},
		{id: "share", label: "Share", group: "Publish", disabled: false, order: 40},
		{id: "print", label: "Print", group: "Publish", disabled: false, order: 50},
	]
	selected:          []
	selectionMode:     "multiple"
	selectionBehavior: "toggle"
	output:            {entity: "preferences", id: "local", field: "tools"}
}
