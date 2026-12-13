import {capturePage} from './capture.js';
import {routePage} from './router.js';
import {pageKey,pageIdentity,readTree,requestAnswer,appendAnswer,matchingNodes,thread,prepareQuick,canonicalJSON} from './conversation.js';
const session=chrome.storage.session;
const reviews=new Map(), running=new Set();
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='session'&&Object.keys(changes).some(k=>k.startsWith('qa:'))){chrome.tabs.query({}).then(tabs=>{for(const tab of tabs)if(tab.id)chrome.tabs.sendMessage(tab.id,{type:'db-refresh-anchors'},{frameId:0}).catch(()=>{});}).catch(()=>{});}});
async function snapshot(id,incognito,guardOnly=false){if(incognito)throw Error('Incognito capture is disabled.');const route=routePage((await chrome.tabs.get(id)).url);if(route.kind!=='web')throw Error(route.why);const [r]=await chrome.scripting.executeScript({target:{tabId:id},func:capturePage,args:[guardOnly]});return r.result;}
async function capture(id,{draft,activate=false,incognito=false,resume}={}){
 const key='capture:'+id,request=crypto.randomUUID();await session.set({[key]:{pending:true,request}});
 const current=async()=> (await session.get(key))[key]?.request===request;
 try{const initial=await chrome.tabs.get(id);const identity=pageIdentity(initial.url);const s=await snapshot(id,incognito);if(pageIdentity((await chrome.tabs.get(id)).url)!==identity)throw Error('Page changed during capture.');if(draft!==undefined&&!s.anchor)throw Error('Select text again before opening the panel.');if(!await current())throw Error('Capture superseded.');
 await session.set({[key]:{snapshot:s,identity,at:Date.now(),...(draft!==undefined?{draft,request,resume}: {})}});
 if(activate)await chrome.scripting.executeScript({target:{tabId:id},files:['selection-ui.js']});return {ok:true};
 }catch(e){if(await current())await session.set({[key]:{error:String(e.message||e)}});return {ok:false,error:String(e.message||e)};}
}
chrome.action.onClicked.addListener(tab=>{if(!tab.id)return;chrome.sidePanel.open({tabId:tab.id}).catch(()=>{});capture(tab.id,{activate:true,incognito:tab.incognito});});
async function tabState(sender){const t=await chrome.tabs.get(sender.tab.id);if(t.incognito||!t.url||t.url!==sender.url)throw Error('Page changed or is unavailable.');return t;}
async function quick(msg,sender){const id=sender.tab.id,t=await tabState(sender),url=t.url;
 const identity=pageIdentity(url),key=await pageKey(url);
 if(msg.type==='db-confirm'){
   const p=reviews.get(id);reviews.delete(id);if(!p||p.reviewId!==msg.reviewId||p.url!==url||p.key!==key||Date.now()-p.at>120000)throw Error('Review expired. Review again.');
   if(running.has(key))throw Error('Another question is running.');running.add(key);
   try{await snapshot(id,false,true);await tabState(sender);const before=await readTree(key);if((before.data.revision!==p.baseRevision||canonicalJSON(before.data.nodes)!==canonicalJSON(p.base)))throw Error('Conversation changed; review again.');
   const result=await requestAnswer(p.body);const next=await appendAnswer({...p,key,result,stillCurrent:async()=>{try{await tabState(sender);return true;}catch{return false;}}});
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
 const body=prepareQuick({provider:msg.provider,question:msg.question.trim(),anchor,nodes,parent,includeMemory:msg.includeMemory===true});body.context.answer_style='brief';
 const reviewId=crypto.randomUUID();reviews.set(id,{reviewId,at:Date.now(),url,key,base:nodes,baseRevision:data.revision,body,anchor,parent});return {ok:true,reviewId,body};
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
       incognito: tab.incognito
     });
   })().then(reply, e => reply({
     ok: false,
     error: String(e.message || e)
   }));

   return true;
 }

 if(sender.id!==chrome.runtime.id||!sender.tab?.id||sender.frameId!==0||sender.tab.incognito)return;
 if(msg?.type==='doubtbot-selection'){
 if(typeof msg.draft!=='string'||msg.draft.length>2000){reply({ok:false,error:'Invalid question.'});return;}
 const opened=chrome.sidePanel.open({tabId:sender.tab.id}).then(()=>null,e=>String(e.message||e));
 (async()=>{await tabState(sender);const result=await capture(sender.tab.id,{draft:msg.draft,resume:typeof msg.parent==='string'?msg.parent:null});const error=await opened;return result.ok&&error?{ok:false,error:'Panel could not open automatically. Click the extension icon.'}:result;})().then(reply,e=>reply({ok:false,error:String(e.message||e)}));return true;
 }
 if(!['db-anchors','db-resume','db-branch','db-review','db-confirm'].includes(msg?.type))return;
 quick(msg,sender).then(reply,e=>reply({ok:false,error:String(e.message||e)}));return true;
});
function cleanup(id){reviews.delete(id);session.remove('capture:'+id);}
chrome.tabs.onRemoved.addListener(cleanup);chrome.tabs.onUpdated.addListener((id,c)=>{if(c.status==='loading'||c.url)cleanup(id);});
