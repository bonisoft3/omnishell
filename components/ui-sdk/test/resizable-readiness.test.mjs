import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseHTML} from 'linkedom';
import {beginResizableLayoutAdmission} from '../src/resizable-readiness.js';

function source(initial=null) {
  const root=parseHTML('<ui-resizable></ui-resizable>').document.firstElementChild;
  const listeners=new Set();let latest=initial;let captured;
  root.controller={subscribePanelCount(listener){captured=listener;listeners.add(listener);listener(latest);return()=>listeners.delete(listener)}};
  return {root,listeners,emit(value){latest=value;for(const listener of listeners)listener(value)},late(value){captured(value)}};
}

test('resizable waits for actual reconciled panel count before binding and publishing readiness', () => {
  const observed=source();const controller=new AbortController();let starts=0,stops=0;
  const stop=beginResizableLayoutAdmission(observed.root,controller.signal,3,admission=>{starts++;assert.equal(admission.accepts([40,30,30]),true);assert.equal(admission.accepts([50,50]),false);admission.write([40,30,30]);return()=>stops++},()=>{observed.root.dataset.packageReady='true'});
  assert.equal(observed.root.hasAttribute('inert'),true);assert.equal(starts,0);
  observed.emit(2);assert.equal(starts,0);
  observed.emit(3);assert.equal(starts,1);assert.deepEqual(observed.root.layout,[40,30,30]);assert.equal(observed.root.hasAttribute('inert'),false);assert.equal(observed.root.dataset.packageReady,'true');
  stop();stop();assert.equal(stops,1);assert.equal(observed.listeners.size,0);
});

test('pending resizable abort restores authored inert and stale observers cannot start a binding', () => {
  const observed=source();observed.root.setAttribute('inert','authored');const controller=new AbortController();let starts=0;
  beginResizableLayoutAdmission(observed.root,controller.signal,2,()=>{starts++;return()=>{}},()=>{observed.root.dataset.packageReady='true'});
  controller.abort();observed.late(2);
  assert.equal(starts,0);assert.equal(observed.root.getAttribute('inert'),'authored');assert.equal(observed.root.dataset.packageReady,undefined);assert.equal(observed.listeners.size,0);
});

test('resizable structural observation loss revokes readiness and stops the admitted lifecycle', () => {
  for(const count of [null,1,3,0,1.5]) {
    const observed=source(2);let stopped=0;
    beginResizableLayoutAdmission(observed.root,new AbortController().signal,2,()=>()=>{stopped++},()=>{observed.root.dataset.packageReady='true'});
    assert.throws(()=>observed.emit(count),/Resizable/);
    assert.equal(stopped,1);assert.equal(observed.root.dataset.packageReady,undefined);assert.equal(observed.root.hasAttribute('inert'),true);assert.equal(observed.listeners.size,0);
  }
});

test('resizable asynchronous initial admission errors remain inert and abort cannot publish readiness', () => {
  const observed=source();const controller=new AbortController();
  beginResizableLayoutAdmission(observed.root,controller.signal,2,()=>{throw Error('Unrepresentable layout')},()=>{observed.root.dataset.packageReady='true'});
  assert.throws(()=>observed.emit(2),/Unrepresentable/);
  assert.equal(observed.root.hasAttribute('inert'),true);assert.equal(observed.root.dataset.packageReady,undefined);assert.equal(observed.listeners.size,0);
  controller.abort();assert.equal(observed.root.hasAttribute('inert'),false);
});
