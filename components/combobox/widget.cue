package terminal

import "list"

#Combobox: {
 label: string
 options: list.MinItems(1) & list.MaxItems(100) & [...{id: string & =~"^[A-Za-z0-9_-]+$", label: string & !="", disabled: bool, order: number, owner?: string}]
 _ids: true & list.UniqueItems([for option in options {option.id}])
 _labels: true & list.UniqueItems([for option in options {option.label}])
 if value != "" {_initial: true & list.Contains([for option in options {option.id}], value)}
 value: string
 output: {entity: string & =~"^[A-Za-z][A-Za-z0-9_]*$" & !="ui" & !="candidates", id: string & =~"^[A-Za-z0-9_-]+$", field: string & =~"^[A-Za-z][A-Za-z0-9_]*$" & !="id"}
 machine: #Machine & {
  field: "phase"
  initial: "closed"
  on: {
   "outside": {target: "closed", assign: {draft: "choice", active: ""}}
   "compositionstart": {target: "composing", assign: active: ""}
  }
  states: {
   closed: on: {
    "input@picker-input": {target: "open", assign: {draft: {type: "event", params: field: "value"}, active: ""}}
    "click@picker-trigger": {target: "open", assign: {draft: "", active: ""}}
    "keydown@picker-input": [
     {guard: {type: "key", params: key: "ArrowDown"}, target: "open", assign: {draft: "", active: {type: "move", params: {source: "all", edge: "first"}}}},
     {guard: {type: "key", params: key: "ArrowUp"}, target: "open", assign: {draft: "", active: {type: "move", params: {source: "all", edge: "last"}}}},
    ]
   }
   open: {
    always: {guard: "lostActive", assign: active: ""}
    on: {
     "change@picker-input": []
     "input@picker-input": {assign: {draft: {type: "event", params: field: "value"}, active: ""}}
     "click@picker-trigger": {target: "closed", assign: {draft: "choice", active: ""}}
     "click": [{guard: "clickedChanged", target: "closed", assign: {draft: "clickedLabel", active: ""}, effect: {op: "upsert", entity: output.entity, values: {id: output.id, (output.field): "clickedKey", writes: "nextWrite"}}}, {guard: "clickedValid", target: "closed", assign: {draft: "clickedLabel", active: ""}}]
     "keydown@picker-input": [
      {guard: {type: "key", params: key: "ArrowDown"}, assign: active: {type: "move", params: {source: "enabled", direction: 1}}},
      {guard: {type: "key", params: key: "ArrowUp"}, assign: active: {type: "move", params: {source: "enabled", direction: -1}}},
      {guard: {type: "key", params: key: "Home"}, assign: active: {type: "move", params: {source: "enabled", edge: "first"}}},
      {guard: {type: "key", params: key: "End"}, assign: active: {type: "move", params: {source: "enabled", edge: "last"}}},
      {guard: "enterChanged", target: "closed", assign: {draft: "activeLabel", active: ""}, effect: {op: "upsert", entity: output.entity, values: {id: output.id, (output.field): "activeKey", writes: "nextWrite"}}},
      {guard: "enterValid", target: "closed", assign: {draft: "activeLabel", active: ""}},
      {guard: {type: "key", params: key: "Escape"}, target: "closed", assign: {draft: "choice", active: ""}},
     ]
    }
   }
   composing: on: {
    "input@picker-input": {assign: {draft: {type: "event", params: field: "value"}, active: ""}}
    "change@picker-input": []
    "compositionend": {target: "open", assign: {draft: {type: "event", params: field: "value"}, active: ""}}
   }
  }
 }
}
