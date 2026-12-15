# Confined JSX authoring

Status: bounded executable spike. Ordinary esbuild JSX transformation produces calls to a descriptor factory, not React elements. The application module runs in a fresh SES Compartment without browser, network or Node endowments. Only approved part names and the descriptor factory are supplied. The trusted React Aria host consumes rebuilt immutable data; authored functions and DOM objects never become React props.

[[country.jsx|The authored example]] supplies the combobox composition, label and declared binding/output names. [[descriptor.js|Admission]] requires the exact fixture contract, including accessible label, trigger and list structure. It rejects refs, callbacks, arbitrary elements, extra properties and forged structure. Descriptors cross as serialized data and are rebuilt before rendering. The same existing row admission and semantic-output validation remain active.

This is intentionally one fixed component contract, not a flexible component catalogue. Labels, binding names, item schema and slot order are fixture-specific. The host still implements controlled selection and draft admission. The authored module does not receive rows, and this round does not establish pure authored formatting/filtering or dynamic composition. JSX expressions compile normally; SES confines their capabilities. This does not certify arbitrary JavaScript as Jessie.

## Evidence

Run from the parent spike directory:

```
node authoring/compile.mjs
node --test authoring/descriptor.test.mjs
npm run test:lifecycle-candidate
```

Four unit cases cover immutable descriptors, absent ambient capabilities, rejected escape/structural attempts, and a pure local highlight decision in a compartment. The actual Omnishell browser fixture consumes the authored descriptor through the trusted React Aria host and reuses the lifecycle/selection/admission battery. [[../lifecycle/results-candidate.json|Recorded browser evidence]] includes qualification and package/environment pins.

The sibling SSR fixture is unchanged: previous SSR evidence qualifies its trusted component, not this authoring path. This experiment does not claim end-to-end descriptor SSR, native IME, screen-reader qualification or a hostile-code security audit.

## Where trust can shrink

Computing selection, draft, highlighted index or ARIA attributes does not inherently require ambient authority. Pure functions or statecharts can run confined and return data. Applying focus, manipulating DOM, listening to native events, scheduling callbacks and managing portal/announcer nodes are effects. A small trusted adapter could expose scoped, revocable operations instead of an unrestricted document or native event object.

Safety and behavioral correctness differ. A confined machine can still select the wrong option or request focus repeatedly. The host must enforce ownership, current lifetime and output authorization; conformance tests must check keyboard and accessibility behavior. Being tab-local limits persistence, not authority over the current page.

React Aria and Zag currently combine logic with DOM effects. This experiment does not separate their internals or prove they run against attenuated capabilities. Doing so without a library-supported effect seam risks building a DOM compatibility layer. The next useful investigation is to find that seam in existing packages before writing an adapter. The untrusted application surface already works without that deeper separation.

SES does not bound CPU or memory. Serialization length is checked after execution; an infinite loop, huge allocation or hostile getter can still stall the main thread. No hostile-code availability guarantee is claimed. Arbitrary CSS, imports, custom React components, refs and native event callbacks are outside the authoring contract.
