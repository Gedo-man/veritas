/**
 * Saved captures: one per page address, kept in chrome.storage.local until the user deletes them.
 *
 * Key: 'capture:page:' + SHA-256 of the page identity, so every chat address
 * (chatgpt.com/c/<id>, claude.ai/chat/<id>, gemini.google.com/app/<id>) has its own capture.
 * The text the user had selected is not saved: it belongs to that moment only.
 * In "don't save" mode (dbUnsavedSession) nothing is written.
 */
const local = chrome.storage.local;
const session = chrome.storage.session;

export const PREFIX = 'capture:page:';

export async function captureKey(identity) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
    return PREFIX + Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('');
}

// Chat addresses that name one chat. Others (home page, new or temporary chat) show a different chat each time.
const CHAT_ID = [
    /^https:\/\/(www\.)?(chatgpt\.com|chat\.openai\.com)(\/g\/[\w-]+)?\/c\/[\w-]+\/?$/,
    /^https:\/\/claude\.ai\/chat\/[\w-]+\/?$/,
    /^https:\/\/gemini\.google\.com(\/u\/\d+)?\/app\/[\w-]+\/?$/
];
const CHAT_SITE = /^https:\/\/((www\.)?(chatgpt\.com|chat\.openai\.com)|claude\.ai|gemini\.google\.com)(\/|$)/;
export const isChatSite = address => CHAT_SITE.test(address || '');
export function hasChatId(identity) {
    const address = (identity || '').split(/[?#]/)[0];
    return CHAT_ID.some(pattern => pattern.test(address));
}
// The defuddle reader gives no `chat`, so there the site decides.
const isChat = (identity, snapshot) => Boolean(snapshot.chat) || (snapshot.meta?.reader === 'defuddle' && isChatSite(identity));
const unnamedChat = (identity, snapshot) => isChat(identity, snapshot) && !hasChatId(identity);

/** Save the capture of a page. Returns false when nothing was saved. */
export async function saveCapture(identity, snapshot) {
    if (!identity || !snapshot || unnamedChat(identity, snapshot)) return false;
    if ((await session.get('dbUnsavedSession')).dbUnsavedSession) return false;
    await local.set({[await captureKey(identity)]: {identity, snapshot: {...snapshot, anchor: null}, at: Date.now()}});
    return true;
}

/** The saved capture of a page, or null. */
export async function loadCapture(identity) {
    if (!identity) return null;
    const key = await captureKey(identity);
    const saved = (await local.get(key))[key];
    return saved?.identity === identity && !unnamedChat(identity, saved.snapshot) ? saved : null;
}

export async function deleteCapture(identity) {
    if (identity) await local.remove(await captureKey(identity));
}
