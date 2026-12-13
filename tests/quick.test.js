import test from 'node:test';
import assert from 'node:assert/strict';
const area=()=>{let state={};return {get:async k=>k===null?structuredClone(state):{[k]:structuredClone(state[k])},set:async x=>Object.assign(state,structuredClone(x)),remove:async k=>{delete state[k];},clear:async()=>{state={};}};};
const listeners=()=>({addListener(fn){this.fn=fn;}});
const session=area(),local=area(),onMessage=listeners();
let url='https://study.example/article?q=1',selected='Residual connection',calls=0;
globalThis.chrome={runtime:{id:'test-id',onMessage,onInstalled:listeners()},contextMenus:{onClicked:listeners()},storage:{session,local,onChanged:listeners()},action:{onClicked:listeners()},tabs:{get:async()=>({id:1,url,incognito:false}),onRemoved:listeners(),onUpdated:listeners(),query:async()=>[]},scripting:{executeScript:async ({args})=>[{result:args?.[0]?{url:new URL(url).origin+new URL(url).pathname}:{url:new URL(url).origin+new URL(url).pathname,anchor:{kind:'selection',text:selected,selector:'body > p:nth-child(1)'}}}]}};
Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async (name,fn)=>fn()}},configurable:true});
chrome.runtime.sendNativeMessage = async (host, body) => {
    assert.equal(host, 'com.doubtbot.backend');
    assert.equal(body.provider, 'mock');
    assert.deepEqual(body.context.memory, {});
    calls++;

    return {
        answer: 'Output',
        memory: []
    };
};
const {pageKey,pageIdentity,readTree}=await import('../extension/conversation.js');await import('../extension/worker.js');
const send=(type,extra={})=>new Promise(resolve=>onMessage.fn({type,...extra},{id:'test-id',tab:{id:1},frameId:0,url},resolve));
const review=(question,parent=null)=>send('db-review',{question,parent,provider:'mock',expectedText:selected});
const confirm=r=>send('db-confirm',{reviewId:r.reviewId});
test('quick lifecycle, isolated anchors, branch restore, privacy and stale review',async()=>{

 const r=await review('First?');assert.equal(r.ok,true,r.error);assert.equal(calls,0);assert.equal(r.body.context.answer_style,'brief');assert.equal(r.body.context.anchor.text,selected);assert.equal(r.body.context.anchor.selector,undefined);
 const first=await confirm(r);assert.equal(first.ok,true,first.error);assert.equal(calls,1);
 assert.equal((await confirm(r)).ok,false);assert.equal(calls,1);
 const follow=await review('Follow?',first.parent);assert.equal(follow.body.context.history.length,1);const second=await confirm(follow);assert.equal(second.thread.length,2);
 const resumed=await send('db-resume',{expectedText:selected});assert.equal(resumed.parent,second.parent);assert.equal(calls,2);
 const sibling=await confirm(await review('Sibling?',first.parent));assert.deepEqual(sibling.thread.map(n=>n.question),['First?','Sibling?']);
 const root=await send('db-branch',{expectedText:selected,parent:first.parent});assert.equal(root.thread.length,1);
 selected='Other text';assert.equal((await send('db-resume',{expectedText:selected})).parent,null);assert.equal((await review('Wrong parent',first.parent)).ok,false);
 const anchors=await send('db-anchors');assert.equal(anchors.anchors.length,1);
 selected='Residual connection';const pending=await review('Stale?',first.parent);const key=await pageKey(url);await session.set({[key]:{nodes:{},parent:null,revision:'deleted'}});assert.equal((await confirm(pending)).ok,false);assert.equal(calls,3);
 assert.equal(Object.keys((await readTree(key)).data.nodes).length,0);
 url='https://study.example/article?q=2';assert.equal((await send('db-anchors')).anchors.length,0);
});
test('page identity keeps queries distinct, ignores normal section fragments',async()=>{assert.notEqual(await pageKey('https://x.test/a?q=1'),await pageKey('https://x.test/a?q=2'));assert.equal(await pageKey('https://x.test/a#section'),await pageKey('https://x.test/a'));assert.equal(pageIdentity('https://x.test/#/route'),'https://x.test/#/route');});

test('Shift+C asks for the whole chat on chat sites; other pages never run the chat reader',async()=>{
 const runs=[],original=chrome.scripting.executeScript,get=chrome.tabs.get;
 chrome.runtime.getURL=p=>'chrome-extension://test-id/'+p;
 chrome.tabs.get=async()=>({id:1,url,active:true,incognito:false});
 chrome.scripting.executeScript=async o=>{if(o.files?.[0]==='personal/chat-reader.js')return [{result:url.startsWith('https://claude.ai/')?'claude':null}];if(o.files?.[0].startsWith('personal/'))throw Error('Could not load file');/* a fake personal add-on */if(o.func?.name!=='readChat')return original(o).then(([r])=>[{result:{blocks:[],...r.result}}]);
  runs.push(o.args);return [{result:{messages:{m1:{role:'user',pieces:[{kind:'p',text:'Hi',selector:'s'}]}},windows:[['m1']],complete:o.args[1],fromTop:o.args[1]}}];};
 const press=()=>new Promise(resolve=>onMessage.fn({type:'db-panel-capture',tabId:1,url,full:true},{id:'test-id',url:'chrome-extension://test-id/panel.html'},resolve));
 url='https://claude.ai/chat/1';assert.deepEqual(await press(),{ok:true});assert.deepEqual(runs,[['claude',true]]);
 const {snapshot}=(await session.get('capture:1'))['capture:1'];assert.equal(snapshot.blocks[0].text,'Hi');assert.equal(snapshot.chat.complete,true);
 url='https://study.example/article';assert.deepEqual(await press(),{ok:true});assert.equal(runs.length,1);
 chrome.scripting.executeScript=original;chrome.tabs.get=get;
});
test('a long chat read survives page events and a toolbar click; a second read ends the first one quietly',async()=>{
 const original=chrome.scripting.executeScript,get=chrome.tabs.get,open=chrome.sidePanel;
 let finish;const runs=[];url='https://claude.ai/chat/2';
 const tab={id:1,url,active:true,incognito:false,status:'complete'};
 chrome.tabs.get=async()=>tab;chrome.sidePanel={open:async()=>{}};
 chrome.scripting.executeScript=async o=>{if(o.files?.[0]==='personal/chat-reader.js')return [{result:'claude'}];if(o.func?.name!=='readChat')return [{result:{blocks:[],anchor:null}}];
  runs.push(o.args[1]);if(o.args[1])await new Promise(r=>{finish=r;});
  return [{result:{messages:{m1:{role:'user',pieces:[{kind:'p',text:'Hi',selector:'s'}]}},windows:[['m1']],complete:o.args[1],fromTop:o.args[1]}}];};
 const press=()=>new Promise(resolve=>onMessage.fn({type:'db-panel-capture',tabId:1,url,full:true},{id:'test-id',url:'chrome-extension://test-id/panel.html'},resolve));
 const wait=()=>new Promise(r=>setTimeout(r,20));
 const stored=async()=>(await session.get('capture:1'))['capture:1'];
 const first=press();await wait();
 await chrome.tabs.onUpdated.fn(1,{status:'loading'},tab);          // the site updates itself while we scroll
 chrome.action.onClicked.fn(tab);await wait();                      // toolbar click only opens the panel
 finish();assert.deepEqual(await first,{ok:true});assert.deepEqual(runs,[true]);
 assert.equal((await stored()).snapshot.chat.complete,true);
 await chrome.tabs.onUpdated.fn(1,{status:'loading'},tab);assert.ok((await stored())?.snapshot);
 const older=press();await wait();const finishOlder=finish;const newer=press();await wait();finish();
 assert.deepEqual(await newer,{ok:true});finishOlder();assert.deepEqual(await older,{ok:false,superseded:true});assert.ok((await stored()).snapshot);
 await chrome.tabs.onUpdated.fn(1,{url:'https://claude.ai/chat/3',status:'loading'},{...tab,url:'https://claude.ai/chat/3'});assert.equal(await stored(),undefined);
 chrome.scripting.executeScript=original;chrome.tabs.get=get;chrome.sidePanel=open;
});
