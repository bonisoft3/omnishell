import {ListCollection} from 'react-stately/private/list/ListCollection';
export const items=['a','b','c','d','e','f'].map(key=>({key,type:'item',textValue:`${key.toUpperCase()} item`,props:{},childNodes:[]}));
export const makeCollection=()=>new ListCollection(items.map(item=>({...item})));
export function exercise(delegate){
 const results={};
 for(const method of ['getNextKey','getPreviousKey','getKeyBelow','getKeyAbove','getKeyLeftOf','getKeyRightOf','getKeyPageAbove','getKeyPageBelow']) {
  if(!delegate[method]){results[method]='absent';continue;}
  results[method]=Object.fromEntries(items.map(item=>[item.key,delegate[method](item.key)]));
 }
 results.first=delegate.getFirstKey();results.last=delegate.getLastKey();
 results.search=['a','b','c','f','z'].map(text=>delegate.getKeyForSearch(text));
 return results;
}
