import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Resolved here rather than by `$(mise where …)` in package.json: pnpm runs
// scripts through cmd.exe on Windows, which passes the substitution literally.
async function pinnedMecha(): Promise<string> {
  const r = await new Deno.Command('mise', { args: ['where', 'github:bonisoft3/mecha'], stderr: 'inherit' }).output()
  if (!r.success) throw new Error('mise where github:bonisoft3/mecha failed')
  return new TextDecoder().decode(r.stdout).trim()
}

const root = Deno.args.find(arg => !arg.startsWith('--')) ?? await pinnedMecha()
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
    args: ['bundle', '--config', config, '--lock', fileURLToPath(new URL('runtime/bundle.lock', client)),
      ...(Deno.args.includes('--update-lock') ? [] : ['--frozen']),
      '--platform', 'browser', '--format', 'esm', '--minify',
      fileURLToPath(new URL('omnishell-entry.ts', client)), '-o', `${work}/client.js`],
    env: { DENO_NO_PACKAGE_JSON: '' },
    stdout: 'inherit', stderr: 'inherit',
  }).output()
  if (!result.success) throw new Error('Mecha client bundle failed')
  await Deno.copyFile(`${work}/client.js`, new URL('./mecha-client.js', import.meta.url))
} finally { await Deno.remove(work, { recursive: true }) }
