import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { appRenderer } from '../server/worker-document.ts'
import { loadShell } from '../load-shell.ts'

Deno.test('Golaberto team and player stream their heading before delayed reads settle', async () => {
  const root = new URL('../../../apps/golaberto/', import.meta.url)
  const assets: Record<string, string> = {}
  async function collect(dir: string) {
    for await (const entry of Deno.readDir(new URL(dir, root))) {
      const name = `${dir}${entry.name}`
      if (entry.isDirectory) await collect(name + '/')
      else if (/\.(json|js|html|css)$/.test(name)) assets['/' + name] = await Deno.readTextFile(new URL(name, root))
    }
  }
  await collect('shell/')
  await collect('messages/')
  assets['/shell/index.html'] = await Deno.readTextFile(new URL('shell/index.html', root))
  const cfg = await loadShell(root, { inlineSeed: false }) as {
    routes: Array<{ screen: string; streamMutationPrefix?: boolean }>
    schema: Record<string, { fields: Array<{ name: string }> }>
  }
  assets['/shell/shell.json'] = JSON.stringify(cfg)
  // Exercise emitted opt-ins, rather than changing route configuration in the test.
  for (const screen of ['equipe', 'jogador']) assert.equal(cfg.routes.find((r) => r.screen === screen)?.streamMutationPrefix, true)
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame', '__mechaClient', '__prontoViews']
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  try {
    for (const scenario of [
      {path: '/equipe/arsenal', table: 'team', title: 'Arsenal', gate: 'team_rating_chart'},
      {path: '/jogador/j-bellingham', table: 'player_directory', title: 'Jude Bellingham', gate: 'player_stat'},
    ]) {
      const render = appRenderer(assets, 'https://app.example')
      const chunks: string[] = []
      const gate = Promise.withResolvers<void>()
      const requested = Promise.withResolvers<void>()
      const row = {...Object.fromEntries(cfg.schema[scenario.table].fields.map((f: {name: string}) => [f.name, null])), id: '00000000-0000-0000-0000-000000000001', slug: scenario.path.split('/').at(-1), name: scenario.title, full_name: scenario.title, latest_team_id: '00000000-0000-0000-0000-000000000002'}
      const empty = (table: string) => Object.fromEntries(cfg.schema[table].fields.map((f: {name: string}) => [f.name, null]))
      const read = async (path: string) => {
        if (path.startsWith('/' + scenario.table + '?')) return [row]
        if (path.startsWith('/team_rating_chart?')) return [{id: 'chart', team_id: row.id, period: '1y', series_json: '{}'}]
        const url = new URL(path, 'https://app.example')
        if (url.pathname === '/player_stat' && url.searchParams.get('select')?.startsWith('*') && !Number(url.searchParams.get('offset'))) {
          return [{...empty('player_stat'), id: 'stat', player_id: row.id, player_name: row.name, team_name: 'Real Madrid', championship_name: 'League',
            player: {...empty('player'), full_name: row.name, slug: row.slug}, team: {...empty('team'), slug: 'real-madrid'},
            championship: {...empty('championship'), season: '2026', slug: 'league'}, played: 1, minutes: 90, goals: 1}]
        }
        return []
      }
      const rendering = render(scenario.path, {async read(path) {
        if (path.startsWith('/' + scenario.gate + '?')) { requested.resolve(); await gate.promise }
        return read(path)
      }}, {onChunk: chunk => chunks.push(chunk)})
      // A failed render must reject the wait, not strand the test at the gate.
      const fail = rendering.then(() => { throw new Error('render completed without reaching delayed read') })
      try {
        await Promise.race([requested.promise, fail])
        const hasHeading = () => parseHTML(chunks.join('')).document.querySelector('h1')?.textContent.includes(scenario.title) === true
        const until = Date.now() + 3000
        while (!hasHeading() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5))
        assert(hasHeading(), scenario.path + ' did not stream its heading')
        assert(!chunks.join('').includes('</body>'))
        if (scenario.table === 'player_directory') assert(!chunks.join('').includes('Real Madrid'))
      } finally { gate.resolve() }
      const streamed = await rendering
      const buffered = await render(scenario.path, {read})
      assert.equal(streamed.status, 200)
      // Normalize equivalent SVG empty-element spellings from the streaming serializer.
      assert.equal(parseHTML(chunks.join('')).document.toString(), parseHTML(streamed.html).document.toString())
      const left = parseHTML(streamed.html).document
      if (scenario.table === 'player_directory') {
        const stats = left.querySelector('tbody[data-live="player_stat"] tr')
        assert(stats && stats.textContent.includes('Real Madrid'), 'the delayed season row must reach the document')
        assert(Array.from(stats.querySelectorAll('td')).some(cell => cell.textContent.trim() === '90'), 'minutes played')
      }
      const right = parseHTML(buffered.html).document
      assert.deepEqual(JSON.parse(left.getElementById('pronto-reads')!.textContent), JSON.parse(right.getElementById('pronto-reads')!.textContent))
      left.getElementById('pronto-reads')!.remove()
      right.getElementById('pronto-reads')!.remove()
      assert.equal(left.toString(), right.toString())
    }
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
