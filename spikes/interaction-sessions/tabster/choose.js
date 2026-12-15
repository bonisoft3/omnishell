({event})=>({updates:event.type==='click'?[{op:'patch',entity:'settings',id:'the',row:{value:event.id}}]:[]})
