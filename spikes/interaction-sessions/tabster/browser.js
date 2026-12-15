import {createTabster,disposeTabster,getMover,getGroupper,getRestorer} from 'tabster';
import {interpretScreen} from '../../../interpreter/screen.js';
import {createStore} from '../../../interpreter/data-sync.js';
import {FIXTURE_CARRIERS} from '../../../interpreter/fixture-types.js';

const config={carriers:FIXTURE_CARRIERS,local:{settings:'tab',options:'tab',panel:'tab'},keys:{settings:'id',options:'id',panel:'id'},schema:{settings:{fields:[{name:'id',type:'string'},{name:'value',type:'string'},{name:'text',type:'string'}]}},seed:{settings:[{id:'the',value:'all',text:'initial'}],panel:[{id:'p'}],options:[{id:'all',label:'All',order:0},{id:'a',label:'Alpha',order:1},{id:'b',label:'Beta',order:2}]}};
let store,handle;
const history=[];
function focusHost(screen,{signal}){
 const tabster=createTabster(window,{controlTab:false});getMover(tabster);getGroupper(tabster);getRestorer(tabster);
 screen.addEventListener('focusin',event=>history.push({kind:'focus',id:event.target.id}),{signal});
 return()=>disposeTabster(tabster);
}
window.start=async()=>{
 if(handle){handle.stop();await store.close()}
 store=createStore('',config);const route={screen:'focus',path:'/',hatches:['focus'],files:{html:'screen.html',css:'screen.css',handlers:['choose.js']}};
 handle=await interpretScreen(document.querySelector('main'),location.href,route,store,{}, {...config,hostDom:{focus:{src:'shell/hatches/focus.js',note:'Trusted Tabster owns focus; Omnishell owns rows and declared writes.'}},hostDomModules:{'shell/hatches/focus.js':{default:focusHost}}});
 window.probe={store,history,settle:()=>handle.settle(),async stop(){handle.stop();await store.close()},async disposeAndRemove(){handle.stop();document.querySelector('main').replaceChildren();document.querySelector('#outside').focus();await store.close()}};
};
await window.start();window.ready=true;
