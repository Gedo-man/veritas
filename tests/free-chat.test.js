import test from 'node:test';
import assert from 'node:assert/strict';

const area = () => {
    const state = {};
    return {
        get: async k => ({[k]: structuredClone(state[k])}),
        set: async x => { Object.assign(state, structuredClone(x)); },
        state
    };
};
const session = area(), local = area();
globalThis.chrome = {storage: {session, local}};
Object.defineProperty(globalThis, 'navigator', {value: {locks: {request: async (name, fn) => fn()}}, configurable: true});

const {FREE_KEY, tabKey, pageKey, readTree, appendAnswer} = await import('../extension/conversation.js');
const {buildPayload} = await import('../extension/model.js');

async function ask(key, question) {
    const {data} = await readTree(key);
    const body = buildPayload({provider: 'mock', question, anchor: null, nearby: [], nodes: data.nodes, parent: data.parent});
    await appendAnswer({key, base: data.nodes, baseRevision: data.revision, body, anchor: null, parent: data.parent, result: {answer: 'A'}});
    return body.context;
}

test('tabs without a readable page share the free chat; pages keep their own key', async () => {
    for (const url of ['chrome://newtab/', 'about:blank', 'file:///a.txt', '', undefined]) {
        assert.equal(await tabKey({url}), FREE_KEY);
    }
    const url = 'https://study.example/a';
    assert.equal(await tabKey({url}), await pageKey(url));
    assert.equal(await tabKey({url: 'chrome://newtab/', incognito: true}), null);
    assert.equal(await tabKey(undefined), null);
});

test('the free chat keeps follow-ups, in session storage only, in both saving modes', async () => {
    assert.equal((await ask(FREE_KEY, 'First?')).anchor, null);
    await session.set({dbUnsavedSession: true});
    assert.deepEqual((await ask(FREE_KEY, 'Second?')).history, [{question: 'First?', answer: 'A'}]);
    await session.set({dbUnsavedSession: false});
    assert.equal(Object.keys((await readTree(FREE_KEY)).data.nodes).length, 2);
    assert.deepEqual(Object.keys(local.state), []);
});

test('a page opened afterwards starts without the free chat and is saved as before', async () => {
    const key = await tabKey({url: 'https://study.example/a'});
    assert.deepEqual((await readTree(key)).data.nodes, {});
    assert.deepEqual((await ask(key, 'Page?')).history, []);
    assert.deepEqual(Object.keys(local.state), [key]);
});
