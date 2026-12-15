({context}) => ({updates:[{op:'patch',entity:'preferences',id:'main',row:{savedOnly:String(context.rows.preferences[0].savedOnly!=='true')}}]})
