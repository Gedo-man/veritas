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
  const squash = s => s.replace(/\s+/g,' ').trim();
  const media='svg,video,audio,canvas,object,iframe';  // their inner text is only a fallback or a label
  const visible = node => {  // visible text with its original spaces
    if(node.nodeType===3) return node.nodeValue;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const parts=[]; let n;
    while ((n=walker.nextNode())) if(ok(n.parentElement) && !n.parentElement.closest(media)) parts.push(n.nodeValue);
    return parts.join('');
  };
  const read = el => el.closest('pre') ? visible(el).trim() : squash(visible(el));
  const selector = el => {
    const path=[];
    for(let p=el;p && p!==document.body;p=p.parentElement) {
      const i=Array.prototype.indexOf.call(p.parentElement?.children || [],p)+1;
      path.unshift(`${p.localName}:nth-child(${i})`);
    }
    return 'body'+(path.length?' > '+path.join(' > '):'');
  };
  const tags='h1,h2,h3,h4,h5,h6,p,pre,code,li,blockquote,td,th,dt,dd,figcaption,math';
  const sel=getSelection(); let selected='', selectedElement=null;
  if(sel && !sel.isCollapsed && sel.rangeCount===1) {
    const r=sel.getRangeAt(0); const el=r.commonAncestorContainer.nodeType===1?r.commonAncestorContainer:r.commonAncestorContainer.parentElement;
    if (!ok(el) || [...el.querySelectorAll(denied)].some(x=>r.intersectsNode(x))) throw new Error('Selection intersects an excluded region.');
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT); let n;
    while((n=walker.nextNode())) if(r.intersectsNode(n)&&!ok(n.parentElement)) throw new Error('Selection intersects hidden or excluded text.');
    selected=sel.toString().trim().replace(/^[.,;:!?)\]]+\s*/, '');   // a stray leading period or comma is not part of the passage
    if(secret.test(selected)) throw new Error('Selection resembles a secret.');
    selected=selected.slice(0,4000); selectedElement=el.closest(tags)||el;
  }
  // Read the page once, in order. A tagged element is one block. Text placed straight in a plain
  // container (div, section...) is loose: each run of it, up to a block or a double <br>, is one 'p' block.
  const found=[];
  const isInline = el => /^(inline|contents)/.test(getComputedStyle(el).display);
  const flows = el => isInline(el) && (!el.matches(tags) || el.matches('code,math'))
    && [...el.querySelectorAll('*')].every(x=>x.closest('math,mjx-container') || (x.localName!=='br' && (isInline(x) || !ok(x))));
  const linkText = node => node.nodeType===3 ? 0 : node.localName==='a' ? visible(node).length
    : [...node.querySelectorAll('a')].reduce((sum,a)=>sum+visible(a).length,0);
  // A table cell, quote or description can hold a whole article (old table layouts): then it is read like a plain
  // container, so its paragraphs (tagged blocks, or text split by a blank line) stay apart.
  const blankLine = el => { let br=0;
    for(const n of el.childNodes) {
      if(n.nodeType===3) { if(n.nodeValue.trim()) br=0; }
      else if(n.nodeType!==1) continue;
      else if(n.localName==='br') { if(++br===2) return true; }
      else { br=0; if(blankLine(n)) return true; }
    }
    return false;
  };
  const holdsParagraphs = el => el.matches('td,th,blockquote,dd') && (el.querySelector(tags.replace(',code','').replace(',math',''))!==null || blankLine(el));
  const visit = el => {
    if(!ok(el) || el.matches('.textLayer,'+media)) return;
    if(el.matches(tags) && !holdsParagraphs(el)) { found.push({el,kind:el.localName,text:read(el),links:0}); return; }
    let run=[], breaks=0;
    const flush = () => {
      const nodes=run.filter(n=>visible(n).trim()), text=squash(run.map(visible).join(''));
      if(nodes.length===1 && nodes[0].nodeType===1 && nodes[0].matches(tags)) visit(nodes[0]);
      else if(text) found.push({el,kind:'p',text,links:nodes.reduce((sum,n)=>sum+linkText(n),0),loose:true});
      run=[]; breaks=0;
    };
    for(const n of el.childNodes) {
      if(n.nodeType===3) { if(n.nodeValue.trim()) breaks=0; run.push(n); }
      else if(n.nodeType!==1 || !ok(n)) continue;
      else if(n.localName==='br') { run.push({nodeType:3,nodeValue:' '}); if(++breaks===2) flush(); }
      else if(flows(n)) { breaks=0; run.push(n); }
      else { flush(); visit(n); }
    }
    flush();
  };
  visit(document.body);
  // Find the article: count the real sentences (long text that is not links) inside every element.
  const prose=new Map(), titles=new Map();
  const add = (map,el,n) => { for(let p=el;p;p=p.parentElement) map.set(p,(map.get(p)||0)+n); };
  for(const b of found) {
    if(b.text.length-b.links>=80) add(prose,b.el,b.text.length-b.links);
    if(b.kind==='h1') add(titles,b.el,1);
  }
  const has = (map,el) => map.get(el)||0, all=has(prose,document.body);
  let root=[...document.querySelectorAll('main,[role=main],article')].find(el=>has(prose,el)>=all/2);
  if(!root) {  // not marked: go down while one child still holds nearly all the text and every main title
    root=document.body;
    for(let next=root;next;) {
      root=next;
      next=all && [...root.children].find(c=>has(prose,c)>=all*.9 && has(titles,c)===has(titles,root));
    }
  }
  // Clutter: parts of the page that are not the text itself (share buttons, related posts, ads, cookie notes...),
  // found by their role or by a word in their class or id. A word that marks a quarter of the article's text describes
  // the content on this page (news sites call every story a "promo"), so it is ignored here.
  const clutterRoles=/^(navigation|banner|contentinfo|complementary|search|toolbar|menu|menubar|tablist|alert|alertdialog|status)$/;
  const clutterWords=new Set(['sidebar','share','sharing','social','related','recommended','recommendations','popular','trending',
    'newsletter','subscribe','subscription','signup','promo','promotion','sponsor','sponsored','ad','ads','advert','advertisement',
    'cookie','cookies','consent','breadcrumb','breadcrumbs','pagination','pager','toolbar','menu','navbar','nav','widget','footer',
    'skip','masthead','print','modal','popup','overlay']);
  const marks=new Map();  // element -> the clutter words (or 'role') that mark it
  const marksOf = el => {
    if(!marks.has(el)) {
      const found=((el.getAttribute('class')||'')+' '+(el.getAttribute('id')||'')).replace(/([a-z])([A-Z])/g,'$1 $2')
        .toLowerCase().split(/[^a-z0-9]+/).filter(w=>clutterWords.has(w));
      if(clutterRoles.test(el.getAttribute('role')||'')) found.push('role');
      marks.set(el,found);
    }
    return marks.get(el);
  };
  const above = el => { const list=[]; for(let p=el;p && p!==root && !p.contains(root);p=p.parentElement) list.push(p); return list; };
  const inRoot=found.filter(b=>root.contains(b.el)), rootText=inRoot.reduce((sum,b)=>sum+b.text.length,0);
  const wordText=new Map();
  for(const b of inRoot) for(const w of new Set(above(b.el).flatMap(marksOf))) wordText.set(w,(wordText.get(w)||0)+b.text.length);
  const ignored=new Set([...wordText].filter(([,n])=>n>=rootText/4).map(([w])=>w));
  const cluttered = el => above(el).some(p=>marksOf(p).some(w=>!ignored.has(w)));
  const size=2500;
  let heading='', total=0, truncated=false; const blocks=[];
  for(const b of found) {
    if(!root.contains(b.el) || cluttered(b.el)) continue;
    if(b.loose && (b.links>b.text.length/2 || (root===document.body && b.text.length<40))) continue;  // menus, labels
    if(!b.text || secret.test(b.text)) continue;
    const parts=[];
    for(let rest=b.text;rest;) {  // a long block is split, not cut off
      const cut=rest.length>size ? rest.lastIndexOf(b.kind==='pre' ? '\n' : ' ',size) : size;
      parts.push(rest.slice(0,cut>0?cut:size));
      rest=b.kind==='pre' ? rest.slice(cut>0?cut+1:size) : rest.slice(cut>0?cut:size).trim();
    }
    if(/^h[1-6]$/.test(b.kind)) heading=parts[0].slice(0,300);
    for(const text of parts) {
      if(total+text.length>600000 || blocks.length>=5000) { truncated=true; break; }
      blocks.push({id:'b'+blocks.length,kind:b.kind,heading,text,selector:selector(b.el)});total+=text.length;
    }
    if(truncated) break;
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
