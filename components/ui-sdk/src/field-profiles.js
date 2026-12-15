const scalar = type => ({type});
const oneOf = values => ({type:'enum',values});
const fieldState = ['data-disabled','data-required','data-focused','data-invalid','data-valid'];
const nativeControl = 'input, select, textarea, [role="checkbox"], [role="switch"], [role="radio"], [role="radiogroup"], [role="combobox"], [role="slider"], [role="spinbutton"], [role="textbox"], [role="listbox"]';
const otherControls = 'ui-checkbox, ui-switch, ui-radio, ui-radio-group, ui-segmented-control, ui-number-input, ui-slider, ui-rating, ui-textarea, ui-password-input, ui-otp-input, ui-listbox, ui-select, ui-date-input, ui-time-input, ui-autocomplete, ui-combobox, ui-color-picker, ui-file-input';
function freeze(value) {
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value);}
  return value;
}
export const fieldProfiles = freeze({
  'field-input': {
    tag:'ui-field',entry:'@ui-sdk/web/field',additionalEntries:['@ui-sdk/web/input'],
    state:{part:'ui-input',property:'value',event:'valuechange',codec:'string'},
    static:{name:scalar('string'),disabled:scalar('boolean'),invalid:oneOf([true,false])},
    requiredParts:['ui-input','ui-input > input',nativeControl],
    forbiddenParts:[otherControls,'ui-field-set, ui-field-group, ui-field-legend','[as-child]','ui-field-description[for], ui-field-error[for]', 'ui-input > input[type]:not([type="text"], [type="email"], [type="search"], [type="tel"], [type="url"], [type="password"])'],
    partReferences:[{part:'ui-field-label',attribute:'for',target:'ui-input > input'}],
    partAttributes:{'ui-field-label':{for:scalar('string')},'ui-field-error':{match:oneOf(['','true','false','valueMissing','typeMismatch','patternMismatch','tooLong','tooShort','rangeUnderflow','rangeOverflow','stepMismatch','badInput','customError'])}},
    interactiveParts:[],
    dom:{opaque:[{part:'ui-field-error',scope:'ui-field',many:true,optional:true}],presentation:[
      {writes:['sdk-field-state'],attributes:['data-package-ready','data-slot','name','disabled','invalid',...fieldState]},
      {part:'ui-field-label',scope:'ui-field',writes:['sdk-field-label'],attributes:['data-slot','id','for',...fieldState]},
      {part:'ui-field-description',scope:'ui-field',writes:['sdk-field-description'],attributes:['data-slot','id',...fieldState]},
      {part:'ui-field-error',scope:'ui-field',writes:['sdk-field-error'],attributes:['data-slot','id','hidden','data-message',...fieldState]},
      {part:'ui-input > input',scope:'ui-field',writes:['sdk-field-input'],attributes:['data-slot','id','name','disabled','aria-labelledby','aria-describedby','aria-invalid','data-filled','data-readonly',...fieldState]},
    ],focus:[{restore:'previous-connected'}],selection:[{part:'ui-input > input',scope:'ui-field'}],scroll:[],document:['ui-sdk-shared-styles']},
  },
});
export const fieldProfilesJSON = JSON.stringify(fieldProfiles);
export const fieldLimitations = freeze(['standalone label target references','field-set group generation','native form submission and reset']);
