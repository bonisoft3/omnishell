import {build} from 'esbuild';
import {writeFile} from 'node:fs/promises';
import {keyboardSource} from '../keyboard/patch.mjs';
import {patchedSource} from '../delegate/patch.mjs';
import {comboSource} from './patch.mjs';
const common={bundle:true,write:false,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'}};
const names=['ComboBox','Label','Input','Button','Popover','ListBox','ListBoxItem'];
const author=await build({...common,entryPoints:['combobox/author-entry.js'],globalName:'Author',jsxFactory:'describe',inject:['combobox/descriptor-runtime.js'],plugins:[{name:'descriptor-vocabulary',setup(b){b.onResolve({filter:/^react-aria-components$/},()=>({path:'parts',namespace:'parts'}));b.onLoad({filter:/.*/,namespace:'parts'},()=>({contents:names.map(name=>`export const ${name}=${JSON.stringify(name)}`).join(';')}));}}]});
const hooks=['useState','useReducer','useRef','useMemo','useCallback','useEffect','useContext','useLayoutEffect','useInsertionEffect','createContext','forwardRef','createElement','isValidElement','Fragment','Children'];
const model=await build({...common,entryPoints:['combobox/model.js'],globalName:'Model',plugins:[{name:'confined-model',setup(b){
 b.onResolve({filter:/^react$/},()=>({path:'react',namespace:'hooks'}));b.onLoad({filter:/.*/,namespace:'hooks'},()=>({contents:`export default Hooks;${hooks.map(name=>`export const ${name}=Hooks.${name}`).join(';')}`}));
 b.onLoad({filter:/react-aria\/dist\/private\/(selection\/useSelectableCollection|interactions\/useKeyboard)\.mjs$/},async a=>({contents:(await keyboardSource(a.path)).source,loader:'js'}));
 b.onLoad({filter:/react-aria\/dist\/private\/selection\/ListKeyboardDelegate\.mjs$/},async a=>({contents:(await patchedSource(a.path)).source,loader:'js'}));
 b.onLoad({filter:/react-aria\/dist\/private\/combobox\/useComboBox\.mjs$/},async a=>({contents:(await comboSource(a.path)).source,loader:'js'}));
}}]});
await writeFile('combobox/sources.js',`export const author=${JSON.stringify(author.outputFiles[0].text+'\nAuthor')};\nexport const model=${JSON.stringify(model.outputFiles[0].text+'\nModel')};\n`);
await build({...common,write:true,entryPoints:['combobox/browser.jsx'],outfile:'combobox/browser.bundle.js',format:'esm',jsx:'automatic'});
