import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { candidates } from './candidates.mjs';

export const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../..');
export async function prepare(name, dir) {
  const candidate = candidates[name];
  const template = '<template data-item>' + candidate.row + '</template>';
  const widget = candidate.markup(
    'data-live="interaction_destination_options" data-order="order.asc"',
    template,
  );
  const fixture = await packageScreen(dir, {
    widget,
    field: 'destination',
    imports: candidate.imports,
    host: './host.js',
    name,
  });
  const { site, product } = fixture;
  const plainRows = [['casa-brisa', 'Comporta'], ['corte-oliva', 'Crete']].map(([id, label]) =>
    candidate.row.replaceAll('{id}', id).replaceAll('{disabled}', 'false').replace(
      ' data-text="{label}">',
      '>' + label,
    )
  ).join('');
  await writeFile(
    resolve(site, 'plain.html'),
    '<!doctype html><html lang="en"><style>[data-popover][aria-hidden=true]{display:none}</style>' +
      candidate.markup('', plainRows) + '<script type="module" src="/vendor.js"></script></html>',
  );
  await writeFile(resolve(site, 'vendor.js'), product.outputFiles[0].contents);
  return fixture;
}

export async function packageScreen(dir, { widget, field, imports, host, name, alias, plugins = [], css = "" }) {
  const app = resolve(dir, 'app');
  await cp(resolve(root, 'apps/elsewhere-pronto-packaged'), app, {
    recursive: true,
    filter: (path) => !path.endsWith('/node_modules') && !path.endsWith('/.git'),
  });
  const shell = resolve(app, 'shell');
  const routeFile = resolve(shell, 'screens/discover.html');
  const effect = {
    op: 'upsert',
    entity: 'search',
    values: { id: 'filters', [field]: { type: 'event', params: { field: 'value' } } },
  };
  const machine = {
    field: 'phase',
    initial: 'closed',
    states: { closed: { on: { 'change@probe-commit': { effect } } } },
  };
  const html = (await readFile(routeFile, 'utf8')).replace(
    /<!-- interaction:destination:start -->[\s\S]*?<!-- interaction:destination:end -->/,
    () =>
      `<div data-live="interaction_destination_state" data-filter="id=eq.filters" data-machine='${
        JSON.stringify(machine)
      }'><template data-item><input hidden id="probe-commit"></template></div>${widget}`,
  ).replace('</header>', '<a data-route="away" id="leave">Leave</a></header>');
  await writeFile(routeFile, html);
  const sheet = resolve(shell, 'screens/discover.css');
  await writeFile(
    sheet,
    (await readFile(sheet, 'utf8')) +
      '\n#candidate {display:block; min-width:18rem} #candidate [data-popover][aria-hidden=true]{display:none}' + css,
  );
  const cfgPath = resolve(shell, 'shell.json');
  const cfg = JSON.parse(await readFile(cfgPath));
  cfg.hostDom.probe = {
    src: 'shell/hatches/probe.js',
    note: 'Isolated comparison of upstream selection controls.',
  };
  cfg.routes[0].hatches.push('probe');
  cfg.routes.push({
    path: '/away',
    screen: 'away',
    ssr: 'spa',
    states: ['populated'],
    files: {
      html: 'shell/screens/away.html',
      css: 'shell/screens/away.css',
      handlers: [],
      adapters: [],
      shared: [],
    },
  });
  await writeFile(
    resolve(shell, 'screens/away.html'),
    '<section data-screen="away" class="screen"><button id="outside">Away</button><a id="back" data-route="discover">Return</a></section>',
  );
  await writeFile(resolve(shell, 'screens/away.css'), '');
  await writeFile(cfgPath, JSON.stringify(cfg));
  const modules = imports.map((entry) => `import ${JSON.stringify(entry)};`).join('\n');
  const product = await build({
    stdin: {
      contents: modules + '\nexport {default} from ' + JSON.stringify(host) + ';',
      resolveDir: here,
    },
    alias,
    plugins,
    define: { CANDIDATE: JSON.stringify(name) },
    bundle: true,
    minify: true,
    format: 'esm',
    write: false,
    metafile: true,
  });
  await writeFile(resolve(shell, 'hatches/probe.js'), product.outputFiles[0].contents);
  const site = resolve(dir, 'site');
  await mkdir(site, { recursive: true });
  execFileSync('deno', [
    'run',
    '-A',
    '--config',
    'plugins/pronto/bundle/deno.json',
    'plugins/pronto/bundle/bundle.ts',
    app,
    '--omnishell',
    'plugins/omnishell',
    '--mecha',
    'libraries/mecha',
    '--out',
    site,
  ], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
  await cp(resolve(app, 'assets'), resolve(site, 'assets'), { recursive: true });
  return {
    site,
    product,
    react: Object.keys(product.metafile.inputs).filter((p) =>
      /node_modules\/(?:react(?:-dom|-aria)?\/|@react-aria\/)/.test(p)
    ),
  };
}
