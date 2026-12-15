const allowed = new Set(['temporal-date','temporal-time']);
const registered = new Map();

export function registerControlCodec(name, codec) {
  if (!allowed.has(name)) throw Error(`Unreviewed control codec: ${name}`);
  if (registered.has(name)) throw Error(`Control codec already registered: ${name}`);
  if (!codec || typeof codec.accepts !== 'function' || typeof codec.validateConfig !== 'function') throw TypeError(`Invalid control codec: ${name}`);
  registered.set(name,Object.freeze({...codec}));
}

export function registeredControlCodec(name) {
  if (!allowed.has(name)) throw Error(`Unreviewed control codec: ${name}`);
  const codec = registered.get(name);
  if (!codec) throw Error(`Control codec entry not loaded: ${name}`);
  return codec;
}
