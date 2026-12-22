import {capturePage} from './capture.js';
import {routePage} from './router.js';
import {withChat} from './chat-blocks.js';
import {buildBlocks} from './pdf-blocks.js';
import {setupMenu} from './menu.js';
import * as sources from './sources.js';
import {forPrompt,refresh as refreshSummary} from './source-summary.js';
setupMenu();
import {pageKey,pageIdentity,samePdf,samePage,readTree,requestAnswer,appendAnswer,matchingNodes,thread,prepareQuick,canonicalJSON,nextSummary} from './conversation.js';
const session=chrome.storage.session;
const reviews=new Map(), running=new Set(), readingChat=new Map();   // readingChat: tab id -> request of its full chat read
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='session'&&Object.keys(changes).some(k=>k.startsWith('qa:'))){chrome.tabs.query({}).then(tabs=>{for(const tab of tabs)if(tab.id)chrome.tabs.sendMessage(tab.id,{type:'db-refresh-anchors'},{frameId:0}).catch(()=>{});}).catch(()=>{});}});
async function snapshot(id,incognito,guardOnly=false){if(incognito)throw Error('Incognito capture is disabled.');const route=routePage((await chrome.tabs.get(id)).url);if(route.kind!=='web')throw Error(route.why);const [r]=await chrome.scripting.executeScript({target:{tabId:id},func:capturePage,args:[guardOnly]});
 // capturePage throws on pages and selections it must not read; Chrome then gives no result, so say it plainly.
 if(!r?.result)throw Error(r?.error?.message||'This part of the page cannot be read (hidden or excluded text). Select text in the main content.');return withPdfText(r.result);}
// Add the paragraphs of PDFs drawn inside the page after the page's own blocks.
function withPdfText(s){if(!s?.pdfPages)return s;const {pdfPages,...rest}=s;const extra=buildBlocks(pdfPages,{total:600000,maxBlocks:5000});return {...rest,blocks:[...s.blocks,...extra].map((b,i)=>({...b,id:'b'+i}))};}
// ChatGPT and Claude: replace the page's blocks by the chat's messages.
// Both need the personal add-ons personal/chat-reader.js and personal/chat-scroll.js (git-ignored, not published).
// Without them the injection fails quietly and the page is captured like any other.
const chatTabs=new Set();   // tabs whose page the personal chat reader reads
async function addChat(s,id,fullChat){
 const [r]=await chrome.scripting.executeScript({target:{tabId:id},files:['personal/chat-reader.js']}).catch(()=>[]);
 const site=r?.result;if(!site){chatTabs.delete(id);return s;}chatTabs.add(id);
 if(fullChat)await chrome.scripting.executeScript({target:{tabId:id},files:['personal/chat-scroll.js']}).catch(()=>{});
 const [{result:chat}]=await chrome.scripting.executeScript({target:{tabId:id},func:readChat,args:[site,fullChat]});
 const result=withChat(s,chat);
 if(result!==s)result.complete=chat.complete&&!result.truncated;   // only a finished Shift+C read may remove messages
 if(fullChat&&!chat.complete)result.note=chat.windows.length?'Scrolling stopped before the whole chat was read. Press Shift + C again and leave the page alone until it finishes.':'No chat messages found, so the page was captured like a normal page.';
 return result;
}
const readChat=(site,full)=>globalThis.__veritasReadChat(site,full);   // runs in the page, after personal/chat-reader.js
async function capture(id,{draft,activate=false,incognito=false,resume,fullChat=false}={}){
 const key='capture:'+id,request=crypto.randomUUID();if(fullChat)readingChat.set(id,request);
 const current=async()=> (await session.get(key))[key]?.request===request;
 try{const initial=await chrome.tabs.get(id);const identity=pageIdentity(initial.url);await session.set({[key]:{pending:true,full:fullChat,request,identity}});
 const s=await addChat(await snapshot(id,incognito),id,fullChat);if(pageIdentity((await chrome.tabs.get(id)).url)!==identity)throw Error('Page changed during capture.');if(draft!==undefined&&!s.anchor)throw Error('Select text again before opening the panel.');if(!await current())throw Error('Page changed during capture.');
 // Only the text goes to the source; the tab's session entry keeps a small status.
 const saved=await sources.save(identity,{title:s.title,complete:s.complete??!s.truncated,blocks:s.blocks});
 await session.set({[key]:{request,identity,anchor:s.anchor||null,note:sources.describe(saved),...(saved.warning||s.note?{warning:saved.warning||s.note}:{}),...(draft!==undefined?{draft,resume}:{})}});
 if(activate)await chrome.scripting.executeScript({target:{tabId:id},files:['vendor/katex.min.js','math.js','selection-ui.js']});return {ok:true};
 }catch(e){const latest=(await session.get(key))[key]?.request;if(latest&&latest!==request)return {ok:false,superseded:true};   // a newer capture took over
  if(latest)await session.set({[key]:{request,error:String(e.message||e)}});return {ok:false,error:String(e.message||e)};
 }finally{if(readingChat.get(id)===request)readingChat.delete(id);}
}
chrome.action.onClicked.addListener(tab=>{if(!tab.id)return;chrome.sidePanel.open({tabId:tab.id}).catch(()=>{});captureFromIcon(tab).catch(()=>{});});
async function captureFromIcon(tab){
 // A click during page load would capture the old or half-loaded page: wait up to 8 seconds.
 for(let i=0;i<40&&(await chrome.tabs.get(tab.id)).status==='loading';i++)await new Promise(r=>setTimeout(r,200));
 const {url}=await chrome.tabs.get(tab.id);
 if(readingChat.has(tab.id)&&chatTabs.has(tab.id))return;   // a full chat read is running: the click only opens the panel
 // PDFs are read by the panel (see capturePdf in panel.js); this request tells it to start.
 if(!tab.incognito&&routePage(url||'').kind==='pdf')await session.set({['capture:'+tab.id]:{readPdf:crypto.randomUUID(),identity:pageIdentity(url)}});
 else await capture(tab.id,{activate:true,incognito:tab.incognito});
}
async function tabState(sender){const t=await chrome.tabs.get(sender.tab.id);if(t.incognito||!t.url||t.url!==sender.url)throw Error('Page changed or is unavailable.');return t;}
async function quick(msg,sender){const id=sender.tab.id,t=await tabState(sender),url=t.url;
 const identity=pageIdentity(url),key=await pageKey(url);
 if(msg.type==='db-confirm'){
   const p=reviews.get(id);reviews.delete(id);if(!p||p.reviewId!==msg.reviewId||p.url!==url||p.key!==key||Date.now()-p.at>120000)throw Error('Review expired. Review again.');
   // Context the user left out in Advanced (source context or memory); nothing else can be removed.
   const empty={source_summary:'',summary:'',history:[]},without=Array.isArray(msg.without)?msg.without:[];
   if(without.some(f=>!(f in empty)))throw Error('Invalid request.');for(const f of without)p.body.context[f]=empty[f];
   if(running.has(key))throw Error('Another question is running.');running.add(key);
   try{await snapshot(id,false,true);await tabState(sender);const before=await readTree(key);if((before.data.revision!==p.baseRevision||canonicalJSON(before.data.nodes)!==canonicalJSON(p.base)))throw Error('Conversation changed; review again.');
   const result=await requestAnswer(p.body);const summary=await nextSummary(p.base,p.parent,p.body.provider,p.body.context.source_summary||'');const next=await appendAnswer({...p,key,result,summary,stillCurrent:async()=>{try{await tabState(sender);return true;}catch{return false;}}});
   return {ok:true,parent:next.parent,thread:thread(next.nodes,next.parent),options:matchingNodes(next.nodes,p.anchor,identity).map(n=>({id:n.id,question:n.question,parent:n.parent}))};
   }finally{running.delete(key);}
 }
 const {data}=await readTree(key),nodes=data.nodes;
 if(msg.type==='db-anchors'){
   const guard=await snapshot(id,false,true);if(guard.url!==new URL(url).origin+new URL(url).pathname)throw Error('Page changed.');await tabState(sender);
   const anchors=[];for(const n of Object.values(nodes)){const a=n.anchor;if(a?.kind!=='selection'||!a.selector||!a.text||(a.pageUrl&&a.pageUrl!==identity))continue;if(!anchors.some(x=>x.selector===a.selector&&x.text===a.text))anchors.push({selector:a.selector,text:a.text});}return {ok:true,anchors};
 }
 // Re-extract in the privileged injection path, never trust arbitrary page text passed by message.
 const s=await snapshot(id,false);if(!s.anchor||s.anchor.text!==msg.expectedText)throw Error('Selected text changed. Select the original text again.');await tabState(sender);
 const anchor={...s.anchor,pageUrl:identity};const matches=matchingNodes(nodes,anchor,identity);const options=matches.map(n=>({id:n.id,question:n.question,parent:n.parent}));
 if(msg.type==='db-resume'){const latest=matches.at(-1);return {ok:true,parent:latest?.id||null,thread:thread(nodes,latest?.id||null),options};}
 if(msg.type==='db-branch'){if(!matches.some(n=>n.id===msg.parent))throw Error('Branch unavailable.');return {ok:true,parent:msg.parent,thread:thread(nodes,msg.parent),options};}
 if(msg.type!=='db-review')throw Error('Unknown action.');
 if(typeof msg.question!=='string'||!msg.question.trim()||msg.question.length>2000||!['mock','gemini'].includes(msg.provider))throw Error('Invalid question or provider.');
 const parent=msg.parent||null;if(parent&&!matches.some(n=>n.id===parent))throw Error('Branch changed. Resume the selection again.');
 // The question goes out with the source context: capture and summarize the page first if not done yet
 // (an unchanged page reuses its summary). If that fails, it goes without, and the popup says so.
 let sourceNote='';try{if(!(await sources.get(identity))?.blocks?.length)await sources.save(identity,{title:s.title,complete:s.complete??!s.truncated,blocks:s.blocks});if(!(await refreshSummary(identity,msg.provider))?.text)sourceNote='Sent without source context (no page text).';}catch(e){sourceNote='Sent without source context: '+String(e.message||e);}
 const sourceSummary=forPrompt((await sources.get(identity))?.summary);
 const body=prepareQuick({provider:msg.provider,question:msg.question.trim(),anchor,nodes,parent,sourceSummary,includeMemory:msg.includeMemory===true});body.context.answer_style='brief';
 const reviewId=crypto.randomUUID();reviews.set(id,{reviewId,at:Date.now(),url,key,base:nodes,baseRevision:data.revision,body,anchor,parent});return {ok:true,reviewId,body,sourceNote};
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 // Accept capture requests from our trusted side panel only.
 if (msg?.type === 'db-panel-capture') {
   if (sender.id !== chrome.runtime.id ||
       sender.url !== chrome.runtime.getURL('panel.html')) return;

   (async () => {
     const tab = await chrome.tabs.get(msg.tabId);

     if (!tab.active || tab.incognito || tab.url !== msg.url)
       throw Error('Active page changed. Try Capture again.');

     return capture(tab.id, {
       activate: true,
       incognito: tab.incognito,
       fullChat: msg.full === true
     });
   })().then(reply, e => reply({
     ok: false,
     error: String(e.message || e)
   }));

   return true;
 }

 if(sender.id!==chrome.runtime.id||!sender.tab?.id||sender.frameId!==0||sender.tab.incognito)return;
 if(msg?.type==='veritas-selection'){
 if(typeof msg.draft!=='string'||msg.draft.length>2000){reply({ok:false,error:'Invalid question.'});return;}
 const opened=chrome.sidePanel.open({tabId:sender.tab.id}).then(()=>null,e=>String(e.message||e));
 (async()=>{await tabState(sender);const result=await capture(sender.tab.id,{draft:msg.draft,resume:typeof msg.parent==='string'?msg.parent:null});const error=await opened;return result.ok&&error?{ok:false,error:'Panel could not open automatically. Click the extension icon.'}:result;})().then(reply,e=>reply({ok:false,error:String(e.message||e)}));return true;
 }
 // The popup's "don't save" toggle: the same session setting as the side panel's clock.
 if(msg?.type==='db-unsaved'){(async()=>{if(typeof msg.set==='boolean')await navigator.locks.request('veritas-storage',()=>session.set({dbUnsavedSession:msg.set}));
  return {ok:true,unsaved:Boolean((await session.get('dbUnsavedSession')).dbUnsavedSession)};})().then(reply,e=>reply({ok:false,error:String(e.message||e)}));return true;}
 if(!['db-anchors','db-resume','db-branch','db-review','db-confirm'].includes(msg?.type))return;
 quick(msg,sender).then(reply,e=>reply({ok:false,error:String(e.message||e)}));return true;
});
function cleanup(id){reviews.delete(id);chatTabs.delete(id);session.remove('capture:'+id);}
chrome.tabs.onRemoved.addListener(cleanup);chrome.tabs.onUpdated.addListener(async(id,c,t)=>{if(c.status!=='loading'&&!c.url)return;const key='capture:'+id,{identity,pending}=(await session.get(key))[key]||{};
 // Chat sites report 'loading' while they update themselves, so there only a new address ends a capture.
 if(samePdf(identity,t.url)||(samePage(identity,t.url)&&(c.url||pending||chatTabs.has(id))))return;cleanup(id);});
