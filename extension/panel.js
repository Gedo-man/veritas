/** Side-panel controller. The selected node identifies the active branch. */
import {requestAnswer, nextSummary, FREE_KEY, tabKey, pageIdentity, samePdf, sameAnchor, appendAnswer, readTree, removeFromTree} from './conversation.js';
import {lineage, buildPayload, resolveAnchor} from './model.js';
import {renderGraph, hidePreview} from './graph-view.js';
import {routePage} from './router.js';
import {capturePage} from './capture.js';
import {takeMenuRequest} from './menu.js';
import * as sources from './sources.js';
import {showInPage, openPdfAt, pdfHash} from './source.js';
import * as sourceSummary from './source-summary.js';

const $ = id => document.getElementById(id);
const session = chrome.storage.session;
const local = chrome.storage.local;
let tab = null;
let pageKey = null;
let snapshot = null;      // the page's source (sources.js) and the text selected when it was captured
let nodes = {};
let revision;
let parent = null;
let previousAnchor = null;
let pending = null;
let busy = false;
let generation = 0;
let lastDraft = null;
let provider = 'gemini';
let picked = null;        // source attached to the next new question; null = plain question
let lastCapture = null;
let lastPdfRequest = null;
let shownParent;          // the question the chat was last scrolled to
let summarizing = null;   // link whose source summary is being made
let summaryError = '';
let shownSummary = '';    // summary text last put in the editor

function status(message, state = 'idle') {
    $('status').textContent = message;
    $('statusBar').hidden = !message;   // nothing to say: show nothing
    $('statusBar').dataset.state = state;
    if (state === 'error') {
        $('errorMessage').textContent = message;
        $('errorWindow').hidden = false;
    }
}

function report(error) {
    status(String(error.message || error), 'error');
}

function invalidate() {
    pending = null;
    removeTooltip();
    $('consent').close();
}

function controls() {
    for (const id of ['question', 'review', 'askDirect']) $(id).disabled = busy || !pageKey;
    for (const id of ['capture', 'modelChoice', 'unsaved', 'home']) {
        $(id).disabled = busy;
    }
    $('anchor').disabled = busy || !snapshot;
    $('nearby').disabled = busy || !snapshot;
    $('anchorContinue').disabled = $('showSource').disabled = busy || !chosen();
    $('blockCount').disabled = busy || !snapshot;
    $('summaryButton').disabled = busy || !snapshot?.blocks.length;
    $('attached').hidden = Boolean(parent) || !picked;
    $('attachedText').textContent = picked?.text.slice(0, 200) || '';
    $('detach').disabled = busy;
    $('send').disabled = busy || !pending?.body.context.question.trim();
}

function chosen(id = $('anchor').value) {
    if (id === '__previous_anchor__') return previousAnchor;
    return [snapshot?.anchor, ...(snapshot?.blocks || [])]
        .find(block => block?.id === id) || null;
}

function updateQuote() {
    $('sourceNote').textContent = '';
    $('quote').textContent = chosen()?.text || '';
    controls();
}

function populateAnchors(preferred = '') {
    const select = $('anchor');
    fillBlocks(select);
    if ([...select.options].some(option => option.value === preferred)) select.value = preferred;
    updateQuote();
}

function fillBlocks(select) {
    select.replaceChildren();
    if (previousAnchor && snapshot) {
        select.add(new Option('Same anchor — ' + previousAnchor.text.slice(0, 80), '__previous_anchor__'));
    }
    for (const b of [snapshot?.anchor, ...(snapshot?.blocks || [])].filter(Boolean)) {
        select.add(new Option((b.page ? `p. ${b.page} · ` : '') + (b.role ? (b.role === 'user' ? 'You · ' : 'AI · ') : '') + b.kind + ': ' + b.text.slice(0, 100), b.id));
    }
}

function renderWebsite() {
    $('page').replaceChildren();
    if (!tab?.url || !/^https?:/.test(tab.url)) return;
    const website = document.createElement('a');
    website.href = tab.url;
    website.textContent = '↗';
    website.title = 'Open ' + new URL(tab.url).hostname;
    website.setAttribute('aria-label', website.title);
    website.target = '_blank';
    website.rel = 'noopener noreferrer';
    website.className = 'website-button';
    if (tab.favIconUrl) {
        const image = document.createElement('img');
        image.alt = '';
        image.onload = () => website.replaceChildren(image);
        image.src = tab.favIconUrl;
    }
    $('page').append(website);
}

// Restore saved trees independently of capture availability. Only new roots need capture.
async function load() {
    const g = ++generation;
    invalidate();
    $('anchorPicker').close();
    const [current] = await chrome.tabs.query({active: true, currentWindow: true});
    const captureKey = 'capture:' + current?.id;
    const settings = await session.get([captureKey, 'dbUnsavedSession']);
    const key = await tabKey(current);
    const supported = Boolean(key && key !== FREE_KEY);   // a page we can capture
    const data = key ? (await readTree(key)).data : {nodes: {}, parent: null};
    const result = settings[captureKey];   // this tab's capture status: no text but the selection
    const identity = supported ? pageIdentity(current.url) : null;
    const valid = supported && result?.identity === identity;
    const saved = supported ? await sources.get(identity) : null;
    if (g !== generation) return;

    const samePage = key === pageKey && current?.id === tab?.id;
    const selected = samePage ? $('anchor').value : '';
    if (!samePage) {
        previousAnchor = null;
        picked = null;
        lastCapture = null;
        summaryError = '';
        parent = null;
        confirmDelete = null;
        $('question').value = '';
        $('nearby').checked = false;
    }
    tab = current;
    pageKey = key;
    nodes = data.nodes;
    revision = data.revision;
    if (!nodes[parent]) parent = null;
    $('unsaved').checked = Boolean(settings.dbUnsavedSession);
    const anchor = valid ? result.anchor || null : null;
    snapshot = saved || anchor ? {...saved, blocks: saved?.blocks || [], anchor, identity} : null;

    const freshDraft = anchor && result.request !== lastDraft && typeof result.draft === 'string';
    if (freshDraft) {
        lastDraft = result.request;
        $('question').value = result.draft;
        parent = nodes[result.resume] && sameAnchor(nodes[result.resume].anchor, anchor) ? result.resume : null;
        previousAnchor = null;
    }
    // Text selected on the page when it was captured becomes the source. The capture's result is shown once.
    const freshCapture = valid && result.request && result.request !== lastCapture && !result.pending;
    if (freshCapture) {
        lastCapture = result.request;
        if (anchor) picked = anchor;
        if (saved) makeSummary(identity);   // rebuilt only when the page text changed; asking does not wait for it
    }
    populateAnchors(freshDraft ? anchor.id : selected);
    renderWebsite();
    $('blockCount').textContent = 'Blocks captured: ' + (snapshot?.blocks.length || 0);
    renderSummary();
    if (supported && result?.readPdf && result.readPdf !== lastPdfRequest && !busy) {   // toolbar icon clicked on a PDF
        lastPdfRequest = result.readPdf;
        render();
        await readPdfTab(current);
        return;
    }
    const chat = saved?.blocks.some(b => b.role);
    if (key === FREE_KEY) status('Free chat: temporary, no page attached.');
    else if (!supported) status('Open a supported reading webpage.');
    else if (result?.pending) status(result.full ? 'Reading the whole chat… Leave the page alone until it finishes.' : 'Capturing…', 'busy');
    else if (result?.error) status(result.error);
    else if (valid && result.warning) status(result.warning);
    else if (freshCapture && result.note) status(result.note, 'ready');
    else if (saved && !saved.complete) status(chat ? 'Part of this chat is captured. Press Shift+C to read the whole chat.' : 'Very long page: only part of it was captured.');
    else if (saved && !valid) status('Saved capture loaded. Press Capture to refresh it.');
    else if (snapshot || parent) status('');
    else status('Page not captured.');
    render();
}

const reload = () => load().catch(report);

// Conversation map: one compact graph for every conversation on this page.
let collapsed = new Set();
let collapsedFor = null;
let graphFocus = null;

function defaultCollapse() {
    if (collapsedFor === pageKey) return;
    collapsedFor = pageKey;
    const all = Object.values(nodes);
    const activeRoot = parent ? lineage(nodes, parent)[0].id : null;
    // Small pages show everything; larger ones start with each conversation folded.
    collapsed = new Set(all.length > 12
        ? all.filter(n => !n.parent && n.id !== activeRoot && all.some(c => c.parent === n.id)).map(n => n.id)
        : []);
}

// Delete a question with its follow-ups; on a root, the whole conversation and its anchor.
let confirmDelete = null;
async function removeQuestion(id) {
    if (busy || !pageKey) return;
    const before = nodes;
    const next = await removeFromTree({key: pageKey, baseRevision: revision, id});
    nodes = next.nodes;
    revision = next.revision;
    confirmDelete = null;
    // If the open question was deleted, open the nearest question left above it.
    while (parent && !nodes[parent]) parent = before[parent]?.parent || null;
    invalidate();
    render();
    status('Deleted.', 'ready');
}

function openNode(id) {
    parent = id;
    previousAnchor = null;
    for (const n of lineage(nodes, id)) collapsed.delete(n.id);
    graphFocus = id;
    invalidate();
    render();
    $('question').focus({preventScroll: true});
}

function toggleNode(id, focusId = null) {
    if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
    graphFocus = focusId;
    renderMap();
    if (focusId) $('tree').querySelector(`[data-id="${CSS.escape(focusId)}"]`)?.focus();
}

function renderMap() {
    const count = Object.keys(nodes).length;
    const active = Boolean(parent);
    defaultCollapse();
    $('home').hidden = !active;
    $('graphPanel').hidden = count === 0;
    $('emptyState').hidden = count !== 0 || active;
    $('graphPanel').dataset.mode = active ? 'thread' : 'home';
    if (active) $('graphPanel').open = true;   // the header that folds the map is shown on home only
    const roots = Object.values(nodes).filter(n => !n.parent).length;
    const label = $('unsaved').checked || pageKey === FREE_KEY ? 'Temporary' : 'Conversations';
    $('graphTitle').textContent = `${label} · ${roots} thread${roots === 1 ? '' : 's'}, ${count} question${count === 1 ? '' : 's'}`;
    $('question').placeholder = active ? 'Ask a follow-up (branches from the selected question)…' : 'Start a new conversation…';
    renderGraph($('tree'), {
        nodes, parent, busy, collapsed, confirmId: confirmDelete,
        onDelete: id => { confirmDelete = id; renderMap(); if (!id) $('tree').querySelector('[tabindex="0"]')?.focus(); },
        onConfirm: id => removeQuestion(id).catch(report),
        onOpen: openNode, onToggle: toggleNode, focusId: graphFocus
    });
    if (active && $('graphPanel').open !== false) {
        $('tree').querySelector('[aria-selected="true"]')?.scrollIntoView({block: 'nearest'});
    }
}

const FULL_TEXT_DELAY = 400;   // hover this long to see the full captured text
let tooltipTimer;
function removeTooltip() {
    clearTimeout(tooltipTimer);
    $('anchorTooltip')?.remove();
}

// Show the full text of a one-line preview in a floating window after a short hover.
// fullText is a function, so an element whose text changes needs to be set up only once.
function floatOnHover(el, fullText) {
    const closeSoon = () => { clearTimeout(tooltipTimer); tooltipTimer = setTimeout(removeTooltip, 160); };
    const show = () => {
        removeTooltip();
        if (!el.isConnected) return;
        const tooltip = document.createElement('div');
        tooltip.id = 'anchorTooltip';
        tooltip.setAttribute('role', 'tooltip');
        tooltip.textContent = fullText();
        (el.closest('dialog') || document.body).append(tooltip);   // an open dialog covers the rest of the page
        const rect = el.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom - 14;
        const above = rect.top - 14;
        if (below >= above) {
            tooltip.style.maxHeight = Math.max(40, below) + 'px';
            tooltip.style.top = Math.max(8, rect.bottom + 6) + 'px';
        } else {
            tooltip.style.maxHeight = Math.max(40, above) + 'px';
            tooltip.style.bottom = Math.max(8, window.innerHeight - rect.top + 6) + 'px';
        }
        tooltip.onpointerenter = () => clearTimeout(tooltipTimer);
        tooltip.onpointerleave = closeSoon;
    };
    const showLater = () => { clearTimeout(tooltipTimer); tooltipTimer = setTimeout(show, FULL_TEXT_DELAY); };
    el.tabIndex = 0;
    el.onpointerenter = showLater;
    el.onpointerleave = closeSoon;
    el.onfocus = showLater;
    el.onblur = closeSoon;
}

function attachReference(bubble, anchor) {
    const reference = document.createElement('div');
    reference.className = 'question-reference';
    reference.textContent = anchor.text;
    reference.onclick = () => { removeTooltip(); showSource(anchor).catch(report); };
    reference.onkeydown = event => { if (event.key === 'Enter') reference.onclick(); };
    floatOnHover(reference, () => anchor.text);
    bubble.append(reference);
}

function render() {
    removeTooltip();
    renderMap();
    const thread = $('thread');
    thread.replaceChildren();
    for (const n of lineage(nodes, parent)) {
        const article = document.createElement('article');
        const bubble = document.createElement('div');
        bubble.className = 'user-question';
        if (!n.parent && n.anchor?.text) attachReference(bubble, n.anchor);
        const question = document.createElement('strong');
        question.textContent = n.question;
        bubble.append(question);
        const answer = document.createElement('div');
        globalThis.veritasMath.renderMath(answer, n.answer);   // math.js: LaTeX drawn as equations
        article.append(bubble, answer);
        thread.append(article);
    }
    // A newly opened question, or a new answer: show it at the top, ready to continue from it.
    if (parent !== shownParent) {
        shownParent = parent;
        thread.lastElementChild?.scrollIntoView({block: 'start'});
    }
    controls();
}

// Scroll the source tab to a captured block and highlight it.
async function showSource(block) {
    if (!block || !tab?.url) return;
    const target = tab;
    const origins = [new URL(target.url).protocol + '//' + new URL(target.url).hostname + '/*'];
    if (!await chrome.permissions.contains({origins}) && !await chrome.permissions.request({origins})) {
        throw Error('Website access was not granted.');
    }
    const run = async (func, arg) =>
        (await chrome.scripting.executeScript({target: {tabId: target.id}, func, args: [arg]}))[0].result;
    if (routePage(target.url).kind === 'pdf') await run(openPdfAt, pdfHash(block, snapshot?.blocks));
    else if (!await run(showInPage, block)) throw Error('This block is no longer on the page.');
}

const showChosen = () => showSource(chosen()).catch(error => { $('sourceNote').textContent = error.message; });

// Build and optionally review a request before crossing the native-host boundary.
function openAnchorPicker() {
    if (!snapshot || !$('anchor').options.length) return;
    updateQuote();
    $('anchorPicker').showModal();
}

function prepareRequest(openEditor) {
    const question = $('question').value.trim();
    if (busy || !pageKey) return false;
    if (!question && !openEditor) {
        status('Type a question first.');
        $('question').focus();
        return false;
    }
    const anchor = resolveAnchor(nodes, parent, picked);
    const blocks = snapshot?.blocks || [];
    const i = blocks.findIndex(b => sameAnchor(b, anchor));
    const nearby = $('nearby').checked && i >= 0 ? [blocks[i - 1], blocks[i + 1]].filter(Boolean) : [];
    const body = buildPayload({provider, question, anchor, nearby, nodes, parent, sourceSummary: sourceSummary.forPrompt(snapshot?.summary)});
    pending = {
        body, anchor: anchor && {...anchor, pageUrl: pageIdentity(tab.url)},
        base: nodes, baseRevision: revision, parent, key: pageKey, generation
    };
    if (openEditor) {
        renderReview(pending);
        if (!$('consent').open) $('consent').showModal();
    }
    return true;
}

// Questions go to the model with the source context: capture and summarize the page first if needed.
// If that fails, the question goes without it.
let reading = false;
async function withSource(openEditor) {
    if (busy || reading || !pageKey) return false;
    reading = true;
    try {
        if (!snapshot?.blocks?.length && /^https?:/.test(tab?.url || '')) await capture();
        const link = snapshot?.identity;
        if (link && snapshot.blocks?.length && !snapshot.summary?.text) {
            status('Reading page…', 'busy');
            await makeSummary(link);
            status(snapshot?.summary?.text ? 'Ready.' : 'Sent without source context' + (summaryError ? ': ' + summaryError : '.'), 'ready');
        }
    } finally {
        reading = false;
    }
    return prepareRequest(openEditor);
}

async function submit() {
    if (!pending || busy || !pending.body.context.question.trim()) return;
    const request = pending;
    invalidate();
    busy = true;
    render();
    status('Request in progress…', 'busy');
    try {
        if (generation !== request.generation) throw Error('Page changed; review again.');
        const result = await requestAnswer(request.body);
        if (generation !== request.generation) throw Error('Page changed; result discarded.');
        const summary = await nextSummary(request.base, request.parent, request.body.provider, request.body.context.source_summary || '');
        const next = await appendAnswer({...request, result, summary, stillCurrent: async () => generation === request.generation});
        if (generation !== request.generation) return;
        nodes = next.nodes;
        revision = next.revision;
        parent = next.parent;
        previousAnchor = null;
        picked = null;
        $('question').value = '';
        status(request.key === FREE_KEY ? 'Answer received.' : 'Answer received and saved.', 'ready');
    } catch (error) {
        report(error);
    } finally {
        busy = false;
        render();
    }
}

function renderReview(request) {
    const container = $('payload');
    const context = request.body.context;
    removeTooltip();
    container.replaceChildren();

    function element(tag, text, target = container) {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        target.append(el);
        return el;
    }


    const question = $('reviewQuestionInput');
    question.value = context.question;
    $('send').disabled = !question.value.trim();

    question.oninput = () => {
        context.question = question.value.trim();
        $('question').value = question.value;
        $('send').disabled = !context.question;
    };

    // A new question can choose its source here; a follow-up keeps the original one.
    if (!request.parent) {
        const label = element('label', 'Anchor');
        const select = element('select', null, label);
        select.id = 'reviewAnchor';
        fillBlocks(select);
        select.prepend(new Option(snapshot ? 'No anchor' : 'No anchor (capture the page to choose one)', ''));
        const current = [...select.options].find(o => o.value && sameAnchor(chosen(o.value), picked));
        if (picked && !current) select.add(new Option('Attached: ' + picked.text.slice(0, 80), '__picked__'));
        select.value = picked ? current?.value || '__picked__' : '';
        select.onchange = () => {
            if (select.value !== '__picked__') picked = chosen(select.value);
            controls();
            prepareRequest(true);                                // rebuild the request with the new source
            $('reviewAnchor').focus();
            if (picked) showSource(picked).catch(error => element('p', error.message));
        };
    }

    // Keep the original source text and its provenance intact.
    if (context.anchor) {
        if (request.parent) element('label', 'Anchor');
        const preview = element('div', context.anchor.text);
        preview.className = 'anchor-preview';
        floatOnHover(preview, () => request.body.context.anchor.text);
    }

    // A context card: checkbox, title and a two-line preview; hover (or focus) opens it to scroll.
    function card(title, text, onToggle) {
        const box = element('div');
        box.className = 'context-card';
        const head = element('div', null, box);
        head.className = 'card-head';
        const label = element('label', null, head);
        const toggle = element('input', null, label);
        toggle.type = 'checkbox';
        toggle.checked = true;
        label.append(' ' + title);
        const body = element('div', text, box);
        body.className = 'card-body';
        body.tabIndex = 0;                                       // keyboard users can open and scroll it
        toggle.onchange = () => { box.dataset.off = String(!toggle.checked); onToggle(toggle.checked); };
        return {box, head, body};
    }

    // Read-only context that can be left out.
    function optional(title, field, empty, format) {
        const kept = structuredClone(context[field]);
        if (!kept.length) return;
        card(title, format(kept), on => { context[field] = on ? structuredClone(kept) : empty; });
    }

    optional('Nearby text', 'nearby', [],
        items => items.map(b => b.text).join('\n\n'));

    // Source context: the only context the user edits. Two parts in one card, as in the Summary window:
    // the summary (auto-generated, so editing starts with the advice) and My note (edited directly).
    // Both are saved as in the Summary window. Session memory (earlier conversation) stays view-only.
    const saved = snapshot?.summary;
    if (context.source_summary && saved?.text) {
        let use = true, note = saved.note || '', text = saved.text;
        const compose = () => {
            context.source_summary = use ? sourceSummary.forPrompt({text, note}) : '';
        };
        const sourceCard = card('Source context', null, on => { use = on; compose(); });
        sourceCard.body.remove();
        const part = (name, withEdit) => {
            const head = element('div', null, sourceCard.box);
            head.className = 'card-part';
            element('span', name, head);
            return withEdit ? element('button', 'Edit', head) : null;
        };
        const edit = part('Summary', true);
        edit.className = 'card-edit';
        const summaryText = element('textarea', null, sourceCard.box);
        summaryText.className = 'card-body';
        summaryText.readOnly = true;                             // editing starts with Edit and its advice
        summaryText.setAttribute('aria-label', 'Source summary');
        summaryText.value = text;
        summaryText.oninput = () => { text = summaryText.value; compose(); };
        summaryText.onchange = () => {                           // saved, then rewritten with the edit as context
            const link = snapshot?.identity;
            if (!link || !snapshot.summary) return;
            snapshot.summary = sourceSummary.edit(snapshot.summary, summaryText.value);
            sources.setSummary(link, snapshot.summary).then(() => makeSummary(link, true)).catch(report);
        };
        const ask = element('div', null, sourceCard.box);
        ask.className = 'summary-ask';
        ask.hidden = true;
        element('p', SUMMARY_ADVICE, ask);
        const actions = element('div', null, ask);
        actions.className = 'dialog-actions';
        const toNote = element('button', 'Add to My note', actions);
        const editSummary = element('button', 'Edit summary', actions);
        edit.onclick = () => { ask.hidden = false; edit.hidden = true; };

        part('My note', false);
        const mine = element('textarea', null, sourceCard.box);
        mine.className = 'card-body';
        mine.maxLength = sourceSummary.NOTE_LIMIT;
        mine.placeholder = 'Your own context for this source (kept word for word)…';
        mine.setAttribute('aria-label', 'My note on the summary');
        mine.value = note;
        mine.oninput = () => { note = mine.value; compose(); };
        mine.onchange = () => {                                  // saved like the Summary window's note
            const link = snapshot?.identity;
            if (!link || !snapshot.summary) return;
            snapshot.summary = sourceSummary.withNote(snapshot.summary, mine.value);
            sources.setSummary(link, snapshot.summary).then(() => status('Note saved.', 'ready'), report);
        };
        toNote.onclick = () => { ask.hidden = true; edit.hidden = false; mine.focus(); };
        editSummary.onclick = () => { ask.hidden = true; summaryText.readOnly = false; summaryText.focus(); };
    }

    optional('Earlier conversation (summary)', 'summary', '', text => text);

    optional('Previous Q&A', 'history', [],
        items => items.map(n =>
            'Q: ' + n.question + '\nA: ' + n.answer
        ).join('\n\n'));

}

// Once Gemini answers, it is not checked again this session. A failure is checked again next time.
async function checkProvider() {
    const light = $('providerHealth');

    if (provider === 'mock') {
        light.dataset.health = 'unknown';
        light.title = 'Mock mode: no API required.';
        return;
    }

    light.dataset.health = 'checking';

    const health = await navigator.locks.request(
        'veritas-provider-health',
        async () => {
            const {geminiHealth} = await session.get('geminiHealth');

            if (geminiHealth?.ok) return geminiHealth;

            let result;

            try {
                const response = await chrome.runtime.sendNativeMessage(
                    'com.veritas.backend',
                    {
                        message: 'provider-health',
                        provider: 'gemini'
                    }
                );

                result = {
                    ok: response?.ok === true,
                    error: response?.error
                };
            } catch (e) {
                result = {ok: false, error: e.message};
            }

            await session.set({geminiHealth: result});
            return result;
        }
    );

    if (provider !== 'gemini') return;

    light.dataset.health = health.ok ? 'online' : 'offline';
    light.title = health.ok
        ? 'Gemini available at session startup'
        : health.error || 'Gemini unavailable';
}


// Capture and storage operations.
const MAX_PDF_BYTES = 40 * 1024 * 1024;

// PDFs are read here, not in worker.js: pdf.js needs a page that can start a Web Worker.
async function capturePdf(target) {
    const identity = pageIdentity(target.url);
    const run = async (func, args) =>
        (await chrome.scripting.executeScript({target: {tabId: target.id}, func, args}))[0].result;
    const checkPage = async () => {
        if (pageIdentity((await chrome.tabs.get(target.id)).url) !== identity) throw Error('Page changed during capture.');
    };
    await checkPage();
    const guard = await run(capturePage, [true]);                 // same sensitive-page check as web pages
    if (!guard) throw Error('This page cannot be captured.');
    const {fetchPdf, readPdf} = await import('./pdf-reader.js');  // loaded only when a PDF is captured
    const file = await run(fetchPdf, [MAX_PDF_BYTES]);
    if (!file?.data) throw Error(file?.error || 'The PDF could not be downloaded.');
    const result = await readPdf(Uint8Array.from(atob(file.data), c => c.charCodeAt(0)));
    await checkPage();
    const long = result.pagesRead < result.pageCount;
    const saved = await sources.save(identity, {title: result.title, complete: !long, blocks: result.blocks});
    const warning = saved.warning || (long ? `Long PDF: read pages 1–${result.pagesRead} of ${result.pageCount}.` : '');
    await session.set({['capture:' + target.id]: {identity, request: crypto.randomUUID(), note: sources.describe(saved), ...(warning ? {warning} : {})}});
}

// full (Shift + C): also load the rest of a chat, when the optional add-on is installed.
async function capture(full = false) {
    if (busy) return;
    try {
        const target = tab;
        if (!target?.url || !target.id || target.incognito) throw Error('Open a supported reading webpage first.');
        const url = new URL(target.url);
        if (!['http:', 'https:'].includes(url.protocol)) throw Error('This page cannot be captured.');
        const granted = await chrome.permissions.request({origins: [url.protocol + '//' + url.hostname + '/*']});
        if (!granted) throw Error('Website access was not granted.');
        if (routePage(target.url).kind === 'pdf') {
            await readPdfTab(target);
            return;
        }
        busy = true;                                             // a long chat takes a while: no second press
        controls();
        status('Capturing…', 'busy');
        const result = await chrome.runtime.sendMessage({type: 'db-panel-capture', tabId: target.id, url: target.url, full});
        busy = false;
        if (!result?.ok && !result?.superseded) throw Error(result?.error || 'Capture failed.');
        await load();
    } catch (error) {
        busy = false;
        render();
        report(error);
    }
}

async function readPdfTab(target) {
    busy = true;
    controls();
    status('Reading PDF…', 'busy');
    try {
        await capturePdf(target);
        busy = false;
        await load();
    } catch (error) {
        busy = false;
        render();
        report(error);
    }
}

async function clearPage() {
    if (!pageKey || !confirm('Delete all conversations and the saved capture for this page?')) return;
    const savedKey = pageKey.replace('qa:unsaved:', 'qa:');
    const temporaryKey = savedKey.replace('qa:', 'qa:unsaved:');
    await navigator.locks.request('veritas-storage', async () => {
        await local.remove([savedKey, temporaryKey]);
        const empty = () => ({nodes: {}, parent: null, revision: crypto.randomUUID()});
        await session.set({[savedKey]: empty(), [temporaryKey]: empty()});
        if (tab?.url) await sources.remove(pageIdentity(tab.url));
        if (tab?.id) await session.remove('capture:' + tab.id);
    });
    parent = null;
    previousAnchor = null;
    await load();
}

async function clearAll() {
    if (!confirm('Delete all extension Q&A, captures?')) return;
    await navigator.locks.request('veritas-storage', async () => {
        await sources.removeAll();
        for (const storage of [local, session]) {
            const keys = Object.keys(await storage.get(null));
            await storage.remove(keys.filter(k => k.startsWith('qa:') || k.startsWith('capture:')));
        }
    });
    parent = null;
    previousAnchor = null;
    await load();
}

// Source summary: made after each capture, and rewritten (with the old one as context)
// when the page text changes or the user saves an edit. Shown and edited in its own window.
// One run per page at a time; a second call waits for the running one.
let summaryRun = null;
function makeSummary(link, rewrite = false) {
    if (summarizing === link) return summaryRun;
    return summaryRun = summarize(link, rewrite);
}
async function summarize(link, rewrite) {
    summarizing = link;
    summaryError = '';
    renderSummary();
    try {
        const before = snapshot?.summary?.text;
        const stored = await sourceSummary.refresh(link, provider, rewrite);
        if (snapshot?.identity === link) {
            snapshot.summary = stored;
            if (stored && stored.text !== before) status(before ? 'Summary updated.' : 'Summary ready.', 'ready');
        }
    } catch (error) {
        if (snapshot?.identity === link) summaryError = String(error.message || error);
    } finally {
        if (summarizing === link) summarizing = null;
    }
    renderSummary();
}

function renderSummary() {
    const s = snapshot?.summary, making = Boolean(summarizing) && summarizing === snapshot?.identity;
    $('summaryButton').dataset.state = making ? 'busy' : '';
    $('summarySave').disabled = making;
    $('summaryNote').textContent = making ? 'Updating the summary…'
        : summaryError ? 'Summary failed: ' + summaryError
        : !s ? 'No summary yet. Capture the page to make one, or write your own.'
        : 'It goes with every question on this page, with your note below it.';
    // Never overwrite what the user is typing.
    if (!$('summaryDialog').open || $('summaryText').value === shownSummary) $('summaryText').value = s?.text || '';
    shownSummary = s?.text || '';
    if (!$('summaryDialog').open) $('summaryMine').value = s?.note || '';
}

// Save the note word for word. If the summary text was edited too, the model rewrites it with the edit as context.
// Shown before editing the auto-generated summary, here and in Advanced.
const SUMMARY_ADVICE = "Auto-generated. Edit only to add what's missing from the page. For your own context, use My note below.";

async function saveSummary() {
    const link = snapshot?.identity;
    if (!link) return;
    const edited = $('summaryText').value !== (snapshot.summary?.text || '');
    const summary = sourceSummary.withNote(sourceSummary.edit(snapshot.summary, $('summaryText').value), $('summaryMine').value);
    await sources.setSummary(link, summary);
    snapshot.summary = summary;
    $('summaryDialog').close();
    if (edited) await makeSummary(link, true);
    else status('Note saved. It goes with the summary in every question on this page.', 'ready');
}

// Items of the toolbar icon's right-click menu (menu.js), by id.
const menuActions = {'clear-page': clearPage, 'clear-all': clearAll};

async function runMenuRequest() {
    const action = tab && menuActions[await takeMenuRequest(tab.id)];
    if (!action) return;
    if (busy) throw Error('Wait for the current request to finish.');
    await action();
}

// Bind controls after all functions and state have been initialized.
$('dismissError').onclick = () => { $('errorWindow').hidden = true; };
const goHome = () => {
    previousAnchor = parent ? resolveAnchor(nodes, parent, null) : null;
    parent = null;
    populateAnchors('__previous_anchor__');
    invalidate();
    render();
};
$('home').onclick = () => { picked = null; $('question').value = ''; goHome(); };
$('capture').onclick = event => capture(event.shiftKey);
$('anchor').onchange = () => { updateQuote(); showChosen(); };
$('showSource').onclick = showChosen;
$('blockCount').onclick = openAnchorPicker;
$('summaryButton').onclick = () => {
    $('summaryText').value = shownSummary = snapshot?.summary?.text || '';
    $('summaryMine').value = snapshot?.summary?.note || '';
    $('summaryText').readOnly = true;            // editing starts with the Edit button
    $('summaryEditAsk').hidden = true;
    $('summaryEdit').hidden = false;
    renderSummary();
    $('summaryDialog').showModal();
};
$('summaryAdvice').textContent = SUMMARY_ADVICE;
// Edit first asks which is meant: fixing the summary, or adding the user's own thoughts to My note.
$('summaryEdit').onclick = () => { $('summaryEditAsk').hidden = false; $('summaryEdit').hidden = true; };
$('summaryEditYes').onclick = () => { $('summaryEditAsk').hidden = true; $('summaryText').readOnly = false; $('summaryText').focus(); };
$('summaryToNote').onclick = () => { $('summaryEditAsk').hidden = true; $('summaryEdit').hidden = false; $('summaryMine').focus(); };
$('summaryClose').onclick = () => $('summaryDialog').close();
$('summarySave').onclick = () => saveSummary().catch(report);
floatOnHover($('attachedText'), () => picked?.text || '');
$('detach').onclick = () => { picked = null; removeTooltip(); invalidate(); controls(); };
$('question').oninput = () => { invalidate(); controls(); };
$('review').onclick = () => withSource(true).catch(report);
$('askDirect').onclick = () => withSource(false).then(ok => ok && submit()).catch(report);
$('anchorCancel').onclick = () => $('anchorPicker').close();
$('anchorContinue').onclick = () => {
    picked = chosen();
    $('anchorPicker').close();
    if (parent) goHome();   // a block starts a new conversation
    controls();
    $('question').focus();
};
$('cancel').onclick = invalidate;
$('consent').addEventListener('cancel', event => { event.preventDefault(); invalidate(); });
$('send').onclick = submit;
// Model: Gemini, Gemini with web search (Google Search for each answer), or Mock. The search part is
// one setting for the panel and the popup (local storage), read when an answer is requested.
let webSearch = false;
const showModel = () => { $('modelChoice').textContent = provider === 'mock' ? 'Mock' : webSearch ? 'Gemini 🔍' : 'Gemini'; };
$('modelChoice').onclick = () => {
    if (busy) return;
    [provider, webSearch] = provider === 'mock' ? ['gemini', false] : webSearch ? ['mock', false] : ['gemini', true];
    showModel();
    local.set({webSearch}).catch(report);
    invalidate();
    checkProvider().catch(report);
};
local.get('webSearch').then(r => { webSearch = Boolean(r.webSearch) && provider === 'gemini'; showModel(); });
chrome.storage.local.onChanged.addListener(changes => { if (changes.webSearch && provider === 'gemini') { webSearch = Boolean(changes.webSearch.newValue); showModel(); } });
local.remove('reader').catch(report);   // setting of the removed second reader
$('unsaved').onchange = async () => {
    try {
        const enabled = $('unsaved').checked;
        await navigator.locks.request('veritas-storage', () => session.set({dbUnsavedSession: enabled}));
    } catch (error) { report(error); reload(); }
};
chrome.storage.onChanged.addListener((changes, area) => {
    // A source saved elsewhere (the popup's first question captures and summarizes the page): show it.
    if (snapshot?.identity && !busy && !summarizing && Object.keys(changes).some(k => k.startsWith('source:'))) { reload(); return; }
    if (area !== 'session') return;
    if (changes.menuRequest?.newValue) runMenuRequest().catch(report);
    if (changes.dbUnsavedSession || changes['capture:' + tab?.id] || (pageKey && changes[pageKey] && !busy)) reload();
});
chrome.tabs.onActivated.addListener(reload);
chrome.tabs.onUpdated.addListener((id, change, updated) => {
    if (snapshot && samePdf(snapshot.identity, updated?.url)) return;   // only jumped to another page of the PDF
    if (id === tab?.id && (change.url || change.status === 'complete')) reload();
});
window.addEventListener('resize', () => { removeTooltip(); hidePreview(); });
$('tree').addEventListener('scroll', () => hidePreview({keepPending: true}));
controls();
reload().then(runMenuRequest).catch(report);
checkProvider().catch(report);
