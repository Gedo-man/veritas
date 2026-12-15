/**
 * Optional second reader: defuddle (vendor/defuddle.js, MIT, https://github.com/kepano/defuddle).
 * worker.js uses it instead of our own blocks when chrome.storage.local `reader` is 'defuddle'.
 *
 * readWithDefuddle and loadWholeChat run inside the page (self-contained: serialized by chrome.scripting).
 * toBlocks and toMeta are pure functions.
 */
import {SECRET} from './pdf-blocks.js';

/** Runs after vendor/defuddle.js. Returns {title, author, published, site, description, items: [{kind, text}]}. */
export function readWithDefuddle() {
    const TAGS = 'h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,td,th,dt,dd,figcaption';
    const {content, title, author, published, site, description} = new self.Defuddle(document).parse();
    const squash = text => text.replace(/\s+/g, ' ').trim();
    // Text the user is typing (a draft, a chat question not sent yet) is never captured.
    const typed = [...document.querySelectorAll('[contenteditable]:not([contenteditable="false"]),[role="textbox"]')].map(el => squash(el.textContent));
    const page = new DOMParser().parseFromString(content || '', 'text/html');
    for (const br of page.querySelectorAll('br')) br.replaceWith('\n');
    for (const math of page.querySelectorAll('math[data-latex]')) math.replaceWith(math.dataset.latex);
    const items = [...page.querySelectorAll(TAGS)]
        .filter(el => !el.parentElement.closest(TAGS))            // a nested element is part of its outer one
        .map(el => ({
            kind: el.localName,
            text: el.localName === 'pre' ? el.textContent.trim() : squash(el.textContent)
        }))
        .filter(item => item.text && !typed.some(text => text.includes(squash(item.text))));
    return {title, author, published, site, description, items};
}

/**
 * Shift + C on a chat site: scroll through the chat with personal/chat-scroll.js, so the site loads it.
 * Returns true when it reached the end, false when it was interrupted, null without that add-on.
 */
export async function loadWholeChat() {
    if (!globalThis.__veritasLoadChat) return null;
    // The chat is the widest tall scrolling area (the list of chats beside it scrolls too).
    const [area = document.scrollingElement] = [...document.querySelectorAll('body *')]
        .filter(el => el.clientHeight > innerHeight / 2 && el.scrollHeight > el.clientHeight + 50
            && /auto|scroll/.test(getComputedStyle(el).overflowY))
        .sort((a, b) => b.clientWidth - a.clientWidth);
    return globalThis.__veritasLoadChat({area, windows: [], look: () => [area.textContent.length]});
}

/** Items -> blocks like capture.js makes, with the same limits. */
export function toBlocks(items, {perBlock = 2500, total = 600000, maxBlocks = 5000} = {}) {
    const blocks = [];
    let heading = '', chars = 0;
    for (const {kind, text} of items) {
        if (SECRET.test(text)) continue;
        if (/^h[1-6]$/.test(kind)) heading = text.slice(0, 300);
        for (let rest = text; rest;) {
            const space = rest.length > perBlock ? rest.lastIndexOf(' ', perBlock) : -1;
            const part = rest.slice(0, space > 0 ? space : perBlock);
            if (chars + part.length > total || blocks.length >= maxBlocks) return {blocks, truncated: true};
            // defuddle does not say where the text was: source.js searches the body for it.
            blocks.push({id: 'b' + blocks.length, kind, heading, text: part, selector: 'body'});
            chars += part.length;
            rest = rest.slice(part.length).trim();
        }
    }
    return {blocks, truncated: false};
}

export function toMeta({author, published, site, description}) {
    const safe = text => !text || SECRET.test(text) ? '' : text.slice(0, 500);
    return {author: safe(author), published: safe(published), site: safe(site), description: safe(description), reader: 'defuddle'};
}
