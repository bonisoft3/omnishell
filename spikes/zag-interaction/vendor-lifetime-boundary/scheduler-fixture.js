import { VanillaMachine } from '@zag-js/vanilla';

window.checkScheduler = async () => {
  const delivered = [];
  const service = new VanillaMachine({
    initialState: () => 'idle',
    states: { idle: { on: { RECORD: { actions: ['record'] } } } },
    implementations: { actions: { record: ({ event }) => delivered.push(event.value) } },
  }, { id: 'scheduler-check' });
  service.start();
  service.send({ type: 'RECORD', value: 'superseded', replaces: 'draft' });
  service.send({ type: 'RECORD', value: 'latest', replaces: 'draft' });
  await Promise.resolve();
  const sameLifetime = [...delivered];
  service.send({ type: 'RECORD', value: 'stale' });
  service.stop();
  service.start();
  service.send({ type: 'RECORD', value: 'fresh' });
  await Promise.resolve();
  const restarted = [...delivered];
  service.stop();
  return { sameLifetime, restarted };
};
