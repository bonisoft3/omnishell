const shared = {opaque:[], focus:[{}], selection:[], scroll:[], document:['ui-sdk-shared-styles']};
const rootState = {writes:['sdk-control-state'],attributes:['data-package-ready','data-slot','role','id']};

export function itemIconPresentation(tag) {
  return {part:tag+'-item-icon',scope:tag,writes:['sdk-item-icon'],attributes:['id','data-slot','data-mirror','aria-hidden']};
}

export function collectionGroupParts(tag) {
  const filtered = tag === 'ui-command';
  return [
    {part:tag+'-group',scope:tag,writes:['sdk-collection-group'],attributes:['data-slot','id','role','aria-labelledby',...(filtered ? ['hidden'] : [])]},
    {part:tag+'-group-label',scope:tag,writes:['sdk-collection-label'],attributes:['data-slot','id']},
    {part:tag+'-separator',scope:tag,writes:['sdk-collection-separator'],attributes:['data-slot','role',...(filtered ? ['hidden','aria-hidden'] : ['aria-orientation'])]},
  ];
}

export const menubarProfile = {
  tag:'ui-menubar', entry:'@ui-sdk/web/menubar', state:null, static:{disabled:{type:'boolean'},loop:{type:'boolean'}}, interactiveParts:[], partAttributes:{},
  dom:{...shared,presentation:[{...rootState,attributes:[...rootState.attributes,'disabled','loop','aria-orientation','data-orientation','data-open','data-disabled']}]},
};

export const commandProfile = {
  tag:'ui-command', entry:'@ui-sdk/web/command', state:null, static:{filter:{type:'enum',values:['fuzzy','contains','startsWith']}}, interactiveParts:['ui-command-input input'],
  partAttributes:{'ui-command-item-icon':{mirror:{type:'boolean'}},'ui-command-item':{keywords:{type:'string'},shortcut:{type:'string'},value:{type:'string'},disabled:{type:'boolean'}}},
  lifecycle:[{property:'query',value:''},{property:'value',value:null}],
  dom:{...shared,opaque:[{part:'ui-command-item-text',scope:'ui-command',optional:true,many:true},{part:'ui-command-empty',scope:'ui-command',optional:true},{part:'ui-command-shortcut',scope:'ui-command',optional:true,many:true}],selection:[{part:'ui-command-input input'}],scroll:[{part:'ui-command-list'}],presentation:[
    {...rootState,attributes:[...rootState.attributes,'filter']}, ...collectionGroupParts('ui-command'), itemIconPresentation('ui-command'),
    {part:'ui-command-empty',scope:'ui-command',writes:['sdk-command-empty'],attributes:['data-slot','role','aria-live','aria-atomic','data-empty','data-loading']},
    {part:'ui-command-input input',writes:['sdk-command-search'],attributes:['id','role','data-slot','aria-controls','aria-expanded','aria-autocomplete','aria-activedescendant','autocomplete','autocapitalize','spellcheck','type','value']},
    {part:'ui-command-list',writes:['sdk-command-list'],attributes:['id','role','data-slot','aria-label','aria-labelledby','aria-busy','data-has-icons']},
    {part:'ui-command-item-text',scope:'ui-command',writes:['sdk-command-item'],attributes:['id','data-slot','data-matched']},
    {part:'ui-command-shortcut',scope:'ui-command',writes:['sdk-command-item'],attributes:['data-slot','aria-hidden','translate']},
    {part:'ui-command-item',writes:['sdk-command-item'],attributes:['id','data-slot','role','data-has-icon','tabindex','hidden','aria-selected','aria-disabled','data-highlighted','data-selected','data-disabled','aria-posinset','aria-setsize','aria-keyshortcuts','aria-busy','data-pending']},
  ]},
};

export const fieldGroupProfile = {
  tag:'ui-field-group', entry:'@ui-sdk/web/field', state:null, static:{}, interactiveParts:[], partAttributes:{},
  dom:{...shared,focus:[],presentation:[rootState]},
};

export const fieldSetProfile = {
  tag:'ui-field-set', entry:'@ui-sdk/web/field', state:null, static:{disabled:{type:'boolean'}}, interactiveParts:[], partAttributes:{},
  requiredParts:[':scope > fieldset'],
  dom:{...shared,focus:[],presentation:[{...rootState,attributes:[...rootState.attributes,'disabled']},
    {part:'ui-field-set > fieldset',scope:'ui-field-set',writes:['sdk-field-set'],attributes:['id','data-slot','disabled','data-disabled','aria-disabled','aria-labelledby','aria-describedby']},
    {part:'ui-field-set > fieldset > legend',scope:'ui-field-set',writes:['sdk-field-legend'],attributes:['id','data-slot','data-disabled','aria-disabled']},
    {part:'ui-field-legend',scope:'ui-field-set',writes:['sdk-field-legend'],attributes:['id','data-slot','data-disabled','aria-disabled']},
  ]},
};
