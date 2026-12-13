/**
 * PDF block builder: text pieces from a PDF -> "blocks" like the DOM extractor makes.
 * Pure function. It does not read PDFs; pdf-reader.js and capture.js feed it.
 *
 * Input  pages: [{page: 1, items: [{str, x, y, w, h}, ...]}, ...]
 *   x, y = where the piece starts (y grows upward, as in PDF); w = width; h = font height.
 *   Keep items in the order the PDF stores them. That is normally reading order,
 *   two-column papers included, so we do NOT sort by position.
 * Output blocks: [{id, kind, heading, text, page}]   kind 'h' = heading, 'p' = paragraph
 */
// Same rule as capture.js: text that looks like a secret is never captured.
export const SECRET = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b|\b(?:password|api[_ -]?key|access[_ -]?token)\s*[:=]\s*\S+|\b\d{3}-\d{2}-\d{4}\b)/i;

const LIGATURES = {'\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st'};

const median = xs => {
    if (!xs.length) return 0;
    const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Step 1: pieces -> lines (pieces on the same baseline belong together).
function toLines(items) {
    const lines = [];
    let cur = null, end = 0, spacer = false;
    for (const it of items) {
        if (!it.str.trim()) { spacer = true; continue; }
        const same = cur && Math.abs(it.y - cur.y) <= 0.5 * Math.max(it.h, cur.h);
        if (same) {
            const space = spacer || /^\s/.test(it.str) || it.x - end > 0.15 * it.h;
            cur.text += (space ? ' ' : '') + it.str;
            if (it.str.length > cur.len) Object.assign(cur, {len: it.str.length, h: it.h, y: it.y});
        } else {
            if (cur) lines.push(cur);
            cur = {text: it.str, x: it.x, y: it.y, h: it.h, len: it.str.length};
        }
        end = it.x + it.w;
        spacer = false;
    }
    if (cur) lines.push(cur);
    for (const l of lines) l.text = l.text.replace(/\s+/g, ' ').trim();
    return lines.filter(l => l.text);
}

// Step 2: join the lines of one paragraph, repairing words split by a hyphen at the line end.
function joinLines(parts) {
    let out = parts[0];
    for (const next of parts.slice(1)) {
        out = /\p{L}[-\u00AD]$/u.test(out) && /^\p{Ll}/u.test(next) ? out.slice(0, -1) + next : out + ' ' + next;
    }
    return out;
}

export function buildBlocks(pages, limits = {}) {
    const {perBlock = 2500, total = 150000, maxBlocks = 1200} = limits;
    const perPage = pages.map(p => ({page: p.page, lines: toLines(p.items)}));
    const all = perPage.flatMap(p => p.lines);
    if (!all.length) return [];

    // Typical body text size and typical distance between two lines of the same paragraph.
    const bodyH = median(all.map(l => l.h));
    const gaps = [];
    for (const p of perPage) for (let i = 1; i < p.lines.length; i++) {
        const g = p.lines[i - 1].y - p.lines[i].y;
        if (g > 0) gaps.push(g);
    }
    const lineGap = median(gaps) || bodyH * 1.2;

    const blocks = [];
    let heading = '', chars = 0, para = null;
    const emit = (kind, raw, page) => {
        let text = raw.replace(/[\uFB00-\uFB06]/g, c => LIGATURES[c]).replace(/\s+/g, ' ').trim();
        if (!text || /^\d{1,4}$/.test(text)) return;              // empty, or just a page number
        if (SECRET.test(text)) return;
        if (blocks.length >= maxBlocks || chars + text.length > total) return;
        text = text.slice(0, perBlock);
        if (kind === 'h') heading = text.slice(0, 300);
        blocks.push({id: 'b' + blocks.length, kind, heading, text, page});
        chars += text.length;
    };
    const flush = () => { if (para) emit('p', joinLines(para.parts), para.page); para = null; };

    for (const p of perPage) {
        flush();                                                  // paragraphs do not continue across pages (v1)
        let prev = null, margin = Infinity;
        for (const l of p.lines) {
            if (l.h >= bodyH * 1.15 && l.text.length <= 120) {    // bigger than body text -> heading
                flush(); emit('h', l.text, p.page); prev = l; margin = Infinity; continue;
            }
            const gap = prev ? prev.y - l.y : 0;
            if (gap <= 0) margin = Infinity;                      // jumped up the page: new column
            const indented = Number.isFinite(margin) && l.x > margin + bodyH * 0.8;
            margin = Math.min(margin, l.x);
            if (!para || gap <= 0 || gap > lineGap * 1.5 || indented) {
                flush(); para = {parts: [], page: p.page};
            }
            para.parts.push(l.text);
            prev = l;
        }
    }
    flush();
    return blocks;
}
