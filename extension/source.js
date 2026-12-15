/** Jump from a captured block back to its place in the source. */

/**
 * Runs inside the page (self-contained: serialized by chrome.scripting).
 * Scrolls to the block and flashes it. Returns false when it cannot be found.
 */
export function showInPage({kind, text, selector, page}) {
    // Compare without spaces and hyphens: PDF paragraphs were joined and repaired during capture.
    const flat = s => s.normalize('NFKC').replace(/[\s\-­]/g, '');
    const wanted = flat(text);
    const starts = [...new Set([wanted, wanted.slice(0, 40), wanted.slice(0, 12)])];
    let found = [];
    if (selector === 'body') {
        // No exact place known (defuddle reader): go down to the smallest element that holds the text.
        const holds = (el, s) => !el.matches('script,style,noscript,template') && flat(el.textContent).includes(s);
        const start = starts.find(s => holds(document.body, s));
        for (let el = start && document.body; el; el = [...el.children].find(child => holds(child, start))) found = [el];
    } else if (selector) {
        const exact = document.querySelector(selector);
        const others = kind === 'selection' ? [] : [...document.querySelectorAll(kind)];
        const all = [exact, ...others].filter(Boolean).map(el => [el, flat(el.innerText || el.textContent)]);
        const start = starts.find(s => all.some(([, t]) => t.includes(s)));
        if (start) found = [all.find(([, t]) => t.includes(start))[0]];
    } else {
        // PDF drawn inside the page: find the loose text pieces that make up the block.
        const number = layer => Number(layer.closest('[data-page-number]')?.dataset.pageNumber);
        const layers = [...document.querySelectorAll('.textLayer')];
        const own = layers.find(l => number(l) === page) || layers[page - 1];
        const order = [own, ...layers.filter(l => l !== own)].filter(Boolean).map(layer => {
            const spans = [...layer.querySelectorAll('span')].filter(s => !s.childElementCount && s.textContent);
            let all = '';
            const ends = spans.map(s => (all += flat(s.textContent)).length);
            return {spans, ends, all};
        });
        for (const s of starts) {
            const hit = order.find(o => o.all.includes(s));
            if (!hit) continue;
            const from = hit.all.indexOf(s), to = from + s.length;
            found = hit.spans.filter((_, i) => hit.ends[i] > from && (hit.ends[i - 1] || 0) < to);
            break;
        }
    }
    if (!found.length) return false;
    found[0].scrollIntoView({block: 'center'});
    for (const el of found) {
        el.animate([{backgroundColor: '#facc1599'}, {backgroundColor: '#facc1599', offset: .7}, {}], 4000);
    }
    return true;
}

/**
 * Address ending that makes Chrome's PDF viewer open the block's page and highlight its first words.
 * When the same words appear earlier in the PDF, only the page is used, so it never jumps to the wrong one.
 */
export function pdfHash(block, blocks = []) {
    const words = block.text.split(' ').slice(0, 6).join(' ');
    const earlier = blocks.slice(0, Math.max(0, blocks.findIndex(b => b.id === block.id)));
    const repeated = earlier.some(b => b.text.toLowerCase().includes(words.toLowerCase()));
    return `#page=${block.page}` + (repeated ? '' : ':~:text=' + encodeURIComponent(words).replace(/-/g, '%2D'));
}

/** Runs inside a PDF tab. The viewer only reads the address when it loads, so reload (from cache). */
export function openPdfAt(hash) {
    history.replaceState(null, '', hash);
    location.reload();
}
