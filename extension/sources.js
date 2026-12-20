/**
 * Sources: the one place captured text lives. Nothing else reads or writes it.
 *
 * Key: 'source:' + SHA-256 of the page identity, in chrome.storage.local.
 * In "don't save" mode (dbUnsavedSession), and for a chat without its own address,
 * the source goes to chrome.storage.session instead, and only the latest one is kept there.
 *
 * Record: {link, title, capturedAt, complete, blocks: [{id, text, order, role?, kind?, selector?, page?, heading?}], summary?}
 * A new read is merged into the saved source by reconcile(). `summary` is kept as it is (see source-summary.js).
 */
import {mergeOrder} from './chat-blocks.js';

const local = chrome.storage.local;
const session = chrome.storage.session;

export const PREFIX = 'source:';
const OLD_PREFIX = 'capture:page:';   // saved captures of earlier versions
export const KEPT_OLD = 'Recapture would remove most of this page. Kept the saved version.';

export const sha256 = async text => Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    x => x.toString(16).padStart(2, '0')).join('');

export const sourceKey = async link => PREFIX + await sha256(link);

// Chat addresses that name one chat. Others (home page, new or temporary chat) show a different chat each time.
const CHAT_ID = [
    /^https:\/\/(www\.)?(chatgpt\.com|chat\.openai\.com)(\/g\/[\w-]+)?\/c\/[\w-]+\/?$/,
    /^https:\/\/claude\.ai\/chat\/[\w-]+\/?$/,
    /^https:\/\/gemini\.google\.com(\/u\/\d+)?\/app\/[\w-]+\/?$/
];
const CHAT_SITE = /^https:\/\/((www\.)?(chatgpt\.com|chat\.openai\.com)|claude\.ai|gemini\.google\.com)(\/|$)/;
export const isChatSite = link => CHAT_SITE.test(link || '');
export function hasChatId(link) {
    const address = (link || '').split(/[?#]/)[0];
    return CHAT_ID.some(pattern => pattern.test(address));
}

const normalize = text => text.normalize('NFKC').replace(/\s+/g, ' ').trim();
const FIELDS = ['role', 'kind', 'selector', 'page', 'heading'];

/** Blocks of one read -> blocks with ids. The same text twice gets two ids (#0, #1). */
export async function identify(blocks) {
    const seen = new Map();
    return Promise.all(blocks.map(async block => {
        const text = normalize(block.text);
        const n = seen.get(text) || 0;
        seen.set(text, n + 1);
        const kept = Object.fromEntries(FIELDS.filter(f => block[f] !== undefined).map(f => [f, block[f]]));
        return {id: (await sha256(text + '#' + n)).slice(0, 16), text: block.text, ...kept};
    }));
}

/**
 * Merge a read (blocks with ids) into the saved source. Pure.
 * Complete read: its blocks replace the old ones, unless that removes more than half of them.
 * Partial read: nothing is removed; a new block goes after its neighbour from the read.
 */
export function reconcile(old, read) {
    const oldIds = new Set((old?.blocks || []).map(b => b.id));
    const readIds = new Set(read.blocks.map(b => b.id));
    const added = [...readIds].filter(id => !oldIds.has(id)).length;
    const source = (blocks, complete) => ({
        link: read.link, title: read.title || old?.title || '', capturedAt: read.capturedAt,
        complete, blocks: blocks.map((b, order) => ({...b, order})),
        ...(old?.summary ? {summary: old.summary} : {})
    });
    if (!oldIds.size) return {source: source(read.blocks, read.complete), added, removed: 0};
    if (read.complete) {
        const removed = [...oldIds].filter(id => !readIds.has(id)).length;
        if (removed > oldIds.size / 2) return {source: old, added: 0, removed: 0, warning: KEPT_OLD};
        return {source: source(read.blocks, true), added, removed};
    }
    const byId = new Map([...old.blocks, ...read.blocks].map(b => [b.id, b]));
    const order = mergeOrder([old.blocks.map(b => b.id), read.blocks.map(b => b.id)]);
    return {source: source(order.map(id => byId.get(id)), Boolean(old.complete)), added, removed: 0};
}

/** Short words for the panel: "Captured: 12 new, 3 removed", or the warning. */
export const describe = ({added, removed, warning}) => warning || `Captured: ${added} new, ${removed} removed`;

const temporary = async link =>
    (isChatSite(link) && !hasChatId(link)) || Boolean((await session.get('dbUnsavedSession')).dbUnsavedSession);

/** The source of a page, or null. */
export async function get(link) {
    if (!link) return null;
    const key = await sourceKey(link);
    for (const area of [session, local]) {
        const source = (await area.get(key))[key];
        if (source?.link === link) return source;
    }
    return null;
}

/** Merge a read {title, complete, blocks} into the page's source. Returns reconcile's result. */
export async function save(link, read) {
    const old = await get(link);
    const result = reconcile(old, {link, title: read.title, complete: read.complete, capturedAt: Date.now(), blocks: await identify(read.blocks)});
    if (result.warning) return result;
    const key = await sourceKey(link);
    if (await temporary(link)) {
        const others = Object.keys(await session.get(null)).filter(k => k.startsWith(PREFIX) && k !== key);
        await session.remove(others);
        await session.set({[key]: result.source});
    } else {
        await session.remove(key);   // a temporary copy would hide this one
        await local.set({[key]: result.source});
    }
    return result;
}

/** Store the summary on the page's source, in the area the source lives in. */
export async function setSummary(link, summary) {
    const key = await sourceKey(link);
    for (const area of [session, local]) {
        const source = (await area.get(key))[key];
        if (source?.link === link) return area.set({[key]: {...source, summary}});
    }
}

export async function remove(link) {
    if (!link) return;
    const key = await sourceKey(link);
    await Promise.all([local.remove(key), session.remove(key)]);
}

/** Every source, and the saved captures of earlier versions. */
export async function removeAll() {
    for (const area of [local, session]) {
        const keys = Object.keys(await area.get(null));
        await area.remove(keys.filter(k => k.startsWith(PREFIX) || k.startsWith(OLD_PREFIX)));
    }
}
