import '@ui-sdk/web/combobox';
import '@ui-sdk/web/dialog';
import '@ui-sdk/web/input';
export default function mount(screen,{store,signal}) {
 const city=screen.querySelector('#city-picker');
 const search=screen.querySelector('#search-input');
 const bridge=(selector,value)=>{
  const input=screen.querySelector(selector);
  input.value=value;
  input.dispatchEvent(new Event('change',{bubbles:true}));
 };
 for(const [component,selector] of [[city,'#city-commit'],[search,'#query-commit']]){
  component.addEventListener('valuechange',event=>{
   const value=event.detail.value??'';
   queueMicrotask(()=>{if(!signal.aborted&&!event.defaultPrevented)bridge(selector,value)});
  },{signal});
 }
 const sync=()=>{
  const row=store.answer('preferences')?.[0];
  if(!row)throw Error('Missing preferences');
  if(search.value!==row.query)search.value=row.query;
  if((city.value??'')!==row.city)city.value=row.city||null;
 };
 const stop=store.subscribe('preferences',sync,{});
 sync();
 return()=>{stop();for(const el of screen.querySelectorAll('ui-dialog,ui-combobox'))el.open=false;};
}
