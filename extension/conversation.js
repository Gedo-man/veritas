/**
 * Shared conversation service for trusted extension components.
 *
 * Responsibilities:
 * 1. Identify webpages and their conversation trees.
 * 2. Manage temporary and persistent conversation storage.
 * 3. Communicate with the Python backend via Native Messaging.
 * 4. Construct and update conversation branches.
 *
 * Used by worker.js and panel.js.
 * Never imported directly by content scripts.
 */

import { buildPayload, lineage, newNode, resolveAnchor, droppedTurn, summaryOf, fallbackSummary, SUMMARY_LIMIT, removeNodes } from './model.js';
import { routePage } from './router.js';

const session = chrome.storage.session;
const local = chrome.storage.local;

const NATIVE_HOST = 'com.veritas.backend';


// ============================================================
// 1. PAGE IDENTIFICATION
// ============================================================

/**
 * Construct a consistent webpage identifier from its URL.
 * Preserve query parameters and application routing fragments.
 */
export function pageIdentity(url) {
    const u = new URL(url);

    return u.origin + u.pathname + u.search
        + (/^#(?:\/|!)/.test(u.hash) ? u.hash : '');
}

/**
 * True when a PDF tab still shows the PDF with this identity. Its capture stays valid
 * after a reload, which is how we jump to another page in Chrome's PDF viewer.
 */
export function samePdf(identity, url) {
    return samePage(identity, url) && routePage(url).kind === 'pdf';
}

/** True when the address still belongs to this page, e.g. after clicking a "#section" link. */
export function samePage(identity, url) {
    return !!identity && /^https?:/.test(url || '') && pageIdentity(url) === identity;
}

/**
 * Convert the page identity into a SHA-256 storage key.
 */
export async function pageKey(url) {
    const bytes = new TextEncoder().encode(pageIdentity(url));
    const hash = await crypto.subtle.digest('SHA-256', bytes);

    const {dbUnsavedSession} = await session.get('dbUnsavedSession');

    const prefix = dbUnsavedSession
        ? 'qa:unsaved:'
        : 'qa:';

    return prefix + Array.from(

        new Uint8Array(hash),
        x => x.toString(16).padStart(2, '0')
    ).join('');
}

/** Storage key of the free chat: plain questions asked without a page. Session storage only. */
export const FREE_KEY = 'qa:free';

/** Key of the conversations shown for a tab: its page, else the free chat; null = not available. */
export async function tabKey(tab) {
    if (!tab || tab.incognito) return null;
    return /^https?:/.test(tab.url || '') ? pageKey(tab.url) : FREE_KEY;
}


// ============================================================
// 2. CONVERSATION STORAGE
// ============================================================

/**
 * Read a conversation tree from Chrome storage.
 *
 * Session storage: temporary conversations.
 * Local storage: persistent conversations.
 *
 * Prefer the active session copy when both exist.
 */
export async function readTree(key) {
    const [s, l] = await Promise.all([
        session.get(key),
        local.get(key)
    ]);

    return {
        data: s[key] || l[key] || {
            nodes: {},
            parent: null
        },
        persist: !!l[key]
    };
}


// ============================================================
// 3. FRONTEND-BACKEND COMMUNICATION
// ============================================================

/**
 * Send a structured request to the Python backend.
 *
 * Communication flow:
 *
 * JavaScript -> Chrome Native Messaging -> native_host.py
 *            -> Validation -> Provider -> Response
 *
 * Chrome handles process startup and extension authorization.
 * No HTTP server, port or manually generated token is required.
 */
export async function requestAnswer(body) {
    // Web search (the panel's and popup's globe toggle): Google Search for this answer, Gemini only.
    const {webSearch} = await local.get('webSearch');
    const result = await chrome.runtime.sendNativeMessage(
        NATIVE_HOST,
        webSearch && body.provider === 'gemini' ? {...body, web_search: true} : body
    );

    if (!result) {
        throw Error('Backend returned no response.');
    }

    if (result.error) {
        throw Error(result.error);
    }

    if (typeof result.answer !== 'string' || !result.answer.trim()) {
        throw Error('Backend returned an invalid answer.');
    }

    return result;
}


/**
 * Work out the running summary for a new answer under `parent`.
 * Only when a turn leaves the raw window is the cheap summary model called.
 * If that call fails the answer is still saved: the turn is kept as plain text.
 */
export async function nextSummary(nodes, parent, provider, source = '') {
    const previous = summaryOf(nodes, parent), turn = droppedTurn(nodes, parent);
    if (!turn) return previous;
    try {
        const r = await chrome.runtime.sendNativeMessage(NATIVE_HOST, {message: 'summarize', provider, summary: previous, turn, source: source.slice(0, 8000)});
        if (typeof r?.summary === 'string' && r.summary.trim()) return r.summary.slice(0, SUMMARY_LIMIT);
    } catch {}
    return fallbackSummary(previous, turn);
}


// ============================================================
// 4. ANCHOR AND BRANCH OPERATIONS
// ============================================================

/**
 * Determine whether two anchors refer to the same selected text
 * and DOM location.
 */
export function sameAnchor(a, b) {
    return !!a
        && !!b
        && a.text === b.text
        && a.selector === b.selector;
}

/**
 * Find conversation nodes associated with a particular anchor
 * and webpage.
 */
export function matchingNodes(nodes, anchor, url) {
    return Object.values(nodes).filter(
        n => sameAnchor(n.anchor, anchor)
            && (!n.anchor.pageUrl || n.anchor.pageUrl === url)
    );
}

/**
 * Retrieve the conversation history leading to a selected node.
 */
export function thread(nodes, parent) {
    return lineage(nodes, parent).map(
        ({ id, parent, question, answer }) => ({
            id,
            parent,
            question,
            answer
        })
    );
}

/**
 * Construct a backend request for the floating Q&A popup.
 */
export function prepareQuick({
    provider,
    question,
    anchor,
    nodes,
    parent,
    sourceSummary = ''
}) {
    return buildPayload({
        provider,
        question,
        anchor,
        nearby: [],
        nodes,
        parent,
        sourceSummary
    });
}


// ============================================================
// 5. CONVERSATION TREE UPDATES
// ============================================================

/**
 * Append a new question-answer node to the conversation tree.
 *
 * A storage lock prevents simultaneous writes from interfering
 * with each other.
 *
 * Revision checks prevent outdated requests from overwriting
 * modified or deleted conversation history.
 */
export async function appendAnswer({
    key,
    base,
    baseRevision,
    body,
    anchor,
    parent,
    result,
    summary = '',
    stillCurrent = async () => true
}) {
    return navigator.locks.request(
        'veritas-storage',
        async () => {
            const {data} = await readTree(key);

            // Validate each state boundary independently.
            if (data.revision !== baseRevision) {
                throw Error('Revision mismatch.');
            }

            if (canonicalJSON(data.nodes) !== canonicalJSON(base)) {
                throw Error('Conversation content mismatch.');
            }

            if (!await stillCurrent()) {
                throw Error('Page or capture state changed.');
            }

            // Bind the saved node to its conversation's original source.
            anchor = resolveAnchor(data.nodes, parent, anchor);

            // Construct a new conversation node.
            const n = newNode(
                parent,
                body.context.question,
                result.answer,
                anchor,
                [],
                body.provider,
                summary
            );

            // Construct the updated conversation tree.
            const next = {
                nodes: {
                    ...data.nodes,
                    [n.id]: n
                },
                parent: n.id,
                revision: crypto.randomUUID()
            };

            // Automatically retain every successful Q&A.
            
            const free = key === FREE_KEY;   // always temporary, whatever the saving mode
            const temporary = free || key.startsWith('qa:unsaved:');
            const mode = await session.get('dbUnsavedSession');

            if (!free && temporary !== Boolean(mode.dbUnsavedSession))
                throw Error('Storage mode changed. Review again.');

            if (!temporary) {
                await local.set({ [key]: next });
            }


            // Always update the active session copy.
            await session.set({ [key]: next });

            return next;
        }
    );
}

// Compare JSON objects independently of property ordering.
/**
 * Delete question `id` and its follow-ups (see model.removeNodes), stored the same way as appendAnswer.
 * Fails if the conversation changed since it was read (baseRevision).
 */
export async function removeFromTree({key, baseRevision, id}) {
    return navigator.locks.request('veritas-storage', async () => {
        const {data} = await readTree(key);
        if (data.revision !== baseRevision) throw Error('Conversation changed. Try again.');
        if (!data.nodes[id]) throw Error('Already deleted.');
        const nodes = removeNodes(data.nodes, id);
        const next = {nodes, parent: nodes[data.parent] ? data.parent : null, revision: crypto.randomUUID()};
        if (key !== FREE_KEY && !key.startsWith('qa:unsaved:')) await local.set({[key]: next});
        await session.set({[key]: next});
        return next;
    });
}

export function canonicalJSON(value) {
    return JSON.stringify(value, (_, v) => {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            return Object.fromEntries(
                Object.keys(v).sort().map(k => [k, v[k]])
            );
        }
        return v;
    });
}
