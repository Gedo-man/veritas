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
const {parts, edit, refresh, fingerprint, forPrompt, withNote} = await import('../extension/source-summary.js');
const {buildPayload} = await import('../extension/model.js');

const page = (texts, link = 'https://e.org/a') => sources.save(link, {title: 'T', complete: true, blocks: texts.map(text => ({text, kind: 'p'}))});

test('parts: one line per block, split only between blocks', () => {
    const blocks = ['aaaa', 'bbbb', 'cccc'].map(text => ({text}));
    assert.deepEqual(parts(blocks), ['aaaa\nbbbb\ncccc']);
    assert.deepEqual(parts(blocks, 10), ['aaaa\nbbbb', 'cccc']);
    assert.deepEqual(parts([]), []);
});

test('edit keeps the hash and the length limit', () => {
    assert.deepEqual(edit({hash: 'h', text: 'old'}, 'mine'), {hash: 'h', text: 'mine'});
    assert.deepEqual(edit(undefined, 'mine'), {hash: '', text: 'mine'});
    assert.equal(edit(undefined, 'x'.repeat(5000)).text.length, 4000);
});

test('refresh: one call per capture, reused while the text is the same', async () => {
    sent.length = 0;
    await page(['First block.', 'Second block.']);
    const s = await refresh('https://e.org/a', 'mock');
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], {message: 'summarize-source', provider: 'mock', title: 'T', text: 'First block.\nSecond block.', previous: ''});
    assert.equal(s.text, 'S1');
    await page(['First block.', 'Second block.']);              // same text again: kept, no call
    assert.equal((await refresh('https://e.org/a', 'mock')).text, 'S1');
    assert.equal(sent.length, 1);
    const saved = await sources.get('https://e.org/a');
    assert.equal(saved.summary.hash, await fingerprint(saved));
});

test('refresh: changed text or a saved edit rewrites it, with the old summary as context', async () => {
    sent.length = 0;
    const link = 'https://e.org/edit';
    await page(['One.'], link);
    await refresh(link, 'mock');
    await sources.setSummary(link, edit((await sources.get(link)).summary, 'My notes'));
    let s = await refresh(link, 'mock', true);                  // Save: rewritten at once
    assert.equal(sent.at(-1).previous, 'My notes');
    assert.equal(s.text, 'S2');
    await page(['One.', 'Two.'], link);                          // the page changed: rewritten
    s = await refresh(link, 'mock');
    assert.deepEqual([sent.length, sent.at(-1).previous, sent.at(-1).text, s.text], [3, 'S2', 'One.\nTwo.', 'S3']);
    assert.equal(s.newer, undefined);
});

test('My note: kept word for word through rewrites, and sent after the summary', async () => {
    const link = 'https://e.org/note';
    await page(['Alpha.'], link);
    await refresh(link, 'mock');
    await sources.setSummary(link, withNote((await sources.get(link)).summary, '  Check the 2019 erratum.  '));
    await page(['Alpha.', 'Beta.'], link);
    const s = await refresh(link, 'mock');                      // page changed: summary redone, note untouched
    assert.equal(s.note, 'Check the 2019 erratum.');
    assert.ok(!sent.at(-1).previous.includes('erratum'));       // the model never sees the note
    assert.equal(forPrompt(s), s.text + '\n\nMy note on the summary:\nCheck the 2019 erratum.');
    assert.equal(withNote(s, ' ').note, undefined);             // empty note removes it
});

test('forPrompt fits summary and note in 4000 characters, note kept whole', () => {
    assert.equal(forPrompt(undefined), '');
    assert.equal(forPrompt({text: 'S'}), 'S');
    const p = forPrompt({text: 'x'.repeat(4000), note: 'n'.repeat(1000)});
    assert.equal(p.length, 4000);
    assert.ok(p.endsWith('My note on the summary:\n' + 'n'.repeat(1000)));
    assert.equal(withNote({}, 'n'.repeat(2000)).note.length, 1000);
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
    assert.deepEqual(sent.map(m => m.previous), ['', '', '']);      // no old summary yet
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
