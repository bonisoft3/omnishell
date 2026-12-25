import {collectionGroupParts,itemIconPresentation} from './command-controls.js';

const scalar = type => ({type});
const oneOf = values => ({type:'enum',values});
const sides = ['top','right','bottom','left'];
const dimensions = ['top','right','bottom','left'];
const inset = ['inset', ...dimensions];
const margin = ['margin', ...dimensions.map(side=>`margin-${side}`)];
const padding = ['padding', ...dimensions.map(side=>`padding-${side}`)];
const border = ['border','border-width','border-style','border-color', ...dimensions.flatMap(side=>['width','style','color'].map(property=>`border-${side}-${property}`)), 'border-image','border-image-source','border-image-slice','border-image-width','border-image-outset','border-image-repeat'];
const background = ['background','background-image','background-position','background-position-x','background-position-y','background-size','background-repeat','background-attachment','background-origin','background-clip','background-color'];
const transition = ['transition','transition-property','transition-duration','transition-timing-function','transition-delay','transition-behavior'];
const positionedStyles = ['position',...inset,...margin,...transition,'position-anchor','position-try-fallbacks','position-visibility','--available-height','--available-width','--anchor-height','--anchor-width','--transform-origin','--arrow-offset'];
const popupAttributes = ['data-slot','role','hidden','tabindex','popover','inert','aria-modal','aria-labelledby','aria-describedby','data-open','data-closed','data-starting-style','data-ending-style','data-side','data-align','data-presentation','data-modality','data-nested','data-nested-open'];
const triggerAttributes = ['data-slot','type','disabled','aria-disabled','aria-haspopup','aria-controls','aria-expanded','aria-keyshortcuts','data-disabled','data-open','data-closed'];
const placementAttributes = {side:oneOf(['top','bottom','left','right','inline-start','inline-end']),align:oneOf(['start','center','end']),'side-offset':scalar('number'),'align-offset':scalar('number'),'collision-padding':scalar('number'),'arrow-padding':scalar('number')};
const definitions = {
  dialog: {static:{modal:oneOf([true,false]),presentation:oneOf(['dialog']),dismissible:scalar('boolean'),'close-on-outside-press':scalar('boolean')},defaults:{modal:true,presentation:'dialog'},modal:true},
  'alert-dialog': {static:{dismissible:scalar('boolean')},modal:true},
  popover: {static:{modal:oneOf([true,false]),presentation:oneOf(['popover']),dismissible:scalar('boolean'),'open-on-hover':scalar('boolean'),delay:scalar('number'),'close-delay':scalar('number')},defaults:{modal:false,presentation:'popover'},modal:true,positioned:true},
  tooltip: {static:{delay:scalar('number'),'close-delay':scalar('number'),disabled:scalar('boolean'),toggleable:scalar('boolean'),'close-on-press':scalar('boolean'),type:oneOf(['label','description'])},positioned:true,hover:true},
  'hover-card': {static:{delay:scalar('number'),'close-delay':scalar('number'),disabled:scalar('boolean')},positioned:true,hover:true},
  drawer: {static:{modal:oneOf([true,false]),dismissible:scalar('boolean'),'close-on-outside-press':scalar('boolean'),side:oneOf(sides),driver:oneOf(['pointer']),'expand-on-scroll':oneOf([false]),'theme-color':oneOf([false]),'prevent-edge-swipe':oneOf([false])},defaults:{modal:true,side:'bottom',driver:'pointer','expand-on-scroll':false,'theme-color':false,'prevent-edge-swipe':false},modal:true},
};

const profiles = {};
for (const [family,definition] of Object.entries(definitions)) {
  const tag=`ui-${family}`;
  const trigger=`${tag}-trigger button, ${tag}-trigger a[href]`;
  const content=`${tag}-content`;
  const presentation=[
    {writes:['sdk-control-state'],attributes:['data-package-ready','data-slot','open',...Object.keys(definition.static)]},
    {part:trigger,writes:['sdk-overlay-trigger'],attributes:definition.hover?['data-slot','type','aria-labelledby','aria-describedby']:triggerAttributes,styles:definition.positioned?['anchor-name']:[]},
    {part:content,writes:['sdk-overlay-content'],attributes:popupAttributes,styles:['z-index',...(definition.positioned?positionedStyles:family==='drawer'?[]:['--dialog-stack'])]},
  ];
  const interactiveParts=definition.hover?[]:[trigger];
  const partAttributes={};
  if (definition.positioned) {
    partAttributes[content]=placementAttributes;
    presentation.push({part:`${tag}-arrow`,writes:['sdk-overlay-arrow'],attributes:['data-slot','aria-hidden','data-open','data-closed','data-side','data-align','data-arrow-clamped'],styles:['position','left','top']});
  }
  if (!definition.hover) {
    const close=`${tag}-close button`;
    interactiveParts.push(close);
    presentation.push(
      {part:`${tag}-title, ${tag}-description`,writes:['sdk-overlay-naming'],attributes:['data-slot','role']},
      {part:close,writes:['sdk-overlay-close'],attributes:['data-slot','type','data-pending','aria-busy','aria-disabled','data-disabled']},
    );
    partAttributes[`${tag}-trigger`]={disabled:scalar('boolean'),'focusable-when-disabled':scalar('boolean')};
    partAttributes[`${tag}-close`]={value:scalar('string'),...(['dialog','alert-dialog','drawer'].includes(family)?{action:oneOf([''])}:{})};
  }
  if (family==='dialog'||family==='alert-dialog'||family==='drawer') {
    presentation.push({part:`${tag}-backdrop`,writes:['sdk-overlay-backdrop'],attributes:popupAttributes,styles:['z-index']});
  }
  if (family==='dialog') {
    partAttributes['ui-dialog-trigger'].shortcut=scalar('string');
    presentation.push({part:'ui-dialog-shortcut',writes:['sdk-overlay-naming'],attributes:['data-slot','aria-hidden','translate']});
  }
  if(family==='drawer') {
    presentation.find(target=>target.part===content).attributes.push('data-snap-point','data-expanded','data-interactive','data-dragging','data-driver');
    presentation.find(target=>target.part===content).styles.push('pointer-events','overscroll-behavior','overscroll-behavior-x','overscroll-behavior-y','will-change','translate','user-select','opacity','--drawer-progress','--drawer-dim','--drawer-expand','--drawer-stack');
    presentation.find(target=>target.part===`${tag}-backdrop`).styles.push('pointer-events','opacity','will-change');
    presentation.push(
      {part:`${tag}-viewport`,writes:['sdk-overlay-viewport'],attributes:popupAttributes,styles:['position',...inset,'width','height','max-width','max-height',...margin,...padding,...border,...background,'color','overflow','overflow-x','overflow-y','display','flex-direction','justify-content','pointer-events','z-index']},
      {part:`${tag}-handle button`,writes:['sdk-overlay-handle'],attributes:['data-slot','type','aria-controls','data-snap-point','data-expanded'],styles:['touch-action']},
    );
    interactiveParts.push(`${tag}-handle button`);
  }
  profiles[family]={
    tag,entry:`@ui-sdk/web/${family}`,state:{property:'open',event:'openchange',codec:'boolean'},static:definition.static,...definition.defaults?{defaults:definition.defaults}:{},
    lifecycle:[{property:'open',value:false}],interactiveParts,partAttributes,
    requiredParts:[content,...(family==='drawer'?['ui-drawer-viewport','ui-drawer-viewport > ui-drawer-content']:[])],
    forbiddenParts:[...(family==='dialog'?[]:[`${tag}-shortcut`]),...(family==='drawer'?['ui-drawer-outlet']:[])],
    ...(definition.modal?{modalPart:content}:{}),
    dom:{opaque:family==='dialog'?[{part:'ui-dialog-shortcut',scope:tag,many:true,optional:true}]:[],presentation:presentation.map(target=>target.part?{...target,scope:tag}:target),selection:[],scroll:[],focus:[{restore:'previous-connected'}],document:['ui-sdk-shared-styles',...(definition.modal?['modal-outside-inert','modal-scroll-lock']:[]),...(family==='tooltip'?['ui-sdk-live-announcer']:[])]},
  };
}
const menu = 'ui-menu';
export const menuProfile = {
  tag:menu,entry:'@ui-sdk/web/menu',state:null,
  static:{loop:scalar('boolean'),delay:scalar('number'),modal:oneOf([false]),presentation:oneOf(['popover'])},defaults:{modal:false,presentation:'popover'},
  lifecycle:[{property:'open',value:false}],
  interactiveParts:['ui-menu-trigger button'],partAttributes:{'ui-menu-trigger':{disabled:scalar('boolean')},'ui-menu-context-trigger':{disabled:scalar('boolean')},'ui-menu-item-icon':{mirror:scalar('boolean')},'ui-menu-content, ui-menu-sub-content':placementAttributes,'ui-menu-sub':{delay:scalar('number')},'ui-menu-item':{value:scalar('string'),label:scalar('string'),shortcut:scalar('string'),disabled:scalar('boolean'),'close-on-select':scalar('boolean')}},
  dom:{opaque:[],presentation:[
    {writes:['sdk-control-state'],attributes:['data-package-ready','data-slot','role','open','modal','presentation','loop','delay']},
    {part:'ui-menu-trigger',scope:menu,writes:['sdk-overlay-trigger'],attributes:['role','data-slot']},
    {part:'ui-menu-trigger button',scope:menu,writes:['sdk-overlay-trigger'],attributes:['id',...triggerAttributes],styles:['anchor-name']},
    {part:'ui-menu-context-trigger',scope:menu,writes:['sdk-overlay-trigger'],attributes:['id','data-slot','data-open','data-closed','data-disabled']},
    {part:'ui-menu-sub',scope:menu,writes:['sdk-menu-state'],attributes:['data-slot','role','open']},
    {part:'ui-menu-sub-trigger',scope:menu,writes:['sdk-menu-trigger'],attributes:['id','role','tabindex','data-highlighted',...triggerAttributes],styles:['anchor-name']},
    {part:'ui-menu-content, ui-menu-sub-content',scope:menu,writes:['sdk-overlay-content'],attributes:['id','aria-activedescendant','data-has-icons',...popupAttributes],styles:['z-index',...positionedStyles]},
    {part:'ui-menu-arrow',scope:menu,writes:['sdk-overlay-arrow'],attributes:['data-slot','data-side'],styles:['left','top','right','bottom','transform']},
    {part:'ui-menu-shortcut',scope:menu,writes:['sdk-menu-item'],attributes:['data-slot','aria-hidden','translate']},
    {part:'ui-menu-item-indicator',scope:menu,writes:['sdk-menu-item'],attributes:['data-slot','data-state']},
    ...collectionGroupParts(menu),itemIconPresentation(menu),
    {part:'ui-menu-item',scope:menu,writes:['sdk-menu-item'],attributes:['id','role','data-slot','data-has-icon','tabindex','aria-disabled','data-disabled','data-highlighted']},
  ],focus:[{restore:'previous-connected'}],selection:[],scroll:[{part:'ui-menu-content, ui-menu-sub-content',scope:menu,many:true}],document:['ui-sdk-shared-styles']},
};
const navigation = 'ui-navigation-menu';
const visible = ['data-open','data-closed'];
const navPart = (part, attributes, styles = []) => ({part,scope:navigation,writes:['sdk-navigation-presentation'],attributes:['id','data-slot','role',...attributes],styles});

export const navigationMenuProfile = {
  tag:navigation, entry:'@ui-sdk/web/navigation-menu', state:null,
  static:{orientation:oneOf(['horizontal','vertical']),delay:scalar('number'),'close-delay':scalar('number'),'open-on-hover':scalar('boolean'),'close-on-select':scalar('boolean')},
  requiredParts:['ui-navigation-menu-list'],
  partAttributes:{
    'ui-navigation-menu-item':{value:scalar('string')},
    'ui-navigation-menu-trigger':{disabled:scalar('boolean')},
    'ui-navigation-menu-content':{...placementAttributes,'keep-mounted':scalar('boolean'),'hidden-until-found':scalar('boolean')},
    'ui-navigation-menu-link':{current:scalar('boolean'),'close-on-select':scalar('boolean')},
  },
  interactiveParts:['ui-navigation-menu-trigger > button'], lifecycle:[{property:'value',value:null}],
  dom:{opaque:[],selection:[],scroll:[],focus:[{restore:'previous-connected'}],document:['ui-sdk-shared-styles'],presentation:[
    {writes:['sdk-control-state'],attributes:['id','role','data-package-ready','data-slot','data-orientation','data-nested','orientation','delay','close-delay','open-on-hover','close-on-select']},
    navPart('ui-navigation-menu-list',['data-orientation']),
    navPart('ui-navigation-menu-item',visible),
    navPart('ui-navigation-menu-trigger > button',[...triggerAttributes,...visible],['anchor-name']),
    navPart('ui-navigation-menu-content',[...popupAttributes,'data-motion','data-orientation'],['z-index',...positionedStyles]),
    navPart('ui-navigation-menu-link > a',['aria-current','data-current']),
  ]},
};
function freeze(value) {
  if(value&&typeof value==='object'&&!Object.isFrozen(value)) {for(const child of Object.values(value))freeze(child);Object.freeze(value);}
  return value;
}
export const overlayProfiles=freeze(profiles);
export const overlayProfilesJSON=JSON.stringify(overlayProfiles);
export const overlayLimitations=freeze({
  shared:['external portals and trigger targets','payload bindings','app-supplied action promises','dismissal and completion callbacks','persistent external elements'],
  dialog:['sheet and auto presentation','pointer and trap-focus modality'],
  popover:['sheet and auto presentation','pointer and trap-focus modality'],
  drawer:['snap-point bindings','scroll-snap driver','scroll handoff during touch drag','outlet animation','theme-color and edge-swipe document effects'],
  menu:['uncontrolled checkbox/radio items (require row-backed state for replay)'],
});
