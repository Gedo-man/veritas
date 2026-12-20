/**
 * Source summary: a short overview and key points of one captured page or PDF,
 * made by the cheap summary model once per capture.
 *
 * Stored on the source record (sources.js) as
 *   {hash, text, edited}                       hash = fingerprint of the captured text
 *   {hash, text, edited: true, newer: {hash, text}}
 * `newer` exists only when the user edited the summary and the page text then changed:
 * the panel shows both and the user picks "Use new" or "Keep mine".
 */
import * as sources from './sources.js';

const NATIVE_HOST = 'com.veritas.backend';
export const PART_LIMIT = 60000;      // characters per request (backend: SOURCE_PART_LIMIT)
export const SUMMARY_TEXT_LIMIT = 4000;

/** Fingerprint of the captured text: the same text gives the same hash. */
export const fingerprint = source => sources.sha256((source?.blocks || []).map(b => b.text).join('\n'));

/** Blocks as lines of text, cut into parts on block boundaries. */
export function parts(blocks, limit = PART_LIMIT) {
    const out = [];
    let part = '';
    blocks.forEach(b => {
        const line = b.text.slice(0, limit);
        if (part && part.length + 1 + line.length > limit) { out.push(part); part = ''; }
        part = part ? part + '\n' + line : line;
    });
    if (part) out.push(part);
    return out;
}

/** 'keep': up to date. 'replace': make a new one. 'offer': make one and ask the user (they edited theirs). */
export function step(summary, hash) {
    if (summary?.hash === hash || summary?.newer?.hash === hash) return 'keep';
    return summary?.edited ? 'offer' : 'replace';
}

/** The stored summary after a new one (`text` for `hash`) was made. */
export const withNew = (summary, hash, text) =>
    step(summary, hash) === 'offer' ? {...summary, newer: {hash, text}} : {hash, text, edited: false};

/** The user's answer to "Use new" / "Keep mine". */
export const choose = (summary, useNew) => useNew
    ? {hash: summary.newer.hash, text: summary.newer.text, edited: false}
    : {hash: summary.newer.hash, text: summary.text, edited: true};

/** The user's own text. It stays until the page text changes and they choose again. */
export const edit = (summary, text) => ({...summary, hash: summary?.hash || '', text: text.slice(0, SUMMARY_TEXT_LIMIT), edited: true});

async function ask(provider, title, text) {
    const r = await chrome.runtime.sendNativeMessage(NATIVE_HOST, {message: 'summarize-source', provider, title, text});
    if (typeof r?.summary !== 'string' || !r.summary.trim()) throw Error(r?.error || 'The summary model returned nothing.');
    return r.summary;
}

/**
 * Make the summary of the page's source if its text changed. One request when the text fits,
 * else one per part and one more to merge them. Returns the stored summary (or null: no source).
 */
export async function refresh(link, provider) {
    const source = await sources.get(link);
    if (!source?.blocks.length) return null;
    const hash = await fingerprint(source);
    if (step(source.summary, hash) === 'keep') return source.summary;
    const title = (source.title || '').slice(0, 300);
    const pieces = parts(source.blocks);
    let text;
    if (pieces.length === 1) text = await ask(provider, title, pieces[0]);
    else {
        const each = [];
        for (const [i, piece] of pieces.entries()) each.push(`Part ${i + 1}:\n` + await ask(provider, title, piece));
        text = await ask(provider, title, each.join('\n\n').slice(0, PART_LIMIT));
    }
    const latest = await sources.get(link);          // the user may have edited it meanwhile
    const summary = withNew(latest?.summary, hash, text.slice(0, SUMMARY_TEXT_LIMIT));
    await sources.setSummary(link, summary);
    return summary;
}
