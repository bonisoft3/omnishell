({context,event}) => {
  const e = context.items.find(row => row.id === event.id);
  const saved = !e.saved;
  return {updates:[{op:'patch',entity:'events',id:e.id,row:{saved,saveLabel:saved ? 'Remove from saved' : 'Save event',saveIcon:saved ? '♥' : '+'}}]};
}
