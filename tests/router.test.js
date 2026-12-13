import test from 'node:test';
import assert from 'node:assert/strict';
import {routePage} from '../extension/router.js';

const kind = url => routePage(url).kind;

test('normal pages are web', () => {
    assert.equal(kind('https://example.com/article'), 'web');
    assert.equal(kind('http://example.com/'), 'web');
    assert.equal(kind('https://arxiv.org/abs/2006.11239'), 'web');
    assert.equal(kind('https://arxiv.org/html/2006.11239'), 'web');
});

test('PDF files are pdf, even with query or capitals', () => {
    assert.equal(kind('https://example.com/paper.pdf'), 'pdf');
    assert.equal(kind('https://example.com/Paper.PDF?download=1'), 'pdf');
});

test('arXiv PDF links have no .pdf ending but are pdf', () => {
    assert.equal(kind('https://arxiv.org/pdf/2006.11239'), 'pdf');
    assert.equal(kind('https://arxiv.org/pdf/2006.11239v2'), 'pdf');
    assert.equal(kind('https://export.arxiv.org/pdf/2006.11239'), 'pdf');
});

test('lookalikes stay web', () => {
    assert.equal(kind('https://notarxiv.org/pdf/1'), 'web');
    assert.equal(kind('https://example.com/pdf-guide'), 'web');
    assert.equal(kind('https://example.com/view?file=a.pdf'), 'web');
});

test('non-web addresses are unsupported', () => {
    for (const url of ['chrome://extensions', 'file:///home/a.pdf', 'about:blank', 'not a url', '']) {
        assert.equal(kind(url), 'unsupported', url);
    }
});

test('every non-web route explains itself', () => {
    assert.ok(routePage('https://a.org/x.pdf').why.length > 0);
    assert.ok(routePage('chrome://x').why.length > 0);
});

