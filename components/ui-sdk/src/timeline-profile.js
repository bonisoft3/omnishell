const scalar = type => ({type});
const choice = values => ({type: 'enum', values});
const status = ['data-complete', 'data-current', 'data-upcoming', 'data-orientation'];
const tag = 'ui-timeline';
const target = (part, attributes, styles = []) => ({part, scope: tag, writes: ['sdk-timeline-presentation'], attributes: ['data-slot', ...attributes], styles});
export const timelineProfile = {
  tag, entry: '@ui-sdk/web/timeline', state: null,
  static: {orientation: choice(['horizontal', 'vertical']), loop: scalar('boolean'), feed: scalar('boolean'), busy: scalar('boolean')},
  events: [], interactiveParts: [],
  forbiddenParts: ['ui-timeline-item[as-child], ui-timeline-marker[as-child], ui-timeline-connector[as-child], ui-timeline-title[as-child], ui-timeline-description[as-child]', 'ui-timeline-item[for], ui-timeline-marker[for], ui-timeline-connector[for], ui-timeline-time[for], ui-timeline-title[for], ui-timeline-description[for]'],
  partAttributes: {'ui-timeline-item': {value: scalar('string'), status: choice(['complete', 'current', 'upcoming'])}},
  dom: {
    opaque: [],
    presentation: [
      {writes: ['sdk-control-state'], attributes: ['data-package-ready', 'data-slot', 'role', 'aria-busy', 'data-orientation', 'data-busy', 'orientation', 'loop', 'feed', 'busy'], styles: ['--timeline-count']},
      target('ui-timeline-item', ['role', 'tabindex', 'aria-current', 'aria-labelledby', 'aria-describedby', 'aria-posinset', 'aria-setsize', 'data-first', 'data-last', ...status], ['--timeline-index']),
      target('ui-timeline-marker, ui-timeline-connector', ['aria-hidden', ...status]),
      target('ui-timeline-title, ui-timeline-description, ui-timeline-time:not(:has(> time)), ui-timeline-time > time', ['id', ...status]),
    ],
    selection: [], scroll: [], focus: [{restore: 'previous-connected'}], document: ['ui-sdk-shared-styles'],
  },
};
