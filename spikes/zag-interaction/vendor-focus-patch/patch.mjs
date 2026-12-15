import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const sourceHash = 'febcc09a030e1efc12e9cb42916d8f2d6fbc3068125385af0c39c238445e61aa';
export function patchInitialFocus(source) {
  assert.equal(createHash('sha256').update(source).digest('hex'), sourceHash, 'Unexpected pinned combobox machine source');
  const replace = (before, after) => {
    assert.equal(source.split(before).length, 2, 'Patch must match exactly once');
    source = source.replace(before, after);
  };
  replace('\t\t\tfinalFocusFrame: AnimationFrame.create(),', '\t\t\tinitialFocusFrame: AnimationFrame.create(),\n\t\t\tfinalFocusFrame: AnimationFrame.create(),');
  replace('exit: ["cancelFinalFocus", "cancelHighlightFrame"],', 'exit: ["cancelInitialFocus", "cancelFinalFocus", "cancelHighlightFrame"],');
  replace('exit: ["cancelHighlightFrame"],', 'exit: ["cancelInitialFocus", "cancelHighlightFrame"],');
  replace(`\t\t\tsetInitialFocus({ scope }) {
\t\t\t\traf(() => {
\t\t\t\t\tfocusInputEl(scope);
\t\t\t\t});
\t\t\t},`, `\t\t\tsetInitialFocus({ scope, refs }) {
\t\t\t\tif (scope.isActiveElement(getInputEl(scope))) return;
\t\t\t\tconst activeElement = scope.getActiveElement();
\t\t\t\trefs.get("initialFocusFrame").request(() => {
\t\t\t\t\tif (scope.getActiveElement() !== activeElement) return;
\t\t\t\t\tfocusInputEl(scope);
\t\t\t\t});
\t\t\t},
\t\t\tcancelInitialFocus({ refs }) {
\t\t\t\trefs.get("initialFocusFrame").cancel();
\t\t\t},`);
  return source;
}

export const vanillaSourceHash = '2b0a41b066065181514cfe71df06a129ffdf6d38adf90e0d4c59d27326dae19c';
export function patchStoppedSend(source) {
  assert.equal(createHash('sha256').update(source).digest('hex'), vanillaSourceHash, 'Unexpected pinned vanilla machine source');
  const before = '\t\t\t\tif (!event) return;';
  assert.equal(source.split(before).length, 2, 'Lifecycle patch must match exactly once');
  return source.replace(before, '\t\t\t\tif (!event || this.status !== MachineStatus.Started) return;');
}
