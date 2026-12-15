import * as Authored from './authored.jsx';
import {change,describe} from './descriptor-runtime.js';
export function evaluate(name,data){return JSON.stringify(Authored[name]({...data,onChange:change}))}

export const invokeBinding=()=>change('forbidden');
export const replaceBinding=()=>describe('ComboBox',{onChange:()=>{}});
