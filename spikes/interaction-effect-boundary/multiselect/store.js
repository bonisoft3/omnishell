import {
  createCollection,
  createLiveQueryCollection,
  localOnlyCollectionOptions,
  eq,
  toArray,
  BasicIndex,
  BTreeIndex
} from '@tanstack/db'
export async function createStore(widget) {
  const groupOrder = [...new Set([...widget.options].sort((a, b) => a.order - b.order).map((option) => option.group))]
  const collection = (initialData) =>
    createCollection(localOnlyCollectionOptions({ getKey: (row) => row.id, initialData }))
  const facts = collection(
      widget.options.map((option) => ({ ...option, owner: 'the', groupRank: groupOrder.indexOf(option.group) }))
    ),
    ui = collection([{ id: 'the', phase: 'ready', active: '', anchor: '', current: '' }]),
    bound = collection([{ id: 'the', selected: widget.selected }])
  for (const source of [ui, bound]) source.createIndex((row) => row.id, { indexType: BasicIndex })
  facts.createIndex((row) => row.owner, { indexType: BasicIndex })
  facts.createIndex((row) => row.order, { indexType: BTreeIndex })
  const joined = createLiveQueryCollection({
    query: (q) =>
      q
        .from({ ui })
        .join({ bound }, ({ ui, bound }) => eq(ui.id, bound.id), 'inner')
        .select(({ ui, bound }) => ({
          ...ui,
          selected: bound.selected,
          all: toArray(
            q
              .from({ option: facts })
              .where(({ option }) => eq(option.owner, ui.id))
              .orderBy(({ option }) => option.groupRank)
              .orderBy(({ option }) => option.order)
              .orderBy(({ option }) => option.id)
              .select(({ option }) => ({ ...option }))
          )
        }))
  })
  const enriched = createLiveQueryCollection({
    query: (q) =>
      q.from({ row: joined }).fn.select(({ row }) => ({ ...row, activeDom: row.active ? `option-${row.active}` : '' }))
  })
  const groups = [...new Set([...widget.options].sort((a, b) => a.order - b.order).map((option) => option.group))]
  const views = { ui: enriched }
  for (const [index, group] of groups.entries())
    views[`group${index}`] = createLiveQueryCollection({
      query: (q) =>
        q
          .from({ option: facts })
          .join({ bound }, ({ option, bound }) => eq(option.owner, bound.id), 'inner')
          .fn.where(({ option }) => option.group === group)
          .orderBy(({ option }) => option.groupRank)
          .orderBy(({ option }) => option.order)
          .orderBy(({ option }) => option.id)
          .fn.select(({ option, bound }) => ({ ...option, selected: bound.selected.includes(option.id) }))
    })
  const observations = Object.values(views).map((view) => view.subscribeChanges(() => {}))
  await Promise.all(Object.values(views).map((view) => view.preload()))
  let disposed = false
  const writes = []
  const validate = (selection, retained = []) => {
    if (
      !Array.isArray(selection) ||
      new Set(selection).size !== selection.length ||
      selection.some((id) => !facts.has(id) && !retained.includes(id))
    )
      throw Error('Invalid selection')
  }
  return {
    writes,
    answer(table) {
      if (disposed || !views[table]) throw Error('Unknown/disposed read')
      return views[table].toArray
    },
    async query(table) {
      return this.answer(table)
    },
    subscribe(table, fn) {
      const sub = views[table].subscribeChanges(fn, { includeInitialState: false })
      return () => sub.unsubscribe()
    },
    write(table, edits, _refused, onApplied) {
      if (disposed || table !== 'ui') throw Error('Invalid UI write')
      for (const edit of edits) {
        if (
          edit.key !== 'the' ||
          Object.keys(edit.row).some((key) => !['id', 'phase', 'active', 'anchor', 'current'].includes(key))
        )
          throw Error('Invalid UI columns')
        ui.update('the', (row) => Object.assign(row, edit.row))
      }
      onApplied?.()
      return Promise.resolve()
    },
    async upsertBy(table, values) {
      const output = widget.output
      if (
        disposed ||
        table !== output.entity ||
        values.id !== output.id ||
        Object.keys(values).sort().join() !== ['id', output.field].sort().join()
      )
        throw Error('Undeclared output')
      const previous = bound.get('the').selected
      validate(values[output.field], previous)
      if (values[output.field].some((id) => !previous.includes(id) && facts.get(id).disabled))
        throw Error('Disabled admission')
      writes.push(structuredClone(values))
      bound.update('the', (row) => {
        row.selected = values[output.field]
      })
    },
    async admit(selected) {
      validate(selected)
      bound.update('the', (row) => {
        row.selected = selected
      })
      ui.update('the', (row) => {
        row.anchor = ''
        row.current = ''
      })
    },
    async change(id, patch) {
      if (Object.keys(patch).some((key) => !['order', 'disabled', 'label'].includes(key)))
        throw Error('Invalid option update')
      facts.update(id, (row) => Object.assign(row, patch))
    },
    async remove(id) {
      facts.delete(id)
    },
    async dispose() {
      if (disposed) return
      disposed = true
      observations.forEach((sub) => sub.unsubscribe())
      await Promise.all([...Object.values(views), joined, ui, bound, facts].map((view) => view.cleanup()))
    }
  }
}
