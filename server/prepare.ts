import { pathToFileURL } from 'node:url'
import { loadShell } from '../load-shell.ts'
import { renderDocuments } from '../render-documents.ts'
import * as path from 'node:path'
import { addressRelease, parseIceServers, retainReleases, separateAssetDirectories, type AddressOptions } from './release-addresses.ts'

function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    throw new Error(`preparation expects an object with fields: ${keys.join(', ')}`)
  }
  return value as Record<string, unknown>
}

function absolute(value: unknown, name: string): string {
  if (typeof value !== 'string' || !path.isAbsolute(value)) throw new Error(`${name} must be an absolute path`)
  return path.resolve(value)
}

export function preparationRequest(value: unknown) {
  const input = record(value, ['version', 'operation', 'tree', 'binding', 'previous', 'scripts'])
  if (input.version !== 1) throw new Error(`unsupported preparation version: ${input.version}`)
  if (input.operation !== 'check' && input.operation !== 'finalize') throw new Error('preparation operation must be check or finalize')
  const tree = absolute(input.tree, 'tree')
  const previous = input.previous === undefined ? undefined : absolute(input.previous, 'previous')
  if (previous) separateAssetDirectories(tree, previous)
  const scripts = input.scripts === undefined ? undefined : absolute(input.scripts, 'scripts')
  if (scripts) {
    separateAssetDirectories(tree, scripts)
    if (previous) separateAssetDirectories(previous, scripts)
  }
  const binding = record(input.binding, ['htmlSuffix', 'iceServers', 'frames', 'nativeBridge', 'ed25519Pkcs8', 'precompress', 'sourceMaps', 'documents'])
  let documents
  if (binding.documents !== undefined) {
    const { origin, declare } = record(binding.documents, ['origin', 'declare'])
    if (typeof origin !== 'string' || !origin || typeof declare !== 'string' || !declare) throw new Error('documents requires origin and declare')
    documents = { origin, declare }
  }
  const options: AddressOptions = {}
  if (binding.htmlSuffix !== undefined) {
    if (binding.htmlSuffix !== '' && binding.htmlSuffix !== '.txt') throw new Error('htmlSuffix must be empty or .txt')
    options.htmlSuffix = binding.htmlSuffix
  }
  if (binding.iceServers !== undefined) options.iceServers = parseIceServers(JSON.stringify(binding.iceServers))
  if (binding.frames !== undefined) {
    if (!Array.isArray(binding.frames) || !binding.frames.every(f => typeof f === 'string' && /^https:\/\/[^\s;,]+$/.test(f))) throw new Error('frames must be a list of https sources')
    options.frames = binding.frames
  }
  if (binding.nativeBridge !== undefined) {
    if (typeof binding.nativeBridge !== 'string' || !/^[a-f0-9]{64}$/.test(binding.nativeBridge)) throw new Error('nativeBridge must be a SHA-256 digest')
    options.nativeBridge = binding.nativeBridge
  }
  if (binding.ed25519Pkcs8 !== undefined) {
    if (typeof binding.ed25519Pkcs8 !== 'string' || !binding.ed25519Pkcs8) throw new Error('ed25519Pkcs8 must be a base64 key')
    options.ed25519PrivateKey = Uint8Array.from(atob(binding.ed25519Pkcs8.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
  }
  if (binding.precompress !== undefined) {
    if (typeof binding.precompress !== 'boolean') throw new Error('precompress must be a boolean')
    options.precompress = binding.precompress
  }
  if (binding.sourceMaps !== undefined) {
    if (typeof binding.sourceMaps !== 'boolean') throw new Error('sourceMaps must be a boolean')
    options.sourceMaps = binding.sourceMaps
  }
  return { tree, previous, scripts, options, documents, operation: input.operation }
}

async function stageDocuments(tree: string, { origin, declare }: { origin: string; declare: string }) {
  const { documentAddresses: expected } = await loadShell(tree, { inlineSeed: false })
  if (!Array.isArray(expected)) throw new Error('missing documentAddresses for release rendering')
  const pages = await renderDocuments(pathToFileURL(tree + path.sep), origin)
  if (JSON.stringify(expected.sort()) !== JSON.stringify([...pages.keys()].sort())) {
    throw new Error(`expected documents ${expected}, rendered ${[...pages.keys()]}`)
  }
  for (const [address, html] of pages) {
    const directory = path.resolve(tree, '.' + address)
    if (!address.startsWith('/') || (directory !== tree && !directory.startsWith(tree + path.sep))) throw new Error(`invalid document address: ${address}`)
    await Deno.mkdir(directory, { recursive: true })
    const file = path.join(directory, 'index.html')
    // Only Caddy interprets literal template actions in a screen's text.
    const body = origin.startsWith('{{') ? html.split(origin).map(part => part.replaceAll('{{', '{{"{{"}}')).join(origin) : html
    await Deno.writeTextFile(file, declare + '\n' + body, { createNew: true })
  }
}

async function main(args: string[]) {
  const [requestFlag, requestName, resultFlag, resultName, ...extra] = args
  if (requestFlag !== '--request' || !requestName || resultFlag !== '--result' || !resultName || extra.length) {
    throw new Error('usage: prepare.ts --request <request.json> --result <result.json>')
  }
  const request = preparationRequest(JSON.parse(await Deno.readTextFile(requestName)))
  for (const file of [requestName, resultName]) {
    separateAssetDirectories(request.tree, path.resolve(file))
    if (request.previous) separateAssetDirectories(request.previous, path.resolve(file))
  }
  if (request.scripts && [requestName, resultName].some(file => path.resolve(file) === request.scripts)) {
    throw new Error('scripts must not overwrite the request or result')
  }
  try {
    await Deno.lstat(resultName)
    throw new Error(`preparation result already exists: ${resultName}`)
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error
  }
  let result
  if (request.operation === 'check') {
    result = { version: 1, kind: 'validated', binding: { ...request.options, documents: request.documents } }
  } else {
    if (request.documents) await stageDocuments(request.tree, request.documents)
    const release = await addressRelease(request.tree, request.options)
    if (request.previous) await retainReleases(request.tree, request.previous)
    if (request.scripts) await Deno.writeTextFile(request.scripts, release.scripts.join(' '))
    result = { version: 1, kind: 'prepared', release }
  }
  await Deno.writeTextFile(resultName, JSON.stringify(result), { createNew: true })
}

if (import.meta.main) await main(Deno.args)
