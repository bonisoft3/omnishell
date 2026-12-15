const idPattern=/^[a-z][a-z0-9_-]*$/;
const textTypes=new Set(['text','search','email','tel','url','password','number','date','time','datetime-local','month','week']);
// The SDK excludes aria-hidden inputs from findControl, but still accepts select and textarea.
const kinds={
  'native-field':element=>element.localName==='textarea'||element.localName==='select'||element.localName==='input'&&textTypes.has((element.getAttribute('type')??'text').toLowerCase())&&element.getAttribute('aria-hidden')!=='true',
};

export function resolveControlTargets(screen,root,profile,targets) {
  const slots=profile.targets??{};
  if(targets===undefined&&Object.keys(slots).length===0)return Object.freeze({});
  if(!targets||typeof targets!=='object'||Array.isArray(targets))throw TypeError('Control requires declared target slots');
  if(!screen.contains(root))throw Error('Control root must belong to its screen');
  for(const name of Object.keys(targets))if(!Object.hasOwn(slots,name))throw Error(`Unsupported control target slot: ${name}`);
  const result={};
  const elements=[screen,...screen.querySelectorAll('[id]')];
  for(const [name,slot]of Object.entries(slots)){
    const id=targets[name];
    if(typeof id!=='string'||!idPattern.test(id))throw Error(`Control target ${name} requires a static ID`);
    const matches=elements.filter(element=>element.id===id);
    if(matches.length!==1)throw Error(`Control target ${name} requires exactly one same-screen element`);
    const target=matches[0];
    if(target.closest('template,[data-live]'))throw Error(`Control target ${name} must be static`);
    const accepts=kinds[slot.kind];
    if(!accepts)throw Error(`Unsupported control target kind: ${slot.kind}`);
    if(!accepts(target))throw Error(`Control target ${name} requires ${slot.kind}`);
    result[name]=target;
  }
  return Object.freeze(result);
}

export function bindControlTargets(screen,root,profile,targets) {
  if(Object.keys(profile.targets??{}).length===0)return()=>{};
  if(profile.tag!=='ui-label'||Object.keys(targets).length!==1||!targets.control)throw Error('Unsupported control target binding');
  root.target=Object.freeze({element:targets.control,scope:screen});
  return()=>{root.target=null;};
}
