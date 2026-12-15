import { parse } from 'npm:acorn@8.14.0';
import { simple } from 'npm:acorn-walk@8.3.4';
import { parseFragment, serialize } from 'npm:parse5@7.3.0';
import { parseHTML } from 'linkedom';
import { buildNodes } from '../../interpreter/render.js';
import { sourceDigest } from './digest.ts';

const MARK = '__OMNISHELL_LIT_SLOT_';
export type Approval = { version: 1; source: string; templates: { strings: string[]; nested: boolean[]; attributes?: (string | null)[] }[] };

function approve(strings: string[], attributes: string[]) {
  if (strings.some(value => value.includes(MARK))) throw new Error('Reserved interpolation marker');
  const markers = strings.slice(1).map((_, i) => `${MARK}${i}__`);
  const skeleton = strings.map((part, i) => part + (markers[i] ?? '')).join('');
  const errors: unknown[] = [];
  const parsed = parseFragment(skeleton, { onParseError: error => errors.push(error) });
  if (errors.length || serialize(parsed) !== skeleton) throw new Error('Template must be canonical, well-formed HTML');
  const counts = markers.map(() => 0), nested = markers.map(() => false);
  const contexts: (string | null)[] = markers.map(() => null);
  const describe = (node: any, ancestry: string[] = [], inspect = true): any => {
    if (node.nodeName === '#text') {
      if (inspect) markers.forEach((marker, i) => {
        counts[i] += node.value.split(marker).length - 1;
        if (node.value.includes(marker)) nested[i] = ancestry.every(tag => tag === 'div');
      });
      return node.value;
    }
    if (!node.tagName || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      throw new Error('Only ordinary HTML elements and text are supported');
    }
    if (node.tagName.includes(MARK.toLowerCase()) || node.attrs.some((attr: any) =>
      attr.name.toLowerCase().includes(MARK.toLowerCase()))) {
      throw new Error('Interpolation cannot change element or attribute names');
    }
    for (const attr of node.attrs) {
      if (!attr.value.includes(MARK)) continue;
      const index = markers.indexOf(attr.value);
      if (!attributes.includes(attr.name) || index < 0) {
        throw new Error('Interpolation requires an approved whole attribute or text-child position');
      }
      if (inspect) { counts[index]++; contexts[index] = attr.name; }
    }
    return {
      tag: node.tagName,
      attrs: Object.fromEntries([...node.attrs].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0).map(attr => [attr.name, attr.value])),
      children: node.childNodes.map((child: any) => describe(child, [...ancestry, node.tagName], inspect)),
    };
  };
  const descriptions = parsed.childNodes.map(node => describe(node));
  if (counts.some(count => count !== 1)) throw new Error('Every interpolation must occupy one text-child position');
  const { document } = parseHTML('<html><body></body></html>');
  const target = document.createElement('div');
  buildNodes(descriptions, target);
  const accepted = parseFragment(target.innerHTML).childNodes.map(node => describe(node, [], false));
  if (JSON.stringify(accepted) !== JSON.stringify(descriptions)) {
    throw new Error('Renderer policy changes this literal; approval requires unchanged safe markup');
  }
  return { strings, nested, ...(attributes.length ? { attributes: contexts } : {}) };
}

export async function generateApproval(source: string, options: { attributes?: string[] } = {}): Promise<Approval> {
  const attributes = options.attributes ?? [];
  if (attributes.some(name => !["class", "title"].includes(name))) {
    throw new Error("Unsupported dynamic attribute policy");
  }
  const templates = new Map<string, ReturnType<typeof approve>>();
  simple(parse(source, { ecmaVersion: 'latest', sourceType: 'script' }), {
    TaggedTemplateExpression(node: any) {
      if (node.tag.type !== 'Identifier' || node.tag.name !== 'html') {
        throw new Error('Only the approved html tag is supported');
      }
      const strings = node.quasi.quasis.map((part: any) => {
        if (part.value.cooked === null) throw new Error('Invalid template escape');
        return part.value.cooked;
      });
      const key = JSON.stringify(strings);
      templates.set(key, approve(strings, attributes));
    },
  });
  return {
    version: 1,
    source: await sourceDigest(source),
    templates: [...templates.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, value]) => value),
  };
}
