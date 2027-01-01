import assert from 'node:assert/strict'
import * as path from 'node:path'
import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { addressRelease } from '../server/release-addresses.ts'

const installed = fileURLToPath(new URL('..', import.meta.url))
async function fixture(root: string, name: string) {
  const tree = path.join(root, name)
  await Deno.mkdir(path.join(tree, 'shell'), { recursive: true })
  await Deno.writeTextFile(path.join(tree, 'shell/index.html'), '<html><head></head><body><script type="module" src="/shell/boot.js"></script></body></html>')
  await Deno.writeTextFile(path.join(tree, 'shell/boot.js'), 'export const boot = true;')
  await Deno.writeTextFile(path.join(tree, 'shell/shell.json'), JSON.stringify({ routes: [] }))
  return tree
}
async function invoke(root: string, omni: string, request: unknown, result = path.join(root, 'result.json')) {
  const input = path.join(root, 'request.json')
  await Deno.writeTextFile(input, JSON.stringify(request))
  return await new Deno.Command(Deno.execPath(), {
    args: ['run', '--frozen', '--cached-only', '--lock', path.join(omni, 'server/deno.lock'), '--config', path.join(omni, 'server/deno.json'), '--allow-read', '--allow-write',
      path.join(omni, 'server/prepare.ts'), '--request', input, '--result', result],
    stdout: 'piped', stderr: 'piped',
  }).output()
}
Deno.test('file preparation preserves release bytes from a relocated installation without Pronto imports', async () => {
  const root = await Deno.makeTempDir({ prefix: 'prepare relocated ' })
  try {
    const omni = path.join(root, 'installed omnishell')
    await Deno.mkdir(omni)
    for (const entry of ['server', 'interpreter', 'components', 'load-shell.ts', 'render-documents.ts']) await cp(path.join(installed, entry), path.join(omni, entry), { recursive: true })
    const direct = await fixture(root, 'direct')
    const external = await fixture(root, 'external')
    const binding = { htmlSuffix: '.txt', iceServers: [{ urls: 'stun:example.invalid' }] }
    const expected = await addressRelease(direct, binding)
    const scripts = path.join(root, 'scripts.txt')
    const child = await invoke(root, omni, { version: 1, operation: 'finalize', tree: external, binding, scripts })
    assert.equal(child.code, 0, new TextDecoder().decode(child.stderr))
    assert.deepEqual(JSON.parse(await Deno.readTextFile(path.join(root, 'result.json'))), { version: 1, kind: 'prepared', release: expected })
    assert.equal(await Deno.readTextFile(scripts), expected.scripts.join(' '))
    for (const name of [...Object.values(expected.imports), '/shell/index.html']) {
      assert.deepEqual(await Deno.readFile(path.join(external, name)), await Deno.readFile(path.join(direct, name)), name)
    }
  } finally { await Deno.remove(root, { recursive: true }) }
})
Deno.test('invalid preparation contracts fail before changing assets or publishing a result', async () => {
  const root = await Deno.makeTempDir({ prefix: 'prepare-refusal-' })
  try {
    const tree = await fixture(root, 'assets')
    const before = await Deno.readTextFile(path.join(tree, 'shell/index.html'))
    const valid = { version: 1, operation: 'finalize', tree, binding: {} }
    for (const change of [
      { version: 2 }, { operation: 'unknown' }, { tree: 'relative' }, { unknown: true },
      { binding: { iceServers: [{ urls: [] }] } }, { binding: { htmlSuffix: '/escape' } },
      { binding: { unknown: true } }, { binding: { sourceMaps: 'public' } },
      { binding: { frames: ['http://insecure.example'] } }, { binding: { frames: ['https://example; script-src *'] } }, { binding: { frames: 'https://example' } },
      { previous: tree }, { previous: path.dirname(tree) },
      { scripts: path.join(tree, 'scripts') }, { scripts: path.join(root, 'request.json') }, { scripts: path.join(root, 'result.json') },
    ]) {
      const child = await invoke(root, installed, { ...valid, ...change })
      assert.notEqual(child.code, 0, JSON.stringify(change))
      await assert.rejects(() => Deno.stat(path.join(root, 'result.json')), Deno.errors.NotFound)
      assert.equal(await Deno.readTextFile(path.join(tree, 'shell/index.html')), before)
    }
    assert.notEqual((await invoke(root, installed, valid, path.join(tree, 'result.json'))).code, 0)
    await Deno.writeTextFile(path.join(root, 'result.json'), 'prior receipt')
    assert.notEqual((await invoke(root, installed, valid)).code, 0)
    assert.equal(await Deno.readTextFile(path.join(root, 'result.json')), 'prior receipt')
    assert.equal(await Deno.readTextFile(path.join(tree, 'shell/index.html')), before)
  } finally { await Deno.remove(root, { recursive: true }) }
})
Deno.test('preflight validates binding without creating the output tree', async () => {
  const root = await Deno.makeTempDir({ prefix: 'prepare-check-' })
  try {
    const tree = path.join(root, 'future-output')
    const binding = { iceServers: [], frames: ['https://realm.example'], sourceMaps: true }
    const child = await invoke(root, installed, { version: 1, operation: 'check', tree, binding })
    assert.equal(child.code, 0, new TextDecoder().decode(child.stderr))
    assert.deepEqual(JSON.parse(await Deno.readTextFile(path.join(root, 'result.json'))), { version: 1, kind: 'validated', binding })
    await assert.rejects(() => Deno.stat(tree), Deno.errors.NotFound)
  } finally { await Deno.remove(root, { recursive: true }) }
})

Deno.test('file preparation preserves native bridge identity and signed manifest bytes', async () => {
  const root = await Deno.makeTempDir({ prefix: 'prepare-native-' })
  try {
    const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
    const key = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey))
    const nativeBridge = 'ab'.repeat(32)
    const direct = await fixture(root, 'direct')
    const external = await fixture(root, 'external')
    await addressRelease(direct, { nativeBridge, ed25519PrivateKey: key })
    const child = await invoke(root, installed, {
      version: 1, operation: 'finalize', tree: external,
      binding: { nativeBridge, ed25519Pkcs8: btoa(String.fromCharCode(...key)) },
    })
    assert.equal(child.code, 0, new TextDecoder().decode(child.stderr))
    assert.equal(await Deno.readTextFile(path.join(external, 'shell/index.html')),
      await Deno.readTextFile(path.join(direct, 'shell/index.html')))
  } finally { await Deno.remove(root, { recursive: true }) }
})
