import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { appRenderer } from '../server/worker-document.ts'

Deno.test('native SSR refuses matched SPA and private routes before reading or streaming', async () => {
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame']
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const cfg = { tables: [], schema: {}, routes: [
    { path: '/match/:id/edit', screen: 'editor', ssr: 'spa', access: 'private' },
    { path: '/match/:id/score/edit', screen: 'score', ssr: 'spa' },
    { path: '/private/:id', screen: 'private', ssr: 'ssr', access: 'private' },
    { path: '/static/:id', screen: 'static', ssr: 'ssg' },
    { path: '/default/:id', screen: 'default' },
  ] }
  try {
    const render = appRenderer({ '/shell/index.html': '<html></html>', '/shell/shell.json': JSON.stringify(cfg) }, 'https://app.example')
    for (const path of ['/match/1/edit', '/match/1/score/edit', '/private/1', '/static/1', '/default/1']) {
      let streamed = false
      const result = await render(new Request(`https://app.example${path}`), {
        read() { throw new Error('ineligible route read the database') },
      }, { onHead: () => { streamed = true }, onChunk: () => { streamed = true } })
      assert.equal(result.status, 404)
      assert.equal(streamed, false)
    }
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

Deno.test('the entry home controls SSR eligibility at the root', async () => {
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame']
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  try {
    const cfg = { routes: [
      { path: '/', screen: 'public', ssr: 'ssr' },
      { path: '/account', screen: 'account', ssr: 'spa', access: 'private' },
    ] }
    const render = appRenderer({
      '/index.html': '<html></html>',
      '/shell/index.html': '<html data-home="account"></html>',
      '/shell/shell.json': JSON.stringify(cfg),
    }, 'https://app.example')
    for (const address of ['/', '/account']) {
      const result = await render(address, { read() { throw new Error('private screen attempted a read') } })
      assert.equal(result.status, 404)
    }
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

Deno.test('native SSR renders an app without locale configuration and preserves its declared language', async () => {
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame', '__mechaClient', '__prontoViews']
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const cfg = {
    app: 'Plain app', tables: [], schema: {},
    routes: [{ path: '/', screen: 'home', ssr: 'ssr', nav: { strip: false }, files: { html: 'home.html', css: 'home.css', handlers: [] } }],
  }
  try {
    const render = appRenderer({
      '/shell/shell.json': JSON.stringify(cfg),
      '/shell/index.html': '<html lang="en"><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
      '/home.html': '<section class="screen" data-screen="home"><h1>Welcome</h1></section>',
      '/home.css': 'h1 { color: black }',
    }, 'https://app.example')
    const result = await render(new Request('https://app.example/', { headers: { 'accept-language': 'pt-BR' } }), {
      read() { throw new Error('a static screen must not read the database') },
    })
    assert.equal(result.status, 200)
    const { document } = parseHTML(result.html)
    assert.equal(document.documentElement.lang, 'en')
    assert.equal(document.querySelector('[data-served] h1')?.textContent, 'Welcome')
    assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), 'https://app.example/')
    assert.equal(document.getElementById('pronto-reads'), null)
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

Deno.test('native SSR reads client flag defaults from its public snapshot', async () => {
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame', '__mechaClient', '__prontoViews']
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const cfg = {
    app: 'Flag app', flags: ['title'], tables: ['pronto_client_flags'], schema: {},
    routes: [{ path: '/', screen: 'home', ssr: 'ssr', nav: { strip: false }, files: { html: 'home.html', css: 'home.css', handlers: [] } }],
  }
  try {
    const render = appRenderer({
      '/shell/shell.json': JSON.stringify(cfg),
      '/shell/index.html': '<html lang="en"><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
      '/home.html': '<section class="screen" data-screen="home"><div data-live="flags"><h1 data-text="{title}"></h1></div></section>',
      '/home.css': 'h1 { color: black }',
    }, 'https://app.example')
    const unseeded = await render('https://app.example/', { async read() { return [] } })
    assert.equal(unseeded.status, 503)
    const result = await render(new Request('https://app.example/', { headers: { 'accept-language': 'pt-BR' } }), {
      async read(path) {
        assert.equal(path, '/pronto_client_flags?select=id,definition,evaluators')
        return [{ id: 'title', definition: { state: 'ENABLED', variants: { a: 'Welcome', b: 'Other' }, defaultVariant: 'a', targeting: 'b' }, evaluators: {} }]
      },
    })
    assert.equal(result.status, 200)
    const { document } = parseHTML(result.html)
    assert.equal(document.documentElement.lang, 'en')
    assert.equal(document.querySelector('[data-served] h1')?.textContent, 'Welcome')
    assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute('href'), 'https://app.example/')
    assert.equal(document.getElementById('pronto-reads'), null)
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

import { FIXTURE_CARRIERS } from '../interpreter/fixture-types.js'
import { stripProgressiveReads, takeProgressiveReads } from '../interpreter/data-sync.js'

Deno.test('native SSR embeds snapshot /crud reads in #pronto-reads and omits them on 404', async () => {
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame', '__mechaClient', '__prontoViews']
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const cfg = {
    app: 'Team app',
    tables: ['team'],
    carriers: FIXTURE_CARRIERS,
    schema: { team: { fields: [{ name: 'id', type: 'text' }, { name: 'name', type: 'text' }] } },
    routes: [{ path: '/team/:id', screen: 'team', ssr: 'ssr', states: ['loading', 'empty', 'populated', 'gone'], nav: { strip: false }, files: { html: 'team.html', css: 'team.css', handlers: [] } }],
  }
  try {
    const render = appRenderer({
      '/shell/shell.json': JSON.stringify(cfg),
      '/shell/index.html': '<html lang="en"><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
      '/team.html': '<section class="screen" data-screen="team"><div data-live="team" data-filter="id=eq.{param.id}" data-empty="Not found"><h1 data-text="{name}"></h1></div></section>',
      '/team.css': 'h1 { color: black }',
    }, 'https://app.example')
    const ok = await render(new Request('https://app.example/team/fla'), {
      async read(path) {
        assert.equal(path, '/team?select=*&id=eq.fla')
        return [{ id: 'fla', name: 'Flamengo' }]
      },
    })
    assert.equal(ok.status, 200)
    const { document } = parseHTML(ok.html)
    assert.equal(document.querySelector('[data-served] h1')?.textContent, 'Flamengo')
    const reads = JSON.parse(document.getElementById('pronto-reads')?.textContent ?? '{}')
    assert.deepEqual(JSON.parse(reads['/crud/team?select=*&id=eq.fla']), [{ id: 'fla', name: 'Flamengo' }])

    const missing = await render(new Request('https://app.example/team/unknown'), {
      async read() { return [] },
    })
    assert.equal(missing.status, 404)
    assert.equal(parseHTML(missing.html).document.getElementById('pronto-reads'), null)
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

Deno.test('native SSR streams top-down chunks and progressive prefetch reads before nested regions settle', async () => {
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame', '__mechaClient', '__prontoViews']
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const cfg = {
    app: 'Team app',
    tables: ['team', 'match'],
    carriers: FIXTURE_CARRIERS,
    schema: {
      team: { fields: [{ name: 'id', type: 'text' }, { name: 'name', type: 'text' }] },
      match: { fields: [{ name: 'id', type: 'text' }, { name: 'team_id', type: 'text' }, { name: 'score', type: 'text' }] },
    },
    routes: [{ path: '/team/:id', screen: 'team', ssr: 'ssr', states: ['loading', 'empty', 'populated', 'gone'], nav: { strip: false }, files: { html: 'team.html', css: 'team.css', handlers: [] } }],
  }
  try {
    const render = appRenderer({
      '/shell/shell.json': JSON.stringify(cfg),
      '/shell/index.html': '<html lang="en"><head><style>div > h1 { color: black }</style></head><body><main id="app"></main><script>window.__ok = 1 < 2 && true</script><script type="module" src="./boot.js"></script></body></html>',
      '/team.html': '<section class="screen" data-screen="team"><div data-live="team" data-filter="id=eq.{param.id}" data-empty="Not found"><h1 data-text="{name}"></h1><ul data-live="match" data-filter="team_id=eq.{id}" data-empty="No matches"><template data-item><li class="match-row" data-text="{score}"></li></template></ul></div></section>',
      '/team.css': 'h1 { color: black }',
    }, 'https://app.example')

    let releaseMatches!: (rows: unknown[]) => void
    const matchesGate = new Promise<unknown[]>(resolve => { releaseMatches = resolve })
    const chunks: string[] = []
    const statuses: number[] = []
    const progressiveBatches: Map<string, string>[] = []
    let scanBuf = ''

    const renderPromise = render(
      new Request('https://app.example/team/fla', { headers: { 'X-Pronto-Prefetch': '1' } }),
      {
        async read(path) {
          if (path.startsWith('/team?')) return [{ id: 'fla', name: 'Flamengo' }]
          if (path.startsWith('/match?')) return await matchesGate
          return []
        },
      },
      {
        onHead: ({ status }) => { statuses.push(status) },
        onChunk: chunk => {
          chunks.push(chunk)
          const taken = takeProgressiveReads(scanBuf + chunk)
          scanBuf = taken.rest
          if (taken.reads.size) progressiveBatches.push(taken.reads)
        },
      },
    )

    for (let i = 0; i < 20 && chunks.length === 0; i++) {
      await new Promise(r => setTimeout(r, 5))
    }
    assert.deepEqual(statuses, [200])
    assert.equal(chunks.length >= 1, true, 'head and top-level team region must stream before nested match read resolves')
    const earlyHtml = chunks.join('')
    assert.equal(earlyHtml.includes('div > h1 { color: black }'), true, 'raw style text must not HTML-escape >')
    assert.equal(earlyHtml.includes('>Flamengo</h1>'), true)
    assert.equal(earlyHtml.includes('2x0'), false)
    assert.equal(progressiveBatches.length, 1)
    assert.deepEqual(JSON.parse(progressiveBatches[0].get('/crud/team?select=*&id=eq.fla')!), [{ id: 'fla', name: 'Flamengo' }])

    releaseMatches([{ id: 'm1', team_id: 'fla', score: '2x0' }])
    const final = await renderPromise
    assert.equal(final.status, 200)
    assert.equal(stripProgressiveReads(chunks.join('')), final.html)
    assert.equal(final.html.includes('window.__ok = 1 < 2 && true'), true, 'raw script text must not HTML-escape < or &')
    assert.equal(final.html.includes('2x0'), true)
    assert.equal(progressiveBatches.length, 2)
    assert.deepEqual(JSON.parse(progressiveBatches[1].get('/crud/match?select=*&team_id=eq.fla')!), [{ id: 'm1', team_id: 'fla', score: '2x0' }])

    // A nested h1[data-live] inside a parent data-live region must not deadlock headFlushed.
    const nestedH1Render = appRenderer({
      '/shell/shell.json': JSON.stringify(cfg),
      '/shell/index.html': '<html lang="en"><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
      '/team.html': '<section class="screen" data-screen="team"><div data-live="team" data-filter="id=eq.{param.id}" data-empty="Not found"><h1 data-live="match" data-filter="team_id=eq.{id}"><template data-item><span data-text="{score}"></span></template></h1></div></section>',
      '/team.css': 'h1 { color: black }',
    }, 'https://app.example')
    const nestedResult = await nestedH1Render(
      new Request('https://app.example/team/fla'),
      {
        async read(path) {
          if (path.startsWith('/team?')) return [{ id: 'fla', name: 'Flamengo' }]
          if (path.startsWith('/match?')) return [{ id: 'm1', team_id: 'fla', score: '2x0' }]
          return []
        },
      },
      { onHead: () => {}, onChunk: () => {} },
    )
    assert.equal(nestedResult.status, 200)
    assert.equal(nestedResult.html.includes('2x0'), true)

    // A 404 render during streaming reports { status: 404, gone: true } to onHead and emits the 404 HTML without #pronto-reads.
    const goneHead: { status: number; gone: boolean }[] = []
    const goneChunks: string[] = []
    const goneResult = await render(
      new Request('https://app.example/team/missing'),
      { async read() { return [] } },
      {
        onHead: info => { goneHead.push(info) },
        onChunk: chunk => { goneChunks.push(chunk) },
      },
    )
    assert.equal(goneResult.status, 404)
    assert.deepEqual(goneHead, [{ status: 404, gone: true }])
    assert.equal(goneChunks.join(''), goneResult.html)
    assert.equal(goneResult.html.includes('id="pronto-reads"'), false)

    // A failed top-level snapshot read during streaming rejects before onHead or onChunk is called.
    let headCalled = false
    let chunkCalled = false
    await assert.rejects(
      () =>
        render(
          new Request('https://app.example/team/fla'),
          {
            async read() {
              throw new Error('database snapshot failed')
            },
          },
          {
            onHead: () => { headCalled = true },
            onChunk: () => { chunkCalled = true },
          },
        ),
      /database snapshot failed/,
    )
    assert.equal(headCalled, false)
    assert.equal(chunkCalled, false)

    // When a nested region's snapshot read fails after the parent region has streamed,
    // streamDocument rejects immediately rather than hanging on _prontoOwnReady.
    await assert.rejects(
      () =>
        render(
          new Request('https://app.example/team/fla'),
          {
            async read(path) {
              if (path.startsWith('/team?')) return [{ id: 'fla', name: 'Flamengo' }]
              throw new Error('nested match read failed')
            },
          },
          { onHead: () => {}, onChunk: () => {} },
        ),
      /nested match read failed/,
    )

    // When a screen has a data-on-mutation fold that writes another region's table,
    // streamDocument holds streaming until derivations settle so the streamed HTML matches final.html.
    const foldCfg = {
      ...cfg,
      routes: [
        {
          path: '/fold',
          screen: 'fold',
          title: 'Fold',
          ssr: 'ssr',
          nav: { strip: false },
          files: {
            html: './fold.html',
            css: './team.css',
            handlers: ['./copy-fold.js'],
          },
        },
      ],
      tables: ['team', 'match'],
      local: { match: 'tab' },
      schema: {
        team: { fields: [{ name: 'id', type: 'string' }, { name: 'name', type: 'string' }] },
        match: { fields: [{ name: 'id', type: 'string' }, { name: 'team_id', type: 'string' }, { name: 'score', type: 'string' }] },
      },
    }
    const foldAssets = {
      '/shell/shell.json': JSON.stringify(foldCfg),
      '/shell/index.html': '<html lang="en"><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
      '/fold.html': '<section class="screen" data-screen="fold"><ul data-live="match"><template data-item><li data-text="{score}"></li></template></ul><div data-live="team" data-on-mutation="copy-fold" data-reads="team,match"><template data-item><span data-text="{name}"></span></template></div></section>',
      '/team.css': 'h1 { color: black }',
      '/copy-fold.js': 'const reduce = ({ context }) => context.rows.match.some((r) => r.id === "m-fla") ? { updates: [] } : { updates: context.rows.team.map((r) => ({ op: "put", entity: "match", id: "m-" + r.id, row: { team_id: r.id, score: "folded-" + r.name } })) }; reduce;',
    }
    const foldRender = appRenderer(foldAssets, 'https://app.example')
    const foldChunks: string[] = []
    const foldResult = await foldRender(
      new Request('https://app.example/fold'),
      {
        async read(path) {
          if (path.startsWith('/team?')) return [{ id: 'fla', name: 'Flamengo' }]
          return []
        },
      },
      { onHead: () => {}, onChunk: (c) => foldChunks.push(c) },
    )
    assert.equal(foldResult.status, 200)
    assert.equal(foldResult.html.includes('folded-Flamengo'), true)
    assert.equal(foldChunks.join(''), foldResult.html)

    const declaredAssets = { ...foldAssets,
      '/fold.html': foldAssets['/fold.html'].replace('data-on-mutation="copy-fold"', 'data-on-mutation="copy-fold" data-mutation-writes="match"'),
    }
    const declaredRender = appRenderer(declaredAssets, 'https://app.example')
    const declaredChunks: string[] = []
    const declaredResult = await declaredRender(new Request('https://app.example/fold'), {
      async read(path) { return path.startsWith('/team?') ? [{ id: 'fla', name: 'Flamengo' }] : [] },
    }, { onHead: () => {}, onChunk: (chunk) => declaredChunks.push(chunk) })
    assert.equal(declaredResult.html.includes('folded-Flamengo'), true)
    assert.equal(declaredChunks.join(''), declaredResult.html)
    const refusedRender = appRenderer({ ...declaredAssets,
      '/fold.html': declaredAssets['/fold.html'].replace('data-mutation-writes="match"', 'data-mutation-writes=""'),
    }, 'https://app.example')
    await assert.rejects(() => refusedRender(new Request('https://app.example/fold'), {
      async read(path) { return path.startsWith('/team?') ? [{ id: 'fla', name: 'Flamengo' }] : [] },
    }), /undeclared table: match/)



    const prefixCfg = { ...cfg, local: { summary: 'tab' },
      schema: { ...cfg.schema, summary: { fields: [{ name: 'id', type: 'text' }, { name: 'score', type: 'text' }] } },
      routes: [{ path: '/prefix', screen: 'prefix', ssr: 'ssr', streamMutationPrefix: true,
        nav: { strip: false }, files: { html: './prefix.html', css: './team.css', handlers: ['./summary.js'] } }],
    }
    const prefixMarkup = '<section class="screen" data-screen="prefix"><div data-live="team"><h1 data-text="{name}"></h1><div data-live="summary"><template data-item><p data-text="{score}"></p></template></div><div data-live="match" data-on-mutation="summary" data-mutation-writes="summary" data-read-summary="summary"><template data-item><span data-text="{score}"></span></template></div></div></section>'
    for (const known of [true, false]) {
      let release!: (rows: unknown[]) => void
      const gate = new Promise<unknown[]>(resolve => { release = resolve })
      let acquired!: () => void
      const asked = new Promise<void>(resolve => { acquired = resolve })
      const prefixChunks: string[] = []
      const prefixRender = appRenderer({
        '/shell/shell.json': JSON.stringify(prefixCfg),
        '/shell/index.html': foldAssets['/shell/index.html'], '/team.css': foldAssets['/team.css'],
        '/prefix.html': known ? prefixMarkup : prefixMarkup.replace(' data-mutation-writes="summary"', ''),
        '/summary.js': '({context}) => context.rows.summary.length ? {updates: []} : {updates: context.items.map(row => ({op: "put", entity: "summary", id: row.id, row: {score: "folded-" + row.score}}))}',
      }, 'https://app.example')
      const pending = prefixRender(new Request('https://app.example/prefix'), {
        async read(path) {
          if (path.startsWith('/team?')) return [{id: 'fla', name: 'Flamengo'}]
          if (path.startsWith('/match?')) { acquired(); return await gate }
          return []
        },
      }, { onHead: () => {}, onChunk: chunk => prefixChunks.push(chunk) })
      try {
        await asked
        const deadline = performance.now() + (known ? 3000 : 30)
        while (performance.now() < deadline && !prefixChunks.join('').includes('>Flamengo</h1>')) await new Promise(r => setTimeout(r, 5))
        assert.equal(prefixChunks.join('').includes('>Flamengo</h1>'), known)
        assert.equal(prefixChunks.join('').includes('folded-'), false)
      } finally {
        release([{id: 'm1', score: '2x0'}])
      }
      const completed = await pending
      assert.equal(completed.html.includes('folded-2x0'), true)
      assert.equal(prefixChunks.join(''), completed.html)
      const buffered = await prefixRender(new Request('https://app.example/prefix'), {
        async read(path) {
          if (path.startsWith('/team?')) return [{id: 'fla', name: 'Flamengo'}]
          if (path.startsWith('/match?')) return [{id: 'm1', score: '2x0'}]
          return []
        },
      })
      assert.equal(completed.html, buffered.html)

    }

    // Role source strings evaluated without pre-compiled factories must not leak module-level `let` state across renders.
    const statefulFoldRender = appRenderer({
      '/shell/shell.json': JSON.stringify(foldCfg),
      '/shell/index.html': '<html lang="en"><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>',
      '/fold.html': '<section class="screen" data-screen="fold"><ul data-live="match"><template data-item><li data-text="{score}"></li></template></ul><div data-live="team" data-on-mutation="copy-fold" data-reads="team,match"><template data-item><span data-text="{name}"></span></template></div></section>',
      '/team.css': 'h1 { color: black }',
      '/copy-fold.js': 'let seen = false; const reduce = ({ context }) => { if (seen || context.rows.match.some((r) => r.id === "m-fla")) return { updates: [] }; seen = true; return { updates: context.rows.team.map((r) => ({ op: "put", entity: "match", id: "m-" + r.id, row: { team_id: r.id, score: "once-" + r.name } })) }; }; reduce;',
    }, 'https://app.example')
    const firstStateful = await statefulFoldRender(new Request('https://app.example/fold'), {
      async read(path) { return path.startsWith('/team?') ? [{ id: 'fla', name: 'Flamengo' }] : [] },
    })
    const secondStateful = await statefulFoldRender(new Request('https://app.example/fold'), {
      async read(path) { return path.startsWith('/team?') ? [{ id: 'fla', name: 'Flamengo' }] : [] },
    })
    assert.equal(firstStateful.html.includes('once-Flamengo'), true)
    assert.equal(secondStateful.html.includes('once-Flamengo'), true)

    // Content-addressed #pronto-assets paths resolve against canonical asset keys without duplicating _immutable-* entries in assets.json.
    const immutableRender = appRenderer({
      '/shell/shell.json': JSON.stringify(cfg),
      '/shell/index.html': `<html lang="en"><head></head><body><main id="app"></main><script id="pronto-assets" type="application/json">${JSON.stringify({ imports: { '/team.html': '/_immutable-1234abcd-team.html.txt', '/team.css': '/_immutable-5678ef01-team.css' } })}</script><script type="module" src="./boot.js"></script></body></html>`,
      '/team.html': '<section class="screen" data-screen="team"><div data-live="team" data-filter="id=eq.{param.id}" data-empty="Not found"><h1 data-text="{name}"></h1></div></section>',
      '/team.css': 'h1 { color: black }',
    }, 'https://app.example')
    const immutableResult = await immutableRender(new Request('https://app.example/team/fla'), {
      async read() { return [{ id: 'fla', name: 'Flamengo' }] },
    })
    assert.equal(immutableResult.status, 200)
    assert.equal(immutableResult.html.includes('>Flamengo</h1>'), true)
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
