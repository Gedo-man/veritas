(() => {
    if (globalThis.__veritasSelectionUI)
        return;
    globalThis.__veritasSelectionUI = true;
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `:host{color-scheme:light dark} *{box-sizing:border-box} [hidden]{display:none!important}
.surface{--bg:#ffffff;--fg:#17212f;--muted:#5b6777;--line:#dde3ec;--soft:#f2f5f9;--accent:#2563eb;--accent-fg:#fff;--bubble:#e8effc;
 position:fixed;font:14px/1.45 system-ui,sans-serif;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:14px;box-shadow:0 12px 40px #0f172a33,0 2px 6px #0f172a1a;max-width:calc(100vw - 16px)}
@media(prefers-color-scheme:dark){.surface{--bg:#1d222a;--fg:#e8edf4;--muted:#a6b0bf;--line:#3a4250;--soft:#272e38;--accent:#5b8cf5;--bubble:#2b3a57}}
.toolbar{display:flex;gap:2px;padding:3px;border-radius:10px}
button{font:inherit;cursor:pointer;border:0;border-radius:8px;padding:6px 11px;background:var(--soft);color:var(--fg)}
button:hover{filter:brightness(.95)} button:focus-visible,textarea:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.primary{background:var(--accent);color:var(--accent-fg)} .ghost{background:transparent;color:var(--muted);padding:4px 7px} .ghost:hover{background:var(--soft);color:var(--fg)}
button:disabled{opacity:.5;cursor:wait}
.popup{width:400px;min-width:300px;min-height:220px;max-height:calc(100vh - 16px);display:flex;flex-direction:column;overflow:hidden;resize:both;padding:0}
.head{display:flex;align-items:center;gap:6px;padding:8px 8px 8px 14px;border-bottom:1px solid var(--line);cursor:grab;user-select:none;touch-action:none}
.head:active{cursor:grabbing} .title{font-weight:650;flex:1;display:flex;align-items:center;gap:7px} .title i{width:8px;height:8px;border-radius:50%;background:var(--accent);display:inline-block}
.body{flex:1;min-height:0;overflow:auto;padding:10px 14px;display:flex;flex-direction:column;gap:8px}
.quote{margin:0;font-size:12.5px;color:var(--muted);border-left:3px solid #d29b1f;padding:2px 0 2px 9px;white-space:pre-wrap;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;cursor:pointer}
.quote[data-open="true"]{display:block;max-height:140px;overflow:auto}
.thread{display:flex;flex-direction:column;gap:8px;white-space:pre-wrap;overflow-wrap:anywhere}
.q{align-self:flex-end;max-width:88%;background:var(--bubble);padding:7px 11px;border-radius:12px 12px 3px 12px}
.a{font-size:13.5px;line-height:1.55}
.typing{display:flex;gap:4px;padding:4px 2px} .typing span{width:6px;height:6px;border-radius:50%;background:var(--muted);animation:b 1s infinite ease-in-out} .typing span:nth-child(2){animation-delay:.15s} .typing span:nth-child(3){animation-delay:.3s}
@keyframes b{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
@media(prefers-reduced-motion:reduce){.typing span{animation:none;opacity:.6}}
.hint{font-size:12px;color:var(--muted);margin:0}
.composer{border-top:1px solid var(--line);padding:10px 14px 12px;display:flex;flex-direction:column;gap:8px}
.row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.popup select{font:inherit;font-size:12px;min-width:0;max-width:62%;padding:4px 6px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--fg)}
.popup select[aria-label="Provider"]{max-width:30%}
textarea{font:inherit;width:100%;min-height:64px;max-height:200px;resize:vertical;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg)}
.review{border:1px solid var(--line);border-radius:10px;padding:8px 10px;font-size:12px;background:var(--soft)}
.review ul{margin:4px 0;padding-left:18px} .review pre{max-height:150px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;margin:6px 0 0}
.foot{display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:6px} .foot .spacer{flex:1} .keys{font-size:11px;color:var(--muted)}`;
    const bar = document.createElement('div');
    bar.className = 'surface toolbar';
    bar.hidden = true;
    const pop = document.createElement('section');
    pop.className = 'surface popup';
    pop.hidden = true;
    pop.setAttribute('aria-label', 'veritas quick question');
    const btn = (label, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = cls; return b; };
    const ask = btn('Ask', 'primary'), expand = btn('Side panel', 'ghost');
    bar.append(ask, expand);
    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('span');
    title.className = 'title';
    title.append(document.createElement('i'), 'veritas');
    const openPanel = btn('⇲', 'ghost');
    openPanel.title = 'Continue in side panel';
    openPanel.setAttribute('aria-label', 'Open side panel');
    const close = btn('✕', 'ghost');
    close.title = 'Close (Esc)';
    close.setAttribute('aria-label', 'Close');
    head.append(title, openPanel, close);
    head.title = 'Drag to move · double-click to snap back';
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.setAttribute('role', 'status');
    hint.textContent = 'Ask about the selected text.';
    const input = document.createElement('textarea');
    input.maxLength = 2000;
    input.placeholder = 'What do you want to understand?';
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
    for (const value of ['mock', 'gemini']) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = value === 'mock' ? 'Mock' : 'Gemini';
        provider.append(o);
    }
    const preview = document.createElement('div');
    preview.className = 'review';
    preview.hidden = true;
    const review = btn('Review', 'primary'), confirmSend = btn('Confirm & send', 'primary');
    confirmSend.hidden = true;
    const foot = document.createElement('div');
    foot.className = 'foot';
    const send = btn('Continue in side panel', 'ghost');
    const keys = document.createElement('span');
    keys.className = 'keys';
    keys.textContent = 'Ctrl+Enter';
    const spacer = document.createElement('span');
    spacer.className = 'spacer';
    foot.append(send, spacer, keys, review, confirmSend);
    const body = document.createElement('div');
    body.className = 'body';
    body.append(source, threadView, typing, hint);
    const settingsRow = document.createElement('div');
    settingsRow.className = 'row';
    settingsRow.append(branch, provider);
    const composer = document.createElement('div');
    composer.className = 'composer';
    composer.append(settingsRow, input, preview, foot);
    pop.append(head, body, composer);
    style.textContent += '.math-display{display:block;margin:6px 0;overflow-x:auto}';   // math.js
    shadow.append(style, bar, pop);
    document.documentElement.append(host);
    let range = null, anchorRect = null, timer = null, parent = null, reviewId = null, epoch = 0, busy = false, records = [], expectedText = '', hoverTimer = null, hovered = null, suppressed = null;
    const rpc = async (type, fields = {}) => { const r = await chrome.runtime.sendMessage({ type, ...fields }); if (!r?.ok)
        throw Error(r?.error || 'Extension request failed.'); return r; };
    function restore() { if (!range || !range.startContainer.isConnected || !range.endContainer.isConnected || range.toString().trim() !== expectedText)
        throw Error('Selection changed. Select text again.'); const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
    function renderReview(b) {
        const c = b?.context || {}, who = b?.provider || provider.value;
        preview.replaceChildren();
        const head = document.createElement('strong');
        head.textContent = 'This will be sent to ' + (who === 'gemini' ? 'Gemini' : who === 'mock' ? 'Mock (offline, nothing leaves your PC)' : 'the provider') + ':';
        const list = document.createElement('ul');
        const item = t => { const li = document.createElement('li'); li.textContent = t; list.append(li); };
        item('Your question (' + (c.question || '').length + ' characters)');
        if (c.anchor?.text) item('The selected text (' + c.anchor.text.length + ' characters)');
        if (c.nearby?.length) item(c.nearby.length + ' nearby block' + (c.nearby.length > 1 ? 's' : ''));
        if (c.source_summary) item('A summary of this page (' + c.source_summary.length + ' characters)');
        if (c.summary) item('A summary of older turns (' + c.summary.length + ' characters)');
        item((c.history?.length || 0) + ' earlier turn' + (c.history?.length === 1 ? '' : 's') + ' of this conversation');
        const raw = document.createElement('details');
        const sum = document.createElement('summary');
        sum.textContent = 'Show exact request';
        const pre = document.createElement('pre');
        pre.textContent = JSON.stringify(b, null, 2);
        raw.append(sum, pre);
        preview.append(head, list, raw);
    }
    function setBusy(v) { busy = v; for (const el of [input, provider, branch, review, confirmSend, send, openPanel])
        el.disabled = v; }
    function invalidate() { reviewId = null; preview.hidden = true; confirmSend.hidden = true; review.hidden = false; }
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
        refreshAnchors(); });
    const markerStyle = document.createElement('style');
    markerStyle.textContent = '::highlight(veritas-discussed){background-color:#eab30835;text-decoration:underline dotted #b7791f;}';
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
        hint.textContent = r.parent ? 'Continue this conversation or select a branch.' : 'Ask a short question about this text.';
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
    async function reviewQuestion() { if (busy || !input.value.trim())
        return; const e = epoch; setBusy(true); try {
        restore();
        const r = await rpc('db-review', { question: input.value, provider: provider.value, parent, expectedText });
        if (e !== epoch)
            return;
        reviewId = r.reviewId;
        renderReview(r.body);
        preview.hidden = false;
        review.hidden = true;
        confirmSend.hidden = false;
        hint.textContent = 'Check what will be sent, then confirm.';
        position(pop);
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
    } }
    async function submit() { if (busy || !reviewId)
        return; const e = epoch, id = reviewId; invalidate(); setBusy(true); hint.textContent = 'Waiting for answer…'; typing.hidden = false; body.scrollTop = body.scrollHeight; try {
        const r = await rpc('db-confirm', { reviewId: id });
        await refreshAnchors();
        if (e !== epoch)
            return;
        renderThread(r);
        options(r);
        input.value = '';
        hint.textContent = 'Answer saved. Ask a follow-up or expand.';
        position(pop);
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
    for (const el of [input, provider])
        el.addEventListener('input', invalidate);
    review.addEventListener('click', reviewQuestion);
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
        expectedText = s.toString().trim();
        anchorRect = rect;
        bar.hidden = false;
        position(bar);
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(inspect, 90); }
    function openQuestion(focus = true) { if (!range || busy)
        return; epoch++; invalidate(); input.value = ''; source.textContent = expectedText; renderThread({ parent: null, thread: [] }); options({}); bar.hidden = true; pop.hidden = false; hint.textContent = 'Loading conversation…'; position(pop); resume(focus !== false); }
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
        if (e.button !== 0 || e.target.closest('button'))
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
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (!confirmSend.hidden)
            submit();
        else
            reviewQuestion();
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
