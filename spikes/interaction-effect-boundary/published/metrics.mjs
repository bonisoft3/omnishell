import {readFile,writeFile} from 'node:fs/promises';
import ts from 'typescript';
import {transform} from 'esbuild';
import {parseHTML} from 'linkedom';
const paths=['published/store.js','published/leaves.js','published/browser.js','published/screen.js','native/engine.js','native/transforms.js','native/browser.jsx'];
const result={method:'TypeScript parsed syntax tokens excluding trivia; esbuild formatted nonempty lines, not source physical lines. HTML inventory recurses template content.',sources:{},baselines:{}};
for(const path of paths){const source=await readFile(path,'utf8'),tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,path.endsWith('.jsx')?ts.ScriptKind.JSX:ts.ScriptKind.JS);let tokens=0;const count=node=>{if(node.kind>=ts.SyntaxKind.FirstToken&&node.kind<=ts.SyntaxKind.LastToken){if(node.kind!==ts.SyntaxKind.EndOfFileToken)tokens++;return}for(const child of node.getChildren(tree))count(child)};count(tree);const formatted=await transform(source,{loader:path.endsWith('.jsx')?'jsx':'js',legalComments:'none'});result.sources[path]={tokens,formattedLines:formatted.code.split('\n').filter(line=>line.trim()).length}}
for(const name of ['combobox','command']){const source=await readFile(new URL(`../../../../../apps/shadcnui/shell/screens/${name}.html`,import.meta.url),'utf8'),{document}=parseHTML(source),nodes=[];const visit=root=>{for(const node of root.querySelectorAll('*')){nodes.push(node);if(node.localName==='template')visit(node.content)}};visit(document);result.baselines[name]={regions:nodes.filter(node=>node.hasAttribute('data-live')).length,machines:nodes.filter(node=>node.hasAttribute('data-machine')).length,formDefinitions:nodes.filter(node=>node.localName==='form').length,dataKey:nodes.filter(node=>node.hasAttribute('data-key')).length}}
result.baselines.command.renderedFormsAtSixOptions=35;
await writeFile('published/metrics.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
