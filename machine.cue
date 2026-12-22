// The machine vocabulary, published beside the capability roster (same
// package; its own file so `cue vet -d '#Machine'` can load it without the
// shell-asset embeds terminal.cue carries).
//
// #Machine is the XState-JSON data subset the terminal executes itself — no
// compartment, because a machine is data. Value positions — a guard, an
// assign's value, an `after` delay — hold a literal or the name of a Jessie
// module (resolved like any data-on-* handler, called with the reduce's
// signature); everything that draws the chart — targets, initial,
// state names, raised event types — is always data. The machine is closed
// over its row: its leaves see {items: [row]} and nothing else, its writes
// never leave the row, and every transition lands as one stated row through
// the store — replay, tempo and the refusal event apply with the machine
// knowing nothing.
//
// A machine writes the row a browser owns; a form writes the row a server
// keeps. That is the whole choice between them — an assign states screen state
// as it changes, a submit commits data on a gesture — and it is why every
// table a machine writes is a tab or device one.
//
// The machine is the writer of the initial fact: a region without
// data-empty-row binds the entity defaults plus filter equalities and
// {field: initial}; where data-empty-row is present it must agree
// (vetted at generate, never arbitrated at runtime).
//
// Everything XState has beyond this shape — sendTo/emit — fails
// unification loudly. Named invokes attach platform actors for their state lifetime.
// Targeted shorthand normalizes to reenter:true; explicit reenter:false keeps
// the state and its actors entered. `after` is armed on state entry,
// canceled on exit, performed by the terminal's clock. `raise` is the reduce's
// `then:` under XState's name — literal types, so the cascade stays drawable,
// delivered depth-bounded (the deliberate SCXML deviation: a cascade with no
// owner has no end). Root-level `on:` applies in every state unless the state
// declares the same key. Event keys are the terminal's own event types plus the
// synthesized `refused` and `sync_ack`, so `*` is an event no browser sends and
// never a wildcard;
// `<type>@<dom-id>` narrows a transition to one affordance, a spelling
// components generate and no author writes.
//
// A DISPLACING type — `contextmenu`, and it is the whole set — has its default
// canceled wherever an arrow answers it, because the app's answer and the UA's
// cannot both stand. The cancel is the arrow's rather than a second attribute's:
// answering the type is the markup declaring the gesture, which is what every
// cancel the terminal makes already belongs to.
package terminal

#StepUp: close({
	level: "recent" | "strong"
	maxAge: *"10m" | =~"^[1-9][0-9]*(s|m)$"
})

#Invoke: close({
	src: string
	id?: string
})

// A parameterized reference in XState's own spelling: the module is
// called ({context, event}, params), params are literals only — thresholds
// live in the chart as data, so one module serves every instance a
// component generates.
// `event` is the terminal's own leaf (#EventRef), never a module.
#Ref: close({
	type: string & !="event"
	params?: [string]: string | number | bool
})

// The one leaf a machine states instead of importing: the value the control
// was showing when it fired. It reads the EVENT, never another row, so the
// closure above holds — a transition is still decidable from the row and
// the event, and the chart is still a whole inventory of what can happen.
//
// pointerX/pointerY are where in the AFFORDANCE's own box the pointer was,
// in parts per thousand of it — never viewport pixels. The frame of
// reference is an element a replay also renders, so no viewport is pinned
// and no chart can reach the geometry the value was measured against. An
// integer because a column a replay must reproduce exactly should not be a
// float, and because the stylesheet is where the pixels come back.
// scrollY/scrollX are the scroller's offset in parts per thousand of its
// scrollable range (0 when there is no range); atEnd/atStart are booleans
// testing whether the remaining distance to the end or start of the block
// axis is within the element's computed --scroll-reach plus one pixel.
#EventRef: close({
	type:   "event"
	params: close({field: "value" | "checked" | "valueAsNumber" | "key" | "pointerX" | "pointerY" | "scrollY" | "scrollX" | "atEnd" | "atStart"})
})

#AnyRef: #EventRef | #Ref

// Declarative mutation effect executed by the terminal runtime into store.
// Closed and pure: never arbitrary code, never touches DOM directly. The
// four ops the store performs.
#Effect: close({
	op:     "identity"
	stepup: #StepUp
	token?: string
}) | close({
	op:       "identity"
	recovery: close({})
	token?:   string
}) | close({
	op:      #Machine.#MutationOp & ("create" | "update" | "delete" | "upsert")
	entity?: string
	token?:  string
	filter?: string
	values?: [string]: null | string | number | bool | #AnyRef
})

#Action: close({
	assign?: [string]: null | string | number | bool | #AnyRef
	effect?: #Effect | [...#Effect]
	raise?:  string
})
#Actions: #Action | [...#Action]

#TargetState: string
#Transition: close({
	guard?:   string | #Ref // Jessie module; ({context, event}, params?) => boolean
	target?:  #TargetState
	reenter?: bool
	actions?: #Actions
	// Values for the machine's own row's columns: a literal, a Jessie
	// module name computing one, or a parameterized #Ref. All assigns read
	// the pre-transition snapshot and merge with the field write into ONE
	// stated row.
	assign?: [string]: null | string | number | bool | #AnyRef
	// Declarative effect executed by the terminal runtime into store.
	effect?: #Effect | [...#Effect]
	// A self-addressed event, XState's raise ≡ the reduce's then: literal
	// type, delivered by the terminal after the writes.
	raise?: string
})

// A bare state name is the v1 shorthand for {target}; an array is XState's
// ordered candidate list — first guard-pass wins, every arrow drawn.
#TransitionValue: #TargetState | #Transition | [...#Transition]
#On: [string]~(Event,_): #TransitionValue

#Machine: {
	let M = self

	// The row column the state lives in. The machine's current state IS this
	// field's value — no second store of truth, no `initial` beside the row.
	type?:    "parallel"
	field?:   string
	initial?: string
	if M.type == _|_ {
		field:   string
		initial: or([for k, _ in M.states {k}])
	}

	// Root-level transitions, applied in every state unless the state declares
	// the same event key.
	on?:     #On
	invoke?: #Invoke | [...#Invoke]
	onDone?: #TransitionValue
	always?: #TransitionValue
	after?: [string]: #TransitionValue
	entry?: #Actions
	exit?:  #Actions
	states: [string]~(Name,_): close({
		field?:   string
		type?:    "final" | "parallel"
		initial?: string
		on?:      #On
		invoke?:  #Invoke | [...#Invoke]
		onDone?:  #TransitionValue
		always?:  #TransitionValue
		// The relocated invoke: key is milliseconds (digits) or the name of a
		// Jessie module returning them; armed on entry, canceled on exit,
		// re-armed by a self-target.
		after?: [string]: #TransitionValue
		entry?: #Actions
		exit?:  #Actions
		states?: [string]~(SubName,_): close({
			field?:   string
			type?:    "final" | "parallel"
			initial?: string
			on?:      #On
			invoke?:  #Invoke | [...#Invoke]
			onDone?:  #TransitionValue
			always?:  #TransitionValue
			after?: [string]: #TransitionValue
			entry?: #Actions
			exit?:  #Actions
		})
	})

	// What can be claimed of a write is the durability of the row it lands on
	// (REFERENCE.md, "Effects"): a chart states no level, the lint reads it off
	// the entity, and a compensable write wants a `refused` arrow.
	#EffectLevel: "projection" | "ephemeral" | "compensable" | "replicated" | "external"
	#Durability:  "server" | "live" | "offline" | "tab" | "device"
	#DurabilityEffectLevel: {
		tab:     "ephemeral"
		device:  "ephemeral"
		offline: "compensable"
		live:    "compensable"
		server:  "replicated"
	}

	// Mutation names shared with the relational adapter. Repeating the same
	// absolute update, delete, ensure or upsert can be idempotent; distinct
	// values need not commute. Neither law follows from the op name alone
	// when constraints, triggers or expressions participate. A keyed create
	// needs duplicate rejection or acceptance at its sink; accumulate adds
	// twice. Reduce inherits the laws of its returned effects. Navigate
	// fills route params and repeating it selects the same route.
	#MutationOp: "create" | "ensure" | "upsert" | "update" | "accumulate" | "delete" | "reduce" | "navigate"
}
