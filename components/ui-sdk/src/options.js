import {createAsyncOptions} from '@ui-sdk/core/async-options';

function withLimit(filter, limit) {
  return `${filter ? `${filter}&` : ''}limit=${limit}`;
}

export function resolveOptionFilter({filter = '', limit, overflow = 'truncate', resolveFilter}) {
  const baseFilter = resolveFilter ? resolveFilter() : filter;
  if (limit === undefined) return baseFilter;
  return withLimit(baseFilter, overflow === 'error' ? limit + 1 : limit);
}

export function queryRows(store, {table, filter = '', order = null, limit, overflow = 'truncate', resolveFilter}, signal, message = 'Option') {
  return async () => {
    signal.throwIfAborted();
    const effectiveFilter = resolveOptionFilter({filter, limit, overflow, resolveFilter});
    const rows = await store.query(table, order ?? null, effectiveFilter ? {filter: effectiveFilter} : {}, signal);
    signal.throwIfAborted();
    if (limit !== undefined && overflow === 'error' && rows.length > limit) {
      throw Error(`${message} query exceeds declared bound`);
    }
    return rows;
  };
}

export function queryOptions(store, options, signal, map, {immediate = true} = {}) {
  return createAsyncOptions(async (_query, ctx) => {
    const requestSignal = ctx?.signal ? AbortSignal.any([signal, ctx.signal]) : signal;
    return (await queryRows(store, options, requestSignal, 'Option')()).map(map);
  }, {immediate});
}

export function boundedRows(store, options, signal, message) {
  return queryRows(store, {...options, order: 'id.asc', overflow: 'error'}, signal, message);
}

export function boundedOptions(store, options, signal, map) {
  return queryOptions(store, {...options, order: 'id.asc', overflow: 'error'}, signal, map);
}
