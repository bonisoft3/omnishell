import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export async function comboSource(path){
 const source=await readFile(path,'utf8'),hash=createHash('sha256').update(source).digest('hex');
 if(hash!=='584fffe7c3f5ee6cba85017368786186d16d157628e633a208ab7655ca6fd4df')throw Error(`Unexpected combobox ${hash}`);
 const start=source.indexOf('    let { keyboardProps: keyboardProps } =');
 const end=source.indexOf('    let onBlur =',start);
 let block=source.slice(start,end).replaceAll('({\n        shortcuts:', '({\n        isEventWithin: props.isEventWithin,\n        shortcuts:');
 const beginTab=block.indexOf('            Tab: ()=>{'),endTab=block.indexOf('            Escape: ()=>{',beginTab);
 block=block.slice(0,beginTab)+"            Tab: ()=>{throw Error('Tab is outside this boundary');},\n"+block.slice(endTab);
 return {hash,source:source+`\nexport function createComboKeyboard(props,state,collectionProps) {\n const listBoxRef={current:null};\n ${block}\n return (0, $a4e76a5424781910$export$e08e3b67e392101e)(state.isOpen && collectionProps.onKeyDown,keyboardProps.onKeyDown,repeatKeyboardProps.onKeyDown);\n}\n`};
}
