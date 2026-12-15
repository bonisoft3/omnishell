import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import '../../interpreter/vendor/ses.umd.min.js';
const bundled = await build({entryPoints:['entry.js'],bundle:true,format:'iife',globalName:'Probe',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
lockdown();
const compartment = new Compartment();
const run = name => JSON.parse(compartment.evaluate(`${bundled.outputFiles[0].text}\nJSON.stringify(Probe.${name}())`));
const sources = {};
for (const path of ['react-stately/dist/private/combobox/useComboBoxState.mjs', 'react-stately/dist/private/selection/SelectionManager.mjs', 'react-aria/dist/private/combobox/useComboBox.mjs', 'react-aria/dist/private/selection/ListKeyboardDelegate.mjs', '@zag-js/combobox/dist/combobox.machine.mjs', '@zag-js/combobox/dist/combobox.connect.mjs', '@zag-js/core/dist/scope.mjs']) sources[path] = createHash('sha256').update(await readFile(`node_modules/${path}`)).digest('hex');
const results = {node:process.version,sources,environment:run('environment'),reactPure:run('reactPure'),zagPure:run('zagPure'),rootAuthority:run('rootAuthority'), rootWithoutDOM:run('zagRoot'),expectedFailures:{}};
assert.ok(Object.values(results.environment).every(value=>value==='undefined'));
assert.deepEqual(results.reactPure,{rejectedDisabled:[],selected:['c'],next:'c',previous:'a',first:'a',last:'c'});
assert.equal(results.zagPure.highlighted,'c');
assert.deepEqual(results.zagPure.value,['c']);
assert.equal(results.zagPure.input,'C');
assert.equal(results.zagPure.emitted.length,1);
assert.equal(results.zagPure.transitionFound,true);
assert.deepEqual(results.rootAuthority,{sameDocument:true,sameWindow:true});
for (const name of ['zagFocus','reactLayout']) {
  assert.throws(()=>run(name), error=>{
    results.expectedFailures[name] = {name:error.name,message:error.message};
    return /requestAnimationFrame|document|escape/.test(error.message);
  });
}
await writeFile('results.json', JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify(results,null,2));
