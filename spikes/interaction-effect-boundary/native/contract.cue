package native
import (
 "list"
 "strings"
)
_limits: {maxOptions: 100, maxText: 100, keyPattern: "^[a-z][a-z0-9-]*$"}

#Option: close({id: string & =~_limits.keyPattern, label: string & strings.MinRunes(1) & strings.MaxRunes(_limits.maxText), disabled: bool, order: int & >=0})
#Component: close({
 name: string
 label: string
 lifetime: "mount"
 durability: "tab"
 options: [...#Option] & list.MaxItems(_limits.maxOptions)
 value: null | string
 input: {key: "id", label: "label", disabled: "disabled", order: "order"}
 output: {name: "commit", value: "nullable-option-key"}
})
#Arrow: close({target?: "closed"|"open"|"composing"|"disposed", guard?: "enabled"|"selectable", reduce: "focus"|"input"|"next"|"previous"|"select"|"commit"|"revert"|"admit"|"options"|"compose"|"endCompose"|"dispose"})
_common: {
 FOCUS: {reduce: "focus"}
 ADMIT: {reduce: "admit"}
 OPTIONS: {reduce: "options"}
 DISPOSE: {target: "disposed", reduce: "dispose"}
}
_navigation: {
 NEXT: {target: "open", reduce: "next"}
 PREVIOUS: {target: "open", reduce: "previous"}
 REVERT: {target: "closed", reduce: "revert"}
 COMPOSITION_START: {target: "composing", reduce: "compose"}
}
program: {
 admission: _limits
 contract: #Component & {
  name: "country", label: "Shipping country", lifetime: "mount", durability: "tab"
  options: [{id: "atlas", label: "Atlas", disabled: false, order: 0}, {id: "boreal", label: "Boreal", disabled: true, order: 1}, {id: "cirrus", label: "Cirrus", disabled: false, order: 2}]
  value: null
  input: {key: "id", label: "label", disabled: "disabled", order: "order"}
  output: {name: "commit", value: "nullable-option-key"}
 }
 chart: {
  initial: "closed"
  states: [string]: {on: [string]: #Arrow}
  states: {
   closed: {final: false, on: _common & _navigation & {INPUT: {target: "open", reduce: "input"}}}
   open: {final: false, on: _common & _navigation & {INPUT: {reduce: "input"}, SELECT: {target: "closed", guard: "selectable", reduce: "select"}, COMMIT: {target: "closed", guard: "enabled", reduce: "commit"}}}
   composing: {final: false, on: _common & {INPUT: {reduce: "input"}, COMPOSITION_END: {target: "open", reduce: "endCompose"}, REVERT: {target: "closed", reduce: "revert"}}}
   disposed: {final: true, on: {}}
  }
 }
}
