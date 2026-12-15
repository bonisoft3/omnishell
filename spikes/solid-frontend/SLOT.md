# Interpreter-owned rows with a Solid text leaf

Status: bounded integrated spike, **trusted platform experiment only**. Not an
application extension API, production feature or safety-equivalent alternative
to Jessie. [[REACTIVE]] records the broader host experiments; this round narrows
ownership rather than expanding Solid's authority.

## What changed

An opt-in `rowPresentation` option adds eight executable lines to the actual
screen interpreter and two to document rendering, plus one JSDoc declaration.
No current caller supplies it. No binding allowlist, Jessie role, query plan,
subscription protocol or document cache-admission rule is relaxed.

The interpreter already owns when a row exists, receives an accepted query
result, changes position and leaves. The experiment calls a trusted attachment
factory at those points:

| Operation | Contract exercised |
| --- | --- |
| `create(rowNode, table)` | Identify an explicitly declared leaf; return an attachment or nothing. The trusted adapter receives a real row node. |
| `admit(row)` | Called synchronously in that row's existing bind pass, after its read settles. First admission mounts/adopts the Solid root; later admissions publish copied, frozen JSON-shaped row data and flush. |
| Adopt | Match exactly the existing leaf's single span and optional sole text node. Reuse those objects; insert/remove no wrapper and perform no tree walk. |
| `dispose()` | Called on row retirement, restamping and region/screen stop. Dispose Solid effects but retain DOM for Omnishell to animate, remove or retain. |

`leaf.jsx` uses the unchanged Solid compiler:

```jsx
return <span>{`${props.snapshot().name.toUpperCase()} · ${props.snapshot().goals * 2}`}</span>;
```

This integrated case supports **one span containing one computed text value**.
It does not prove nested static markup, conditional elements, lists, components
with local signals, dynamic style/attribute updates, or arbitrary JSX hydration.
The broader expression cases in [[REACTIVE]] remain separate host-level evidence.
This is explicit shape matching, not general Solid SSR hydration.

## Ownership and isolation

Omnishell retains the keyed player list, ordering/removal, nested goal-region
subscriptions, draft input, statechart button and write delivery. Solid owns only
the leaf's computed text. There is no Solid `For`, second keyed reconciler,
MutationObserver, second store subscription, new scheduling loop or independent
coherence policy in this integration.

The 122-line experimental host is shared with the previous round: the leaf path
adds 18 net lines. A five-line bundled entry mounts the compiled leaf. The
fixture's trusted attachment adapter is approximately 20 lines; tests retain
root/disposal records for assertions. These counts are not a production cost
estimate: the experiment still lacks a vetted authoring policy and complete
lifecycle qualification.

All three live roots share the same caged Solid runtime. The tested compiled leaf
uses global host forwarding only while mounting; subsequent computed-text updates
use that root's universal-renderer closures. A held query publishes no signal,
and each admitted snapshot is synchronously flushed. Tests hold both player
rows while independently updating the spotlight row, then reorder players and
dispose one while continuing to update another. That evidence is narrower than
arbitrary asynchronous/local-signal isolation; the previous out-of-turn local
signal experiment still halts Solid's scheduler. It must not be treated as an
allowed application pattern.

## Evidence

```sh
npm test
npm run test:reactive
npm run test:runtime
npm run test:slot
```

The slot suite uses actual `renderDocument` and `interpretScreen`, with a
controlled store and LinkeDOM. It verifies:

- Three roots render during SSR and adopt the exact served span and text nodes.
- A held player read leaves its presentation unchanged while a spotlight read
  independently updates; later admission updates the original text node.
- Reordering preserves row identity. Updating parent text preserves the goal
  node and causes no additional goal queries.
- The original input and unsent draft survive adoption and updates. Real browser
  focus, selection and accessibility behavior are not measured by LinkeDOM.
- The existing interpreter's statechart click produces exactly one store write.
- Removing one row disposes its Solid root and goal subscription while surviving
  roots still update. Late publications to the disposed root fail.
- Initialization failures after root creation reject the actual mount and clean
  up every root attached by concurrent top-level hydration. The SSR failure case
  rejects without returning a document; roots are also disposed there.

The existing M-SSR and served-adoption suites also pass (combined run: 10 tests,
24 steps). The broader binding-plan suite could not load because this isolated
worktree lacks generated `interpreter/vendor/mecha-client.js`; no integration
stack or dependency-generation workload was started to obtain it.

No browser performance, real TanStack/Electric transport, native target,
streamed-prefix failure, pause/resume, hot-template replacement, or security
proof is claimed. The seam is not production-qualified for those paths.

## Safety conclusion

The component and Solid runtime execute through the actual SES `evaluateCaged`
boundary with explicit `structuredClone` and `queueMicrotask`. Component-created
node values are frozen opaque handles. The trusted platform attachment receives
DOM authority; the leaf does not receive the row node, store or command authority.
The button remains outside the leaf under existing interpreter policy.

This does **not** establish Jessie purity, fuel/termination guarantees, bounded
allocation or arbitrary generated-code confinement. The new hook is privileged
platform code and must not be exposed directly to app-authored modules. Passing
these tests is no reason to weaken the existing renderer-role allowlist or
permit unrestricted Solid code.

The result resolves a small compatibility question: existing SSR and IVM ownership
can coexist with unchanged Solid compilation for a bounded presentation leaf.
It does not show a safety improvement or performance win. If safety is the
priority, this remains research until an authoring boundary can preserve the
existing Jessie guarantees without acquiring a second application runtime policy.
