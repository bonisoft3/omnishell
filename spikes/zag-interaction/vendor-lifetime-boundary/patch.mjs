import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
export const sourceHash = '2b0a41b066065181514cfe71df06a129ffdf6d38adf90e0d4c59d27326dae19c';
export function patchLifetime(source) {
  assert.equal(createHash('sha256').update(source).digest('hex'), sourceHash, 'Unexpected pinned vanilla source');
  const replace = (before, after) => {
    assert.equal(source.split(before).length, 2, 'Lifetime patch must match exactly once');
    source = source.replace(before, after);
  };
  replace('const key = event?.replaces;', 'const lifetime = this.replaceTracker;\n\t\t\tconst key = event?.replaces;');
  replace('if (!event) return;', 'if (!event || this.status !== MachineStatus.Started || lifetime !== this.replaceTracker) return;');
  replace('\tstop() {\n', '\tstop() {\n\t\tthis.status = MachineStatus.Stopped;\n\t\tthis.replaceTracker = createReplaceTracker();\n');
  replace('this.subscriptions = [];\n\t\tthis.status = MachineStatus.Stopped;', 'this.subscriptions = [];');
  return source;
}
