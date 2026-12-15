import {createCollection,createLiveQueryCollection,localOnlyCollectionOptions,eq,toArray,BasicIndex,BTreeIndex} from '@tanstack/db';
import program from './program.json' with {type:'json'};
export async function createStore(widget=program,baseline=false){
 const options=widget.options.map(option=>({...option,id:baseline?option.label:option.id})), initial=options.find(option=>option.id===(baseline?widget.options[0].label:widget.value));if(!initial)throw Error("Invalid initial value");
 const output=widget.output;
 const facts=createCollection(localOnlyCollectionOptions({getKey:row=>row.id,initialData:options.map(option=>({...option,owner:'the'}))}));
 const ui=createCollection(localOnlyCollectionOptions({getKey:row=>row.id,initialData:[{id:'the',phase:'closed',draft:initial.label,active:''}]}));
 const bound=createCollection(localOnlyCollectionOptions({getKey:row=>row.id,initialData:[{id:'the',choice:initial.id}]}));
 facts.createIndex(row=>row.owner,{indexType:BasicIndex});facts.createIndex(row=>row.order,{indexType:BTreeIndex});ui.createIndex(row=>row.id,{indexType:BasicIndex});
 const visible=createLiveQueryCollection({query:q=>q.from({option:facts}).join({ui},({option,ui})=>eq(option.owner,ui.id),'inner').fn.where(({option,ui})=>option.label.toLowerCase().includes(ui.draft.toLowerCase())).orderBy(({option})=>option.order).select(({option,ui})=>({id:option.id,owner:option.owner,label:option.label,disabled:option.disabled,order:option.order,active:eq(option.id,ui.active)}))});
 const enabled=createLiveQueryCollection({query:q=>q.from({option:visible}).where(({option})=>eq(option.disabled,false)).orderBy(({option})=>option.order)});
 const all=createLiveQueryCollection({query:q=>q.from({option:facts}).orderBy(({option})=>option.order)});
 for(const view of [all,visible,enabled])view.createIndex(row=>row.owner,{indexType:BasicIndex});bound.createIndex(row=>row.id,{indexType:BasicIndex});
 const candidates=createLiveQueryCollection({query:q=>q.from({option:visible}).join({bound},({option,bound})=>eq(option.owner,bound.id),'inner').orderBy(({option})=>option.order).select(({option,bound})=>({...option,selected:eq(option.id,bound.choice)}))});
 const joined=createLiveQueryCollection({query:q=>q.from({ui}).join({bound},({ui,bound})=>eq(ui.id,bound.id),'inner').select(({ui,bound})=>({...ui,choiceKey:bound.choice,all:toArray(q.from({option:all}).where(({option})=>eq(option.owner,ui.id)).orderBy(({option})=>option.order).select(({option})=>({...option}))),candidates:toArray(q.from({option:visible}).where(({option})=>eq(option.owner,ui.id)).orderBy(({option})=>option.order).select(({option})=>({...option}))),enabled:toArray(q.from({option:enabled}).where(({option})=>eq(option.owner,ui.id)).orderBy(({option})=>option.order).select(({option})=>({...option})))}))});
 const enriched=createLiveQueryCollection({query:q=>q.from({row:joined}).fn.select(({row})=>({...row,choice:row.all.find(option=>option.id===row.choiceKey)?.label??'',candidateDraft:row.draft,activeDom:row.active?`option-${row.active}`:'',expanded:row.phase==='open',empty:row.candidates.length===0}))});
 const outputView=createLiveQueryCollection({query:q=>q.from({bound}).fn.select(({bound})=>({id:output.id,[output.field]:bound.choice}))});
 const views={ui:enriched,candidates,[output.entity]:outputView};
 const observations=Object.values(views).map(view=>view.subscribeChanges(()=>{}));
 await Promise.all(Object.values(views).map(view=>view.preload()));
 const writes=[],localWrites=[];let disposed=false;
 const answer=table=>{if(disposed)throw Error('Disposed store');if(!views[table])throw Error(`Unknown table ${table}`);return views[table].toArray};
 const upsertBy=(table,values)=>{if(disposed)throw Error('Disposed store');if(table!==output.entity||values.id!==output.id||Object.keys(values).sort().join(',')!==[output.field,'id'].sort().join(',')||!all.toArray.some(option=>option.id===values[output.field]&&!option.disabled))throw Error('Invalid semantic commit');writes.push({...values});bound.update('the',row=>{row.choice=values[output.field]});return Promise.resolve()};
 return {answer,query:async table=>answer(table),subscribe:(table,fn)=>{const subscription=views[table].subscribeChanges(fn,{includeInitialState:false});return ()=>subscription.unsubscribe()},writes,localWrites,
  write(table,edits,_refused,onApplied){if(disposed||table!=='ui')throw Error('Invalid local write');for(const edit of edits){if(edit.key!=='the'||Object.keys(edit.row).some(key=>!['id','phase','draft','active'].includes(key)))throw Error('Undeclared local field');ui.update('the',row=>Object.assign(row,edit.row));localWrites.push(structuredClone(edit.row))}onApplied?.();return Promise.resolve()},
  upsertBy,async admit(choice){if(!all.toArray.some(option=>option.id===choice))throw Error('Unknown admission');bound.update('the',row=>{row.choice=choice});ui.update('the',row=>{row.draft=all.toArray.find(option=>option.id===choice).label;row.active=''});},
  async changeOption(id,changes){if(Object.keys(changes).some(key=>!['label','disabled','order'].includes(key)))throw Error('Unknown option field');facts.update(id,row=>Object.assign(row,changes));},
  async removeOption(id){facts.delete(id);},
  async dispose(){if(disposed)return;disposed=true;observations.forEach(subscription=>subscription.unsubscribe());await Promise.all([enriched,joined,candidates,outputView,enabled,visible,all,ui,bound,facts].map(collection=>collection.cleanup()))}
 };
}
