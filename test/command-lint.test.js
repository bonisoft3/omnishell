import assert from "node:assert/strict";
import {lintCommandMachine} from "../interpreter/command-lint.js";

Deno.test('command completion follows relative targets, raised events and eventless entry', () => {
  const effect = {op: 'create', entity: 'jobs'};
  const check = (arrow, states) => lintCommandMachine({states: {flow: {initial:'idle', states: {
    idle: {on: {'command-run': arrow}}, ...states,
  }}}}, 'command-run', undefined);
  assert.throws(() => check('.saving', {saving: {after: {10: 'idle'}}}), /deferred work at flow.saving/);
  assert.throws(() => check({target: 'next', raise: 'save'}, {next: {on: {save: {actions:[{effect}]}}}}), /deferred work/);
  assert.throws(() => check('next', {next: {always:'done'}, done:{entry:{effect}}}), /deferred work/);
  assert.doesNotThrow(() => check(['next', {effect}], {next: {on: {unrelated: {effect}}}}));
  const inherited = {on: {'command-run': '.next'}, states: {group: {initial: 'idle',
    entry: {effect}, states: {idle: {}, next: {}}}}};
  assert.throws(() => lintCommandMachine(inherited, 'command-run', undefined), /deferred work/);
  assert.doesNotThrow(() => lintCommandMachine(inherited, 'command-run', {success:'group.next', failure:'group.idle'}));
});
