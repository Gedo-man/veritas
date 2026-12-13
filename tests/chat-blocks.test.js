import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeOrder, withChat} from '../extension/chat-blocks.js';

const page = {url: 'https://chatgpt.com/c/1', title: 'Chat', anchor: null, blocks: [{id: 'b0', kind: 'p', text: 'generic'}]};
const message = (role, ...texts) => ({role, pieces: texts.map(text => ({kind: 'p', text, selector: 's'}))});
const texts = s => s.blocks.map(b => b.text);

test('overlapping windows join in chat order', () => {
    assert.deepEqual(mergeOrder([['a', 'b'], ['b', 'c'], ['c', 'd']]), ['a', 'b', 'c', 'd']);
});

test('a last message that stays loaded does not break the order', () => {
    assert.deepEqual(mergeOrder([['a', 'b', 'z'], ['b', 'c', 'z'], ['c', 'd', 'z']]), ['a', 'b', 'c', 'd', 'z']);
});

test('older messages go before the ones already known', () => {
    assert.deepEqual(mergeOrder([['c', 'd'], ['a', 'b', 'c']]), ['a', 'b', 'c', 'd']);
});

test('messages replace the generic blocks and keep their speaker', () => {
    const s = withChat(page, {messages: {q: message('user', 'Why?'), a: message('assistant', 'Because', 'of x')}, windows: [['q', 'a']], complete: true});
    assert.deepEqual(s.blocks.map(b => [b.id, b.role, b.message, b.text]),
        [['b0', 'user', 'q', 'Why?'], ['b1', 'assistant', 'a', 'Because'], ['b2', 'assistant', 'a', 'of x']]);
    assert.deepEqual(s.chat, {messages: 2, complete: true, top: 0});
});

test('no messages found: the generic result stays', () => {
    assert.equal(withChat(page, {messages: {}, windows: [], complete: false}), page);
    assert.equal(withChat(page, null), page);
});

test('a partial read keeps and updates earlier messages; a complete read replaces them', () => {
    const before = withChat(page, {messages: {2: message('user', 'one'), 1: message('assistant', 'two')}, windows: [['2', '1']], complete: true});
    const partial = withChat(page, {messages: {1: message('assistant', 'two, longer'), 3: message('user', 'three')}, windows: [['1', '3']], complete: false}, before);
    assert.deepEqual(texts(partial), ['one', 'two, longer', 'three']);
    assert.equal(partial.chat.complete, true);
    const complete = withChat(page, {messages: {3: message('user', 'three')}, windows: [['3']], complete: true}, before);
    assert.deepEqual(texts(complete), ['three']);
});

test('only the paragraph with a secret is dropped', () => {
    const s = withChat(page, {messages: {q: message('user', 'my password: hunter2', 'help me')}, windows: [['q']], complete: true});
    assert.deepEqual(texts(s), ['help me']);
});

test('long text is split, and over the limit the oldest messages are left out', () => {
    const chat = {messages: {a: message('user', 'x'.repeat(10)), b: message('assistant', 'y'.repeat(25))}, windows: [['a', 'b']], complete: true};
    const s = withChat(page, chat, null, {perBlock: 10, total: 30});
    assert.deepEqual(s.blocks.map(b => b.text.length), [10, 10, 5]);
    assert.equal(s.truncated, true);
});
