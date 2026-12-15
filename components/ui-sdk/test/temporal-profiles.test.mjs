import assert from 'node:assert/strict';
import {test} from 'node:test';
import {temporalProfiles} from '../src/temporal-profiles.js';
import {parseTemporalValue,validateTemporalConfig} from '../src/temporal-codecs.js';
const date={locale:'en-US','hour-cycle':24,granularity:'day','reference-date':'2024-02-29'};
const time={locale:'en-US','hour-cycle':24,granularity:'minute'};

test('temporal values must round-trip the public SDK without normalization',()=>{
  for(const value of [null,'0001-01-01','2024-02-29','9999-12-31'])assert.equal(parseTemporalValue('date-input',JSON.stringify(value),date),value);
  for(const value of ['0000-01-01','2023-02-29','2024-04-31','2024-13-01','2024-00-01','2024-01-00','2024-01-32','2024-02-29T00:00','2024-2-29','',true,3])assert.throws(()=>parseTemporalValue('date-input',JSON.stringify(value),date),/Invalid temporal/);
  for(const value of [null,'00:00','23:59'])assert.equal(parseTemporalValue('time-input',JSON.stringify(value),time),value);
  for(const value of ['24:00','12:60','12:30:01','12:30:00','2024-02-29T12:30','1:30','',false])assert.throws(()=>parseTemporalValue('time-input',JSON.stringify(value),time),/Invalid temporal/);
  assert.equal(parseTemporalValue('date-input','"2024-02-29T23:59:59"',{...date,granularity:'second'}),'2024-02-29T23:59:59');
  assert.throws(()=>parseTemporalValue('date-input','"2024-02-29T23:59:59.123"',{...date,granularity:'second'}),/Invalid temporal/);
  assert.throws(()=>parseTemporalValue('date-input','"2024-02-29"',{...date,granularity:'minute'}),/Invalid temporal/);
  assert.equal(parseTemporalValue('time-input','"12:00"',{...time,granularity:'hour'}),'12:00');
  assert.throws(()=>parseTemporalValue('time-input','"12:01"',{...time,granularity:'hour'}),/Invalid temporal/);
});

test('temporal configuration cannot silently drop malformed bounds, locale, precision, or reference date',()=>{
  for(const family of Object.keys(temporalProfiles)) {
    const config=family==='date-input'?date:time;
    for(const key of ['locale','hour-cycle','granularity',...(family==='date-input'?['reference-date']:[])])assert.throws(()=>validateTemporalConfig(family,Object.fromEntries(Object.entries(config).filter(([name])=>name!==key))));
    for(const invalid of [{locale:'xx-XX'},{'hour-cycle':13},{granularity:'millisecond'},{min:'invalid'},{max:'invalid'},{controller:'callback'}])assert.throws(()=>validateTemporalConfig(family,{...config,...invalid}));
  }
  assert.throws(()=>validateTemporalConfig('date-input',{...date,'reference-date':'2023-02-29'}),/reference-date/);
  assert.throws(()=>validateTemporalConfig('date-input',{...date,min:'2024-03-01',max:'2024-02-29'}),/min must not exceed max/);
  assert.throws(()=>parseTemporalValue('date-input','"2024-02-29"',{...date,min:'2024-03-01'}),/Invalid temporal/);
  assert.throws(()=>parseTemporalValue('time-input','"12:30"',{...time,max:'12:29'}),/Invalid temporal/);
  assert.equal(parseTemporalValue('date-input','"2024-02-29T23:59"',{...date,granularity:'minute',max:'2024-02-29'}),'2024-02-29T23:59');
  assert.deepEqual(temporalProfiles['date-input'].dom.opaque,[{templates:'static'}]);
});
