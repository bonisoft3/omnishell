const placement = {
  side:{type:'enum',values:['top','bottom']}, align:{type:'enum',values:['start','center','end']},
};

export const notificationProfiles = Object.fromEntries(['toast','overlays'].map(family => {
  const hosted = family === 'overlays';
  return [family,{
    tag: hosted ? 'ui-overlay-host' : 'ui-toast-region',
    entry:'@ui-sdk/web/'+family, notifications:true, state:null,
    static: hosted ? {} : {
      ...placement, 'max-visible':{type:'number'}, expanded:{type:'boolean'},
    },
    interactiveParts:[],
    dom:{opaque:[{}],presentation:[{writes:['sdk-control-state'],attributes:['data-package-ready'],...hosted?{}:{styles:['transform']}}],
      focus:[{}],selection:[],scroll:[],document:['ui-sdk-shared-styles','ui-sdk-live-announcer','toast-page-attention']},
  }];
}));

// One toast written in a row and shown while the row says so. The static
// region above draws a queue instead, so the two share only their tag.
const tag = 'ui-toast-region';
export const rowToastProfile = {
  tag, entry:'@ui-sdk/web/toast', rowOnly:true,
  state:{property:'open',event:'openchange',codec:'boolean'}, static:placement,
  lifecycle:[{property:'open',value:false}],
  requiredParts:['ui-toast'], interactiveParts:['ui-toast-close button'],
  partAttributes:{'ui-toast':{duration:{type:'number'},dismissible:{type:'boolean'},type:{type:'enum',values:['default','success','error','info','warning']}}},
  dom:{opaque:[],presentation:[
    {writes:['sdk-control-state'],attributes:['data-package-ready','data-slot','id','role','aria-label','aria-keyshortcuts','data-side','data-align','data-expanded','popover'],styles:['--toast-front-height','--toast-stack-height','--toast-count','transform']},
    {part:'ui-toast',scope:tag,writes:['sdk-toast'],attributes:['data-slot','id','toast','hidden','tabindex','data-type','data-front','data-expanded','data-paused','data-starting-style','data-ending-style'],styles:['touch-action','--toast-index','--toast-offset','--toast-height','--toast-duration']},
    {part:'ui-toast-title, ui-toast-description',scope:tag,writes:['sdk-toast-naming'],attributes:['data-slot','id']},
    {part:'ui-toast-progress',scope:tag,writes:['sdk-toast-progress'],attributes:['data-slot','aria-hidden','data-paused'],styles:['--toast-duration']},
    {part:'ui-toast-close button',scope:tag,writes:['sdk-toast-close'],attributes:['data-slot','type','data-pending','aria-busy','aria-disabled']},
  ],focus:[{}],selection:[],scroll:[],document:['ui-sdk-shared-styles','ui-sdk-live-announcer','toast-page-attention']},
};
