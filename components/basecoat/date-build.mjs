import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

export async function buildDatePicker() {
  const work = await mkdtemp(join(tmpdir(), 'basecoat-date-'));
  const vendor = new URL('./node_modules/flatpickr/', import.meta.url);
  try {
    const modules = [
      ['flatpickr.js', new URL('dist/esm/index.js', vendor), 'flatpickr-4.6.13.patch'],
      ['date-picker.js', new URL('./node_modules/basecoat-css/dist/js/date-picker.js', import.meta.url), 'basecoat-date-picker-1.4.5.patch'],
    ];
    for (const [file, src, patch] of modules) {
      await writeFile(join(work, file), await readFile(src));
      execFileSync('git', ['apply', '--no-index', fileURLToPath(new URL('./patches/' + patch, import.meta.url))], {cwd: work});
    }
    const license = await readFile(new URL('LICENSE.md', vendor), 'utf8');
    await build({
      stdin: {contents:await readFile(join(work, 'flatpickr.js'), 'utf8'), resolveDir:fileURLToPath(new URL('dist/esm/', vendor))},
      banner:{js:'/*! ' + license.trim() + ' */'}, bundle:true, minify:true, format:'esm',
      outfile:fileURLToPath(new URL('./flatpickr.js', import.meta.url)),
    });
    return await readFile(join(work, 'date-picker.js'), 'utf8');
  } finally { await rm(work, {recursive:true, force:true}); }
}
