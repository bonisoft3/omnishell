import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { createStore } from './store.js'
import actions from './actions.json' with { type: 'json' }
const store = await createStore(actions),
  publications = []
const unsubscribe = store.subscribe('group0', () => publications.push(store.answer('group0').map((row) => row.id)))
await store.remove('read-board')
assert.deepEqual(publications, [['edit-board', 'plan-release']])
assert.deepEqual(store.answer('ui')[0].selected, ['read-board', 'export-report'])
assert.deepEqual(store.writes, [])
await store.upsertBy('team_preferences', {
  id: 'release-team',
  granted_actions: ['read-board', 'export-report', 'plan-release']
})
await assert.rejects(store.upsertBy('team_preferences', { id: 'release-team', granted_actions: ['invented'] }))
unsubscribe()
await store.dispose()
await writeFile(
  'multiselect/store-results.json',
  JSON.stringify(
    {
      passed: true,
      initialUntouchedDeletionPublished: true,
      removedSelectionRetainedWithoutWrite: true,
      unknownNewKeyRejected: true
    },
    null,
    2
  ) + '\n'
)
