import {interpretScreen} from '../../../interpreter/screen.js';
import {replayEarlyGestures} from '../../../interpreter/early-replay.js';
import {createStore} from './store.js';
import program from './program.json' with {type:'json'};
import station from './station.json' with {type:'json'};
import handlers from './handlers.json' with {type:'json'};
let handle,store,abort;
window.start=async mode=>{
 if(handle){handle.stop();abort?.abort();await store.dispose()}
 const widget=mode==='station'?station:program;store=await createStore(widget,mode==='baseline');const mount=document.querySelector('main');mount.replaceChildren();
 const route={path:'/',screen:mode==='baseline'?'combobox':'published',files:{html:mode==='baseline'?'baseline.html':mode==='station'?'station.html':'published.html',css:'published.css',handlers:mode==='baseline'?[]:Object.keys(handlers)}};
 const cfg={tables:['ui','candidates',widget.output.entity],keys:{ui:'id',[widget.output.entity]:'id',candidates:'id'},schema:{ui:{fields:[{name:'phase',type:'string',default:'closed'},{name:'draft',type:'string'},{name:'active',type:'string'}]},[widget.output.entity]:{fields:[{name:widget.output.field,type:'string'}]}},routes:[route,{screen:'catalog',path:'/catalog'},...['command','picker','select','slider'].map(screen=>({screen,path:`/${screen}`}))]};
 handle=await interpretScreen(mount,location.href,route,store,{},cfg);await replayEarlyGestures(document,()=>handle.settle());
 abort=new AbortController();
 if(mode!=='baseline'){
  const unbind=store.subscribe('ui',()=>{if(abort.signal.aborted)return;const input=mount.querySelector('#picker-input'),row=store.answer('ui')[0];if(input&&input.value!==row.draft)input.value=row.draft});
  abort.signal.addEventListener('abort',unbind,{once:true});
  mount.addEventListener('pointerdown',event=>{if(event.target.closest('button'))event.preventDefault()},{signal:abort.signal});
  mount.addEventListener('click',event=>{if(event.target.closest('button'))mount.querySelector('#picker-input')?.focus()},{capture:true,signal:abort.signal});
  document.addEventListener('pointerdown',event=>{if(!mount.contains(event.target))mount.querySelector('[data-machine]')?.dispatchEvent(new Event('outside',{bubbles:true}))},{signal:abort.signal});
 }
 window.probe={store,handle,mode,async settle(){await handle.settle()},async stop(){handle.stop();abort.abort();await store.dispose()},get row(){return store.answer(mode==='baseline'?'combobox_demo':'ui')[0]}};
};
window.ready=true;
