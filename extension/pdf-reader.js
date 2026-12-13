/**
 * PDF reader: PDF bytes -> blocks with page numbers.
 * pdf.js (vendor/) reads the text; pdf-blocks.js groups it into paragraphs.
 */
import * as pdfjs from './vendor/pdf.min.mjs';
import {buildBlocks, SECRET} from './pdf-blocks.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

/**
 * Runs inside the PDF's own tab, so the download uses that tab's login and cache.
 * Self-contained: serialized by chrome.scripting. Returns {data: base64} or {error}.
 */
export async function fetchPdf(maxBytes) {
    const tooBig = {error: `This PDF is larger than ${Math.round(maxBytes / 1048576)} MB.`};
    try {
        const response = await fetch(location.href, {credentials: 'same-origin', cache: 'force-cache'});
        if (!response.ok) return {error: `The PDF could not be downloaded (${response.status}).`};
        if (Number(response.headers.get('content-length')) > maxBytes) return tooBig;
        const blob = await response.blob();
        if (blob.size > maxBytes) return tooBig;
        const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
        return {data: dataUrl.slice(dataUrl.indexOf(',') + 1)};
    } catch {
        return {error: 'The PDF could not be downloaded.'};
    }
}

// pdf.js text pieces -> the {str, x, y, w, h} pieces pdf-blocks.js expects.
function toItems(content, viewport) {
    const items = [];
    let hidden = false;                                           // inside an invisible <latexit>…</latexit> tag
    for (const it of content.items) {
        if (typeof it.str !== 'string') continue;
        const opens = it.str.includes('<latexit'), closes = it.str.includes('</latexit>');
        if (opens || closes || hidden) { hidden = (hidden || opens) && !closes; continue; }
        const [a, b, c, d, x, y] = pdfjs.Util.transform(viewport.transform, it.transform);
        if (Math.abs(b) > Math.abs(a)) continue;                  // sideways text, e.g. the arXiv stamp
        items.push({str: it.str, x, y: viewport.height - y, w: it.width, h: Math.hypot(c, d)});
    }
    return items;
}

/** Returns {title, blocks, pagesRead, pageCount}. Throws an Error with a message for the user. */
export async function readPdf(bytes, {maxPages = 300, maxChars = 600000} = {}) {
    const task = pdfjs.getDocument({data: bytes, verbosity: 0});
    try {
        const pdf = await task.promise;
        const pages = [];
        let chars = 0;
        for (let n = 1; n <= Math.min(pdf.numPages, maxPages) && chars < maxChars; n++) {
            const page = await pdf.getPage(n);
            const items = toItems(await page.getTextContent(), page.getViewport({scale: 1}));
            chars += items.reduce((sum, it) => sum + it.str.length, 0);
            pages.push({page: n, items});
            page.cleanup();
        }
        // This loop is the only limit, so a cut always falls on a page boundary we can report.
        const blocks = buildBlocks(pages, {total: Infinity, maxBlocks: Infinity});
        if (!blocks.length) throw Error('No readable text in this PDF. It may be a scan.');
        const {info} = await pdf.getMetadata();
        const title = typeof info?.Title === 'string' && !SECRET.test(info.Title) ? info.Title.slice(0, 200) : '';
        return {title, blocks, pagesRead: pages.length, pageCount: pdf.numPages};
    } catch (error) {
        if (error?.name === 'PasswordException') throw Error('This PDF is password-protected.');
        if (error?.name === 'InvalidPDFException') throw Error('This file is not a valid PDF.');
        throw error;
    } finally {
        await task.destroy();
    }
}
