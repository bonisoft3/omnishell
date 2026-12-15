({context}) => {
  const u = context.items[0];
  if (!u) return {updates: []};
  const events = context.rows.events;
  const genres = ['Electronic', 'Indie', 'Jazz', 'Global'].filter(g => u[g]);
  const query = u.query.trim().toLowerCase();
  let resultcount = 0;
  let savedcount = 0;
  const updates = [];
  for (const e of events) {
    if (e.saved) savedcount += 1;
    const visible = (!query || (e.artist + ' ' + e.title).toLowerCase().includes(query)) && (!u.city || e.city === u.city) && (!genres.length || genres.includes(e.genre)) && (!u.savedonly || e.saved);
    if (visible) resultcount += 1;
    if (visible !== e.visible) updates.push({op:'patch',entity:'events',id:e.id,row:{visible}});
  }
  const values = {resultcount,savedcount,citylabel:u.city || 'All cities',active: !(query || u.city || genres.length || u.savedonly),hasresults:resultcount > 0};
  const patch = {};
  for (const key of Object.keys(values)) if (u[key] !== values[key]) patch[key] = values[key];
  if (Object.keys(patch).length) updates.push({op:'patch',entity:'ui',id:u.id,row:patch});
  return {updates};
}
