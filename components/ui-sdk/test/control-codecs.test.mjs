import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registeredControlCodec,registerControlCodec} from '../src/control-codecs.js';

test('selected codecs require an explicit reviewed registration module',async()=>{
  assert.throws(()=>registeredControlCodec('author-callback'),/Unreviewed/);
  assert.throws(()=>registerControlCodec('author-callback',{}),/Unreviewed/);
  assert.throws(()=>registeredControlCodec('temporal-date'),/entry not loaded/);
  assert.throws(()=>registerControlCodec('temporal-date',{}),/Invalid control codec/);
  await import('../src/temporal-codecs.js');
  const codec=registeredControlCodec('temporal-date');
  const config={locale:'en-US','hour-cycle':24,granularity:'day','reference-date':'2024-02-29'};
  assert.equal(Object.isFrozen(codec),true);
  assert.equal(codec.accepts('2024-02-29',codec.validateConfig(config)),true);
  assert.equal(codec.accepts('2023-02-29',config),false);
  assert.throws(()=>registerControlCodec('temporal-date',codec),/already registered/);
});
