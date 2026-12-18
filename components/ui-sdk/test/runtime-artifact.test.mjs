import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';

test('checked-in browser artifact exports the package mount without spike imports', async () => {
  const runtime = await readFile(new URL('../runtime.js', import.meta.url), 'utf8');
  assert.match(runtime, /@ui-sdk\/core 0\.1\.0-beta\.26/);
  assert.match(runtime, /@ui-sdk\/web 0\.1\.0-beta\.26/);
  assert.match(runtime, /Apache License/);
  assert.match(runtime, /mountPackage/);
  assert.doesNotMatch(runtime, /spikes\/interaction-sessions/);
});
