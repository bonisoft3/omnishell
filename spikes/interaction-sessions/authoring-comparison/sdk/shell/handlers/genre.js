({context,event}) => ({updates:[{op:'patch',id:event.id,row:{active:String(context.items.find(g=>g.id===event.id).active!=='true')}}]})
