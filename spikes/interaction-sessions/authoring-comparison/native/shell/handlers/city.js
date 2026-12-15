({context,event}) => ({updates:[{op:'patch',entity:'ui',id:'filters',row:{city:context.items.find(row => row.id === event.id).value,cityquery:''}}]})
