import assert from 'node:assert/strict';
import test from 'node:test';
import {createSession, sessionChart} from './machine.js';

const row = {id: 'countries'};
const event = {
  ADMIT: session => session.admit(row),
  COMMAND: session => session.command('toggle', 'atlas'),
  OUTPUT: session => session.output(['atlas']),
  DISPOSE: session => session.dispose(),
};
const effect = {admit: 'ADMIT', command: 'COMMAND', output: 'OUTPUT', dispose: 'DISPOSE'};

function transitionAction(state, type) {
  const transition = sessionChart.states[state].on[type];
  assert.ok(transition, `${state} must declare ${type}`);
  return transition.actions;
}

function sessionAt(state, effects) {
  const session = createSession({
    onAdmit: value => {
      if (state === 'failed') throw new Error('setup failed');
      effects.push(['ADMIT', value]);
    },
    onCommand: (name, value) => effects.push(['COMMAND', name, value]),
    onOutput: value => effects.push(['OUTPUT', value]),
    onDispose: () => effects.push(['DISPOSE']),
  });
  if (state === 'active') session.admit(row);
  if (state === 'disposed') { session.admit(row); session.dispose(); }
  if (state === 'failed') assert.throws(() => session.admit(row), /setup failed/);
  effects.length = 0;
  return session;
}

test('every public session event routes only to its declared action in each state', () => {
  for (const state of Object.keys(sessionChart.states)) {
    for (const type of Object.keys(event)) {
      const effects = [];
      const session = sessionAt(state, effects);
      const action = transitionAction(state, type);
      if (action in effect) {
        event[type](session);
        assert.deepEqual(effects.map(([kind]) => kind), [effect[action]], `${state} ${type}`);
      } else {
        assert.match(action, /^reject/);
        assert.throws(() => event[type](session), /outside active session/, `${state} ${type}`);
        assert.deepEqual(effects, [], `${state} ${type} must not reach a host callback`);
      }
    }
  }
});

test('every permitted callback failure escapes the command boundary', () => {
  for (const [name, invoke] of Object.entries({
    admit: session => session.admit(row),
    command: session => session.command('toggle', 'atlas'),
    output: session => session.output(['atlas']),
    dispose: session => session.dispose(),
  })) {
    const callbacks = {
      onAdmit: () => undefined,
      onCommand: () => undefined,
      onOutput: () => undefined,
      onDispose: () => undefined,
    };
    callbacks[`on${name[0].toUpperCase()}${name.slice(1)}`] = () => { throw new Error(`${name} callback failed`); };
    const session = createSession(callbacks);
    if (name !== 'admit') session.admit(row);
    assert.throws(() => invoke(session), new RegExp(`${name} callback failed`));
    assert.deepEqual(session.inspect(), {state: 'failed', stopped: true});
  }
});
