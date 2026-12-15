export const labelProfile={
  tag:'ui-label',entry:'@ui-sdk/web/label',state:null,static:{},interactiveParts:[],partAttributes:{},
  forbiddenRootAttributes:['for','as-child','target'],
  forbiddenParts:['*:not(span,strong,em,b,i,small,abbr,code,a,svg,path,g,circle,rect,line,polyline,polygon,title,desc,use,br,div,p)','[contenteditable]:not([contenteditable="false"])','[role]:not([role="presentation"],[role="none"],[role="img"])'],
  targets:{control:{kind:'native-field',presentation:{writes:['sdk-label-naming'],attributes:['aria-labelledby']},focus:true}},
  dom:{opaque:[],presentation:[{writes:['sdk-label-state'],attributes:['data-package-ready','data-slot','id']}],focus:[],selection:[],scroll:[],document:['ui-sdk-shared-styles']},
};
