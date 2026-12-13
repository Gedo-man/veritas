// Self-contained: serialized into the isolated world by chrome.scripting.
export function capturePage(guardOnly = false) {
  const u = new URL(location.href);
  const sensitive = /(?:^|[.\/_-])(login|signin|sign-in|auth|oauth|account|accounts|bank|banking|billing|checkout|payment|wallet|health|medical|patient|mail|gmail|outlook|inbox|webmail|admin|password|settings|profile|dashboard|messages|private)(?:$|[.\/_-])/i;
  const denied = 'form,input,textarea,select,button,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="searchbox"],[role="combobox"],[role="spinbutton"],[role="listbox"],[role="dialog"],dialog,[hidden],[inert],[aria-hidden="true"],nav,footer,aside,script,style,noscript,template';
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || sensitive.test(u.hostname + u.pathname) || document.querySelector('input[type=password],input[autocomplete^="cc-"]')) throw new Error('Page blocked by sensitive-page guard.');
  if (guardOnly) return {url:u.origin+u.pathname};
  const secret = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b|\b(?:password|api[_ -]?key|access[_ -]?token)\s*[:=]\s*\S+|\b\d{3}-\d{2}-\d{4}\b)/i;
  const known = new Map();  // remembers each element's answer, so long pages stay fast
  const ok = el => {
    if (!el) return false;
    if (known.has(el)) return known.get(el);
    const s = getComputedStyle(el);
    const good = !el.matches(denied) && s.display!=='none' && s.visibility!=='hidden' && s.visibility!=='collapse' && s.opacity!=='0'
      && (!el.parentElement || ok(el.parentElement));
    known.set(el, good);
    return good;
  };
  const read = el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const parts=[]; let n;
    while ((n=walker.nextNode())) if(ok(n.parentElement)) parts.push(n.nodeValue);
    return el.closest('pre') ? parts.join('').trim() : parts.join('').replace(/\s+/g,' ').trim();
  };
  const selector = el => {
    const path=[];
    for(let p=el;p && p!==document.body;p=p.parentElement) {
      const i=Array.prototype.indexOf.call(p.parentElement?.children || [],p)+1;
      path.unshift(`${p.localName}:nth-child(${i})`);
    }
    return 'body'+(path.length?' > '+path.join(' > '):'');
  };
  const root=document.querySelector('main,[role=main],article') || document.body;
  const tags='h1,h2,h3,h4,h5,h6,p,pre,code,li,blockquote,td,th,dt,dd,figcaption,math';
  const sel=getSelection(); let selected='', selectedElement=null;
  if(sel && !sel.isCollapsed && sel.rangeCount===1) {
    const r=sel.getRangeAt(0); const el=r.commonAncestorContainer.nodeType===1?r.commonAncestorContainer:r.commonAncestorContainer.parentElement;
    if (!ok(el) || [...el.querySelectorAll(denied)].some(x=>r.intersectsNode(x))) throw new Error('Selection intersects an excluded region.');
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT); let n;
    while((n=walker.nextNode())) if(r.intersectsNode(n)&&!ok(n.parentElement)) throw new Error('Selection intersects hidden or excluded text.');
    selected=sel.toString().trim();
    if(secret.test(selected)) throw new Error('Selection resembles a secret.');
    selected=selected.slice(0,4000); selectedElement=el.closest(tags)||el;
  }
  let heading='', total=0, truncated=false; const blocks=[];
  for(const el of root.querySelectorAll(tags)) {
    if(!ok(el) || el.parentElement?.closest(tags) || el.closest('.textLayer')) continue;
    const text=read(el).slice(0,2500); if(!text || secret.test(text)) continue;
    if(/^H[1-6]$/.test(el.tagName)) heading=text.slice(0,300);
    if(total+text.length>600000 || blocks.length>=5000) { truncated=true; break; }
    blocks.push({id:'b'+blocks.length,kind:el.tagName.toLowerCase(),heading,text,selector:selector(el)});total+=text.length;
  }
  // PDFs drawn inside a page (PDF.js): the text is loose positioned spans, not paragraphs.
  // Collect them in the form pdf-blocks.js expects; worker.js builds the paragraphs.
  const pdfPages=[];
  for(const layer of document.querySelectorAll('.textLayer')) {
    if(!ok(layer)) continue;
    const items=[];
    for(const span of layer.querySelectorAll('span')) {
      if(span.childElementCount || !span.textContent) continue;
      const m=new DOMMatrix(getComputedStyle(span).transform);
      if(Math.abs(m.b)>Math.abs(m.a)) continue;  // sideways text
      const box=span.getBoundingClientRect();
      items.push({str:span.textContent,x:box.left,y:-box.bottom,w:box.width,h:box.height});
    }
    const number=Number(layer.closest('[data-page-number]')?.dataset.pageNumber);
    if(items.length) pdfPages.push({page:number||pdfPages.length+1,items});
  }
  const anchor=selected?{id:'selection',kind:'selection',heading:'',text:selected,selector:selector(selectedElement)}:null;
  return {url:u.origin+u.pathname,title:secret.test(document.title)?'':document.title.slice(0,200),blocks,anchor,truncated,pdfPages};
}
