import test from 'node:test';
import assert from 'node:assert/strict';

const area = () => {
    const state = {};
    return {
        get: async k => ({[k]: structuredClone(state[k])}),
        set: async x => { Object.assign(state, structuredClone(x)); },
        remove: async k => { for (const key of [k].flat()) delete state[key]; },
        state
    };
};
const session = area(), local = area();
globalThis.chrome = {storage: {session, local}};
const {hasChatId, saveCapture, loadCapture, deleteCapture, captureKey, PREFIX} = await import('../extension/captures.js');

const snap = text => ({url: 'u', anchor: {kind: 'selection', text: 'picked'}, blocks: [{id: 'b0', text}]});

test('each chat address keeps its own capture, without the selection', async () => {
    const a = 'https://chatgpt.com/c/aaa', b = 'https://chatgpt.com/c/bbb';
    assert.equal(await saveCapture(a, snap('chat A')), true);
    assert.equal(await saveCapture(b, snap('chat B')), true);
    assert.equal((await loadCapture(a)).snapshot.blocks[0].text, 'chat A');
    assert.equal((await loadCapture(b)).snapshot.blocks[0].text, 'chat B');
    assert.equal((await loadCapture(a)).snapshot.anchor, null);
    assert.ok((await captureKey(a)).startsWith(PREFIX));
    assert.equal(await loadCapture('https://claude.ai/chat/1'), null);
});

test('deleting removes only that page; "don\'t save" mode writes nothing', async () => {
    const a = 'https://claude.ai/chat/x', b = 'https://claude.ai/chat/y';
    await saveCapture(a, snap('x'));
    await saveCapture(b, snap('y'));
    await deleteCapture(a);
    assert.equal(await loadCapture(a), null);
    assert.equal((await loadCapture(b)).snapshot.blocks[0].text, 'y');
    await session.set({dbUnsavedSession: true});
    assert.equal(await saveCapture('https://gemini.google.com/app/z', snap('z')), false);
    assert.equal(await loadCapture('https://gemini.google.com/app/z'), null);
    await session.set({dbUnsavedSession: false});
});

test('only addresses that name one chat have a chat id', () => {
    for (const u of ['https://chatgpt.com/c/6a-b', 'https://chatgpt.com/g/g-p-1-name/c/6a-b', 'https://claude.ai/chat/x-1', 'https://gemini.google.com/app/1f', 'https://gemini.google.com/u/1/app/1f', 'https://chatgpt.com/c/6a-b?model=x']) {
        assert.equal(hasChatId(u), true, u);
    }
    for (const u of ['https://chatgpt.com/', 'https://chatgpt.com/?temporary-chat=true', 'https://chatgpt.com/g/g-1', 'https://claude.ai/new', 'https://gemini.google.com/app', 'https://study.example/c/1', null]) {
        assert.equal(hasChatId(u), false, String(u));
    }
});

test('a chat without its own address is not saved, a normal page is', async () => {
    const home = 'https://chatgpt.com/';
    assert.equal(await saveCapture(home, {...snap('temporary'), chat: {messages: 1}}), false);
    assert.equal(await loadCapture(home), null);
    assert.equal(await saveCapture('https://study.example/a', snap('article')), true);
});
