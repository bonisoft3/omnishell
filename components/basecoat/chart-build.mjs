import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

export async function buildChart(source, basecoatLicense) {
  const end = '  const chart = (target, config = {}) => {';
  if (source.split(end).length !== 2) throw Error('Unexpected pinned chart initializer');
  source = source.slice(0,source.indexOf(end));
  for (const [before, after] of [
    ["document.body.appendChild(tooltip);", "canvas.parentElement.appendChild(tooltip);"],
    ["canvas._basecoatChartContainer.insertAdjacentElement('afterend', legend);", "canvas.parentElement.appendChild(legend);"],
    ["console.error(`Invalid JSON in ${name}:`, error);\n      return undefined;", "throw Error('Invalid chart data in ' + name, {cause:error});"],
  ]) {
    if (source.split(before).length !== 2) throw Error('Unexpected pinned chart source: ' + before);
    source = source.replace(before,after);
  }
  const contents = `import Chart from 'chart.js/auto';
export let initialize;
${source}
  initialize = root => {
    const canvas = root.querySelector(':scope > canvas');
    const render = () => initChart(canvas, {Chart});
    render();
    const observer = new MutationObserver(render);
    observer.observe(root.ownerDocument.documentElement, {attributes:true,attributeFilter:['class','data-style-variant']});
    root.ownerDocument.addEventListener('basecoat:themechange', render);
    root.ownerDocument.addEventListener('basecoat:stylechange', render);
    root._destroy = () => {
      observer.disconnect();
      root.ownerDocument.removeEventListener('basecoat:themechange', render);
      root.ownerDocument.removeEventListener('basecoat:stylechange', render);
      canvas._destroy();
      delete root.dataset.basecoatChartContainer;
    };
    root.dataset.chartInitialized = 'true';
  };
})();`;
  const licenses = await Promise.all(['chart.js','@kurkle/color'].map(pkg => readFile(new URL('./node_modules/'+pkg+'/LICENSE.md',import.meta.url),'utf8')));
  const result = await build({stdin:{contents,resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,format:'esm',minify:true,write:false,legalComments:'none'});
  return '/*!\n' + [basecoatLicense,...licenses].join('\n') + '\n*/\n' + result.outputFiles[0].text;
}
