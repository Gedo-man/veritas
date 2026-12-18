import test from 'node:test';
import assert from 'node:assert/strict';
const area=()=>{let state={};return {get:async k=>k===null?structuredClone(state):{[k]:structuredClone(state[k])},set:async x=>Object.assign(state,structuredClone(x)),remove:async k=>{for(const key of [k].flat())delete state[key];},clear:async()=>{state={};}};};
const listeners=()=>({addListener(fn){this.fn=fn;}});
const session=area(),local=area(),onMessage=listeners();
let url='https://study.example/article?q=1',selected='Residual connection',calls=0;
globalThis.chrome={runtime:{id:'test-id',onMessage,onInstalled:listeners()},contextMenus:{onClicked:listeners()},storage:{session,local,onChanged:listeners()},action:{onClicked:listeners()},tabs:{get:async()=>({id:1,url,incognito:false}),onRemoved:listeners(),onUpdated:listeners(),query:async()=>[]},scripting:{executeScript:async ({args})=>[{result:args?.[0]?{url:new URL(url).origin+new URL(url).pathname}:{url:new URL(url).origin+new URL(url).pathname,anchor:{kind:'selection',text:selected,selector:'body > p:nth-child(1)'}}}]}};
Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async (name,fn)=>fn()}},configurable:true});
chrome.runtime.sendNativeMessage = async (host, body) => {
    assert.equal(host, 'com.veritas.backend');
    assert.equal(body.provider, 'mock');
    assert.deepEqual(body.context.memory, {});
    calls++;

    return {
        answer: 'Output',
        memory: []
    };
};
const {pageKey,pageIdentity,readTree}=await import('../extension/conversation.js');await import('../extension/worker.js');
const sources=await import('../extension/sources.js');
await local.set({reader:'veritas'});   // the chat tests use our own reader; the reader test switches
const source=async u=>(await sources.get(pageIdentity(u)))?.blocks.map(b=>b.text);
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
 assert.deepEqual(await source(url),['Hi']);assert.equal((await sources.get(url)).complete,true);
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
 assert.equal((await sources.get(url)).complete,true);
 await chrome.tabs.onUpdated.fn(1,{status:'loading'},tab);assert.ok((await stored())?.request);
 const older=press();await wait();const finishOlder=finish;const newer=press();await wait();finish();
 assert.deepEqual(await newer,{ok:true});finishOlder();assert.deepEqual(await older,{ok:false,superseded:true});assert.ok((await stored()).request);
 await chrome.tabs.onUpdated.fn(1,{url:'https://claude.ai/chat/3',status:'loading'},{...tab,url:'https://claude.ai/chat/3'});assert.equal(await stored(),undefined);
 chrome.scripting.executeScript=original;chrome.tabs.get=get;chrome.sidePanel=open;
});

// A chat site where the test decides which messages are on screen: {key: text}.
async function chatSite(run){
 const original=chrome.scripting.executeScript,get=chrome.tabs.get;
 const page={shown:{},reads:[],onRead:()=>{}};
 chrome.tabs.get=async()=>({id:1,url,active:true,incognito:false,status:'complete'});
 chrome.scripting.executeScript=async o=>{if(o.files?.[0]==='personal/chat-reader.js')return [{result:'chatgpt'}];if(o.files)return [];if(o.func?.name!=='readChat')return [{result:{url,blocks:[],anchor:null}}];
  page.reads.push(o.args[1]);await page.onRead();const keys=Object.keys(page.shown);
  return [{result:{messages:Object.fromEntries(keys.map(k=>[k,{role:'user',pieces:[{kind:'p',text:page.shown[k],selector:'s'}]}])),windows:keys.length?[keys]:[],complete:o.args[1]&&!page.interrupted}}];};
 const press=full=>new Promise(resolve=>onMessage.fn({type:'db-panel-capture',tabId:1,url,full:!!full},{id:'test-id',url:'chrome-extension://test-id/panel.html'},resolve));
 const stored=async()=>(await session.get('capture:1'))['capture:1'];
 const saved=source;
 const goTo=async u=>{url=u;await chrome.tabs.onUpdated.fn(1,{url},{id:1,url});};
 try{await run({page,press,stored,saved,goTo});}finally{chrome.tabs.onRemoved.fn(1);chrome.scripting.executeScript=original;chrome.tabs.get=get;}
}
test('chat A, chat B, back to A: each saved capture holds only its own text, also when message keys repeat',()=>chatSite(async({page,press,stored,saved,goTo})=>{
 const a='https://chatgpt.com/c/a',b='https://chatgpt.com/c/b';
 const A={'turn-1':'Question A','turn-2':'Answer A'},B={'turn-1':'Question B','turn-2':'Answer B','turn-3':'More B'};
 for(const full of [false,true]){
  for(const [u,shown] of [[a,A],[b,B],[a,A]]){await goTo(u);page.shown=shown;assert.deepEqual(await press(full),{ok:true});assert.deepEqual(await saved(u),Object.values(shown));}
  assert.deepEqual(await saved(b),Object.values(B));
 }
 await chrome.tabs.onRemoved.fn(1);assert.equal(await stored(),undefined);   // tab closed
 assert.deepEqual(await saved(a),Object.values(A));                          // still saved
}));
test('C adds what is on screen to the saved chat; Shift+C also removes what is gone',()=>chatSite(async({page,press,stored,saved,goTo})=>{
 const u='https://chatgpt.com/c/same';await goTo(u);
 page.shown={m1:'one',m2:'two'};await press(true);assert.deepEqual(await saved(u),['one','two']);
 page.shown={m2:'two',m3:'three'};await press();assert.deepEqual(await saved(u),['one','two','three']);assert.equal((await stored()).note,'Captured: 1 new, 0 removed');
 // C pressed too early (another chat still on screen): the next Shift+C takes it out again.
 page.shown={x1:'Other chat'};await press();page.shown={m1:'one',m2:'two',m3:'three'};await press(true);
 assert.deepEqual(await saved(u),['one','two','three']);assert.equal((await stored()).note,'Captured: 0 new, 1 removed');
 // A Shift+C that would remove most of the chat keeps the saved one.
 page.shown={m3:'three'};await press(true);assert.deepEqual(await saved(u),['one','two','three']);assert.match((await stored()).warning,/Kept the saved version/);
}));
test('Shift+C says that it is running, and whether it was interrupted',()=>chatSite(async({page,press,stored,goTo})=>{
 await goTo('https://chatgpt.com/c/full');page.shown={f1:'old',f2:'new'};
 let during;page.onRead=async()=>{during=await stored();};
 assert.deepEqual(await press(true),{ok:true});assert.deepEqual(page.reads,[true]);
 assert.equal(during.pending,true);assert.equal(during.full,true);assert.equal((await stored()).warning,undefined);
 page.interrupted=true;await press(true);assert.match((await stored()).warning,/Scrolling stopped/);
}));
test('a chat without its own link (new or temporary) is captured but not saved',()=>chatSite(async({page,press,saved,goTo})=>{
 await goTo('https://chatgpt.com/?temporary-chat=true');page.shown={x1:'First'};await press();page.shown={x2:'Second'};await press();
 assert.deepEqual(await saved(url),['First','Second']);
 assert.ok(!Object.keys(await local.get(null)).includes(await sources.sourceKey(pageIdentity(url))));
}));
test('veritas is the default reader; defuddle runs only when chosen',async()=>{
 const original=chrome.scripting.executeScript,get=chrome.tabs.get,ran=[];let items=[{kind:'h2',text:'Title'},{kind:'p',text:'From defuddle'}];
 chrome.tabs.get=async()=>({id:1,url,active:true,incognito:false,status:'complete'});
 chrome.scripting.executeScript=async o=>{ran.push(o.files?.[0]||o.func.name);if(o.files)return [{result:null}];
  return [{result:{capturePage:{url,title:'Ours',anchor:null,blocks:[{id:'b0',kind:'p',text:'From veritas'}]},readWithDefuddle:{title:'Theirs',author:'Ada',items},loadWholeChat:true}[o.func.name]}];};
 const press=async(full=false)=>{ran.length=0;assert.deepEqual(await new Promise(resolve=>onMessage.fn({type:'db-panel-capture',tabId:1,url,full},{id:'test-id',url:'chrome-extension://test-id/panel.html'},resolve)),{ok:true});return {...(await session.get('capture:1'))['capture:1'],...await sources.get(pageIdentity(url))};};
 try{
  url='https://study.example/reader';let s=await press();
  assert.deepEqual(s.blocks.map(b=>b.text),['From veritas']);assert.ok(!ran.includes('vendor/defuddle.js'));
  await local.remove('reader');url='https://study.example/reader1';s=await press();
  assert.deepEqual(s.blocks.map(b=>b.text),['From veritas']);assert.ok(!ran.includes('vendor/defuddle.js'));
  await local.set({reader:'defuddle'});url='https://study.example/reader2';s=await press();
  assert.deepEqual(ran,['capturePage','vendor/defuddle.js','readWithDefuddle','selection-ui.js']);
  assert.deepEqual(s.blocks.map(b=>b.text),['Title','From defuddle']);assert.equal(s.title,'Ours');assert.equal(s.complete,true);
  // Chat sites: Shift+C scrolls first; our own chat reader does not run; a chat without its own link is not saved.
  url='https://claude.ai/chat/9';await press(true);
  assert.deepEqual(ran,['capturePage','personal/chat-scroll.js','loadWholeChat','vendor/defuddle.js','readWithDefuddle','selection-ui.js']);assert.ok(await sources.get(url));
  url='https://claude.ai/new';await press();assert.ok(!Object.keys(await local.get(null)).includes(await sources.sourceKey(url)));
  items=[];url='https://study.example/empty';s=await press();assert.deepEqual(s.blocks.map(b=>b.text),['From veritas']);assert.match(s.warning,/found no text/);
 }finally{await local.set({reader:'veritas'});chrome.tabs.onRemoved.fn(1);chrome.scripting.executeScript=original;chrome.tabs.get=get;}
});
test('six large captures in different tabs never write text to the session',async()=>{
 const original=chrome.scripting.executeScript,get=chrome.tabs.get,set=session.set;let biggest=0;
 session.set=async x=>{biggest=Math.max(biggest,JSON.stringify(x).length);return set(x);};
 chrome.tabs.get=async id=>({id,url:'https://study.example/long/'+id,active:true,incognito:false,status:'complete'});
 const big=id=>Array.from({length:200},(_,i)=>({id:'b'+i,kind:'p',text:`Tab ${id} paragraph ${i} `+'x'.repeat(2400)}));
 chrome.scripting.executeScript=async o=>o.files?[]:[{result:{url:'https://study.example/long/'+o.target.tabId,title:'Long',anchor:null,blocks:big(o.target.tabId)}}];
 try{
  for(let id=1;id<=6;id++){const ok=await new Promise(resolve=>onMessage.fn({type:'db-panel-capture',tabId:id,url:'https://study.example/long/'+id},{id:'test-id',url:'chrome-extension://test-id/panel.html'},resolve));assert.deepEqual(ok,{ok:true});}
  assert.ok(biggest<1000,`largest session write: ${biggest} characters`);
  for(let id=1;id<=6;id++)assert.equal((await sources.get('https://study.example/long/'+id)).blocks.length,200);
 }finally{session.set=set;chrome.scripting.executeScript=original;chrome.tabs.get=get;for(let id=1;id<=6;id++)chrome.tabs.onRemoved.fn(id);}
});
