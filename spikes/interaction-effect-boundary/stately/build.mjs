import {build} from 'esbuild';
import {writeFile} from 'node:fs/promises';
const hooks = ['useState','useReducer','useRef','useMemo','useCallback','useEffect','useContext','useLayoutEffect','useInsertionEffect','createContext','createElement','isValidElement','Fragment','Children'];
const model = await build({entryPoints:['stately/model.js'],bundle:true,format:'iife',globalName:'Model',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}, plugins:[{name:'public-react-hooks',setup(build){
  build.onResolve({filter:/^react$/},()=>({path:'react',namespace:'hooks'}));
  build.onLoad({filter:/.*/,namespace:'hooks'},()=>({contents:`export default Hooks; ${hooks.map(name=>`export const ${name}=Hooks.${name};`).join('\n')}`}));
}}]});
await writeFile('stately/model-source.js', `export default ${JSON.stringify(model.outputFiles[0].text+'\nModel')};\n`);
await build({entryPoints:['stately/browser.js'],outfile:'stately/browser.bundle.js',bundle:true,format:'esm',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
