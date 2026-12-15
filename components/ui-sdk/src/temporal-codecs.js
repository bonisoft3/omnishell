import {registerControlCodec} from './control-codecs.js';
import {dateInput} from '@ui-sdk/core/date-input';
import {timeInput} from '@ui-sdk/core/time-input';
import {partState} from '@ui-sdk/core/renderer';

import {temporalProfiles} from './temporal-profiles.js';
function inspect(family, value, config) {
  const primitive = family === 'date-input' ? dateInput : family === 'time-input' ? timeInput : undefined;
  if (!primitive) throw Error(`Unsupported temporal family: ${family}`);
  const instance = primitive({id:'temporal-validation',value,locale:config.locale,hourCycle:config['hour-cycle'],granularity:config.granularity,min:config.min,max:config.max,referenceDate:config['reference-date']});
  try {return {value:instance.api.getValue(),invalid:partState(instance.part('root',{})).invalid};}
  finally {instance.destroy();}
}

export function validateTemporalConfig(family, config) {
  const profile = temporalProfiles[family];
  if (!profile) throw Error(`Unsupported temporal family: ${family}`);
  for (const [key,rule] of Object.entries(profile.static)) {
    if (!(key in config)) continue;
    const value = config[key];
    if (rule.type === 'enum' ? !rule.values.includes(value) : typeof value !== rule.type) throw TypeError(`Invalid temporal ${key}`);
  }
  for (const key of Object.keys(config)) if (!profile.static[key]) throw Error(`Unsupported temporal field: ${key}`);
  if (!config.locale || Intl.DateTimeFormat.supportedLocalesOf([config.locale]).length !== 1) throw TypeError('Temporal input requires a supported explicit locale');
  if (![12,24].includes(config['hour-cycle']) || !profile.static.granularity.values.includes(config.granularity)) throw TypeError('Temporal input requires explicit hour-cycle and granularity');
  if (family === 'date-input') {
    const reference = config['reference-date'];
    if (typeof reference !== 'string' || inspect(family,reference,{...config,granularity:'day',min:undefined,max:undefined}).value !== reference) throw TypeError('Date input requires a canonical reference-date');
  }
  for (const key of ['min','max']) if (config[key] !== undefined) {
    const bound = config[key];
    const granularity = family === 'date-input' && /^\d{4}-\d{2}-\d{2}$/.test(bound) ? 'day' : config.granularity;
    if (inspect(family,bound,{...config,granularity,min:undefined,max:undefined}).value !== bound) throw TypeError(`Invalid temporal ${key}`);
  }
  if (config.min !== undefined && config.max !== undefined) {
    const dateOnly = family === 'date-input' && (config.min.length === 10 || config.max.length === 10);
    if ((dateOnly?config.min.slice(0,10):config.min) > (dateOnly?config.max.slice(0,10):config.max)) throw TypeError('Temporal min must not exceed max');
  }
  return config;
}

export function acceptsTemporalValue(family, value, config) {
  if (value !== null && typeof value !== 'string') return false;
  const result = inspect(family,value,config);
  return result.value === value && !result.invalid;
}

export function parseTemporalValue(family, serialized, config) {
  validateTemporalConfig(family,config);
  if (typeof serialized !== 'string') throw TypeError('Temporal value must be JSON text');
  const value = JSON.parse(serialized);
  if (!acceptsTemporalValue(family,value,config)) throw TypeError('Invalid temporal value');
  return value;
}

for (const [name,family] of [['temporal-date','date-input'],['temporal-time','time-input']]) {
  registerControlCodec(name,{
    accepts:(value,config)=>acceptsTemporalValue(family,value,config),
    validateConfig:config=>validateTemporalConfig(family,config),
  });
}
