import '@remote-dom/core/polyfill';
import '@remote-dom/react/polyfill';
import {RemoteElement, RemoteRootElement, BatchingRemoteConnection} from '@remote-dom/core/elements';
import {ThreadWebWorker} from '@quilted/threads';
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {createRemoteComponent} from '@remote-dom/react';

class Field extends RemoteElement {
  static remoteProperties = {label: {type: String}, selection: {type: String}};
  static remoteEvents = ['commit'];
}
customElements.define('ui-field', Field);
customElements.define('remote-root', RemoteRootElement);
const root = document.createElement('remote-root');
const reactRoot = createRoot(root);
const RemoteField = createRemoteComponent('ui-field', Field, {eventProps: {onCommit: {event: 'commit'}}});
let field;
let commits = 0;
let rejectCommit = false;
const onCommit = (event) => {
  commits++;
  event.respondWith(thread.imports.commit(rejectCommit ? {code: 'invalid'} : event.detail));
};
function render(label, selection) {
  flushSync(() => reactRoot.render(createElement(RemoteField, {label, selection, onCommit, ref: value => {field = value;}})));
}
const thread = ThreadWebWorker.self({exports: {
  start() {
    const batched = new BatchingRemoteConnection(thread.imports);
    // Core 1.12.1 drops call()'s return value in its batching wrapper.
    root.connect({mutate: records => batched.mutate(records), call: (...args) => thread.imports.call(...args)});
    render('Choice', '');
    return {hostMarker: document.querySelector('#host-secret') !== null, windowIsSelf: window === self, indexedDB: typeof indexedDB};
  },
  admit(label, selection) {
    render(label, selection);
  },
  counts() {return {commits};},
  rejectNextCommit() {rejectCommit = true;},
  focus() {return field.callRemoteMethod('focus');},
  badOutput() {return thread.imports.commit({code: 'cirrus', row: 'forged-row'});},
  insertForbidden() {
    const frame = document.createElement('iframe');
    frame.setAttribute('src', 'javascript:parent.__escaped=true');
    root.append(frame);
  },
  badProperty() {field.updateRemoteProperty('dangerouslySetInnerHTML', {__html: '<img src=x onerror="window.__escaped=true">'});},
  extraProperty() {field.updateRemoteProperty('unadmitted', 'value');},
  badLabel() {field.label = {secret: true};},
  late() {
    setTimeout(() => {
      field.label = 'late mutation';
      thread.imports.commit({code: 'boreal'});
    }, 100);
  },
  async network() {
    try {await fetch('/forbidden'); return 'allowed';}
    catch (error) {return error.name;}
  },
}});
