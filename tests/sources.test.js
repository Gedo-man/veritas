import test from 'node:test';
import assert from 'node:assert/strict';

const area = () => {
    const state = {};
    return {
        get: async k => k === null ? structuredClone(state) : {[k]: structuredClone(state[k])},
        set: async x => { Object.assign(state, structuredClone(x)); },
        remove: async k => { for (const key of [k].flat()) delete state[key]; },
        state
    };
};
const session = area(), local = area();
globalThis.chrome = {storage: {session, local}};
const sources = await import('../extension/sources.js');
const {identify, reconcile, KEPT_OLD, hasChatId, PREFIX} = sources;

const read = async (texts, complete = true) => ({link: 'l', complete, blocks: await identify(texts.map(text => ({text, kind: 'p'})))});
const texts = result => result.source.blocks.map(b => b.text);
const keys = storage => Object.keys(storage.state).filter(k => k.startsWith(PREFIX));

test('a first read is kept as it is, with order', async () => {
    const r = reconcile(null, await read(['a', 'b']));
    assert.deepEqual(texts(r), ['a', 'b']);
    assert.deepEqual(r.source.blocks.map(b => b.order), [0, 1]);
    assert.deepEqual([r.added, r.removed, r.warning], [2, 0, undefined]);
});

test('the same text gets the same id; repeated text gets distinct ids; spacing does not matter', async () => {
    const [a, b, c] = await identify([{text: 'Same  text'}, {text: 'Same text'}, {text: 'Other'}]);
    assert.notEqual(a.id, b.id);
    assert.equal(a.id.length, 16);
    const [again] = await identify([{text: ' Same text '}]);
    assert.equal(again.id, a.id);
    assert.notEqual(c.id, a.id);
});

test('a complete read keeps the same blocks, adds new ones, removes missing ones, in the order read', async () => {
    const old = reconcile(null, await read(['a', 'b', 'c', 'd'])).source;
    const r = reconcile(old, await read(['e', 'd', 'c', 'b']));
    assert.deepEqual(texts(r), ['e', 'd', 'c', 'b']);
    assert.deepEqual([r.added, r.removed], [1, 1]);
    assert.equal(r.source.blocks.find(b => b.text === 'b').id, old.blocks.find(b => b.text === 'b').id);
});

test('a complete read that would remove more than half keeps the old source', async () => {
    const old = reconcile(null, await read(['a', 'b', 'c', 'd'])).source;
    const r = reconcile(old, await read(['a', 'x']));
    assert.equal(r.source, old);
    assert.equal(r.warning, KEPT_OLD);
    assert.equal(reconcile(old, await read(['a', 'b'])).warning, undefined);   // exactly half is allowed
});

test('a partial read never removes; new blocks go after their neighbour from the read', async () => {
    const old = reconcile(null, await read(['a', 'b', 'c'])).source;
    const r = reconcile(old, await read(['b', 'new', 'c'], false));
    assert.deepEqual(texts(r), ['a', 'b', 'new', 'c']);
    assert.deepEqual([r.added, r.removed], [1, 0]);
    assert.deepEqual(texts(reconcile(r.source, await read(['x'], false))), ['a', 'b', 'new', 'c', 'x']);
    assert.deepEqual(texts(reconcile(r.source, await read(['older', 'a'], false))), ['older', 'a', 'b', 'new', 'c']);
});

test('save merges into the stored source; remove and removeAll delete it', async () => {
    const link = 'https://study.example/a';
    assert.equal((await sources.save(link, {title: 'A', complete: true, blocks: [{text: 'one'}, {text: 'two'}]})).added, 2);
    const r = await sources.save(link, {complete: false, blocks: [{text: 'three'}]});
    assert.equal(sources.describe(r), 'Captured: 1 new, 0 removed');
    assert.deepEqual((await sources.get(link)).blocks.map(b => b.text), ['one', 'two', 'three']);
    assert.equal((await sources.get(link)).title, 'A');
    await sources.remove(link);
    assert.equal(await sources.get(link), null);
    await local.set({'capture:page:old': {}});
    await sources.save(link, {complete: true, blocks: [{text: 'x'}]});
    await sources.removeAll();
    assert.deepEqual(Object.keys(local.state), []);
});

test('each chat address has its own source; a chat without one is kept only for now', async () => {
    const a = 'https://chatgpt.com/c/aaa', b = 'https://chatgpt.com/c/bbb';
    await sources.save(a, {complete: true, blocks: [{text: 'chat A', role: 'user'}]});
    await sources.save(b, {complete: true, blocks: [{text: 'chat B', role: 'user'}]});
    assert.equal((await sources.get(a)).blocks[0].text, 'chat A');
    assert.equal((await sources.get(b)).blocks[0].role, 'user');
    await sources.save('https://chatgpt.com/', {complete: true, blocks: [{text: 'temporary'}]});
    assert.equal(keys(session).length, 1);
    assert.equal(keys(local).length, 2);
    await sources.removeAll();
});

test('"don\'t save" mode keeps only the latest source, in the session', async () => {
    await session.set({dbUnsavedSession: true});
    await sources.save('https://study.example/1', {complete: true, blocks: [{text: 'one'}]});
    await sources.save('https://study.example/2', {complete: true, blocks: [{text: 'two'}]});
    assert.deepEqual(keys(local), []);
    assert.equal(keys(session).length, 1);
    assert.equal(await sources.get('https://study.example/1'), null);
    assert.equal((await sources.get('https://study.example/2')).blocks[0].text, 'two');
    await session.set({dbUnsavedSession: false});
    await sources.removeAll();
});

test('only addresses that name one chat have a chat id', () => {
    for (const u of ['https://chatgpt.com/c/6a-b', 'https://chatgpt.com/g/g-p-1-name/c/6a-b', 'https://claude.ai/chat/x-1', 'https://gemini.google.com/app/1f', 'https://gemini.google.com/u/1/app/1f', 'https://chatgpt.com/c/6a-b?model=x']) {
        assert.equal(hasChatId(u), true, u);
    }
    for (const u of ['https://chatgpt.com/', 'https://chatgpt.com/?temporary-chat=true', 'https://chatgpt.com/g/g-1', 'https://claude.ai/new', 'https://gemini.google.com/app', 'https://study.example/c/1', null]) {
        assert.equal(hasChatId(u), false, String(u));
    }
});
