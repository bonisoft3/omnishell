package terminal

actions: #MultiSelect & {
 label: "Allowed team actions"
 options: [
  {id: "publish-release", label: "Publish release", group: "Review & publish", disabled: false, order: 50},
  {id: "edit-board", label: "Edit board", group: "Planning", disabled: true, order: 20},
  {id: "read-board", label: "View board", group: "Planning", disabled: false, order: 10},
  {id: "export-report", label: "Export report", group: "Review & publish", disabled: false, order: 40},
  {id: "plan-release", label: "Plan release", group: "Planning", disabled: false, order: 30},
 ]
 selected: ["read-board", "export-report"]
 selectionMode: "multiple"
 selectionBehavior: "toggle"
 output: {entity: "team_preferences", id: "release-team", field: "granted_actions"}
}
