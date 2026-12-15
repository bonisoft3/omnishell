import {createAsyncOptions} from '@ui-sdk/core/async-options';

function boundedFilter(filter, limit) {
  return `${filter ? `${filter}&` : ''}limit=${limit + 1}`;
}

export function boundedRows(store, {table, filter = '', limit}, signal, message) {
  return async () => {
    signal.throwIfAborted();
    const rows = await store.query(table, 'id.asc', {filter: boundedFilter(filter, limit)});
    signal.throwIfAborted();
    if (rows.length > limit) throw Error(`${message} query exceeds declared bound`);
    return rows;
  };
}

export function boundedOptions(store, options, signal, map) {
  return createAsyncOptions(async () => (await boundedRows(store, options, signal, 'Option')()).map(map), {immediate: true});
}
