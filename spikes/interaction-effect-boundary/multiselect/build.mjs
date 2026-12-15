import { mkdtemp, copyFile, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { build } from 'esbuild'
const dir = await mkdtemp(join(tmpdir(), 'multi-')),
  cue = process.env.CUE_BIN ?? 'cue'
try {
  for (const file of ['widget.cue', 'component.cue', 'actions.cue'])
    await copyFile(`multiselect/${file}`, join(dir, file))
  await copyFile('../../machine.cue', join(dir, 'machine.cue'))
  for (const [source, field] of [
    ['component.cue', 'program'],
    ['actions.cue', 'actions']
  ]) {
    const data = execFileSync(cue, ['export', source, 'widget.cue', 'machine.cue', '-e', field], { cwd: dir })
    await writeFile(`multiselect/${field}.json`, data)
    const widget = JSON.parse(data)
    await writeFile(join(dir, 'chart.json'), JSON.stringify(widget.machine))
    execFileSync(cue, ['vet', 'machine.cue', 'chart.json', '-d', '#Machine'], { cwd: dir })
  }
  const original = JSON.parse(await readFile('multiselect/program.json'))
  const rejected = []
  for (const [name, mutate] of Object.entries({
    duplicateId: (w) => (w.options[1].id = w.options[0].id),
    unknownSelection: (w) => (w.selected = ['missing']),
    wrongMode: (w) => (w.selectionMode = 'single'),
    reservedField: (w) => (w.output.field = 'id')
  })) {
    const value = structuredClone(original)
    delete value.machine
    mutate(value)
    await writeFile(join(dir, 'bad.json'), JSON.stringify(value))
    if (
      spawnSync(cue, ['vet', 'machine.cue', 'widget.cue', 'bad.json', '-d', '#MultiSelect'], { cwd: dir }).status === 0
    )
      throw Error(name)
    rejected.push(name)
  }
  await writeFile('multiselect/build-results.json', JSON.stringify({ passed: true, rejected }, null, 2) + '\n')
} finally {
  await rm(dir, { recursive: true })
}
const handlers = {}
for (const name of Object.keys(await import('./leaves.js'))) {
  const result = await build({
    stdin: {
      contents: `import {${name}} from './multiselect/leaves.js';export default ${name}`,
      resolveDir: process.cwd()
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'Leaf'
  })
  handlers[`${name}.js`] = result.outputFiles[0].text + '\nLeaf.default;'
}
await writeFile('multiselect/handlers.json', JSON.stringify(handlers))
await build({
  entryPoints: ['multiselect/browser.jsx'],
  bundle: true,
  format: 'esm',
  outfile: 'multiselect/browser.bundle.js',
  define: { 'process.env.NODE_ENV': '"production"' }
})
