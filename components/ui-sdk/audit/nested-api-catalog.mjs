import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, relative, resolve} from 'node:path';
import ts from 'typescript';

const candidate = /(?:Api|Controller|Overlays)$/;
const ambient = /\b(?:\w*Event|EventTarget|Element|HTMLElement|Node|Document|Window|File|Blob|DataTransfer|FileList|AbortSignal)\b/;
const callback = /(?:=>|\b(?:Callback|Listener|Details)\b)/;
const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

function sourceName(packageDir, fileName) {
  const normalized = fileName.replaceAll('\\', '/');
  const marker = '/node_modules/';
  const index = normalized.lastIndexOf(marker);
  return index === -1 ? relative(packageDir, fileName).replaceAll('\\', '/') : normalized.slice(index + marker.length);
}

function sourceHash(fileName) {
  return createHash('sha256').update(readFileSync(fileName)).digest('hex');
}

function aliasTarget(checker, symbol) {
  return symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

function methodCategory(name, signature, type) {
  const evidence = type;
  if (ambient.test(evidence)) return {category: 'DOMtarget', reason: 'signature carries an ambient browser object'};
  if (/\bPromise(?:Like)?\b/.test(evidence)) return {category: 'effect', reason: 'signature completes asynchronously'};
  if (/^(?:get|is|can|has|entries|keys|values)/.test(name)) return {category: 'pure-read', reason: 'getter-shaped synchronous method'};
  if (callback.test(evidence)) return {category: 'callback', reason: 'signature carries callback or event-detail behavior'};
  if (signature) return {category: 'fixed-command', reason: 'synchronous method needs a reviewed command mapping'};
  return {category: 'unknown', reason: 'no method evidence matches a bounded category'};
}

function propertyCategory(type) {
  if (ambient.test(type)) return {category: 'DOMtarget', reason: 'property carries an ambient browser object'};
  if (callback.test(type)) return {category: 'callback', reason: 'property carries callable behavior'};
  if (/\bPromise(?:Like)?\b/.test(type)) return {category: 'effect', reason: 'property carries asynchronous work'};
  return {category: 'pure-read', reason: 'non-callable property is a read-only observation until mapped'};
}

function declarationFor(symbol, signature) {
  return signature?.getDeclaration?.() ?? symbol.valueDeclaration ?? symbol.declarations?.[0];
}

function tags(node) {
  return new Set(ts.getJSDocTags(node).map(tag => tag.tagName.text));
}

function scope(path, declaration, apiTags, guide) {
  const surfaceTags = tags(declaration);
  if (path === 'internal' || path.startsWith('internal.') || surfaceTags.has('internal') || apiTags.has('internal')) return {scope: 'internal', scopeEvidence: [path.startsWith('internal') ? 'exported internal namespace' : '@internal JSDoc']};
  if (guide && apiTags.has('stable')) return {scope: 'documented', scopeEvidence: [guide, '@stable exported API type']};
  if (apiTags.has('stable')) return {scope: 'public', scopeEvidence: ['@stable exported API type']};
  return {scope: 'uncertain', scopeEvidence: ['no pinned guide plus @stable evidence']};
}

function recordSurface({checker, packageDir, entrypoint, api, path, symbol, signature, sourceFiles, apiTags, guide}) {
  const declaration = declarationFor(symbol, signature);
  if (!declaration) throw Error(`Nested API surface ${entrypoint}:${api}:${path} has no declaration`);
  const file = declaration.getSourceFile().fileName;
  sourceFiles.add(file);
  const type = signature ? checker.signatureToString(signature, declaration, flags) : checker.typeToString(checker.getTypeOfSymbolAtLocation(symbol, declaration), declaration, flags);
  const kind = signature ? 'method' : 'property';
  const classification = signature ? methodCategory(symbol.getName(), true, type) : propertyCategory(type);
  return {
    sourceKey: `${sourceName(packageDir, file)}:${declaration.pos}:${kind}:${path}:${type}`,
    kind, path, type, ...scope(path, declaration, apiTags, guide), ...classification,
  };
}

function apiSurfaces({checker, packageDir, entrypoint, typeName, type, sourceFiles, apiTags, guide}) {
  const surfaces = [];
  for (const symbol of checker.getPropertiesOfType(type)) {
    const name = symbol.getName();
    if (name.startsWith('__@')) continue;
    const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
    if (!declaration) throw Error(`Nested API property ${entrypoint}:${typeName}:${name} has no declaration`);
    const propertyType = checker.getTypeOfSymbolAtLocation(symbol, declaration);
    const signatures = propertyType.getCallSignatures();
    if (signatures.length) for (const signature of signatures) surfaces.push(recordSurface({checker, packageDir, entrypoint, api: typeName, path: name, symbol, signature, sourceFiles, apiTags, guide}));
    else surfaces.push(recordSurface({checker, packageDir, entrypoint, api: typeName, path: name, symbol, sourceFiles, apiTags, guide}));
    if (name !== 'internal' || signatures.length) continue;
    for (const nested of checker.getPropertiesOfType(propertyType)) {
      if (nested.getName().startsWith('__@')) continue;
      const nestedDeclaration = nested.valueDeclaration ?? nested.declarations?.[0];
      if (!nestedDeclaration) throw Error(`Nested API property ${entrypoint}:${typeName}:internal.${nested.getName()} has no declaration`);
      const nestedType = checker.getTypeOfSymbolAtLocation(nested, nestedDeclaration);
      for (const signature of nestedType.getCallSignatures()) surfaces.push(recordSurface({checker, packageDir, entrypoint, api: typeName, path: `internal.${nested.getName()}`, symbol: nested, signature, sourceFiles, apiTags, guide}));
    }
  }
  return surfaces;
}

export function buildNestedApiCatalog({packageDir}) {
  const packageJson = JSON.parse(readFileSync(resolve(packageDir, 'package.json')));
  const entries = Object.entries(packageJson.exports)
    .filter(([key, value]) => key.startsWith('./') && value.types?.startsWith('./dist/entries/'))
    .map(([key, value]) => ({entrypoint: key.slice(2), file: resolve(packageDir, value.types)})).sort((left, right) => left.entrypoint.localeCompare(right.entrypoint));
  const program = ts.createProgram(entries.map(entry => entry.file), {allowJs: false, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, skipLibCheck: true, target: ts.ScriptTarget.ES2022});
  const checker = program.getTypeChecker();
  const sourceFiles = new Set(entries.map(entry => entry.file));
  const surfaces = new Map();
  for (const entry of entries) {
    const source = program.getSourceFile(entry.file);
    if (!source) throw Error(`Missing pinned declaration ${entry.file}`);
    const module = checker.getSymbolAtLocation(source);
    if (!module) throw Error(`Pinned declaration ${entry.file} is not a module`);
    for (const exported of checker.getExportsOfModule(module).filter(symbol => candidate.test(symbol.getName()))) {
      const target = aliasTarget(checker, exported);
      const type = checker.getDeclaredTypeOfSymbol(target);
      const guide = `docs/components/${entry.entrypoint}.md`;
      const apiTags = tags(target.declarations?.[0] ?? source);
      for (const surface of apiSurfaces({checker, packageDir, entrypoint: entry.entrypoint, typeName: exported.getName(), type, sourceFiles, apiTags, guide: existsSync(resolve(packageDir, guide)) ? guide : undefined})) {
        const existing = surfaces.get(surface.sourceKey);
        if (existing) {
          if (!existing.entrypoints.includes(entry.entrypoint)) existing.entrypoints.push(entry.entrypoint);
          if (!existing.types.includes(exported.getName())) existing.types.push(exported.getName());
        } else surfaces.set(surface.sourceKey, {...surface, entrypoints: [entry.entrypoint], types: [exported.getName()]});
      }
    }
  }
  const catalog = [...surfaces.values()].sort((left, right) => left.sourceKey.localeCompare(right.sourceKey)).map(surface => ({...surface, entrypoints: Object.freeze(surface.entrypoints.sort()), types: Object.freeze(surface.types.sort())}));
  if (catalog.some(surface => !surface.category || !surface.reason || !surface.scope || !surface.scopeEvidence.length)) throw Error('Nested API catalog has an unclassified surface');
  const documentation = entries.map(entry => resolve(packageDir, `docs/components/${entry.entrypoint}.md`)).filter(existsSync).sort().map(file => Object.freeze({source: sourceName(packageDir, file), sha256: sourceHash(file)}));
  return Object.freeze({version: packageJson.version, entrypoints: Object.freeze(entries.map(entry => entry.entrypoint)), sources: Object.freeze([...sourceFiles].sort().map(file => Object.freeze({source: sourceName(packageDir, file), sha256: sourceHash(file)}))), documentation: Object.freeze(documentation), surfaces: Object.freeze(catalog)});
}
