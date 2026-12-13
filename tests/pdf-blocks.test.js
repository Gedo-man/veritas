import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBlocks} from '../extension/pdf-blocks.js';

// One line of text as a single piece. Defaults: left margin 72, font height 10.
const line = (y, str, o = {}) => ({str, x: o.x ?? 72, y, w: str.length * 5, h: o.h ?? 10});
const page = (...items) => [{page: 1, items}];
const texts = blocks => blocks.map(b => b.text);

test('lines of one paragraph are joined', () => {
    const b = buildBlocks(page(line(700, 'A first'), line(688, 'line of text'), line(676, 'and a third.')));
    assert.deepEqual(texts(b), ['A first line of text and a third.']);
});

test('a bigger vertical gap starts a new paragraph', () => {
    const b = buildBlocks(page(
        line(700, 'one'), line(688, 'two'), line(676, 'three'),
        line(652, 'four'), line(640, 'five'), line(628, 'six')));
    assert.deepEqual(texts(b), ['one two three', 'four five six']);
});

test('a first-line indent starts a new paragraph even without a gap', () => {
    const b = buildBlocks(page(
        line(700, 'one', {x: 90}), line(688, 'two'), line(676, 'three'),
        line(664, 'four', {x: 90}), line(652, 'five'), line(640, 'six')));
    assert.deepEqual(texts(b), ['one two three', 'four five six']);
});

test('words split by a hyphen at the line end are repaired', () => {
    const b = buildBlocks(page(line(700, 'the informa-'), line(688, 'tion is here')));
    assert.deepEqual(texts(b), ['the information is here']);
});

test('a hyphen before a capital letter is kept', () => {
    const b = buildBlocks(page(line(700, 'the well-'), line(688, 'Known fact')));
    assert.deepEqual(texts(b), ['the well- Known fact']);
});

test('bigger text is a heading and labels the paragraphs after it', () => {
    const b = buildBlocks(page(
        line(720, 'Method', {h: 14}),
        line(700, 'body one'), line(688, 'body two'), line(676, 'body three')));
    assert.deepEqual(b.map(x => [x.kind, x.text, x.heading]), [
        ['h', 'Method', 'Method'],
        ['p', 'body one body two body three', 'Method']]);
});

test('ligatures are expanded, math symbols are untouched', () => {
    const b = buildBlocks(page(line(700, '\uFB01nd \u211D\u00B2 and e\uFB03cient')));
    assert.deepEqual(texts(b), ['find \u211D\u00B2 and efficient']);
});

test('page numbers are dropped', () => {
    const b = buildBlocks([{page: 1, items: [
        line(700, 'one'), line(688, 'two'), line(676, 'three'), line(40, '12')]}]);
    assert.deepEqual(texts(b), ['one two three']);
});

test('jumping up the page (next column) starts a new paragraph', () => {
    const b = buildBlocks(page(
        line(300, 'col1 a'), line(288, 'col1 b'), line(276, 'col1 c'),
        line(700, 'col2 a', {x: 320}), line(688, 'col2 b', {x: 320}), line(676, 'col2 c', {x: 320})));
    assert.deepEqual(texts(b), ['col1 a col1 b col1 c', 'col2 a col2 b col2 c']);
});

test('a superscript stays on its line and pieces get spaces only where there is a gap', () => {
    const b = buildBlocks(page(
        {str: 'x', x: 72, y: 700, w: 5, h: 10}, {str: '2', x: 77, y: 704, w: 3.5, h: 7},
        {str: 'is', x: 90, y: 700, w: 10, h: 10}));
    assert.deepEqual(texts(b), ['x2 is']);
});

test('each block remembers its page; paragraphs do not cross pages', () => {
    const b = buildBlocks([
        {page: 1, items: [line(700, 'end of page one')]},
        {page: 2, items: [line(700, 'start of page two')]}]);
    assert.deepEqual(b.map(x => [x.page, x.text]), [[1, 'end of page one'], [2, 'start of page two']]);
});

test('limits stop the output', () => {
    const items = [];                    // 10 paragraphs of 3 lines each
    for (let i = 0; i < 10; i++) for (let k = 0; k < 3; k++) items.push(line(700 - i * 60 - k * 12, `p${i} l${k}`));
    assert.equal(buildBlocks(page(...items), {maxBlocks: 3}).length, 3);
    assert.equal(buildBlocks(page(line(700, 'x'.repeat(50))), {perBlock: 10})[0].text.length, 10);
});

test('empty input gives no blocks', () => {
    assert.deepEqual(buildBlocks([]), []);
    assert.deepEqual(buildBlocks([{page: 1, items: []}]), []);
});
