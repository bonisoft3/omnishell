export const matches=(label,draft,showAll)=>showAll||label.toLowerCase().includes(draft.toLowerCase());
export function guard(row,name,event){
 if(!['enabled','selectable'].includes(name))throw Error('Unknown guard');
 return event.enabled.some(option=>option.id===(name==='enabled'?row.highlighted:event.key));
}
export function reduce(row,arrow,event){
 const next={...row,phase:arrow.target??row.phase,effects:[]};
 const label=key=>event.all.find(option=>option.id===key)?.label??'';
 const emit=(type,value)=>next.effects.push({type,value});
 switch(arrow.reduce){
  case 'focus':next.focused=true;break;
  case 'input':next.draft=event.value;next.showAll=false;next.highlighted=null;if(next.draft===''&&row.value!==null&&row.phase!=='composing'){next.value=null;emit('commit',null)}break;
  case 'next':case 'previous':{
   const direction=arrow.reduce==='next'?1:-1,choices=row.phase==='closed'?event.all.filter(option=>!option.disabled):event.enabled;
   const index=choices.findIndex(option=>option.id===row.highlighted);
   const at=index<0?(direction===1?0:choices.length-1):Math.max(0,Math.min(choices.length-1,index+direction));
   next.highlighted=choices[at]?.id??null;if(row.phase==='closed')next.showAll=true;
   emit('cancel',true);emit('focus',null);break;
  }
  case 'select':case 'commit':next.value=arrow.reduce==='select'?event.key:row.highlighted;next.draft=label(next.value);next.highlighted=null;next.showAll=false;emit('cancel',true);emit('commit',next.value);break;
  case 'revert':next.draft=label(row.value);next.highlighted=null;next.showAll=false;break;
  case 'admit':next.value=event.value;next.draft=label(event.value);next.highlighted=null;next.showAll=false;break;
  case 'options':if(!event.enabled.some(option=>option.id===row.highlighted))next.highlighted=null;break;
  case 'compose':next.highlighted=null;break;
  case 'endCompose':next.draft=event.value;next.showAll=false;next.highlighted=null;if(next.draft===''&&row.value!==null){next.value=null;emit('commit',null)}break;
  case 'dispose':emit('dispose',null);break;
  default:throw Error('Unknown reducer');
 }
 return next;
}
export const authority=()=>({document:typeof document,window:typeof window,fetch:typeof fetch,setTimeout:typeof setTimeout});
