const freeze = Object.freeze;

export function wrapFilter(filter) {
  if (typeof filter !== 'function') throw new TypeError('SDK filter must be a function');
  return function sdkFilter(item, query) {
    if (typeof item.value !== 'string' || typeof item.label !== 'string' || typeof query !== 'string' ||
      (item.disabled !== undefined && typeof item.disabled !== 'boolean') ||
      (item.keywords !== undefined && (!Array.isArray(item.keywords) || item.keywords.some(word => typeof word !== 'string')))) {
      throw new TypeError('SDK filter requires a string-keyed ListItem and string query');
    }
    const input = freeze({
      value: item.value,
      label: item.label,
      ...(item.disabled === undefined ? {} : {disabled: item.disabled}),
      ...(item.keywords === undefined ? {} : {keywords: freeze([...item.keywords])}),
    });
    const result = filter(input, query);
    if (typeof result !== 'boolean' && !(typeof result === 'number' && Number.isFinite(result))) {
      throw new TypeError('SDK filter must return a boolean or finite score');
    }
    return result;
  };
}
