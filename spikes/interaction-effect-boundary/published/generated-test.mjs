import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
export async function testGenerated(page,cases){
 const evidence=[];
 for(const test of cases){
  await page.evaluate(mode=>start(mode),test.mode);
  const input=page.locator('#picker-input');
  await page.locator('#outside').focus();await page.locator('#picker-trigger').click();await page.evaluate(()=>probe.settle());
  assert.equal(await input.evaluate(node=>document.activeElement===node),true);
  if(test.method==='pointer')await page.locator(`#option-${test.option.id}`).click();
  else if(test.method==='disabled-pointer')await page.locator(`#option-${test.option.id}`).dispatchEvent('click');
  else {
   await input.fill(test.option.label);await page.evaluate(()=>probe.settle());assert.equal(await page.evaluate(()=>probe.store.writes.length),0);
   if(test.method==='disabled-typed')await input.dispatchEvent('change');
   else for(const key of test.keys){await input.press(key);await page.evaluate(()=>probe.settle())}
  }
  await page.evaluate(()=>probe.settle());assert.deepEqual(await page.evaluate(()=>probe.store.writes),test.expected);
  if(test.expected.length)await expect(input).toHaveValue(test.option.label);
  evidence.push({mode:test.mode,id:test.option.id,method:test.method,passed:true});
 }
 await page.evaluate(()=>probe.stop());return evidence;
}
