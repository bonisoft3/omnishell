({context}) => {
 const p=context.rows.preferences[0];
 const genres=context.rows.genre.filter(g=>g.active==='true').map(g=>g.id);
 const events=context.rows.event;
 const query=p.query.trim().toLowerCase();
 const updates=[];
 let count=0;
 for(const e of events){
  const visible=(!query||(e.artist+' '+e.title).toLowerCase().includes(query))&&(!p.city||e.city===p.city)&&(!genres.length||genres.includes(e.genre))&&(p.savedOnly!=='true'||e.saved==='true');
  if(visible)count++;
  if(e.visible!==String(visible))updates.push({op:'patch',entity:'event',id:e.id,row:{visible:String(visible)}});
 }
 const next={count:String(count),resultLabel:count===1?'event to get into':'events to get into',savedCount:String(events.filter(e=>e.saved==='true').length),heading:p.savedOnly==='true'?'Your weekend, on repeat.':'Find your next good night.',filters:(p.city||'All cities')+' · '+(genres.join(' + ')||'All sounds'),empty:String(count===0),savedOnly:p.savedOnly};
 const current=context.items[0];
 if(Object.keys(next).some(k=>next[k]!==current[k]))updates.push({op:'patch',id:'main',row:next});
 return {updates};
}
