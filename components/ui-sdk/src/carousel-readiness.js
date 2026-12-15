import {acquireSDKController} from './sdk-controller.js';
import {beginObservedAdmission} from './observed-admission.js';

export const carouselPageBound = Object.freeze({
  kind: 'sdk-page-count-bound-v1',
  observer: 'subscribe',
  codec: 'positive-integer',
  min: 1,
  staticItems: {part: 'ui-carousel-content > ui-carousel-item', min: 1},
});

function own(root, selector) {
  return [...root.querySelectorAll(selector)].filter(element => element.closest('ui-carousel') === root);
}

export function validateCarouselStaticItems(root) {
  const contents = own(root, 'ui-carousel-viewport > ui-carousel-content');
  if (contents.length !== 1 || contents[0].closest('template, [data-live]')) throw Error('Carousel requires one static content part');
  const items = [...contents[0].children].filter(element => element.localName === 'ui-carousel-item');
  if (!items.length || items.some(item => item.closest('template, [data-live]'))) throw Error('Carousel requires at least one static item');
}

export function acceptsCarouselPage(value, count) {
  return Number.isInteger(value) && value >= carouselPageBound.min && Number.isInteger(count) && count >= carouselPageBound.min && value <= count;
}

export function writeCarouselPage(root, value, count) {
  if (!acceptsCarouselPage(value, count)) throw TypeError('Carousel page is outside its measured bounds');
  root.page = value;
  if (!Object.is(root.page, value)) throw Error('Carousel cannot represent its declared page');
}

export function observePageCount(api, listener) {
  let previous;
  const read = () => {
    const count = api.getPageCount();
    if (count === previous) return;
    previous = count;
    listener(count);
  };
  const stop = api.subscribe(read);
  try {
    read();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

export function beginCarouselPageAdmission(root, signal, start, onReady = () => {}, createController) {
  if (signal.aborted) return () => {};
  let count = null;
  const admission = {
    get count() { return count; },
    accepts: value => acceptsCarouselPage(value, count),
    write: value => writeCarouselPage(root, value, count),
  };
  const observe = listener => {
    const {controller, release} = acquireSDKController(root, createController);
    try {
      const unsubscribe = observePageCount(controller, listener);
      return () => {
        unsubscribe();
        release();
      };
    } catch (error) {
      release();
      throw error;
    }
  };
  return beginObservedAdmission(root, signal, observe, (next, started) => {
    if (next === null) {
      if (!started) return;
      throw Error('Carousel page count became unavailable');
    }
    if (!Number.isInteger(next) || next < carouselPageBound.min) throw Error('Carousel returned an invalid page count');
    count = next;
    return admission;
  }, start, onReady);
}
