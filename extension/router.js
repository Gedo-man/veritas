/**
 * Router: decides which extractor should read a page.
 * Pure function: URL in, route out. No browser APIs, so it is easy to test.
 *
 * Returns {kind, why}
 *   kind 'web'          -> normal web page (DOM extractor, as today)
 *   kind 'pdf'          -> PDF document (extractor not built yet)
 *   kind 'unsupported'  -> not an http(s) page at all
 */
const ARXIV = /(^|\.)arxiv\.org$/i;

export function routePage(url) {
    let u;
    try {
        u = new URL(url);
    } catch {
        return {kind: 'unsupported', why: 'This address cannot be read.'};
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
        return {kind: 'unsupported', why: 'Only http and https pages can be captured.'};
    }
    const isPdfFile = /\.pdf$/i.test(u.pathname);
    const isArxivPdf = ARXIV.test(u.hostname) && u.pathname.startsWith('/pdf/');
    if (isPdfFile || isArxivPdf) {
        return {kind: 'pdf', why: 'This is a PDF; PDF capture is not built yet.'};
    }
    return {kind: 'web', why: ''};
}
