import test from 'node:test';
import assert from 'node:assert/strict';
import {toBlocks, toMeta} from '../extension/defuddle-reader.js';

const p = text => ({kind: 'p', text});

test('blocks have ids, the heading above them and a selector', () => {
    const {blocks, truncated} = toBlocks([p('Intro'), {kind: 'h2', text: 'Method'}, p('Details')]);
    assert.deepEqual(blocks, [
        {id: 'b0', kind: 'p', heading: '', text: 'Intro', selector: 'body'},
        {id: 'b1', kind: 'h2', heading: 'Method', text: 'Method', selector: 'body'},
        {id: 'b2', kind: 'p', heading: 'Method', text: 'Details', selector: 'body'}
    ]);
    assert.equal(truncated, false);
});

test('long text is split between words and nothing is lost', () => {
    const text = 'some words '.repeat(600).trim();
    const {blocks} = toBlocks([p(text)]);
    assert.equal(blocks.length, 3);
    assert.ok(blocks.every(b => b.text.length <= 2500));
    assert.equal(blocks.map(b => b.text).join(' '), text);
    assert.deepEqual(toBlocks([p('x'.repeat(12))], {perBlock: 5}).blocks.map(b => b.text.length), [5, 5, 2]);
});

test('text that looks like a secret is left out, also in the page details', () => {
    assert.deepEqual(toBlocks([p('password: hunter2'), p('Safe')]).blocks.map(b => b.text), ['Safe']);
    assert.deepEqual(toMeta({author: 'Ada', description: 'api_key=abc'}),
        {author: 'Ada', published: '', site: '', description: '', reader: 'defuddle'});
});

test('stops at the limits and says so', () => {
    const items = [p('aaaa'), p('bbbb'), p('cccc')];
    const texts = limits => { const r = toBlocks(items, limits); return [r.blocks.map(b => b.text), r.truncated]; };
    assert.deepEqual(texts({total: 8}), [['aaaa', 'bbbb'], true]);
    assert.deepEqual(texts({maxBlocks: 1}), [['aaaa'], true]);
    assert.deepEqual(texts({total: 12, maxBlocks: 3}), [['aaaa', 'bbbb', 'cccc'], false]);
});
