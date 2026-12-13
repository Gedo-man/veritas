import test from 'node:test';
import assert from 'node:assert/strict';
import {MENU_ITEMS, setupMenu, takeMenuRequest} from '../extension/menu.js';

const store = {}, created = [], opened = [];
let install, click;
globalThis.chrome = {
    runtime: {onInstalled: {addListener: f => { install = f; }}},
    contextMenus: {removeAll: done => { created.length = 0; done(); }, create: item => created.push(item), onClicked: {addListener: f => { click = f; }}},
    sidePanel: {open: async o => { opened.push(o.tabId); }},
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
    assert.deepEqual(created.map(i => i.id), MENU_ITEMS.map(i => i.id));
    assert.ok(created.every(i => i.contexts[0] === 'action'));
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
