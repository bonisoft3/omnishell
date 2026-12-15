export const notificationProfiles = Object.fromEntries(['toast','overlays'].map(family => {
  const hosted = family === 'overlays';
  return [family,{
    tag: hosted ? 'ui-overlay-host' : 'ui-toast-region',
    entry:'@ui-sdk/web/'+family, notifications:true, state:null,
    static: hosted ? {} : {
      side:{type:'enum',values:['top','bottom']}, align:{type:'enum',values:['start','center','end']},
      'max-visible':{type:'number'}, expanded:{type:'boolean'},
    },
    interactiveParts:[],
    dom:{opaque:[{}],presentation:[{writes:['sdk-control-state'],attributes:['data-package-ready']}],
      focus:[{}],selection:[],scroll:[],document:['ui-sdk-shared-styles','ui-sdk-live-announcer','toast-page-attention']},
  }];
}));
