# One admission contract

[[admission.js]] projects data rows into the same bounded widget props on the client-only and SSR paths. It reuses the terminal's existing `rebuildDetail` shape grammar, deep-copy/freeze and byte-budget implementation. It adds only widget invariants: unique nonempty option keys, a safe bounded identifier prefix, and membership of a nonempty committed choice.

The contract accepts at most 300 options; IDs, choices and keys are strings of at most 64 characters; labels are at most 256 characters. An omitted disabled flag means false; a supplied flag must be boolean, not truthy text. An already-selected disabled value remains readable, while new selection still validates that an option is enabled. Unrelated row fields never become component props.

Malformed input throws the existing `ProgramError` so the interpreter refuses it rather than retrying it as a transport failure. `npm run test:admission` checks mutation isolation, malformed IDs, missing/duplicate/empty choices, oversized/sparse arrays, oversized labels and boolean coercion. Browser lifecycle and SSR suites exercise the shared projector against actual library behavior.

This consumes data rows from the declared query path; it is not a new API for arbitrary JavaScript objects or a hostile Proxy/getter confinement boundary. The shape is fixture-owned metadata using the existing grammar, not yet emitted from a public CUE component declaration. The SSR diagnostic revision includes this shared source.
