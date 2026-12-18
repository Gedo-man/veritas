import test from 'node:test';
import assert from 'node:assert/strict';
import {capturePage} from '../extension/capture.js';
import {el, setArticle} from './fake-page.js';

const long = name => `${name} is a full sentence that is long enough to count as real article text, not as a label or a menu.`;
const read = (...children) => { setArticle(...children); return capturePage().blocks; };
const texts = blocks => blocks.map(b => b.text);

test('text in plain divs is read in order, once, with its heading', () => {
    const blocks = read(el('article', {},
        el('h1', {}, 'Title'),
        el('div', {}, 'Loose ', el('em', {}, 'styled '), 'text with ', el('code', {}, 'x = 1'), '.'),
        el('p', {}, 'Tagged'),
        el('div', {}, el('div', {}, 'Before', el('p', {}, 'Inside'), 'After'))));
    assert.deepEqual(blocks.map(b => [b.kind, b.text]), [['h1', 'Title'], ['p', 'Loose styled text with x = 1.'],
        ['p', 'Tagged'], ['p', 'Before'], ['p', 'Inside'], ['p', 'After']]);
    assert.ok(blocks.every(b => b.heading === 'Title'));
    assert.equal(blocks[1].selector, 'body > article:nth-child(1) > div:nth-child(2)');
});

test('double line breaks start a new paragraph, a single one does not', () => {
    assert.deepEqual(texts(read(el('article', {}, el('div', {}, 'One', el('br'), 'line', el('br'), el('br'), 'Two')))), ['One line', 'Two']);
});

test('menus, forms, hidden text and secrets stay out', () => {
    assert.deepEqual(texts(read(el('article', {},
        el('nav', {}, el('div', {}, 'Menu')), el('form', {}, el('div', {}, 'Form')), el('div', {display: 'none'}, 'Hidden'),
        el('video', {}, 'Your browser cannot play this'), el('div', {}, el('svg', {}, el('title', {}, 'Share'))),
        el('div', {}, 'Text ', el('span', {'aria-hidden': 'true'}, 'icon'), 'here'),
        el('div', {}, 'password: hunter2'), el('div', {}, el('a', {}, 'Related story'))))), ['Text here']);
});

test('an unmarked article is found without the text around it', () => {
    const blocks = read(
        el('div', {}, el('div', {}, 'Site name'), el('div', {}, 'Subscribe to our newsletter today, it is free')),
        el('div', {}, el('h1', {}, 'Title'), el('div', {}, el('div', {}, long('First')), el('div', {}, long('Second')))));
    assert.deepEqual(texts(blocks), ['Title', long('First'), long('Second')]);
});

test('a small teaser marked as article does not hide the real text', () => {
    const blocks = read(el('article', {}, 'Teaser'), el('div', {}, el('div', {}, long('First')), el('div', {}, long('Second'))));
    assert.deepEqual(texts(blocks), [long('First'), long('Second')]);
});

test('very long loose text is split, not cut off', () => {
    const text = Array.from({length: 1500}, (_, i) => 'word' + i).join(' ');
    const blocks = read(el('article', {}, el('div', {}, text)));
    assert.ok(blocks.length > 1 && blocks.every(b => b.text.length <= 2500));
    assert.equal(texts(blocks).join(' '), text);
});

test('a table cell holding a whole essay keeps its paragraphs, and nothing is cut off', () => {
    const paragraph = i => Array.from({length: 120}, (_, j) => `w${i}x${j}`).join(' ');
    const essay = [];
    for (let i = 0; i < 40; i++) essay.push(paragraph(i), el('br'), el('br'));
    const blocks = read(el('table', {}, el('tr', {}, el('td', {}, 'Menu'), el('td', {}, el('font', {}, ...essay)))));
    assert.deepEqual(texts(blocks), Array.from({length: 40}, (_, i) => paragraph(i)));
});

test('a short table cell is still one block', () => {
    const blocks = read(el('article', {}, el('table', {}, el('tr', {}, el('td', {}, 'One ', el('br'), 'cell')))));
    assert.deepEqual(blocks.map(b => [b.kind, b.text]), [['td', 'One cell']]);
});

test('a very long tagged block is split, not cut off', () => {
    const text = Array.from({length: 1500}, (_, i) => 'word' + i).join(' ');
    const blocks = read(el('article', {}, el('p', {}, text)));
    assert.ok(blocks.length > 1 && blocks.every(b => b.text.length <= 2500 && b.kind === 'p'));
    assert.equal(texts(blocks).join(' '), text);
});

test('clutter inside the article (share bar, related posts, ads) stays out', () => {
    const blocks = read(el('article', {},
        el('h1', {}, 'Title'), el('p', {}, long('First')), el('p', {}, long('More')), el('p', {}, long('Last')),
        el('div', {class: 'share-buttons'}, el('p', {}, 'Share on social media')),
        el('div', {id: 'relatedPosts'}, el('p', {}, long('Related'))),
        el('div', {role: 'complementary'}, el('p', {}, 'Aside')),
        el('div', {class: 'ad'}, el('p', {}, 'Buy now')),
        el('div', {class: 'shared-content'}, el('p', {}, long('Second')))));
    assert.deepEqual(texts(blocks), ['Title', long('First'), long('More'), long('Last'), long('Second')]);
});

test('a clutter word that marks much of the page is the content, not clutter', () => {
    const story = i => el('div', {class: 'promo-card'}, el('h2', {}, 'Story ' + i), el('p', {}, long('Teaser ' + i)));
    const blocks = read(el('main', {}, story(1), story(2), story(3)));
    assert.equal(blocks.length, 6);
});

test('capturePage does not depend on anything outside itself', () => {
    setArticle(el('article', {}, el('div', {}, 'Text')));
    assert.deepEqual(texts(new Function('return ' + capturePage)()().blocks), ['Text']);
});
