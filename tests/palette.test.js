import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = f => readFileSync(new URL('../extension/' + f, import.meta.url), 'utf8');
const value = (text, name) => [...text.matchAll(new RegExp('--' + name + ':\\s*(#[0-9a-f]+)', 'gi'))].map(m => m[1].toLowerCase());

test('the side panel and the page popup use the same black, white and blue', () => {
    const panel = read('panel.css'), popup = read('selection-ui.js');
    for (const name of ['bg', 'fg', 'accent', 'accent-fg']) assert.deepEqual(value(panel, name), value(popup, name), name);
    assert.deepEqual(value(panel, 'accent'), ['#2563eb']);                    // one blue, light and dark
    assert.deepEqual(value(panel, 'bg'), ['#fff', '#000']);
    assert.doesNotMatch(panel, /#e00000|#ef4444|#eab308|#d97706|\bCanvas(Text)?\b/);   // no other accents, no system black
});
