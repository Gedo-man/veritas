import test from 'node:test';
import assert from 'node:assert/strict';
import {MENU_ITEMS, setupMenu, takeMenuRequest} from '../extension/menu.js';

const store = {}, created = [], opened = [], injected = [], told = [];
let install, click;
globalThis.chrome = {
    runtime: {onInstalled: {addListener: f => { install = f; }}},
    contextMenus: {removeAll: done => { created.length = 0; done(); }, create: item => created.push(item), onClicked: {addListener: f => { click = f; }}},
    sidePanel: {open: async o => { opened.push(o.tabId); }},
    scripting: {executeScript: async o => { injected.push([o.target.tabId, ...o.files]); }},
    tabs: {sendMessage: async (id, msg) => { told.push([id, msg.type]); }},
    storage: {session: {
        get: async k => k in store ? {[k]: store[k]} : {},
        set: async o => { Object.assign(store, o); },
        remove: async k => { delete store[k]; }
    }}
};
Object.defineProperty(globalThis, 'navigator', {value: {locks: {request: async (name, run) => run()}}, configurable: true});
setupMenu();

test('items are added to the toolbar icon menu without duplicates', () => {
    install(); install();
    assert.deepEqual(created.map(i => i.id), [...MENU_ITEMS.map(i => i.id), 'ask-veritas']);
    assert.ok(created.slice(0, -1).every(i => i.contexts[0] === 'action'));
    assert.deepEqual(created.at(-1), {id: 'ask-veritas', title: 'Ask veritas', contexts: ['selection']});
});

test('"Ask veritas" on selected text opens the page popup in that tab, not the panel', async () => {
    click({menuItemId: 'ask-veritas', frameId: 0}, {id: 5});
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(injected, [[5, 'vendor/katex.min.js', 'math.js', 'selection-ui.js']]);
    assert.deepEqual(told, [[5, 'veritas-ask']]);
    assert.deepEqual(opened, []);
    click({menuItemId: 'ask-veritas', frameId: 0}, {id: 6, incognito: true});   // never in incognito
    await new Promise(r => setTimeout(r, 0));
    assert.equal(injected.length, 1);
});

test('a click opens the panel and is handed over once, to the right tab', async () => {
    click({menuItemId: 'clear-page'}, {id: 7});
    assert.deepEqual(opened, [7]);
    assert.equal(await takeMenuRequest(8), null);
    assert.equal(await takeMenuRequest(7), 'clear-page');
    assert.equal(await takeMenuRequest(7), null);
});

test('an old click is ignored', async () => {
    store.menuRequest = {action: 'clear-all', tabId: 7, at: Date.now() - 60000};
    assert.equal(await takeMenuRequest(7), null);
});
