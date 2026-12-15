import {carouselPageBound} from './carousel-readiness.js';

const scalar = type => ({type});
const choice = values => ({type: 'enum', values});
const tag = 'ui-carousel';
const part = (selector, attributes, styles = []) => ({part: selector, scope: tag, writes: ['sdk-carousel-presentation'], attributes: ['data-slot', ...attributes], styles});

export const carouselProfile = Object.freeze({
  tag, entry: '@ui-sdk/web/carousel', controllerFactory: 'createCarouselController',
  state: {property: 'page', event: 'pagechange', codec: 'number'},
  readiness: carouselPageBound,
  defaults: {
    playing: false,
    orientation: 'horizontal',
    align: 'start',
    'slides-per-page': 1,
    loop: false,
    'skip-snaps': false,
    'drag-free': false,
    drag: false,
  },
  static: {
    playing: choice([false]),
    orientation: choice(['horizontal', 'vertical']),
    align: choice(['center', 'start', 'end']),
    'slides-per-page': scalar('number'),
    loop: choice([false]),
    'skip-snaps': choice([false]),
    'drag-free': choice([false]),
    drag: choice([false]),
  },
  requiredParts: ['ui-carousel-viewport', 'ui-carousel-viewport > ui-carousel-content'],
  forbiddenParts: [
    'ui-carousel-play-toggle',
    'ui-carousel-viewport[as-child], ui-carousel-content[as-child], ui-carousel-item[as-child], ui-carousel-previous[as-child], ui-carousel-next[as-child], ui-carousel-indicator-group[as-child], ui-carousel-indicator[as-child]',
    'ui-carousel-viewport[for], ui-carousel-content[for], ui-carousel-item[for], ui-carousel-previous[for], ui-carousel-next[for], ui-carousel-indicator-group[for], ui-carousel-indicator[for]',
    'ui-carousel-content template, ui-carousel-content [data-live]',
  ],
  partAttributes: {
    'ui-carousel-indicator': {page: scalar('number')},
  },
  interactiveParts: ['ui-carousel-previous button', 'ui-carousel-next button', 'ui-carousel-indicator button'],
  lifecycle: [{property: 'playing', value: false}],
  dom: {
    opaque: [],
    presentation: [
      {writes: ['sdk-control-state'], attributes: ['data-package-ready', 'data-slot', 'role', 'aria-roledescription', 'data-orientation', 'data-playing', 'data-paused', 'inert', 'page', 'playing', 'orientation', 'align', 'slides-per-page', 'loop', 'skip-snaps', 'drag-free', 'drag'], styles: ['--carousel-progress', '--carousel-interval']},
      part('ui-carousel-viewport', ['id', 'tabindex', 'data-orientation', 'data-dragging'], ['position', 'overflow-x', 'overflow-y', 'scroll-snap-type', 'overscroll-behavior-x', 'overscroll-behavior-y']),
      part('ui-carousel-content', ['id', 'aria-live', 'aria-atomic', 'data-orientation'], ['display', 'flex-direction']),
      part('ui-carousel-item', ['id', 'role', 'aria-roledescription', 'aria-label', 'aria-hidden', 'inert', 'data-orientation', 'data-active', 'data-in-view'], ['flex-shrink', 'scroll-snap-align', 'scroll-margin-block-start', 'scroll-margin-inline-start', 'order']),
      part('ui-carousel-previous button, ui-carousel-next button', ['type', 'aria-controls', 'aria-disabled', 'data-disabled']),
      part('ui-carousel-indicator-group', ['role']),
      part('ui-carousel-indicator button', ['id', 'type', 'tabindex', 'aria-selected', 'aria-controls', 'data-selected', 'hidden']),
    ],
    selection: [],
    scroll: [{part: 'ui-carousel-viewport', scope: tag}],
    focus: [{part: 'ui-carousel-viewport', scope: tag, restore: 'previous-connected'}],
    document: ['ui-sdk-shared-styles'],
  },
  limitations: Object.freeze([
    'page admission waits for measured bounds and admits only positive integers',
    'autoplay, loop, drag, dynamic slides, external parts, and controller commands are not admitted',
  ]),
});
