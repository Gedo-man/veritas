import test from 'node:test';
import assert from 'node:assert/strict';
import {pdfHash} from '../extension/source.js';

const blocks = [
    {id: 'b0', page: 1, text: 'We propose a new simple network architecture.'},
    {id: 'b1', page: 2, text: 'Results - 50% better, and more words here'},
    {id: 'b2', page: 9, text: 'Network'}
];

test('PDF jump uses the page and the first words, safely encoded', () => {
    assert.equal(pdfHash(blocks[1], blocks), '#page=2:~:text=Results%20%2D%2050%25%20better%2C%20and%20more');
});

test('words that appear earlier in the PDF fall back to the page only', () => {
    assert.equal(pdfHash(blocks[2], blocks), '#page=9');
});

test('works for a saved conversation without a capture', () => {
    assert.equal(pdfHash(blocks[2]), '#page=9:~:text=Network');
});
