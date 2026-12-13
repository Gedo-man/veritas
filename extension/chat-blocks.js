/**
 * Chat block builder: what chat-reader.js saw -> blocks like the other extractors make.
 * Pure functions, no browser APIs.
 *
 * Output blocks: [{id, kind, heading, text, selector, role, message}]
 *   role = 'user' or 'assistant'; message = key of the message the block belongs to.
 */
import {SECRET} from './pdf-blocks.js';

/** Join overlapping windows of keys into one list: a new key goes next to its known neighbour. */
export function mergeOrder(windows) {
    const order = [];
    for (const keys of windows) {
        keys.forEach((key, i) => {
            if (order.includes(key)) return;
            const next = keys.slice(i + 1).find(k => order.includes(k));
            if (i > 0) order.splice(order.indexOf(keys[i - 1]) + 1, 0, key);
            else if (next) order.splice(order.indexOf(next), 0, key);
            else order.push(key);
        });
    }
    return order;
}

// Blocks of an earlier capture -> the form chat-reader.js returns.
function fromSnapshot(snapshot) {
    const messages = {};
    for (const b of snapshot.blocks) {
        messages[b.message] ||= {role: b.role, pieces: []};
        messages[b.message].pieces.push({kind: b.kind, text: b.text, selector: b.selector});
    }
    return {messages, windows: [[...new Set(snapshot.blocks.map(b => b.message))]]};
}

/**
 * Put the chat into a page snapshot. Messages of `previous` (an earlier capture of the same chat) are kept,
 * unless this read is complete. Without any message the snapshot stays as it is: the normal page reader's result.
 */
export function withChat(snapshot, chat, previous, {perBlock = 2500, total = 600000, maxBlocks = 5000} = {}) {
    if (!chat?.windows.length) return snapshot;
    const old = !chat.complete && previous?.chat ? fromSnapshot(previous) : {messages: {}, windows: []};
    const messages = {...old.messages, ...chat.messages};
    const order = mergeOrder(chat.top > (previous?.chat?.top || 0) ? [...chat.windows, ...old.windows] : [...old.windows, ...chat.windows]);

    // Over the limit the oldest messages are left out, so fill from the newest.
    const kept = [];
    let chars = 0, count = 0, truncated = false;
    for (const key of [...order].reverse()) {
        const {role, pieces} = messages[key];
        const blocks = [];
        let heading = '';
        for (const {kind, text, selector} of pieces) {
            if (SECRET.test(text)) continue;
            if (/^h[1-6]$/.test(kind)) heading = text.slice(0, 300);
            for (let i = 0; i < text.length; i += perBlock) {
                blocks.push({kind, heading, text: text.slice(i, i + perBlock), selector, role, message: key});
            }
        }
        const size = blocks.reduce((sum, b) => sum + b.text.length, 0);
        if (chars + size > total || count + blocks.length > maxBlocks) { truncated = true; break; }
        chars += size;
        count += blocks.length;
        kept.unshift(blocks);
    }
    return {
        ...snapshot, truncated,
        blocks: kept.flat().map((b, i) => ({id: 'b' + i, ...b})),
        chat: {messages: kept.length, complete: chat.complete || Boolean(previous?.chat?.complete), top: Math.max(chat.top || 0, old.windows.length ? previous.chat.top || 0 : 0)}
    };
}
