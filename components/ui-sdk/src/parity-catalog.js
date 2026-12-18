const entrypoints = ['accordion','alert-dialog','autocomplete','avatar','button','calendar','carousel','checkbox','collapsible','color-picker','combobox','command','date-input','date-picker','dialog','drawer','field','file-input','hover-card','image-cropper','input','label','listbox','menu','menubar','meter','navigation-menu','number-input','otp-input','overlays','pagination','password-input','popover','preferences','progress','radio','rating','resizable','scroll-area','segmented-control','select','separator','slider','stepper','switch','tabs','textarea','time-input','timeline','toast','toggle','token-input','toolbar','tooltip','tree','trigger-menu','waterfall'];

export const pinnedWebVersion = '0.1.0-beta.26';
export const pinnedEntrypoints = Object.freeze(entrypoints);
export const unadoptedEntrypoints = Object.freeze(['stepper']);

function profileFor(profiles, tag) {
  return Object.values(profiles).find(profile => profile.tag === tag);
}

const ambientDom = /\b(?:Element|HTMLElement|Document|DocumentFragment|Window|Node|EventTarget|DataTransfer|FileList)\b/;

function ambientCapability(surface) {
  if (surface.kind !== 'member' || !ambientDom.test(surface.type)) return;
  if (surface.name === 'container') return {category: 'target-input', replacement: 'portal-target', targetRole: 'portal', cardinality: 'one', effects: ['shared-portal']};
  if (surface.name === 'anchor') return {category: 'target-input', replacement: 'anchor-target', targetRole: 'anchor', cardinality: 'one', effects: []};
  if (surface.name === 'initialFocus' || surface.name === 'finalFocus') return {category: 'target-input', replacement: 'focus-target', targetRole: 'focus', cardinality: 'one', effects: []};
  if (surface.name === 'persistentElements') return {category: 'target-input', replacement: 'persistent-targets', targetRole: 'persistent', cardinality: 'many', effects: ['modal-outside-inert']};
  if (surface.name === 'pasteTarget') return {category: 'target-input', replacement: 'paste-target', targetRole: 'paste', cardinality: 'one', effects: []};
  if (surface.name === 'renderToast' || surface.name === 'renderToken') return {category: 'target-output', replacement: 'declared-template', targetRole: 'template', cardinality: 'one', effects: []};
  if (surface.entrypoint === 'file-input' && (surface.name === 'controller' || surface.name === 'api')) return {category: 'inherited-platform-internals', replacement: 'declared-file-effect', targetRole: null, cardinality: 'none', effects: ['user-file-intake']};
  throw Error(`Unclassified ambient DOM surface: ${surface.key}`);
}

function scope(entrypoint, declaration, surface, documentedEntrypoints) {
  if (/@internal\b/i.test(surface.description) || /@internal\b/i.test(declaration.description ?? '')) return {scope: 'internal', scopeEvidence: ['CEM @internal']};
  if (documentedEntrypoints.has(entrypoint) && surface.description) return {scope: 'documented', scopeEvidence: [`docs/components/${entrypoint}.md`, 'CEM surface description']};
  if (surface.description) return {scope: 'public', scopeEvidence: ['CEM surface description']};
  return {scope: 'uncertain', scopeEvidence: ['no pinned component-guide and surface-description evidence']};
}

function classify(profile, declaration, surface, documentedEntrypoints) {
  const root = profile?.tag === declaration.tagName;
  const maintainedState = root && profile?.state && (surface.kind === 'event' ? surface.name === profile.state.event : surface.kind === 'member' && surface.name === profile.state.property);
  const maintainedStatic = root && surface.kind === 'attribute' && Object.hasOwn(profile?.static ?? {}, surface.name);
  if (maintainedState || maintainedStatic) return {...scope(surface.entrypoint, declaration, surface, documentedEntrypoints), status: 'supported', capability: 'maintained-profile', reason: 'maintained generic control state or reviewed static configuration'};
  const ambient = ambientCapability(surface);
  if (ambient) return {...scope(surface.entrypoint, declaration, surface, documentedEntrypoints), status: 'declarative-capability-needed', capability: ambient.category === 'target-input' ? 'declared-target-reference' : ambient.category === 'target-output' ? 'declared-template-output' : 'platform-effect-adapter', ...ambient, reason: ambient.category === 'target-output' ? 'requires declared template ownership instead of passing a render host into a callback' : ambient.category === 'inherited-platform-internals' ? 'requires an explicit user-activation file effect; File objects never cross the boundary' : 'requires a declared same-screen target resolved only by the trusted host'};
  if (surface.kind === 'member' && surface.memberKind === 'method') return {...scope(surface.entrypoint, declaration, surface, documentedEntrypoints), status: 'declarative-capability-needed', capability: 'fixed-command', reason: 'requires a reviewed fixed typed command rather than a caller-held controller'};
  if (surface.kind === 'member' && (surface.name === 'api' || surface.name === 'controller' || /Controller/.test(surface.type))) return {...scope(surface.entrypoint, declaration, surface, documentedEntrypoints), status: 'declarative-capability-needed', capability: 'fixed-command', reason: 'requires reviewed fixed commands rather than a caller-held controller'};
  if (surface.kind === 'member' && (/=>|\(.*\)\s*=>/.test(surface.type))) return {...scope(surface.entrypoint, declaration, surface, documentedEntrypoints), status: 'declarative-capability-needed', capability: 'pure-callback-projection', reason: 'requires a reviewed callback projection schema'};
  if (surface.kind === 'event') return {...scope(surface.entrypoint, declaration, surface, documentedEntrypoints), status: 'declarative-capability-needed', capability: 'event-effect-bridge', reason: 'requires an explicit event-to-machine bridge policy'};
  return {...scope(surface.entrypoint, declaration, surface, documentedEntrypoints), status: 'declarative-capability-needed', capability: 'profile-configuration', reason: 'requires reviewed configuration, ownership, and lifecycle semantics'};
}

function normalize(kind, entrypoint, declaration, value) {
  return {key: `${entrypoint}:${declaration.tagName}:${kind}:${value.name}`, kind, entrypoint, tag: declaration.tagName, name: value.name, type: value.type?.text ?? '', description: value.description ?? '', memberKind: value.kind, fieldName: value.fieldName, default: value.default};
}

export function buildParityCatalog({manifest, packageJson, profiles, documentedEntrypoints = []}) {
  if (packageJson.version !== pinnedWebVersion) throw Error(`Parity catalog needs @ui-sdk/web ${pinnedWebVersion}`);
  const exports = Object.keys(packageJson.exports).filter(key => key.startsWith('./') && packageJson.exports[key]?.types?.startsWith('./dist/entries/')).map(key => key.slice(2)).sort();
  if (exports.length !== entrypoints.length || exports.some((entry, index) => entry !== entrypoints[index])) throw Error('Pinned UI SDK entrypoint catalog changed');
  const entries = manifest.modules.filter(module => module.path.startsWith('dist/entries/')).map(module => ({entrypoint: module.path.slice(13, -3), declarations: (module.declarations ?? []).filter(declaration => declaration.customElement)})).filter(entry => entry.declarations.length).sort((left, right) => left.entrypoint.localeCompare(right.entrypoint));
  if (entries.length !== entrypoints.length || entries.some((entry, index) => entry.entrypoint !== entrypoints[index])) throw Error('Pinned UI SDK custom-element manifest changed');
  const documented = new Set(documentedEntrypoints);
  const surfaces = entries.flatMap(({entrypoint, declarations}) => declarations.flatMap(declaration => {
    const profile = profileFor(profiles, declaration.tagName);
    return [...(declaration.attributes ?? []).map(value => normalize('attribute', entrypoint, declaration, value)), ...(declaration.members ?? []).map(value => normalize('member', entrypoint, declaration, value)), ...(declaration.events ?? []).map(value => normalize('event', entrypoint, declaration, value))].map(surface => ({...surface, ...classify(profile, declaration, surface, documented)}));
  }));
  if (new Set(surfaces.map(surface => surface.key)).size !== surfaces.length) throw Error('Pinned UI SDK manifest has duplicate public surfaces');
  return Object.freeze({version: pinnedWebVersion, coverage: 'generic-control-profiles-only', entrypoints: entries.map(entry => entry.entrypoint), surfaces: Object.freeze(surfaces)});
}

export function ambientTargetInventory(catalog) {
  const inventory = catalog.surfaces.filter(surface => surface.category !== undefined);
  if (inventory.some(surface => !['declared-target-reference', 'declared-template-output', 'platform-effect-adapter'].includes(surface.capability))) throw Error('Ambient target inventory has an unreviewed capability');
  return Object.freeze(inventory);
}
