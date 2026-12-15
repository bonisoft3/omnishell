export const change=()=>{throw Error('Selection binding cannot run during authoring')};
const allowed={ComboBox:['value','onChange','disabledKeys'],Label:[],Input:['placeholder'],Button:['aria-label'],Popover:[],ListBox:[],ListBoxItem:['id','textValue','key']};
export function describe(part,props,...children){
 if(!Object.hasOwn(allowed,part))throw Error('Unsupported component');
 const result={};
 for(const [key,value]of Object.entries(props??{})){
  if(!allowed[part].includes(key))throw Error(`Unsupported ${part}.${key}`);
  if(key==='key'){if(typeof value!=='string'&&typeof value!=='number')throw Error('Invalid JSX key');continue;}
  if(key==='onChange'){if(value!==change)throw Error('Only declared selection binding is supported');result[key]='selection';}
  else {if(typeof value==='function'||typeof value==='object'&&value!==null&&!Array.isArray(value))throw Error('Unsupported property value');result[key]=value;}
 }
 return {part,props:result,children:children.flat().filter(value=>value!==null&&value!==false)};
}
