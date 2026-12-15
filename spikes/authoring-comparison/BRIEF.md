# Player row authoring comparison

Status: bounded authoring experiment, not a benchmark of general model ability.

Implement a player-list screen using your assigned frontend. Do not inspect the
other submission directory. Use existing framework contracts and documentation;
do not change the interpreter, safety policy, data fixture or acceptance tests.
You may test your submission locally. Report initial ready time, commands/tests,
unsupported constructs encountered and corrections in your own NOTES.md.

## Screen

- A `player` list ordered by `position.asc`, bounded by `limit=41`.
- Each row is `article.player` (the interpreter owns `data-id`).
- `.player-name` displays the uppercase name.
- `.goal-count` displays `0 goals`, `1 goal` or `2 goals`, as appropriate.
- `.leader-badge` says `Leader` iff goals >= 2; absence or hidden is acceptable.
- `a.player-link` points to `/jogador/{id}` using the actual row id.
- `input.draft` is an unbound draft field that survives live row updates.
- Nested `goal` rows, bounded by `limit=40`, filtered by both player_id=id and
  game_id=game_id, ordered id.asc; `.goal` displays minute.
- `button.select-player` toggles the matching `selection.state` off/on through
  the existing declarative statechart and store path. Render must not write.

Test fixture: p1 Bellingham/goals=2/game_id=g1/position=1 and p2 Saka/goals=1/
game_id=g1/position=2; goal1 for p1 at minute 12; matching selection rows off.
No additional queries, event subscriptions, client effects or custom reconciler.

## Submission interface

Create `submission.ts` in your assigned directory, exporting:

```ts
export const route = { path: '/', screen: 'players', nav: { label: 'Players' },
  files: { html: 'players.html', css: 'players.css', handlers: [] } };
export const files: Record<string, string> = { 'players.html': '...', 'players.css': '' };
export async function presentation(server: boolean) { return undefined; }
```

Native may declare renderer/adapter files on route.files and include their source
in files. Lit may return the existing experimental rowPresentation attachment
from presentation(server), using generated approval and existing boundary code.
Use file reads if clearer; no framework implementation may be copied or changed.
Your presentation may live in several files. Keep glue distinct from app source.

## Shared acceptance

The parent runs the same actual renderDocument/interpretScreen checks on both:
SSR output; browser adoption; visible text, badge and link; text update; held read;
keyed reorder/removal; retained draft/goal nodes; no new nested reads on unrelated
parent text update; one statechart write; disposal. Node identity inside computed
presentation is recorded as a diagnostic, not required to match across models.

First submission is frozen before parent feedback. Both get the same failures
and a maximum of two parent-feedback correction rounds if needed. Local self-tests
do not count as parent-feedback rounds but must be reported.

## References

Start at [[../../docs/index]], especially [[../../docs/screen-updates]] and
[[../../docs/renderer-lifecycle]]. Existing executable examples include
`../../interpreter/renderer-smoke.js` and `../solid-frontend/runtime.test.ts`.
Lit-specific contract and reproduction: [[../lit-frontend/README]].
