import { render as renderHTML } from 'lit-html';
import { render as renderSSR } from '@lit-labs/ssr';
import { collectResultSync } from '@lit-labs/ssr/lib/render-result.js';
import { hydrate } from '@lit-labs/ssr-client';
import { ProgramError } from '../../interpreter/fragment.js';

export function presentation(boundary: any, server: boolean, afterAdmit?: () => void) {
  const roots = new Map<string, any>();
  const disposed: string[] = [];
  return {
    roots, disposed,
    owns(node: any) { return node.getAttribute?.('data-presentation-leaf') === 'lit'; },
    create(row: any, table: string) {
      if (table !== 'player' && table !== 'spotlight') return;
      const target = row.querySelector('[data-presentation-leaf="lit"]');
      if (!target) throw new ProgramError('Missing declared Lit leaf');
      const id = `${table}/${row.dataset.id}`;
      let initialized = false, stopped = false, part: any;
      const attachment = {
        admit(snapshot: any) {
          if (stopped) throw new ProgramError('Disposed Lit leaf');
          if (server) {
            const carried = { name: snapshot.name, goals: snapshot.goals };
            target.innerHTML = collectResultSync(renderSSR(boundary.evaluate(carried)));
            target.setAttribute('data-lit-snapshot', encodeURIComponent(JSON.stringify(carried)));
          } else {
            if (!initialized && target.hasAttribute('data-lit-snapshot')) {
              hydrate(boundary.evaluate(JSON.parse(decodeURIComponent(target.getAttribute('data-lit-snapshot')))), target);
            }
            part = renderHTML(boundary.evaluate(snapshot), target);
          }
          initialized = true;
          afterAdmit?.();
        },
        dispose() {
          if (stopped) return;
          stopped = true;
          part?.setConnected(false);
          disposed.push(id);
        },
      };
      roots.set(id, attachment);
      return attachment;
    },
  };
}
