# Bound server tables are inputs of a server read

Status: built. Contract moved to [[../data]].

## The regression

[[2026-12-20-signed-in-reads-and-offline|Signed-in reads and offline]]
made a server-computed read ask again only when one of its inputs moved
(`6d32e67226`, omnishell 0.74, Pronto v1.58). The inputs are the base table, its
schema-resolved embeds, its access dependencies and its fold sources
(`readDeps` in `interpreter/data-sync.js`). A table bound for the handler
through `data-reads` or `data-read-*` is not an input: its change re-runs the
region over the held answer ([[../data]], "A table named in `data-reads` or
`data-read-*`...").

The stated reason is "a tab table can never move what the server returns".
That holds for tab tables, and the pager writing back to a tab table was the
case being fixed. The rule, however, covers every bound table, including
`synced` and `server` ones, and a server answer can depend on those in ways
the client cannot derive: views, computed columns, and a command that writes
one table while the server changes another.

A `server` base table makes it worse. It has no invalidation stream, so
`stampOf` records it as the constant `<table>:-` and the held answer never
looks stale. The answer is asked again only when a region mounts on it or when
this tab writes that same table (`forget`). Before 0.74 every wake re-read it.

Onfly hit both. It binds about 40 lists with
`data-read-filed="report_filing?id=eq.000…"`, a zero-id read whose only purpose
is to re-read the list after an action (link, edit, delete, verdict). On 0.74
the Home's five-expense list kept offering "Vincular" after the server stored
the link; the change to `expense` did not reach it either.

## Decision

Narrow the rule to its reason. **A bound table that is not a tab table is an
input of the server read.**

1. `readDeps(table, opts)` adds every table in `opts.reads` with
   `local[t] === undefined`. Held answers therefore record their streams in
   `stampOf`, and `forget(t)` after this tab's write to any of them drops the
   answer. `read()` must receive the region's `reads` for this; today only
   `subscribe` does.
2. In `subscribe`, the `inputs` set behind `moved` gains the same tables, so
   their change invalidates the served copy as well as waking the region. Its
   comment and the one above `remoteInputs` then agree.
3. A bound tab table keeps re-running the region over the held answer, so the
   #3030 gain (one read, not three, when a pager writes back) stands.

Binding a server table becomes the supported way to say "this answer depends
on that table". Onfly's bindings work again unchanged; a binding naming the
table the answer actually depends on is better than a zero-id read, but that
is the app's choice.

## Rejected

- **Revert to re-reading on every wake.** It brings back the triple read on
  signed-in screens that #3030 removed.
- **A new attribute** (`data-depends-*`, `data-refresh-on`). `data-read-*` of
  a server table already states the dependency; a second spelling for it
  splits authors for no gain.
- **Server-side dependency tracking for views and functions.** Correct in
  principle, but it needs the catalog's dependency graph on the client and does
  not cover a command whose effects land in another table.

## Tests

In `test/signed-in-reads.test.ts`:

- a server read with a bound `synced` table re-reads when that table's stream
  reports a change, and once only;
- a `server` base read with a bound table re-reads after this tab writes the
  bound table (the onfly case);
- a bound tab table still re-runs the region over the held answer with no
  request (the #3030 regression guard).
