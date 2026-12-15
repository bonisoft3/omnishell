import {createActor, createMachine} from '../../../interpreter/vendor/xstate.js';

export const sessionChart = {
  id: 'stately-list-session',
  initial: 'unadmitted',
  states: {
    unadmitted: {
      on: {
        ADMIT: {target: 'active', actions: 'admit'},
        COMMAND: {actions: 'rejectCommand'},
        OUTPUT: {actions: 'rejectOutput'},
        DISPOSE: {target: 'disposed', actions: 'dispose'},
        FAIL: 'failed',
      },
    },
    active: {
      on: {
        ADMIT: {actions: 'admit'},
        COMMAND: {actions: 'command'},
        OUTPUT: {actions: 'output'},
        DISPOSE: {target: 'disposed', actions: 'dispose'},
        FAIL: 'failed',
      },
    },
    disposed: {
      on: {
        ADMIT: {actions: 'rejectAdmit'},
        COMMAND: {actions: 'rejectCommand'},
        OUTPUT: {actions: 'rejectOutput'},
        DISPOSE: {actions: 'rejectDispose'},
        FAIL: 'failed',
      },
    },
    failed: {
      on: {
        ADMIT: {actions: 'rejectAdmit'},
        COMMAND: {actions: 'rejectCommand'},
        OUTPUT: {actions: 'rejectOutput'},
        DISPOSE: {actions: 'rejectDispose'},
      },
    },
  },
};

export function createSession({onAdmit, onCommand, onOutput, onDispose}) {
  let failure;
  let fatal;
  const action = callback => args => {
    try {
      callback(args.event);
    } catch (error) {
      failure = error;
      fatal = true;
    }
  };
  const reject = message => () => { failure = new Error(message); fatal = false; };
  const actor = createActor(createMachine(sessionChart).provide({actions: {
    admit: action(event => onAdmit(event.row)),
    command: action(event => onCommand(event.name, event.value)),
    output: action(event => onOutput(event.selection)),
    dispose: action(() => onDispose()),
    rejectAdmit: reject('Admission outside active session'),
    rejectCommand: reject('Command outside active session'),
    rejectOutput: reject('Selection output outside active session'),
    rejectDispose: reject('Disposal outside active session'),
  }})).start();
  const send = event => {
    failure = undefined;
    fatal = false;
    actor.send(event);
    if (failure) {
      const error = failure;
      const failed = fatal;
      failure = undefined;
      fatal = false;
      if (failed) actor.send({type: 'FAIL'});
      throw error;
    }
    const snapshot = actor.getSnapshot();
    if (snapshot.status === 'error') throw snapshot.error;
  };
  return {
    admit: row => send({type: 'ADMIT', row}),
    command: (name, value) => send({type: 'COMMAND', name, value}),
    output: selection => send({type: 'OUTPUT', selection}),
    dispose: () => send({type: 'DISPOSE'}),
    inspect: () => ({state: actor.getSnapshot().value, stopped: ['disposed', 'failed'].includes(actor.getSnapshot().value)}),
  };
}
