import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = Deno.args.find(arg => !arg.startsWith('--'))
if (!root) throw new Error('expected the pinned Mecha root')
const client = pathToFileURL(resolve(root, 'packages/client') + '/')
const { clientEngineConfig } = await import(new URL('runtime.ts', client).href)
const pins = JSON.parse(await Deno.readTextFile(new URL('deno.json', client)))
const imports = Object.fromEntries(Object.entries(pins.imports).map(([key, value]) => [
  key.startsWith('.') ? new URL(key, client).href : key,
  String(value).startsWith('.') ? new URL(String(value), client).href : value,
])) as Record<string, string>
const work = await Deno.makeTempDir({ prefix: 'mecha-client-bundle-' })
try {
  const config = await clientEngineConfig(work, { imports })
  const result = await new Deno.Command(Deno.execPath(), {
    args: ['bundle', '--config', config, '--lock', new URL('runtime/bundle.lock', client).pathname,
      ...(Deno.args.includes('--update-lock') ? [] : ['--frozen']),
      '--platform', 'browser', '--format', 'esm', '--minify',
      new URL('omnishell-entry.ts', client).pathname, '-o', `${work}/client.js`],
    env: { DENO_NO_PACKAGE_JSON: '' },
    stdout: 'inherit', stderr: 'inherit',
  }).output()
  if (!result.success) throw new Error('Mecha client bundle failed')
  await Deno.copyFile(`${work}/client.js`, new URL('./mecha-client.js', import.meta.url))
} finally { await Deno.remove(work, { recursive: true }) }
