import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { ListBox, ListBoxItem, ListBoxSection, Header } from 'react-aria-components'
import { interpretScreen } from '../../../interpreter/screen.js'
import { replayEarlyGestures } from '../../../interpreter/early-replay.js'
import { createStore } from './store.js'
import program from './program.json' with { type: 'json' }
import actions from './actions.json' with { type: 'json' }
import handlers from './handlers.json' with { type: 'json' }
let handle, store, abort, root
window.start = async (mode, name = 'program') => {
  if (handle) {
    handle.stop()
    handle = null
  }
  abort?.abort()
  if (store) {
    await store.dispose()
    store = null
  }
  if (root) {
    root.unmount()
    root = null
  }
  const widget = name === 'actions' ? actions : program,
    mount = document.querySelector('main')
  mount.replaceChildren()
  if (mode === 'reference') {
    const writes = [],
      groups = [...new Set([...widget.options].sort((a, b) => a.order - b.order).map((item) => item.group))]
    function Reference() {
      const [selected, setSelected] = useState(widget.selected),
        [options, setOptions] = useState(widget.options)
      window.reference = {
        writes,
        admit: (keys) => flushSync(() => setSelected(keys)),
        change: (id, patch) =>
          flushSync(() => setOptions((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)))),
        remove: (id) => flushSync(() => setOptions((items) => items.filter((item) => item.id !== id)))
      }
      const sorted = [...options].sort((a, b) => a.order - b.order)
      return (
        <ListBox
          aria-label={widget.label}
          selectionMode={widget.selectionMode}
          selectionBehavior={widget.selectionBehavior}
          disabledBehavior="all"
          disabledKeys={options.filter((item) => item.disabled).map((item) => item.id)}
          selectedKeys={selected}
          onSelectionChange={(keys) => {
            const value = [...keys]
            writes.push({ id: widget.output.id, [widget.output.field]: value })
            setSelected(keys)
          }}
        >
          {groups.map((group) => (
            <ListBoxSection key={group} id={group}>
              <Header>{group}</Header>
              {sorted
                .filter((item) => item.group === group)
                .map((item) => (
                  <ListBoxItem key={item.id} id={item.id} textValue={item.label}>
                    {item.label}
                  </ListBoxItem>
                ))}
            </ListBoxSection>
          ))}
        </ListBox>
      )
    }
    root = createRoot(mount)
    flushSync(() => root.render(<Reference />))
    window.probe = {
      settle: async () => {},
      stop: async () => {
        root.unmount()
        root = null
      }
    }
    return
  }
  store = await createStore(widget)
  const route = {
    path: '/',
    screen: 'multi',
    files: { html: `${name}.html`, css: 'style.css', handlers: Object.keys(handlers) }
  }
  handle = await interpretScreen(
    mount,
    location.href,
    route,
    store,
    {},
    {
      tables: ['ui', ...widget.options.map((_, i) => `group${i}`), widget.output.entity],
      keys: {
        ui: 'id',
        [widget.output.entity]: 'id',
        ...Object.fromEntries(widget.options.map((_, i) => [`group${i}`, 'id']))
      },
      schema: {
        ui: {
          fields: [
            { name: 'phase', type: 'string', default: 'ready' },
            { name: 'active', type: 'string' },
            { name: 'anchor', type: 'string' },
            { name: 'current', type: 'string' }
          ]
        }
      },
      routes: [route]
    }
  )
  await replayEarlyGestures(document, () => handle.settle())
  abort = new AbortController()
  mount.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target.closest('[role=option]')) event.preventDefault()
    },
    { signal: abort.signal }
  )
  mount.addEventListener('click', () => mount.querySelector('#list').focus(), { capture: true, signal: abort.signal })
  window.probe = {
    store,
    settle: () => handle.settle(),
    stop: async () => {
      handle.stop()
      handle = null
      abort.abort()
      await store.dispose()
      store = null
    }
  }
}
window.ready = true
