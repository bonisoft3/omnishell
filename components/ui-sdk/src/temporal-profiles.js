const scalar = type => ({type});
const oneOf = values => ({type:'enum',values});
const profiles = {};
for (const family of ['date-input','time-input']) {
  const date = family === 'date-input';
  const staticOptions = {
    locale:scalar('string'),'hour-cycle':oneOf([12,24]),granularity:oneOf(date?['day','hour','minute','second']:['hour','minute','second']),
    min:scalar('string'),max:scalar('string'),disabled:scalar('boolean'),'read-only':scalar('boolean'),required:scalar('boolean'),
    ...(date?{'reference-date':scalar('string')}:{}),
  };
  profiles[family] = {
    tag:`ui-${family}`,entry:`@ui-sdk/web/${family}`,state:{property:'value',event:'valuechange',codec:date?'temporal-date':'temporal-time'},static:staticOptions,
    codecEntry:'./temporal-codecs.js',requiredConfig:['locale','hour-cycle','granularity',...(date?['reference-date']:[])],lifecycle:[{reset:'temporal-segments'}],interactiveParts:[],partAttributes:{},
    dom:{opaque:[{templates:'static'}],presentation:[{writes:['sdk-control-state'],attributes:['data-package-ready','data-slot','role','data-disabled','data-readonly','data-required','data-invalid','data-empty',...Object.keys(staticOptions)]}],focus:[{restore:'previous-connected'}],selection:[],scroll:[],document:['ui-sdk-shared-styles']},
  };
}
function freeze(value) {
  if(value&&typeof value==='object'&&!Object.isFrozen(value)) {for(const child of Object.values(value))freeze(child);Object.freeze(value);}
  return value;
}
export const temporalProfiles = freeze(profiles);
export const temporalProfilesJSON = JSON.stringify(temporalProfiles);
export const temporalLimitations = freeze(['unavailable date matcher projections','native form submission and reset']);
