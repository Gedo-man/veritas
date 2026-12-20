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
const sent = [];
let reply = body => ({summary: 'S' + sent.length});
globalThis.chrome = {
    storage: {session: area(), local: area()},
    runtime: {sendNativeMessage: async (host, body) => { sent.push(body); return reply(body); }}
};
const sources = await import('../extension/sources.js');
const {parts, step, withNew, choose, edit, refresh, fingerprint} = await import('../extension/source-summary.js');
const {buildPayload} = await import('../extension/model.js');

const page = (texts, link = 'https://e.org/a') => sources.save(link, {title: 'T', complete: true, blocks: texts.map(text => ({text, kind: 'p'}))});

test('parts: one line per block, split only between blocks', () => {
    const blocks = ['aaaa', 'bbbb', 'cccc'].map(text => ({text}));
    assert.deepEqual(parts(blocks), ['aaaa\nbbbb\ncccc']);
    assert.deepEqual(parts(blocks, 10), ['aaaa\nbbbb', 'cccc']);
    assert.deepEqual(parts([]), []);
});

test('step / withNew / choose: reuse, replace, or offer when the user edited', () => {
    assert.equal(step(undefined, 'h1'), 'replace');
    const made = withNew(undefined, 'h1', 'auto');
    assert.deepEqual(made, {hash: 'h1', text: 'auto', edited: false});
    assert.equal(step(made, 'h1'), 'keep');
    assert.deepEqual(withNew(made, 'h2', 'auto2'), {hash: 'h2', text: 'auto2', edited: false});
    const mine = edit(made, 'mine');
    assert.equal(step(mine, 'h2'), 'offer');
    const both = withNew(mine, 'h2', 'auto2');
    assert.deepEqual(both, {hash: 'h1', text: 'mine', edited: true, newer: {hash: 'h2', text: 'auto2'}});
    assert.equal(step(both, 'h2'), 'keep');               // asked once, not again for the same text
    assert.deepEqual(choose(both, true), {hash: 'h2', text: 'auto2', edited: false});
    assert.deepEqual(choose(both, false), {hash: 'h2', text: 'mine', edited: true});
    assert.equal(edit(undefined, 'x'.repeat(5000)).text.length, 4000);
});

test('refresh: one call per capture, reused while the text is the same', async () => {
    sent.length = 0;
    await page(['First block.', 'Second block.']);
    const s = await refresh('https://e.org/a', 'mock');
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], {message: 'summarize-source', provider: 'mock', title: 'T', text: 'First block.\nSecond block.'});
    assert.equal(s.text, 'S1');
    await page(['First block.', 'Second block.']);              // same text again: kept, no call
    assert.equal((await refresh('https://e.org/a', 'mock')).text, 'S1');
    assert.equal(sent.length, 1);
    const saved = await sources.get('https://e.org/a');
    assert.equal(saved.summary.hash, await fingerprint(saved));
});

test('refresh: an edited summary is kept and the new one is offered', async () => {
    sent.length = 0;
    await page(['One.'], 'https://e.org/edit');
    await refresh('https://e.org/edit', 'mock');
    await sources.setSummary('https://e.org/edit', edit((await sources.get('https://e.org/edit')).summary, 'My notes'));
    await page(['One.', 'Two.'], 'https://e.org/edit');
    const s = await refresh('https://e.org/edit', 'mock');
    assert.equal(s.text, 'My notes');
    assert.equal(s.newer.text, 'S2');
});

test('refresh: a big source is summarized by part, then merged', async () => {
    sent.length = 0;
    const big = Array.from({length: 40}, (_, i) => `Block ${i} ` + 'x'.repeat(2400));   // ~96,000 characters
    await page(big, 'https://e.org/big');
    const s = await refresh('https://e.org/big', 'gemini');
    assert.equal(sent.length, 3);                               // 2 parts + 1 merge
    assert.ok(sent.slice(0, 2).every(m => m.text.length <= 60000));
    assert.ok(sent[1].text.startsWith('Block 24 '));
    assert.equal(sent[2].text, 'Part 1:\nS1\n\nPart 2:\nS2');
    assert.equal(s.text, 'S3');
});

test('refresh: a failed call stores nothing', async () => {
    sent.length = 0;
    reply = () => ({error: 'quota'});
    await page(['New text.'], 'https://e.org/fail');
    await assert.rejects(refresh('https://e.org/fail', 'gemini'), /quota/);
    assert.equal((await sources.get('https://e.org/fail')).summary, undefined);
    reply = () => ({summary: 'S' + sent.length});
});

test('the source summary goes in the request as its own field', () => {
    const body = buildPayload({provider: 'mock', question: 'q', anchor: null, nearby: [], nodes: {}, parent: null, sourceSummary: 'Page is about X.'});
    assert.equal(body.context.source_summary, 'Page is about X.');
    assert.equal(buildPayload({provider: 'mock', question: 'q', anchor: null, nearby: [], nodes: {}, parent: null}).context.source_summary, '');
});
