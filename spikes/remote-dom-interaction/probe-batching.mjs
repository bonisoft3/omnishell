import assert from 'node:assert/strict';
import '@remote-dom/core/polyfill';
import {BatchingRemoteConnection} from '@remote-dom/core/elements';

const returned = Promise.resolve('method-result');
const connection = new BatchingRemoteConnection({mutate() {}, call() {return returned;}});
const actual = connection.call('node', 'focus');
console.log(JSON.stringify({expectedPromise: true, actualUndefined: actual === undefined}));
if (process.argv.includes('--assert')) assert.equal(actual, returned, 'Batching must preserve method results and rejection propagation');
