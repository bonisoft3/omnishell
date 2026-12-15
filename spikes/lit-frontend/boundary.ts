import { html as litHtml } from 'lit-html';
import { jessieFacts } from '../../../pronto/jessie.ts';
import { evaluateCaged } from '../../interpreter/jessie.js';
import { fuelMeter, instrument } from '../../instrument.ts';

import type { Approval } from './approval.ts';
import { sourceDigest } from './digest.ts';

export async function templateBoundary(source: string, approval: Approval) {
  if (approval.version !== 1 || approval.source !== await sourceDigest(source)) {
    throw new Error('Approval does not match this source');
  }
  const facts = jessieFacts(source, 'renderer');
  if (facts.references.length || facts.completion !== 'arrow') throw new Error('Template fails existing Jessie facts');
  const meter = fuelMeter(100);
  const view = await evaluateCaged(instrument(source), meter.endowments);
  if (typeof view !== 'function') throw new Error('Template must evaluate to a function');
  const results = new WeakMap<object, unknown>();
  const allowed = new Map(approval.templates.map(({ strings: parts, nested, attributes }) => {
    const strings = [...parts];
    Object.defineProperty(strings, 'raw', { value: [...parts] });
    return [JSON.stringify(parts), { strings: harden(strings), nested, attributes }] as const;
  }));
  const html = harden((strings: TemplateStringsArray, ...values: unknown[]) => {
    if (!Array.isArray(strings) || !Object.isFrozen(strings) ||
        !allowed.has(JSON.stringify(strings)) || values.length !== strings.length - 1) {
      throw new Error('Template strings are not build-approved');
    }
    const declared = allowed.get(JSON.stringify(strings))!;
    const converted = values.map((value, index) => {
      const attribute = declared.attributes?.[index];
      if (attribute) {
        if (!['class', 'title'].includes(attribute)) throw new Error('Unsupported dynamic attribute policy');
        if (typeof value === 'string' && value.length <= 4096) return value;
        throw new Error('Dynamic presentation value violates its declared scalar contract');
      }
      if (value !== null && typeof value === 'object' && results.has(value)) {
        if (!declared.nested[index]) throw new Error('Nested templates require root or div-only ancestry');
        return results.get(value);
      }
      if (typeof value === 'string' && value.length <= 4096) return value;
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      throw new Error('Template values must be bounded primitives or approved opaque templates');
    });
    const token = harden(Object.create(null));
    results.set(token, litHtml(declared.strings as unknown as TemplateStringsArray, ...converted));
    return token;
  });
  let evaluations = 0;
  return {
    get evaluations() { return evaluations; },
    evaluate(row: { name: string; goals: number }) {
      if (typeof row.name !== 'string' || row.name.length > 1024 || !Number.isFinite(row.goals)) {
        throw new Error('Invalid declared presentation data');
      }
      meter.reset();
      evaluations++;
      const token = view(harden({ row: { name: row.name, goals: row.goals }, html }));
      if (!token || !results.has(token)) throw new Error('Template must return an approved opaque result');
      return results.get(token);
    },
    get fuel() { return meter.consumed(); },
  };
}
