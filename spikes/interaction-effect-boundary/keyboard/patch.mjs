import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export async function keyboardSource(path){
 const source=await readFile(path,'utf8');
 const hash=createHash('sha256').update(source).digest('hex');
 if(path.endsWith('/useKeyboard.mjs')){
  if(hash!=='c265eb252a8e6f4135d2deb1fd71c3c89f929e0fd161dfc61ae2388911eccc19')throw Error(`Unexpected keyboard ${hash}`);
  const condition='(0, $23f2114a1b82827e$export$4282f70798064fe0)(e.currentTarget, (0, $23f2114a1b82827e$export$e58f029f0fbfdb29)(e))';
  if(source.split(condition).length!==3)throw Error('Unexpected containment count');
  return {source:source.replaceAll(condition,`(props.isEventWithin ? props.isEventWithin(e) : ${condition})`),hash};
 }
 if(hash!=='8d5b32332fbaa50ed1f158f2efd76088a41a94cfc10e5a52f4829805bacdc6cc')throw Error(`Unexpected collection ${hash}`);
 const start=source.indexOf('    const navigateToKey =');
 const end=source.indexOf('    // Store the scroll position');
 let block=source.slice(start,end);
 const tabStart=block.indexOf('    let tab =');
 const tabEnd=block.indexOf('    let withShiftSel =');
 block=block.slice(0,tabStart)+`    const tab = () => { throw Error('Tab requires browser focus traversal'); };\n    const shiftTab = tab;\n`+block.slice(tabEnd);
 block=block.replaceAll('({\n        shortcuts:', '({\n        isEventWithin: options.isEventWithin,\n        shortcuts:');
 const extraction=`\nexport function createCollectionKeyboard(options) {\n const {manager,delegate,direction='ltr',shouldFocusWrap=false,selectOnFocus=true,disallowSelectAll=false,escapeKeyBehavior='clearSelection',disallowEmptySelection=false}=options;\n const linkBehavior='action';\n ${block}\n return (0, $bbaa08b3cd72f041$export$9d1611c77c2fe928)(keyboardProps,repeatKeyboardProps);\n}\n`;
 return {source:source+extraction,hash};
}
