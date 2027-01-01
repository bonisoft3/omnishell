/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// A release is its entry. Every file a page may run or fetch is written beside
// itself at its content address, `_immutable-<sha256>-<name>`, and every entry
// document carries the map from logical name to address (`#pronto-assets`):
// the release's identity is that map, so a page cannot run files from two
// releases, and an addressed file never changes.
//
// The URLs keep their directory so relative imports and import.meta.url still
// resolve against the source's base. When present, app and interpreter ESM
// graphs are bundled and code-split together with esbuild-wasm (keeping
// presenter.js self-contained because module workers do not inherit the page's
// import map), standalone runtime JS and CSS are minified, and `_immutable-*`
// files get `.br`/`.zst` sidecars when `precompress` is true. With `sourceMaps`
// each script written here names a public map, itself addressed and absent from
// `#pronto-assets`: no page fetches it, only a debugger.
import * as path from 'node:path'
import zlib from 'node:zlib'
import * as esbuild from 'npm:esbuild-wasm@0.28.2/esm/browser.js'
import { parseHTML } from 'npm:linkedom@0.18.15'
import { parse } from 'npm:acorn@8.19.0'
import { simple } from 'npm:acorn-walk@8.3.5'
import { decode, encode } from 'npm:@jridgewell/sourcemap-codec@1.6.0'
// @ts-types="npm:@types/css-tree@3.2.0"
import * as cssTree from 'npm:css-tree@3.2.1'

import { entryConfig } from '../interpreter/fragment.js'
import { skeletonRoutes } from '../interpreter/preloads.js'
import { hasStrip, stripRoutes } from '../interpreter/chrome.js'
import { servesGuests } from '../interpreter/document.js'
import { materializeShellTree } from '../load-shell.ts'
import { compileCatalog } from '../interpreter/vendor/messages.js'

const origin = 'https://release.invalid'
const encoder = new TextEncoder()
const digest = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))
const hex = (bytes: Uint8Array) => [...bytes].map(n => n.toString(16).padStart(2, '0')).join('')

const ESBUILD_WASM = 'npm:esbuild-wasm@0.28.2'
let esbuildReady: Promise<void> | undefined
function ensureEsbuild(): Promise<void> {
  esbuildReady ??= (async () => {
    const wasmPath = import.meta.resolve(`${ESBUILD_WASM}/esbuild.wasm`)
    const wasmBytes = await Deno.readFile(new URL(wasmPath))
    await esbuild.initialize({ wasmModule: new WebAssembly.Module(wasmBytes), worker: false })
  })()
  return esbuildReady
}

const isJsModule = (name: string) => name.endsWith('.js') || name.endsWith('.mjs')
const INTERPRETER_BASE = '/omnishell/interpreter'
const PRESENTER_ENTRY = `${INTERPRETER_BASE}/presenter.js`
const LOADER_ENTRY = `${INTERPRETER_BASE}/deferred-boot.js`
const INTERPRETER_ENTRIES = [
  `${INTERPRETER_BASE}/shell.js`,
  `${INTERPRETER_BASE}/data-sync.js`,
  `${INTERPRETER_BASE}/signin.js`,
  LOADER_ENTRY,
  `${INTERPRETER_BASE}/storybook.js`,
  `${INTERPRETER_BASE}/kinetic-mount.js`,
  `${INTERPRETER_BASE}/feature-flags.js`,
  `${INTERPRETER_BASE}/chrome.js`,
  `${INTERPRETER_BASE}/screen.js`,
  `${INTERPRETER_BASE}/markup.js`,
  `${INTERPRETER_BASE}/host-dom.js`,
]
const EXTERNAL_LEAVES = new Set([
  `${INTERPRETER_BASE}/vendor/ses.umd.min.js`,
  `${INTERPRETER_BASE}/vendor/js-yaml.js`,
  `${INTERPRETER_BASE}/vendor/morphlex.js`,
  `${INTERPRETER_BASE}/vendor/messages.js`,
  `${INTERPRETER_BASE}/vendor/xwing.js`,
  `${INTERPRETER_BASE}/vendor/flagd.js`,
  `${INTERPRETER_BASE}/vendor/openfeature.js`,
  `${INTERPRETER_BASE}/vendor/ggrs/ggrs_wasm.js`,
])
// Catalogues are precompiled during addressRelease, so older entries carrying
// a static modulepreload for vendor/messages.js do not eagerly fetch it.
const LAZY_ONLY_MODULES = new Set([
  `${INTERPRETER_BASE}/vendor/messages.js`,
])
// Conditional on `secretFields: true` in terminal.cue.
const OPTIONAL_EXTERNAL_MODULES = new Set([
  `${INTERPRETER_BASE}/vendor/xwing.js`,
])
const EXCLUDED_BUNDLE_PREFIXES = [
  '/shell/handlers/',
  '/shell/renderers/',
  '/shell/folds/',
  '/shell/validations/',
  '/shell/engines/',
  '/shell/callbacks/',
  '/shell/units/',
  '/shell/vendor/',
  '/shell/hatches/ui-sdk/',
]
const EXCLUDED_BUNDLE_EXACT = new Set([
  '/shell/hatches/ui-sdk-control-runtime.js',
  `${INTERPRETER_BASE}/early-gestures.js`,
  PRESENTER_ENTRY,
])
const isExcludedFromSharedBundle = (logical: string) =>
  (!logical.startsWith('/shell/') && !logical.startsWith(`${INTERPRETER_BASE}/`)) ||
  EXTERNAL_LEAVES.has(logical) ||
  EXCLUDED_BUNDLE_EXACT.has(logical) ||
  EXCLUDED_BUNDLE_PREFIXES.some(prefix => logical.startsWith(prefix))
const PRECOMPRESS_EXTS = new Set([
  '.js', '.mjs', '.css', '.html', '.json', '.jsonl',
  '.svg', '.xml', '.txt', '.wasm', '.glb', '.gltf', '.webmanifest', '.map',
])
const MAX_PRECOMPRESS_BYTES = 2 * 1024 * 1024
const SIDECAR_EXTS = ['.br', '.zst'] as const
const IMMUTABLE_NAME = /^_immutable-([a-f0-9]{64})-/

function shouldMinifyStandaloneJs(name: string, emitted: Set<string>): boolean {
  if (emitted.has(name) || !isJsModule(name)) return false
  return name.startsWith(`${INTERPRETER_BASE}/`) && !name.startsWith(`${INTERPRETER_BASE}/vendor/`) && !name.endsWith('.min.js')
}

function makeVfsPlugin(
  files: Map<string, Uint8Array>,
  decoder: TextDecoder,
  isExternal: (resolved: string) => boolean,
): esbuild.Plugin {
  return {
    name: 'omnishell-vfs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return { path: args.path, namespace: 'vfs' }
        if (args.path.startsWith('.') || args.path.startsWith('/')) {
          const base = args.importer ? path.posix.dirname(args.importer) : INTERPRETER_BASE
          const resolved = args.path.startsWith('/') ? path.posix.normalize(args.path) : path.posix.normalize(path.posix.join(base, args.path))
          if (isExternal(resolved)) return { path: resolved, external: true }
          if (files.has(resolved)) return { path: resolved, namespace: 'vfs' }
          return { errors: [{ text: `undeclared module ${args.path} (${resolved}) imported by ${args.importer || 'entry'}` }] }
        }
        return { path: args.path, external: true }
      })
      build.onLoad({ filter: /.*/, namespace: 'vfs' }, (args) => ({
        contents: rewriteTemplateDynamicImports(decoder.decode(files.get(args.path)!)),
        loader: 'js',
      }))
    },
  }
}

// esbuild-wasm cannot read directories on JS to glob template-literal dynamic
// imports; routing them through an indirect call preserves runtime resolution.
function rewriteTemplateDynamicImports(source: string): string {
  const edits: { start: number; end: number; replacement: string }[] = []
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' })
  simple(ast, {
    ImportExpression: (node) => {
      if (node.source.type === 'TemplateLiteral' && node.source.expressions.length > 0) {
        edits.push({
          start: node.start,
          end: node.end,
          replacement: `((s) => import(s))(${source.slice(node.source.start, node.source.end)})`,
        })
      }
    },
  })
  if (!edits.length) return source
  let out = source
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.replacement + out.slice(edit.end)
  }
  return out
}

interface Edit { start: number; end: number; replacement: string }

/** `map` for `source` once `edits`, each within one line, are applied to it. */
function shiftMap(map: string, source: string, edits: Edit[]): string {
  const parsed = JSON.parse(map)
  const lines = decode(parsed.mappings)
  for (const edit of edits.toSorted((a, b) => b.start - a.start)) {
    const lineStart = source.lastIndexOf('\n', edit.start - 1) + 1
    const line = source.slice(0, lineStart).split('\n').length - 1
    for (const segment of lines[line] ?? []) {
      if (segment[0] >= edit.end - lineStart) segment[0] += edit.replacement.length - (edit.end - edit.start)
    }
  }
  return JSON.stringify({ ...parsed, mappings: encode(lines) })
}

/** Writes `map` at its address beside `logical` and returns `code` naming it. */
async function linkMap(out: string, logical: string, code: string, map: string, precompress?: boolean): Promise<Uint8Array> {
  const parsed = JSON.parse(map)
  const sources = parsed.sources.map((source: string) => source.replace(/^vfs:/, ''))
  const bytes = encoder.encode(JSON.stringify({ ...parsed, sources }))
  const name = `_immutable-${hex(await digest(bytes))}-${path.posix.basename(logical)}.map`
  const disk = path.join(out, decodeURIComponent(path.posix.join(path.posix.dirname(logical), name)))
  await Deno.mkdir(path.dirname(disk), { recursive: true })
  await Deno.writeFile(disk, bytes)
  if (precompress) await writePrecompressed(disk, name, bytes)
  return encoder.encode(`${code.trimEnd()}\n//# sourceMappingURL=${name}\n`)
}

function rewriteEntryReferences(
  source: string,
  logical: string,
  entryOutputMap: Map<string, string>,
): { code: string; edits: Edit[] } {
  const edits: Edit[] = []
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' })
  const visit = (node: { start: number; end: number; value?: unknown } | null | undefined) => {
    if (typeof node?.value !== 'string') return
    const target = local(node.value, logical)
    if (!target) return
    const mapped = entryOutputMap.get(target)
    if (!mapped) return
    let next: string
    if (node.value.startsWith('/')) {
      next = mapped
    } else {
      const rel = path.posix.relative(path.posix.dirname(logical), mapped)
      next = rel.startsWith('.') ? rel : `./${rel}`
    }
    edits.push({ start: node.start, end: node.end, replacement: JSON.stringify(next) })
  }
  simple(ast, {
    ImportDeclaration: node => visit(node.source),
    ExportNamedDeclaration: node => visit(node.source),
    ExportAllDeclaration: node => visit(node.source),
    ImportExpression: node => {
      if (node.source.type === 'Literal') visit(node.source)
    },
  })
  let code = source
  for (const edit of edits.toSorted((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.replacement + code.slice(edit.end)
  }
  return { code, edits }
}

function assertNoRelocatedImportMeta(
  outputs: esbuild.Metafile['outputs'],
  originalFiles: Map<string, Uint8Array>,
  entryOutputMap: Map<string, string>,
  decoder: TextDecoder,
): void {
  for (const [rawOutKey, meta] of Object.entries(outputs)) {
    const rawLogical = '/' + rawOutKey.replace(/^\/+/, '')
    const emittedLogical = entryOutputMap.get(rawLogical) ?? rawLogical
    const outDir = path.posix.dirname(emittedLogical)
    for (const rawIn of Object.keys(meta.inputs)) {
      const inLogical = rawIn.startsWith('vfs:') ? rawIn.slice(4) : rawIn
      if (path.posix.dirname(inLogical) === outDir) continue
      const bytes = originalFiles.get(inLogical)
      if (!bytes) continue
      const ast = parse(decoder.decode(bytes), { ecmaVersion: 'latest', sourceType: 'module' })
      simple(ast, {
        MetaProperty: (node) => {
          if (node.meta.name === 'import' && node.property.name === 'meta') {
            throw new Error(`cannot relocate ${inLogical} into ${emittedLogical}: module uses import.meta`)
          }
        },
        ImportExpression: (node) => {
          if (
            node.source.type === 'TemplateLiteral' &&
            node.source.expressions.length > 0 &&
            node.source.quasis[0]?.value.raw.startsWith('.')
          ) {
            throw new Error(`cannot relocate ${inLogical} into ${emittedLogical}: module uses relative dynamic import`)
          }
        },
      })
    }
  }
}

async function bundleReleaseScripts(
  out: string,
  files: Map<string, Uint8Array>,
  entries: string[],
  decoder: TextDecoder,
  { sourceMaps, precompress }: AddressOptions,
): Promise<{ emitted: Set<string>; absorbed: Set<string> }> {
  const emitted = new Set<string>()
  const absorbed = new Set<string>()
  const hasShell = files.has(`${INTERPRETER_BASE}/shell.js`)
  const hasDataSync = files.has(`${INTERPRETER_BASE}/data-sync.js`)
  if (!hasShell && !hasDataSync) return { emitted, absorbed }
  if (!hasShell) throw new Error('partial interpreter tree: data-sync.js present without shell.js')
  await ensureEsbuild()

  const originalFiles = new Map(files)
  const shellJsonBytes = files.get('/shell/shell.json')
  const shellConfig = shellJsonBytes ? JSON.parse(decoder.decode(shellJsonBytes)) : null

  // Module workers do not inherit the page import map, so presenter.js and
  // every declared presenter unit must each be bundled standalone before page
  // splitting removes shared dependencies from files.
  const standalonePresenters = new Set<string>()
  if (files.has(PRESENTER_ENTRY)) standalonePresenters.add(PRESENTER_ENTRY)
  if (shellConfig?.units && typeof shellConfig.units === 'object') {
    for (const unit of Object.values(shellConfig.units) as { role?: unknown; src?: unknown }[]) {
      if (unit?.role !== 'presenter' || typeof unit?.src !== 'string') continue
      const target = local(unit.src, '/')
      if (target && isJsModule(target) && files.has(target)) standalonePresenters.add(target)
    }
  }
  for (const presenterPath of [...standalonePresenters].sort()) {
    const workerRes = await esbuild.build({
      entryPoints: [presenterPath],
      outfile: presenterPath,
      bundle: true,
      splitting: false,
      format: 'esm',
      minify: true,
      sourcemap: sourceMaps ? 'external' : false,
      treeShaking: true,
      metafile: true,
      write: false,
      plugins: [makeVfsPlugin(files, decoder, (resolved) => OPTIONAL_EXTERNAL_MODULES.has(resolved))],
    })
    if (workerRes.errors.length > 0) {
      throw new Error(`presenter worker bundle failed (${presenterPath}): ${workerRes.errors.map(e => e.text).join('; ')}`)
    }
    if (!workerRes.outputFiles?.length) {
      throw new Error(`presenter worker bundle emitted no output (${presenterPath})`)
    }
    if (!workerRes.metafile) {
      throw new Error(`presenter worker bundle emitted no metafile (${presenterPath})`)
    }
    const workerOut = workerRes.outputFiles.find(file => !file.path.endsWith('.map'))!
    const workerMap = workerRes.outputFiles.find(file => file.path.endsWith('.map'))
    const workerContents = workerMap ? await linkMap(out, presenterPath, workerOut.text, workerMap.text, precompress) : workerOut.contents
    const workerOutputMap = new Map(
      Object.keys(workerRes.metafile.outputs).map(k => ['/' + k.replace(/^\/+/, ''), presenterPath]),
    )
    assertNoRelocatedImportMeta(workerRes.metafile.outputs, originalFiles, workerOutputMap, decoder)
    files.set(presenterPath, workerContents)
    emitted.add(presenterPath)
    const workerDisk = path.join(out, decodeURIComponent(presenterPath.slice(1)))
    await Deno.mkdir(path.dirname(workerDisk), { recursive: true })
    await Deno.writeFile(workerDisk, workerContents)
  }

  const isExcludedForPage = (logical: string) => isExcludedFromSharedBundle(logical) || standalonePresenters.has(logical)
  const entrySet = new Set<string>(INTERPRETER_ENTRIES.filter(entry => files.has(entry)))
  const addEntry = (target: string | null) => {
    if (target && isJsModule(target) && files.has(target) && !isExcludedForPage(target)) {
      entrySet.add(target)
    }
  }
  for (const name of entries) {
    const html = await Deno.readTextFile(path.join(out, name))
    const { document } = parseHTML(html)
    const base = local(document.querySelector('base[href]')?.getAttribute('href') ?? '/' + path.posix.dirname(name) + '/', '/')!
    for (const node of document.querySelectorAll('script[type="module"][src], script[data-pronto-boot]')) {
      const src = node.getAttribute('src')
      if (src) addEntry(local(src, base))
      const boot = node.getAttribute('data-pronto-boot')
      if (boot) addEntry(local(boot, base))
    }
  }
  if (shellConfig?.hostDom && typeof shellConfig.hostDom === 'object') {
    for (const spec of Object.values(shellConfig.hostDom) as { src?: unknown }[]) {
      if (typeof spec?.src === 'string') addEntry(local(spec.src, '/'))
    }
  }
  for (const logical of files.keys()) {
    if (logical.startsWith('/shell/engine/')) addEntry(logical)
  }

  const diskFiles = new Set(files.keys())
  const res = await esbuild.build({
    entryPoints: [...entrySet].sort(),
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    sourcemap: sourceMaps ? 'external' : false,
    treeShaking: true,
    metafile: true,
    write: false,
    outdir: '/',
    outbase: '/',
    chunkNames: 'omnishell/interpreter/chunk-[hash]',
    plugins: [makeVfsPlugin(files, decoder, isExcludedForPage)],
  })
  if (res.errors.length > 0) {
    throw new Error(`release bundle failed: ${res.errors.map(e => e.text).join('; ')}`)
  }
  if (!res.outputFiles?.length) {
    throw new Error('release bundle emitted no output')
  }
  if (!res.metafile) {
    throw new Error('release bundle emitted no metafile')
  }
  const entryOutputMap = new Map<string, string>()
  for (const [rawOutKey, meta] of Object.entries(res.metafile.outputs)) {
    if (!meta.entryPoint) continue
    const rawLogical = '/' + rawOutKey.replace(/^\/+/, '')
    const entryLogical = meta.entryPoint.startsWith('vfs:') ? meta.entryPoint.slice(4) : meta.entryPoint
    if (entrySet.has(entryLogical) && entryLogical !== rawLogical) entryOutputMap.set(rawLogical, entryLogical)
  }
  assertNoRelocatedImportMeta(res.metafile.outputs, originalFiles, entryOutputMap, decoder)
  const maps = new Map(res.outputFiles.filter(file => file.path.endsWith('.map')).map(file => [file.path.slice(0, -4), file.text]))
  for (const outputFile of res.outputFiles) {
    if (outputFile.path.endsWith('.map')) continue
    const rawLogical = '/' + outputFile.path.replace(/^\/+/, '')
    const logical = entryOutputMap.get(rawLogical) ?? rawLogical
    const source = outputFile.text
    const { code, edits } = rewriteEntryReferences(source, logical, entryOutputMap)
    const map = maps.get(outputFile.path)
    const contents = map ? await linkMap(out, logical, code, shiftMap(map, source, edits), precompress) : encoder.encode(code)
    emitted.add(logical)
    files.set(logical, contents)
    if (diskFiles.has(logical)) {
      await Deno.writeFile(path.join(out, decodeURIComponent(logical.slice(1))), contents)
    }
  }
  for (const rawInput of Object.keys(res.metafile.inputs)) {
    const inputPath = rawInput.startsWith('vfs:') ? rawInput.slice(4) : rawInput
    if (!emitted.has(inputPath) && files.has(inputPath)) {
      absorbed.add(inputPath)
      files.delete(inputPath)
      await Deno.remove(path.join(out, decodeURIComponent(inputPath.slice(1))))
    }
  }
  return { emitted, absorbed }
}

async function writePrecompressed(diskPath: string, logicalName: string, bytes: Uint8Array): Promise<void> {
  if (bytes.length < 512 || bytes.length > MAX_PRECOMPRESS_BYTES) return
  const ext = path.posix.extname(logicalName).toLowerCase()
  if (!PRECOMPRESS_EXTS.has(ext)) return
  const isText = ext !== '.wasm' && ext !== '.glb'
  const br = zlib.brotliCompressSync(bytes, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
      [zlib.constants.BROTLI_PARAM_MODE]: isText ? zlib.constants.BROTLI_MODE_TEXT : zlib.constants.BROTLI_MODE_GENERIC,
    },
  })
  if (br.length < bytes.length) await Deno.writeFile(`${diskPath}.br`, br)
  const zst = zlib.zstdCompressSync(bytes, {
    params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 },
  })
  if (zst.length < bytes.length) await Deno.writeFile(`${diskPath}.zst`, zst)
}
export const local = (value: string, base: string) => {
  try {
    const url = new URL(value, origin + base)
    return (url.origin === origin && url.protocol === 'https:' && url.pathname.startsWith('/')) ? url.pathname : null
  } catch {
    return null
  }
}

/** What addressing a tree wrote: the map every entry carries, the screens each
 * screen links to, the entries it rewrote, and the inline scripts they hold,
 * which a door's Content-Security-Policy must name. */
export interface Release {
  imports: Record<string, string>
  screens: Record<string, string[]>
  entries: string[]
  scripts: string[]
  signature?: string
  cfg: { nav?: string; brand?: { label: string; key?: string }; routes: { path: string; screen?: string; paths?: Record<string, string>; access?: 'public' | 'private'; ssr?: 'spa' | 'ssg' | 'ssr'; files: Record<string, string | string[]>; nav: { label: string; icon?: string; display?: 'icon-only'; strip?: boolean } }[]; auth?: { required?: boolean }; tables?: unknown[]; i18n?: { locales?: Record<string, unknown> }; prefix?: string }
}

/** An RTCIceServer: a STUN server's `urls`, and a TURN relay's credentials. */
export interface IceServer {
  urls: string | string[]
  username?: string
  credential?: string
}

export interface AddressOptions {
  /** A host that answers `.html` by other rules (Cloudflare's assets) is
   * given addressed templates under another suffix. */
  htmlSuffix?: string
  /** The ICE servers the release target hands an online race's
   * RTCPeerConnection, written into the terminal config before it is
   * addressed; without them the tree keeps the config's own. */
  iceServers?: IceServer[]
  /** The sources a door adds to every entry's frame-src: a realm subdomain's
   * label under each of the door's own hosts, which no tree names. */
  frames?: string[]
  /** Native host bridge contract bytes or SHA-256 hex digest recorded at
   * `/@native/bridge` so OTA updates distinguish isolate restarts from binary
   * store updates. */
  nativeBridge?: Uint8Array | string
  /** Ed25519 PKCS#8 private key bytes or CryptoKey signing `#pronto-assets`. */
  ed25519PrivateKey?: CryptoKey | Uint8Array
  /** Write Brotli-11 (`.br`) and Zstd-19 (`.zst`) sidecars beside `_immutable-*` files. */
  precompress?: boolean
  /** Serve a source map beside each script this writes. Public: a map holds the
   * script's whole source. */
  sourceMaps?: boolean
}

/** `policy` with `frames` added to its frame-src, which it must have. */
export function admitFrames(policy: string, frames: string[], name: string): string {
  const directives = policy.split(';').map(d => d.trim()).filter(Boolean)
  const at = directives.findIndex(d => d.split(/\s/)[0] === 'frame-src')
  if (at < 0) throw new Error(`${name}: its Content-Security-Policy has no frame-src to admit ${frames.join(' ')}`)
  directives[at] = [directives[at], ...frames].join(' ')
  return directives.join('; ')
}

/** The ICE servers a release names, refused unless each is an RTCIceServer. */
export function parseIceServers(text: string): IceServer[] {
  const servers = JSON.parse(text)
  const valid = (s: Record<string, unknown>) =>
    s !== null && typeof s === 'object' &&
    (typeof s.urls === 'string' || (Array.isArray(s.urls) && s.urls.length > 0 && s.urls.every(u => typeof u === 'string'))) &&
    Object.keys(s).every(k => ['urls', 'username', 'credential'].includes(k) && (k === 'urls' || typeof s[k] === 'string'))
  if (!Array.isArray(servers) || !servers.every(valid)) throw new Error(`ice servers ${text} are not a list of RTCIceServer`)
  return servers
}

// A document a reader navigates to, which loads the runtime itself.
const ENTRY = /<script\b[^>]*\b(?:type="module"[^>]*\bsrc=|data-pronto-boot=)/

/** Addresses `out` in place and rewrites its entries to their release. */
export async function addressRelease(out: string, options: AddressOptions = {}): Promise<Release> {
  await materializeShellTree(out, { inlineSeed: false })
  const files = new Map<string, Uint8Array>()
  const entries: string[] = []
  const decoder = new TextDecoder('utf-8', { fatal: true })
  async function collect(dir: string) {
    for await (const entry of Deno.readDir(path.join(out, dir))) {
      const name = path.posix.join(dir, entry.name)
      if (entry.name.startsWith('_immutable-')) throw new Error(`reserved asset name: ${name}`)
      if (entry.isDirectory) await collect(name)
      else if (!entry.isFile || name === 'offline-first-sw.js') continue
      else {
        const bytes = await Deno.readFile(path.join(out, name))
        if (name.endsWith('.html') && !name.startsWith('shell/units/') && ENTRY.test(decoder.decode(bytes))) entries.push(name)
        else files.set('/' + name.split('/').map(encodeURIComponent).join('/'), bytes)
      }
    }
  }
  await collect('')
  if (!entries.includes('shell/index.html')) throw new Error('a release has no shell/index.html')
  // Literal ASTs preserve ICU escaping across the runtime's catalogue loader;
  // passing compiled strings through that loader would parse them a second time.
  const declared = JSON.parse(decoder.decode(files.get('/shell/shell.json')!)).i18n?.locales ?? {}
  for (const tag of Object.keys(declared)) {
    const name = `/messages/${encodeURIComponent(tag)}.json`
    const source = files.get(name)
    if (!source) throw new Error(`a release has no ${name}`)
    const catalog = compileCatalog(JSON.parse(decoder.decode(source)))
    const prepared = Object.fromEntries(Object.entries(catalog).map(([key, value]) =>
      [key, typeof value === 'string' ? [{ type: 0, value }] : value]))
    const bytes = encoder.encode(JSON.stringify(prepared))
    await Deno.writeFile(path.join(out, name.slice(1)), bytes)
    files.set(name, bytes)
  }
  if (options.iceServers) {
    const written = files.get('/shell/shell.json')
    if (!written) throw new Error('a release has no shell/shell.json to write its ICE servers into')
    const config = JSON.parse(decoder.decode(written))
    const bytes = encoder.encode(JSON.stringify({ ...config, iceServers: options.iceServers }))
    await Deno.writeFile(path.join(out, 'shell/shell.json'), bytes)
    files.set('/shell/shell.json', bytes)
  }
  const { emitted, absorbed } = await bundleReleaseScripts(out, files, entries, decoder, options)
  for (const [name, bytes] of files) {
    if (!shouldMinifyStandaloneJs(name, emitted)) continue
    await ensureEsbuild()
    const transformed = await esbuild.transform(decoder.decode(bytes), { loader: 'js', minify: true, sourcefile: name, sourcemap: options.sourceMaps ? 'external' : false })
    const minified = options.sourceMaps ? await linkMap(out, name, transformed.code, transformed.map, options.precompress) : encoder.encode(transformed.code)
    files.set(name, minified)
    await Deno.writeFile(path.join(out, decodeURIComponent(name.slice(1))), minified)
  }
  const imports: Record<string, string> = {}
  const integrities: Record<string, string> = {}
  const active = new Set<string>()
  async function addressStyle(css: string, base: string): Promise<string> {
    const refs: (cssTree.Url | cssTree.StringNode)[] = []
    const ast = cssTree.parse(css, { positions: true, parseCustomProperty: true, onParseError: error => { throw error } })
    cssTree.walk(ast, {
      visit: 'Url', enter(node: cssTree.Url) { refs.push(node) },
    })
    cssTree.walk(ast, {
      visit: 'Atrule', enter(node: cssTree.Atrule) {
        if (node.name.toLowerCase() !== 'import' || node.prelude?.type !== 'AtrulePrelude') return
        const first = node.prelude.children.first
        if (first?.type === 'String') refs.push(first)
      },
    })
    for (const ref of refs.sort((a, b) => b.loc!.start.offset - a.loc!.start.offset)) {
      const value = ref.value
      if (value.startsWith('#') || /^(?:data:|https?:|\/\/)/.test(value)) continue
      const target = local(value, base)
      if (!target) continue
      const url = new URL(value, origin + base)
      const mapped = await address(target) + url.search + url.hash
      const replaced = ref.type === 'Url' ? `url(${JSON.stringify(mapped)})` : JSON.stringify(mapped)
      css = css.slice(0, ref.loc!.start.offset) + replaced + css.slice(ref.loc!.end.offset)
    }
    await ensureEsbuild()
    return (await esbuild.transform(css, { loader: 'css', minify: true })).code
  }
  async function address(name: string): Promise<string> {
    if (imports[name]) return imports[name]
    if (active.has(name)) throw new Error(`cyclic CSS dependency: ${name}`)
    let bytes = files.get(name)
    if (!bytes) throw new Error(`undeclared asset: ${name}`)
    active.add(name)
    if (name.endsWith('.css')) {
      // Screen CSS is installed as a style element in /shell/, not as an
      // external sheet in /shell/screens/. Other sheets retain their own base.
      bytes = encoder.encode(await addressStyle(decoder.decode(bytes), name.startsWith('/shell/screens/') ? '/shell/' : name))
    }
    const hash = hex(await digest(bytes))
    const sri = `sha256-${btoa(String.fromCharCode(...await digest(bytes)))}`
    integrities[name] = sri
    const suffix = name.endsWith('.html') ? options.htmlSuffix ?? '' : ''
    const url = path.posix.join(path.posix.dirname(name), `_immutable-${hash}-${path.posix.basename(name)}${suffix}`)
    const diskPath = path.join(out, decodeURIComponent(url))
    await Deno.writeFile(diskPath, bytes)
    if (options.precompress) await writePrecompressed(diskPath, name, bytes)
    imports[name] = url
    active.delete(name)
    return url
  }
  for (const name of [...files.keys()].sort()) await address(name)

  const dependencies = new Map<string, string[]>()
  for (const [name, bytes] of files) {
    if (!isJsModule(name)) continue
    const deps: string[] = []
    const ast = parse(decoder.decode(bytes), { ecmaVersion: 'latest', sourceType: 'module' })
    const take = (source: { value?: unknown } | null | undefined) => {
      if (typeof source?.value !== 'string') return
      const target = local(source.value, name)
      if (target !== null) {
        if (!imports[target]) throw new Error(`undeclared module ${source.value} imported by ${name}`)
        deps.push(target)
      }
    }
    simple(ast, {
      ImportDeclaration: node => take(node.source),
      ExportNamedDeclaration: node => take(node.source),
      ExportAllDeclaration: node => take(node.source),
      ImportExpression: node => {
        if (name.startsWith('/shell/vendor/') || name.startsWith(`${INTERPRETER_BASE}/vendor/`)) return
        if (node.source.type !== 'Literal' || typeof node.source.value !== 'string') return
        const target = local(node.source.value, name)
        if (target !== null && !imports[target] && !OPTIONAL_EXTERNAL_MODULES.has(target)) {
          throw new Error(`undeclared dynamic module ${node.source.value} imported by ${name}`)
        }
      },
    })
    dependencies.set(name, deps)
  }

  const entry = await Deno.readTextFile(path.join(out, 'shell/index.html'))
  const cfg = entryConfig(JSON.parse(decoder.decode(files.get('/shell/shell.json')!)), parseHTML(entry).document) as Release['cfg']
  // The strip a reader may meet: the served page's, or a signed-in person's.
  const stripTargets = cfg.nav !== 'none' && (hasStrip(cfg, null, servesGuests(cfg)) || Boolean(cfg.auth?.required))
    ? stripRoutes(cfg).map((r: Release['cfg']['routes'][number]) => r.screen ?? path.posix.basename(String(r.files.html), '.html'))
    : []
  const screens: Record<string, string[]> = {}
  for (const route of cfg.routes) {
    const name = route.screen ?? path.posix.basename(String(route.files.html), '.html')
    const htmlBytes = files.get(local(String(route.files.html), '/')!)
    const targets = htmlBytes ? skeletonRoutes(decoder.decode(htmlBytes)) : []
    screens[name] = [...new Set([...targets, ...stripTargets])].filter(target => target !== name)
  }

  if (options.nativeBridge !== undefined) {
    let bridgeHash: string
    if (typeof options.nativeBridge === 'string') {
      if (!/^[0-9a-f]{64}$/.test(options.nativeBridge)) {
        throw new Error(`nativeBridge digest must be 64 lowercase hex characters: ${options.nativeBridge}`)
      }
      bridgeHash = options.nativeBridge
    } else {
      bridgeHash = hex(await digest(options.nativeBridge))
    }
    imports['/@native/bridge'] = `/_immutable-${bridgeHash}-bridge`
  }

  const json = JSON.stringify({ imports, screens }).replace(/</g, '\\u003c')
  let signature: string | undefined
  if (options.ed25519PrivateKey !== undefined) {
    const signingKey = options.ed25519PrivateKey instanceof Uint8Array
      ? await crypto.subtle.importKey('pkcs8', new Uint8Array(options.ed25519PrivateKey), { name: 'Ed25519' }, false, ['sign'])
      : options.ed25519PrivateKey
    const sigBytes = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, signingKey, encoder.encode(json)))
    signature = btoa(String.fromCharCode(...sigBytes))
  }
  const scripts = new Set<string>()
  for (const name of entries) {
    const source = (await Deno.readTextFile(path.join(out, name))).replace(/\r\n?/g, '\n').replace(/\0/g, '�')
    const { document } = parseHTML(source)
    const base = local(document.querySelector('base[href]')?.getAttribute('href') ?? '/' + path.posix.dirname(name) + '/', '/')!
    const resolve = (value: string) => {
      const target = local(value, base)
      return target !== null && imports[target] ? imports[target] : null
    }
    const modules = new Set<string>()
    function closure(target: string, into: Set<string> = modules) {
      if (into.has(target)) return
      if (!imports[target]) throw new Error(`undeclared entry module: ${target}`)
      into.add(target)
      for (const child of dependencies.get(target) ?? []) closure(child, into)
    }
    const hint = (target: string) => {
      const node = document.createElement('link')
      node.setAttribute('rel', 'modulepreload')
      node.setAttribute('href', imports[target])
      if (integrities[target]) node.setAttribute('integrity', integrities[target])
      // deferBoot keeps these in the head of a document drawn from this entry.
      if (loaderImports.has(target)) node.setAttribute('data-pronto-loader', '')
      document.head.append(node)
    }
    const loaderImports = new Set<string>()
    if (imports[LOADER_ENTRY]) closure(LOADER_ENTRY, loaderImports)
    loaderImports.delete(LOADER_ENTRY)
    for (const node of document.querySelectorAll('script[type="module"][src], link[href]')) {
      const attr = node.tagName === 'SCRIPT' ? 'src' : 'href'
      const target = local(node.getAttribute(attr)!, base)
      if (target === null) continue
      const rel = node.getAttribute('rel')
      if (rel === 'modulepreload' && LAZY_ONLY_MODULES.has(target)) {
        node.remove()
        continue
      }
      if (!imports[target]) {
        if (rel === 'modulepreload') {
          if (absorbed.has(target)) continue
          throw new Error(`${name}: undeclared modulepreload ${node.getAttribute(attr)}`)
        }
        continue
      }
      if (attr === 'src' || rel === 'modulepreload') closure(target)
      node.setAttribute(attr, imports[target])
      if ((attr === 'src' || rel === 'modulepreload') && integrities[target]) {
        node.setAttribute('integrity', integrities[target])
      }
    }
    // The shell keeps a prerendered screen's style only where it is the
    // addressed sheet to the letter.
    for (const node of document.querySelectorAll('style')) node.textContent = await addressStyle(node.textContent!, base)
    // A deferred boot names its boot module and its preloads as data, which it
    // turns into elements once the document may be asked for them. Its own
    // imports it cannot name so: nothing of it runs before they arrive.
    const deferred = document.querySelector('script[data-pronto-boot]')
    if (deferred) {
      const rawBoot = deferred.getAttribute('data-pronto-boot')!
      const boot = resolve(rawBoot)
      if (!boot) throw new Error(`${name}: undeclared boot module ${rawBoot}`)
      deferred.setAttribute('data-pronto-boot', boot)
      const bootTarget = local(rawBoot, base)
      if (bootTarget && integrities[bootTarget]) {
        deferred.setAttribute('data-pronto-boot-integrity', integrities[bootTarget])
      }
      const ahead = JSON.parse(deferred.getAttribute('data-pronto-preloads') ?? '[]') as Record<string, string>[]
      const seenPreload = new Set<string>()
      const preloadKey = (link: Record<string, string>, href: string) => `${link.rel ?? ''}\0${link.as ?? ''}\0${href}`
      const nextPreloads: Record<string, string>[] = []
      for (const link of ahead) {
        if (link.rel !== 'modulepreload') {
          const linkTarget = link.href ? local(link.href, base) : null
          if (linkTarget && absorbed.has(linkTarget)) {
            throw new Error(`${name}: non-module preload references absorbed module ${link.href}`)
          }
          const href = resolve(link.href) ?? link.href
          const key = preloadKey(link, href)
          if (seenPreload.has(key)) continue
          seenPreload.add(key)
          nextPreloads.push({
            ...link,
            href,
            ...(linkTarget && integrities[linkTarget] ? { integrity: integrities[linkTarget] } : {}),
          })
          continue
        }
        const linkTarget = link.href ? local(link.href, base) : null
        if (linkTarget && (LAZY_ONLY_MODULES.has(linkTarget) || absorbed.has(linkTarget))) continue
        if (!linkTarget || !imports[linkTarget]) {
          throw new Error(`${name}: undeclared modulepreload ${link.href}`)
        }
        const deps = new Set<string>()
        closure(linkTarget, deps)
        for (const target of deps) {
          if (loaderImports.has(target)) continue
          const href = imports[target]
          const key = preloadKey(link, href)
          if (seenPreload.has(key)) continue
          seenPreload.add(key)
          nextPreloads.push({
            ...link,
            href,
            ...(integrities[target] ? { integrity: integrities[target] } : {}),
          })
        }
      }
      deferred.setAttribute('data-pronto-preloads', JSON.stringify(nextPreloads))
      for (const node of document.querySelectorAll('link[data-pronto-loader]')) node.remove()
      for (const target of loaderImports) hint(target)
    } else {
      // Header modulepreloads can resolve dependencies before the map exists;
      // native modulepreloads after the map preserve both identity and scheduling.
      for (const node of document.querySelectorAll('link[rel="modulepreload"]')) node.remove()
      for (const target of modules) hint(target)
    }
    for (const node of document.querySelectorAll('#pronto-assets, script[type="importmap"]')) node.remove()
    const map = document.createElement('script')
    map.setAttribute('type', 'importmap')
    map.setAttribute('id', 'pronto-assets')
    if (signature !== undefined) map.setAttribute('data-signature', signature)
    map.textContent = json
    document.head.prepend(map)
    const charset = document.querySelector('meta[charset]')
    if (charset) document.head.prepend(charset)
    const hashes = await Promise.all([...document.querySelectorAll('script:not([src])')].map(async script =>
      `'sha256-${btoa(String.fromCharCode(...await digest(encoder.encode(script.textContent!))))}'`))
    for (const hash of hashes) scripts.add(hash)
    const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')
    if (csp) {
      const written = csp.getAttribute('content')!
      const policy = options.frames?.length ? admitFrames(written, options.frames, name) : written
      if (!/(?:^|;)\s*script-src\s/.test(policy)) throw new Error(`${name}: its CSP has no script-src`)
      csp.setAttribute('content', policy.replace(/((?:^|;)\s*script-src(?:-elem)?)\s/g, `$1 ${hashes.join(' ')} `))
      // The policy must be active before the import map is parsed.
      document.head.prepend(csp)
    }
    // What precedes the document is kept as written: a door's template
    // directive (pronto's prerendered documents bind the deployment's origin
    // there) is no node a parser keeps.
    const prolog = source.slice(0, source.search(/<!doctype|<html/i))
    await Deno.writeTextFile(path.join(out, name), prolog + '<!doctype html>\n' + document.documentElement.outerHTML + '\n')
  }
  return { imports, screens, entries: entries.sort(), scripts: [...scripts].sort(), ...(signature !== undefined ? { signature } : {}), cfg }
}

/** Copies the addresses `previous` holds into `out`, each checked against its
 * name: a tab still running an earlier release fetches them after `out` is
 * served. Returns the directories that hold any. */
export async function retainReleases(out: string, previous: string): Promise<Set<string>> {
  separateAssetDirectories(out, previous)
  const directories = new Set<string>()
  async function retain(dir: string) {
    const entries: Deno.DirEntry[] = []
    for await (const entry of Deno.readDir(path.join(previous, dir))) entries.push(entry)
    const fileNames = new Set(entries.filter(e => e.isFile).map(e => e.name))
    const isSiblingSidecar = (fileName: string) =>
      SIDECAR_EXTS.some(ext => {
        if (!fileName.endsWith(ext)) return false
        const base = fileName.slice(0, -ext.length)
        return IMMUTABLE_NAME.test(base) && fileNames.has(base)
      })
    for (const entry of entries) {
      const name = path.join(dir, entry.name)
      if (entry.isDirectory) await retain(name)
      else if (entry.isFile && entry.name.startsWith('_immutable-') && !isSiblingSidecar(entry.name)) {
        const expected = IMMUTABLE_NAME.exec(entry.name)?.[1]
        const bytes = await Deno.readFile(path.join(previous, name))
        if (hex(await digest(bytes)) !== expected) throw new Error(`retained asset identity mismatch: ${name}`)
        await Deno.mkdir(path.join(out, dir), { recursive: true })
        await Deno.writeFile(path.join(out, name), bytes)
        for (const ext of SIDECAR_EXTS) {
          const sidecarName = entry.name + ext
          if (!fileNames.has(sidecarName)) continue
          const target = path.join(out, name + ext)
          try {
            await Deno.lstat(target)
            continue
          } catch (error) {
            if (!(error instanceof Deno.errors.NotFound)) throw error
          }
          const compressed = await Deno.readFile(path.join(previous, name + ext))
          let decoded: Uint8Array
          try {
            decoded = ext === '.br'
              ? zlib.brotliDecompressSync(compressed, { maxOutputLength: bytes.length })
              : zlib.zstdDecompressSync(compressed, { maxOutputLength: bytes.length })
          } catch {
            throw new Error(`retained compressed asset identity mismatch: ${name}${ext}`)
          }
          if (decoded.length !== bytes.length || hex(await digest(decoded)) !== expected) {
            throw new Error(`retained compressed asset identity mismatch: ${name}${ext}`)
          }
          await Deno.writeFile(target, compressed)
        }
        directories.add('/' + dir.split(path.sep).filter(Boolean).map(encodeURIComponent).join('/'))
      }
    }
  }
  await retain('')
  return directories
}

export function separateAssetDirectories(out: string, previous: string) {
  const overlaps = [path.relative(out, previous), path.relative(previous, out)].some(relative =>
    relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)))
  if (overlaps) throw new Error('previous assets and output must be separate directory trees')
}
