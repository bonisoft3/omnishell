({context,event}) => {
 const row=context.items.find(e=>e.id===event.id);
 const saved=row.saved!=='true';
 return {updates:[{op:'patch',id:row.id,row:{saved:String(saved),saveLabel:saved?'Saved to your weekend':'Save event'}}]};
}
