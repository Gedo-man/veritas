/**
 * Source summary: a short overview and key points of one captured page or PDF,
 * made by the cheap summary model.
 *
 * Stored on the source record (sources.js) as {hash, text}; hash = fingerprint of the captured text.
 * When the text changes, or the user saves an edit, the whole source is summarized again with the
 * old summary passed in, so the user's additions are kept when still relevant. The new one replaces it.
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

/** The user's own text, kept with the hash it was made for. */
export const edit = (summary, text) => ({hash: summary?.hash || '', text: text.slice(0, SUMMARY_TEXT_LIMIT)});

async function ask(provider, title, text, previous = '') {
    const r = await chrome.runtime.sendNativeMessage(NATIVE_HOST, {message: 'summarize-source', provider, title, text, previous});
    if (typeof r?.summary !== 'string' || !r.summary.trim()) throw Error(r?.error || 'The summary model returned nothing.');
    return r.summary;
}

/**
 * Summarize the page's source if its text changed (or always, with `rewrite`). One request when
 * the text fits, else one per part and one more to merge them; the old summary goes with the last one.
 * Returns the stored summary, or null when there is no source.
 */
export async function refresh(link, provider, rewrite = false) {
    const source = await sources.get(link);
    if (!source?.blocks.length) return null;
    const hash = await fingerprint(source);
    if (!rewrite && source.summary?.hash === hash) return source.summary;
    const title = (source.title || '').slice(0, 300), previous = source.summary?.text || '';
    const pieces = parts(source.blocks);
    let text;
    if (pieces.length === 1) text = await ask(provider, title, pieces[0], previous);
    else {
        const each = [];
        for (const [i, piece] of pieces.entries()) each.push(`Part ${i + 1}:\n` + await ask(provider, title, piece));
        text = await ask(provider, title, each.join('\n\n').slice(0, PART_LIMIT), previous);
    }
    const summary = {hash, text: text.slice(0, SUMMARY_TEXT_LIMIT)};
    await sources.setSummary(link, summary);
    return summary;
}
