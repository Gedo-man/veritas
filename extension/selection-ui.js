(() => {
    if (globalThis.__veritasSelectionUI)
        return;
    globalThis.__veritasSelectionUI = true;
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    // Palette: the same black, white and red as panel.css (tests/palette.test.js).
    style.textContent = `:host{color-scheme:light dark} *{box-sizing:border-box} [hidden]{display:none!important}
.surface{--bg:#fff;--fg:#000;--muted:#0009;--line:#0002;--soft:#0000000d;--accent:#2563eb;--accent-fg:#fff;
 position:fixed;font:14px/1.45 system-ui,sans-serif;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 32px #0004;max-width:calc(100vw - 16px)}
@media(prefers-color-scheme:dark){.surface{--bg:#000;--fg:#fff;--muted:#fff9;--line:#fff3;--soft:#ffffff14}}
.toolbar{display:flex;padding:3px;border-radius:10px}
button{font:inherit;cursor:pointer;border:0;border-radius:8px;padding:6px 11px;background:var(--soft);color:var(--fg)}
button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px} textarea:focus{outline:none;border-color:var(--accent)}
.primary{background:var(--accent);color:var(--accent-fg)} .ghost{background:transparent;color:var(--muted);padding:4px 8px} .ghost:hover{background:var(--soft);color:var(--fg)}
button:disabled{opacity:.5;cursor:wait}
.popup{width:380px;min-width:280px;min-height:180px;max-height:calc(100vh - 16px);display:flex;flex-direction:column;overflow:hidden;resize:both;padding:0}
.head{display:flex;align-items:center;gap:4px;padding:6px 6px 6px 12px;cursor:grab;user-select:none;touch-action:none}
.head:active{cursor:grabbing} .title{font-weight:650;display:flex;align-items:center;gap:7px} .title svg{width:18px;height:18px;flex-shrink:0} .head .spacer{flex:1}
.clock{display:inline-flex;padding:3px;color:var(--fg);opacity:.3} .clock[aria-pressed="true"]{opacity:1;color:var(--accent-fg);background:var(--accent)}
.head select{font:inherit;font-size:11px;padding:2px 4px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--muted)}
.body{flex:1;min-height:0;overflow:auto;padding:4px 12px 8px;display:flex;flex-direction:column;gap:8px}
.quote{margin:0;font-size:12px;color:var(--muted);border-left:2px solid var(--accent);padding:1px 0 1px 8px;white-space:pre-wrap;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;cursor:pointer}
.quote[data-open="true"]{display:block;max-height:140px;overflow:auto}
.thread{display:flex;flex-direction:column;gap:8px;white-space:pre-wrap;overflow-wrap:anywhere}
.q{align-self:flex-end;max-width:88%;background:var(--soft);padding:6px 10px;border-radius:12px 12px 3px 12px}
.a{font-size:13.5px;line-height:1.55}
.typing{display:flex;gap:4px;padding:4px 2px} .typing span{width:6px;height:6px;border-radius:50%;background:var(--accent);animation:b 1s infinite ease-in-out} .typing span:nth-child(2){animation-delay:.15s} .typing span:nth-child(3){animation-delay:.3s}
@keyframes b{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
@media(prefers-reduced-motion:reduce){.typing span{animation:none;opacity:.6}}
.hint{font-size:12px;color:var(--fg);margin:0} .hint:empty{display:none}
.composer{border-top:1px solid var(--line);padding:8px 12px 10px;display:flex;gap:6px;align-items:flex-end}
textarea{font:inherit;flex:1;width:100%;min-height:38px;max-height:160px;resize:none;field-sizing:content;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg)}
.send{padding:8px 11px;line-height:1} .side{padding:8px 8px;line-height:1}
.adv-open{font-size:12px}
.sheet{position:absolute;inset:0;display:flex;flex-direction:column;background:#0003;backdrop-filter:blur(5px)}
.sheet-card{margin:auto 8px 8px;max-height:calc(100% - 16px);overflow:auto;background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.sheet-card h4{margin:0 0 2px;font-size:13px}
.card{border:1px solid var(--line);border-radius:8px;padding:6px 9px}
.card label{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600}
.card input{accent-color:var(--accent)}
.part{font-size:11px;color:var(--muted);margin:6px 0 0}
.card-body{font-size:12px;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere;max-height:2.9em;overflow:hidden;margin-top:2px}
.card:hover .card-body,.card:focus-within .card-body{max-height:160px;overflow:auto;color:var(--fg)}
.card[data-off="true"] .card-body{opacity:.4}
.sheet select{font:inherit;font-size:12px;padding:3px 6px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--fg)}
.sheet-foot{display:flex;align-items:center;gap:6px;justify-content:flex-end} .sheet-foot .spacer{flex:1}`;
    const bar = document.createElement('div');
    bar.className = 'surface toolbar';
    bar.hidden = true;
    const pop = document.createElement('section');
    pop.className = 'surface popup';
    pop.hidden = true;
    pop.setAttribute('aria-label', 'veritas quick question');
    const btn = (label, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = cls; return b; };
    const ask = btn('Ask', 'primary'), expand = btn('Side panel', 'ghost');   // expand: kept for handoff(), not shown
    bar.append(ask);
    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('span');
    title.className = 'title';
    // The veritas icon (icons/veritas.svg), built here: a page cannot load extension files.
    const svg = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
    const logo = svg('svg', {viewBox: '0 0 128 128', 'aria-hidden': 'true'});
    logo.append(svg('rect', {x: 4, y: 4, width: 120, height: 120, rx: 28, fill: '#141317'}),
        svg('polygon', {points: '28,30 52,30 72,88 92,30 99,30 70,106 61,106', fill: '#c1182f'}),
        svg('rect', {x: 20, y: 27, width: 40, height: 5, rx: 1, fill: '#c1182f'}), svg('rect', {x: 84, y: 27, width: 24, height: 5, rx: 1, fill: '#c1182f'}));
    title.append(logo, 'veritas');
    const openPanel = btn('⇲', 'ghost side');
    openPanel.title = 'Continue in side panel';
    openPanel.setAttribute('aria-label', 'Open side panel');
    const close = btn('✕', 'ghost');
    close.title = 'Close (Esc)';
    close.setAttribute('aria-label', 'Close');
    const advanced = btn('Advanced', 'ghost adv-open');
    advanced.title = 'See and choose what will be sent';
    const headSpacer = document.createElement('span');
    headSpacer.className = 'spacer';
    head.append(title, headSpacer, advanced, close);   // the model picker goes after the title, below
    head.title = 'Drag to move · double-click to snap back';
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.setAttribute('role', 'status');
    hint.textContent = '';
    const input = document.createElement('textarea');
    input.maxLength = 2000;
    input.placeholder = 'Ask about this text…';
    input.rows = 1;
    input.setAttribute('aria-label', 'Question about selected text');
    const source = document.createElement('p');
    source.className = 'quote';
    source.title = 'Selected text (click to expand)';
    source.addEventListener('click', () => { source.dataset.open = String(source.dataset.open !== 'true'); });
    const threadView = document.createElement('div');
    threadView.className = 'thread';
    threadView.setAttribute('aria-live', 'polite');
    const typing = document.createElement('div');
    typing.className = 'typing';
    typing.hidden = true;
    typing.setAttribute('aria-label', 'Waiting for answer');
    typing.append(document.createElement('span'), document.createElement('span'), document.createElement('span'));
    const branch = document.createElement('select');
    branch.setAttribute('aria-label', 'Conversation branch');
    const provider = document.createElement('select');
    provider.setAttribute('aria-label', 'Provider');
    for (const value of ['gemini', 'gemini-search', 'mock']) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = {gemini: 'Gemini', 'gemini-search': 'Gemini 🔍', mock: 'Mock'}[value];
        provider.append(o);
    }
    // Advanced: a sheet over the popup (background blurred) showing what will be sent.
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.hidden = true;
    const preview = document.createElement('div');
    preview.className = 'sheet-card';
    preview.setAttribute('role', 'dialog');
    preview.setAttribute('aria-label', 'What will be sent');
    sheet.append(preview);
    const review = btn('Review', 'primary'), confirmSend = btn('Send', 'primary');   // review: kept for setBusy
    const send = btn('Continue in side panel', 'ghost');                             // kept for handoff(), not shown
    const go = btn('↑', 'primary send');
    go.title = 'Send (Enter)';
    go.setAttribute('aria-label', 'Send question');
    const body = document.createElement('div');
    body.className = 'body';
    body.append(source, threadView, typing, hint);
    const composer = document.createElement('div');
    composer.className = 'composer';
    composer.append(input, openPanel, go);
    head.insertBefore(provider, headSpacer);
    // Temporary conversation (not saved): the side panel's toggle, shared (one setting for the browser session).
    const clock = btn('', 'ghost clock');
    clock.title = 'Temporary conversation (not saved)';
    clock.setAttribute('aria-label', 'Temporary conversation');
    clock.setAttribute('aria-pressed', 'false');
    const face = svg('svg', {width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'aria-hidden': 'true'});
    face.setAttribute('stroke-linejoin', 'round');
    face.append(svg('path', {d: 'M3 11h18M6 11l2-6h8l2 6'}), svg('circle', {cx: 7.5, cy: 16, r: 2.5}), svg('circle', {cx: 16.5, cy: 16, r: 2.5}), svg('path', {d: 'M10 16h4'}));
    clock.append(face);
    head.insertBefore(clock, headSpacer);
    // Gemini with web search: the same shared setting as the side panel's model button.
    const showWeb = on => { if (provider.value !== 'mock') provider.value = on ? 'gemini-search' : 'gemini'; };
    chrome.storage?.local.get('webSearch').then(r => showWeb(r.webSearch), () => {});
    chrome.storage?.local.onChanged?.addListener(c => { if (c.webSearch) showWeb(c.webSearch.newValue); });
    provider.addEventListener('change', () => chrome.storage.local.set({webSearch: provider.value === 'gemini-search'}).catch(() => {}));
    const showUnsaved = on => clock.setAttribute('aria-pressed', String(on));
    clock.addEventListener('click', async () => { if (busy) return; try {
        showUnsaved((await rpc('db-unsaved', { set: clock.getAttribute('aria-pressed') !== 'true' })).unsaved);
        resume(true);                                          // the other mode keeps its own conversations
    } catch (err) { hint.textContent = err.message; } });
    pop.append(head, body, composer, sheet);
    style.textContent += '.math-display{display:block;margin:6px 0;overflow-x:auto}';   // math.js
    shadow.append(style, bar, pop);
    document.documentElement.append(host);
    let range = null, anchorRect = null, timer = null, parent = null, reviewId = null, epoch = 0, busy = false, records = [], expectedText = '', hoverTimer = null, hovered = null, suppressed = null;
    const rpc = async (type, fields = {}) => { const r = await chrome.runtime.sendMessage({ type, ...fields }); if (!r?.ok)
        throw Error(r?.error || 'Extension request failed.'); return r; };
    // Put the saved selection back and check it still reads the same. Both sides are the selection's text
    // (as shown on the page): the raw text of a range differs where pages hide marks or collapse spaces.
    function restore() { if (!range || !range.startContainer.isConnected || !range.endContainer.isConnected)
        throw Error('Selection changed. Select text again.'); const s = getSelection(); s.removeAllRanges(); s.addRange(range); if (s.toString().trim().replace(/^[.,;:!?)\]]+\s*/, '') !== expectedText)
        throw Error('Selection changed. Select text again.'); }
    const NOTE_HEADING = '\n\nMy note on the summary:\n';   // as in source-summary.js
    let without = [];                                         // context left out by the user, sent with db-confirm
    // Advanced: the selected text is the anchor (no picker); source context and memory can be left out.
    function renderReview(b) {
        const c = b?.context || {};
        preview.replaceChildren();
        const el = (tag, text, parent = preview, cls = '') => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; parent.append(e); return e; };
        el('h4', 'What will be sent');
        const card = (title, parts, field) => {
            const box = el('div', null, preview, 'card');
            const label = el('label', null, box);
            if (field) {
                const tick = el('input', null, label);
                tick.type = 'checkbox';
                tick.checked = !without.includes(field);
                box.dataset.off = String(!tick.checked);
                tick.onchange = () => { without = tick.checked ? without.filter(f => f !== field) : [...without, field]; box.dataset.off = String(!tick.checked); };
            }
            label.append(' ' + title);
            for (const [name, text] of parts) {
                if (name) el('div', name, box, 'part');
                el('div', text, box, 'card-body').tabIndex = 0;
            }
        };
        if (c.anchor?.text) card('Selected text', [['', c.anchor.text]]);
        if (c.source_summary) {
            const [summary, note] = c.source_summary.split(NOTE_HEADING);
            card('Source context', [['Summary', summary], ...(note ? [['My note', note]] : [])], 'source_summary');
        }
        if (c.summary) card('Earlier conversation', [['', c.summary]], 'summary');
        if (c.history?.length) card('Previous Q&A', [['', c.history.map(n => 'Q: ' + n.question + '\nA: ' + n.answer).join('\n\n')]], 'history');
        const foot = el('div', null, preview, 'sheet-foot');
        el('span', null, foot, 'spacer');
        foot.append(cancel, confirmSend);
    }
    const cancel = btn('Cancel', 'ghost');
    cancel.addEventListener('click', () => { invalidate(); input.focus(); });
    function setBusy(v) { busy = v; for (const el of [input, provider, branch, review, confirmSend, send, openPanel, go, advanced, clock])
        el.disabled = v; }
    function invalidate() { reviewId = null; sheet.hidden = true; pop.style.minHeight = ''; }
    function renderThread(r) { parent = r.parent; threadView.replaceChildren(); for (const n of r.thread || []) {
        const q = document.createElement('div');
        q.className = 'q';
        q.textContent = n.question;
        const a = document.createElement('div');
        a.className = 'a';
        if (globalThis.veritasMath) globalThis.veritasMath.renderMath(a, n.answer); else a.textContent = n.answer;   // math.js
        threadView.append(q, a);
    } body.scrollTop = body.scrollHeight; }
    function options(r) { branch.replaceChildren(); const root = document.createElement('option'); root.value = ''; root.textContent = 'New question on this text'; branch.append(root); for (const n of r.options || []) {
        const o = document.createElement('option');
        o.value = n.id;
        o.textContent = '↳ ' + n.question.slice(0, 80);
        branch.append(o);
    } branch.value = r.parent || ''; }
    function locate(a) { let el; try {
        el = document.querySelector(a.selector);
    }
    catch {
        return null;
    } if (!el)
        return null; const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let text = '', parts = [], n; while ((n = walker.nextNode())) {
        parts.push({ n, start: text.length });
        text += n.nodeValue;
    } const i = text.indexOf(a.text); if (i < 0 || text.indexOf(a.text, i + 1) >= 0)
        return null; const end = i + a.text.length; const first = parts.find(p => p.start + p.n.length > i), last = parts.find(p => p.start + p.n.length >= end); if (!first || !last)
        return null; const r = document.createRange(); r.setStart(first.n, i - first.start); r.setEnd(last.n, end - last.start); return r; }
    async function refreshAnchors() { try {
        const r = await rpc('db-anchors');
        records = r.anchors.map(a => ({ ...a, range: locate(a) })).filter(a => a.range);
    }
    catch {
        records = [];
    } if (globalThis.CSS?.highlights && globalThis.Highlight)
        CSS.highlights.set('veritas-discussed', new Highlight(...records.map(a => a.range))); }
    chrome.runtime.onMessage?.addListener(msg => { if (msg?.type === 'db-refresh-anchors')
        refreshAnchors();
        if (msg?.type === 'veritas-ask') {                     // right-click "Ask veritas"
            pop.hidden = true;
            inspect();
            openQuestion();
        } });
    const markerStyle = document.createElement('style');
    markerStyle.textContent = '::highlight(veritas-discussed){background-color:#2563eb14;text-decoration:underline dotted #2563eb;}';
    document.documentElement.append(markerStyle);
    async function resume(focus) { const e = epoch; setBusy(true); try {
        restore();
        const r = await rpc('db-resume', { expectedText });
        if (e !== epoch)
            return;
        if (focus === false && getSelection()?.toString().trim() === expectedText)
            getSelection().removeAllRanges();
        renderThread(r);
        options(r);
        hint.textContent = '';
        position(pop);
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
        if (e === epoch && focus)
            input.focus();
    } }
    // show = true opens the Advanced sheet; otherwise the question is sent straight away.
    async function reviewQuestion(show = true) { if (busy)
        return; if (!input.value.trim()) {
        hint.textContent = 'Type a question first.';
        input.focus();
        return;
    } const e = epoch; setBusy(true); let ready = false; try {
        restore();
        hint.textContent = 'Reading page…';                    // the first question waits for the source summary
        const r = await rpc('db-review', { question: input.value, provider: provider.value === 'mock' ? 'mock' : 'gemini', parent, expectedText });
        if (e !== epoch)
            return;
        reviewId = r.reviewId;
        hint.textContent = r.sourceNote || '';
        ready = true;
        if (show) {
            renderReview(r.body);
            pop.style.minHeight = Math.min(460, innerHeight - 16) + 'px';   // room for the sheet
            sheet.hidden = false;
            preview.scrollTop = 0;
            position(pop);
        }
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
    } if (ready && show)
        confirmSend.focus();
    else if (ready)
        submit(); }
    async function submit() { if (busy || !reviewId)
        return; const e = epoch, id = reviewId; invalidate(); setBusy(true); hint.textContent = ''; typing.hidden = false; body.scrollTop = body.scrollHeight; try {
        const r = await rpc('db-confirm', { reviewId: id, without });
        await refreshAnchors();
        if (e !== epoch)
            return;
        renderThread(r);
        options(r);
        input.value = '';
        hint.textContent = '';
        position(pop);
        input.focus();
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        typing.hidden = true;
        setBusy(false);
    } }
    branch.addEventListener('change', async () => { invalidate(); if (busy)
        return; const e = epoch; setBusy(true); try {
        if (!branch.value) {
            renderThread({ parent: null, thread: [] });
            return;
        }
        restore();
        const r = await rpc('db-branch', { parent: branch.value, expectedText });
        if (e === epoch)
            renderThread(r);
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
    } });
    input.addEventListener('input', () => { invalidate(); if (hint.textContent === 'Type a question first.') hint.textContent = ''; });
    provider.addEventListener('change', () => { if (!sheet.hidden) { invalidate(); reviewQuestion(true); } });
    advanced.addEventListener('click', () => reviewQuestion(true));
    go.addEventListener('click', () => reviewQuestion(false));
    confirmSend.addEventListener('click', submit);
    document.addEventListener('pointermove', e => { if (busy || e.buttons || !pop.hidden || !bar.hidden || e.composedPath().includes(host))
        return; const hit = records.find(a => a.range.startContainer.isConnected && a.range.toString() === a.text && Array.from(a.range.getClientRects()).some(r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)); if (!hit)
        suppressed = null; if (hit === hovered)
        return; clearTimeout(hoverTimer); hovered = hit; if (hit && hit !== suppressed)
        hoverTimer = setTimeout(() => { if (!pop.hidden || !bar.hidden || hovered !== hit)
            return; range = hit.range.cloneRange(); expectedText = hit.text; anchorRect = range.getBoundingClientRect(); openQuestion(false); }, 450); });
    window.addEventListener('focus', refreshAnchors);
    refreshAnchors();
    const hide = () => { epoch++; clearTimeout(timer); if (range && getSelection()?.toString().trim() === expectedText)
        getSelection().removeAllRanges(); suppressed = hovered; clearTimeout(hoverTimer); invalidate(); bar.hidden = true; pop.hidden = true; range = null; anchorRect = null; parent = null; };
    // A dragged popup stays where the user put it (clamped to the viewport) until double-clicked.
    let docked = null;
    function position(el) { if (el === pop && docked) {
        const w = pop.offsetWidth, h = pop.offsetHeight;
        pop.style.left = Math.max(8, Math.min(docked.x, innerWidth - w - 8)) + 'px';
        pop.style.top = Math.max(8, Math.min(docked.y, innerHeight - Math.min(h, 120) - 8)) + 'px';
        return;
    } if (!anchorRect)
        return; const w = el.offsetWidth, h = el.offsetHeight; el.style.left = Math.max(8, Math.min(anchorRect.left, innerWidth - w - 8)) + 'px'; const below = anchorRect.bottom + 8; el.style.top = Math.max(8, Math.min(below + h <= innerHeight ? below : anchorRect.top - h - 8, innerHeight - h - 8)) + 'px'; }
    function inspect() {
        if (!pop.hidden)
            return;
        const s = getSelection();
        if (!s || s.isCollapsed || s.rangeCount !== 1 || !s.toString().trim()) {
            bar.hidden = true;
            range = null;
            anchorRect = null;
            return;
        }
        const r = s.getRangeAt(0);
        const el = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
        const denied = 'form,input,textarea,select,button,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="dialog"],dialog,[hidden],[inert],[aria-hidden="true"]';
        if (!el || el.closest(denied) || [...el.querySelectorAll(denied)].some(x => r.intersectsNode(x)) || document.querySelector('input[type=password],input[autocomplete^="cc-"]')) {
            hide();
            return;
        }
        const rect = r.getBoundingClientRect();
        if (!rect.width && !rect.height) {
            hide();
            return;
        }
        range = r.cloneRange();
        expectedText = s.toString().trim().replace(/^[.,;:!?)\]]+\s*/, '');   // same trim as capture.js
        anchorRect = rect;
        bar.hidden = false;
        position(bar);
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(inspect, 90); }
    function openQuestion(focus = true) { if (!range || busy)
        return; epoch++; invalidate(); without = []; input.value = ''; hint.textContent = ''; rpc('db-unsaved').then(r => showUnsaved(r.unsaved), () => {}); source.textContent = expectedText; renderThread({ parent: null, thread: [] }); options({}); bar.hidden = true; pop.hidden = false; position(pop); resume(focus !== false); }
    async function handoff(draft) {
        if (busy)
            return;
        try {
            restore();
        }
        catch (e) {
            hint.textContent = e.message;
            return;
        }
        send.disabled = true;
        expand.disabled = true;
        try {
            const result = await chrome.runtime.sendMessage({ type: 'veritas-selection', draft, parent });
            if (!result?.ok)
                throw Error(result?.error || 'Could not open side panel.');
            hide();
            input.value = '';
        }
        catch (e) {
            bar.hidden = true;
            pop.hidden = false;
            hint.textContent = String(e.message || e);
            position(pop);
        }
        finally {
            send.disabled = false;
            expand.disabled = false;
        }
    }
    bar.addEventListener('pointerdown', e => e.preventDefault());
    ask.addEventListener('click', openQuestion);
    expand.addEventListener('click', () => handoff(''));
    send.addEventListener('click', () => handoff(input.value.trim()));
    close.addEventListener('click', hide);
    openPanel.addEventListener('click', () => handoff(input.value.trim()));
    head.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button, select'))   // the model menu must still open
            return;
        e.preventDefault();
        const start = pop.getBoundingClientRect(), dx = e.clientX - start.left, dy = e.clientY - start.top;
        head.setPointerCapture(e.pointerId);
        const move = m => { docked = { x: m.clientX - dx, y: m.clientY - dy }; position(pop); };
        const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
        head.addEventListener('pointermove', move);
        head.addEventListener('pointerup', up);
        head.addEventListener('pointercancel', up);
    });
    head.addEventListener('dblclick', e => { if (e.target.closest('button'))
        return; docked = null; if (range)
        anchorRect = range.getBoundingClientRect(); position(pop); });
    // Enter sends (Shift+Enter: new line).
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        reviewQuestion(false);
    } });
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('pointerup', e => { if (!e.composedPath().includes(host))
        schedule(); });
    document.addEventListener('pointerdown', e => { if (!e.composedPath().includes(host))
        hide(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape')
        hide(); });
    window.addEventListener('scroll', e => { if (e.composedPath().includes(host))
        return; if (pop.hidden) {
        bar.hidden = true;
        clearTimeout(hoverTimer);
    }
    else if (range) {
        anchorRect = range.getBoundingClientRect();
        position(pop);
    } }, true);
    window.addEventListener('resize', () => { if (range) {
        anchorRect = range.getBoundingClientRect();
        position(pop.hidden ? bar : pop);
    } });
    inspect();
})();
