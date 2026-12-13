// A small stand-in for a web page: only the DOM calls chat-reader.js and capture.js use.
export class El {
    constructor(localName, attrs = {}, ...children) {
        Object.assign(this, {nodeType: 1, localName, attrs, clientHeight: 0, scrollHeight: 0, parentElement: null});
        this.setChildren(children);
    }
    setChildren(children) {
        this.childNodes = children.map(c => typeof c === 'string' ? {nodeType: 3, nodeValue: c} : c);
        for (const c of this.children) c.parentElement = this;
    }
    get children() { return this.childNodes.filter(c => c.nodeType === 1); }
    get textContent() { return this.childNodes.map(c => c.nodeValue ?? c.textContent).join(''); }
    getAttribute(name) { return this.attrs[name] ?? null; }
    matches(selector) {
        return selector.split(',').some(s => {
            s = s.trim();
            if (s === '*') return true;
            const tagged = s.match(/^([a-z]+)(\[.*\])$/);
            if (tagged) return tagged[1] === this.localName && this.matches(tagged[2]);
            const attr = s.match(/^\[([\w-]+)(?:="?([^"]*)"?)?\]$/);
            if (attr) return attr[1] in this.attrs && (attr[2] === undefined || this.attrs[attr[1]] === attr[2]);
            if (s[0] === '.') return (this.attrs.class || '').split(' ').includes(s.slice(1));
            return s === this.localName;
        });
    }
    getBoundingClientRect() { return {top: this.top || 0}; }
    closest(s) { return this.matches(s) ? this : this.parentElement?.closest(s) || null; }
    contains(other) { for (let p = other; p; p = p.parentElement) if (p === this) return true; return false; }
    querySelectorAll(s) { return this.children.flatMap(c => [...(c.matches(s) ? [c] : []), ...c.querySelectorAll(s)]); }
    querySelector(s) { return this.querySelectorAll(s)[0] || null; }
}
export const el = (name, attrs, ...children) => new El(name, attrs, ...children);

export let listeners;
export function setPage(...children) {
    listeners = {};
    const body = el('body', {}, ...children);
    globalThis.document = Object.assign(body, {body, hidden: false, scrollingElement: body});
    globalThis.location = {pathname: '/c/1'};
    globalThis.getComputedStyle = e => ({overflowY: e.attrs.scroll ? 'auto' : 'visible'});
    globalThis.addEventListener = (name, f) => { listeners[name] = f; };
    globalThis.removeEventListener = name => { delete listeners[name]; };
}

// A chat that keeps only the messages near the visible part in the page. Each one is 100 high, the view 300.
// The first 10 messages are loaded only after scrolling to the top.
export function setLongChat(count, onScroll = () => {}) {
    const area = el('div', {scroll: true});
    let from = 10;
    const draw = () => {
        area.scrollHeight = (count - from) * 100;
        const start = from + Math.max(0, Math.floor(area.scrollTop / 100) - 1);
        area.setChildren(Array.from({length: Math.min(count, start + 5) - start}, (_, i) => start + i)
            .map(n => Object.assign(el('div', {'data-message-author-role': n % 2 ? 'assistant' : 'user', 'data-message-id': 'm' + n}, el('p', {}, 'text ' + n)),
                {top: (n - from) * 100 - area.scrollTop})));
    };
    Object.assign(area, {clientHeight: 300, scrollTop: (count - 10) * 100 - 300, scrollTo({top}) {
        this.scrollTop = Math.max(0, Math.min(top, this.scrollHeight - 300));
        if (this.scrollTop === 0 && from) { from = 0; this.scrollTop = 1000; }   // older messages push the view down
        draw();
        onScroll(this.scrollTop);
    }});
    draw();
    setPage(area);
    return area;
}

// An article page for capture.js. Display comes from the `display` attribute or the tag name.
const INLINE = ['a', 'span', 'em', 'strong', 'b', 'i', 'code', 'math', 'mi', 'br'];
export function setArticle(...children) {
    setPage(...children);
    Object.assign(globalThis.document, {title: 'Article'});
    globalThis.location = {href: 'https://study.example/article'};
    globalThis.NodeFilter = {SHOW_TEXT: 4};
    globalThis.getSelection = () => null;
    globalThis.getComputedStyle = e => ({display: e.attrs.display || (INLINE.includes(e.localName) ? 'inline' : 'block'), visibility: 'visible', opacity: '1'});
    globalThis.document.createTreeWalker = root => {
        const texts = [];
        const collect = e => e.childNodes.forEach(n => n.nodeType === 3 ? texts.push(Object.assign(n, {parentElement: e})) : collect(n));
        collect(root);
        return {nextNode: () => texts.shift() || null};
    };
}
