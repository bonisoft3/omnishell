import React, {useLayoutEffect, useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {RemoteReceiver, RemoteRootRenderer, createRemoteComponentRenderer} from '@remote-dom/react/host';
import {ThreadWebWorker, retain, release} from '@quilted/threads';

const errors = [];
const writes = [];
let received = 0;
let acknowledged = 0;
const abort = new AbortController();
const receiver = new RemoteReceiver({retain, release});

function Field(props) {
  for (const key of Object.keys(props)) {
    if (!['label', 'selection', 'onCommit', 'children'].includes(key)) throw new Error(`Unadmitted field property: ${key}`);
  }
  const {label, selection, onCommit} = props;
  if (typeof label !== 'string' || label.length > 256) throw new Error('Invalid label');
  if (!['', 'cirrus', 'boreal'].includes(selection)) throw new Error('Invalid selection');
  if (typeof onCommit !== 'function') throw new Error('Missing semantic callback');
  const input = useRef();
  useLayoutEffect(() => {input.current.value = selection;}, [selection]);
  return <label>{label}<input ref={input} aria-label="Choice" onKeyDown={(event) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      if (!['cirrus', 'boreal'].includes(input.current.value)) return;
      Promise.resolve(onCommit({code: input.current.value})).then(() => {acknowledged++;}, fail);
    }
  }}/></label>;
}
class Fault extends React.Component {
  state = {error: null};
  static getDerivedStateFromError(error) {return {error};}
  componentDidCatch(error) {errors.push(error.message);}
  render() {return this.state.error ? <p role="alert">Island rejected</p> : this.props.children;}
}
const components = new Map([['ui-field', createRemoteComponentRenderer(Field)]]);
const root = createRoot(document.querySelector('#island'));
root.render(<Fault><RemoteRootRenderer receiver={receiver} components={components}/></Fault>);
const worker = new Worker('/worker.js', {type: 'module'});
const workerFault = new Promise((_, reject) => worker.addEventListener('error', event => {
  const error = new Error(event.message);
  fail(error);
  reject(error);
}));
function fail(error) {
  errors.push(error.message);
  abort.abort();
  worker.terminate();
  root.unmount();
  window.reportError(error);
}
const thread = ThreadWebWorker.from(worker, {signal: abort.signal, exports: {
  mutate(records) {abort.signal.throwIfAborted(); received++; receiver.connection.mutate(records);},
  call(...args) {abort.signal.throwIfAborted(); return receiver.connection.call(...args);},
  commit(detail) {
    abort.signal.throwIfAborted();
    if (!detail || Object.keys(detail).join() !== 'code' || !['cirrus', 'boreal'].includes(detail.code)) throw new Error('Invalid semantic output');
    writes.push({row: 'host-owned-row', code: detail.code});
  },
}});
window.spike = {
  ready: Promise.race([thread.imports.start(), workerFault]),
  api: thread.imports,
  errors, writes,
  remoteProps() {return receiver.root.children[0]?.properties;},
  snapshot() {return {received, acknowledged, writes: [...writes], errors: [...errors], escaped: Boolean(window.__escaped), focus: document.activeElement.id, elements: document.querySelector('#island').childElementCount};},
  stop() {abort.abort(); worker.terminate(); root.unmount();},
};
