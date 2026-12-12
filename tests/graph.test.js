import test from 'node:test';
import assert from 'node:assert/strict';
import {laneLayout} from '../extension/model.js';

const n = (id, parent, t) => ({id, parent, created: `2026-01-01T00:00:${String(t).padStart(2, '0')}Z`});
// a -> b -> c ; a -> d -> e ; a -> f ; second root g (newer activity first)
const tree = [n('a', null, 1), n('b', 'a', 2), n('c', 'b', 3), n('d', 'a', 4), n('e', 'd', 5), n('f', 'a', 6), n('g', null, 7)];
const at = (L, id) => L.rows.find(r => r.id === id);

test('pre-order rows, newest root first', () => {
    const L = laneLayout(tree);
    assert.deepEqual(L.rows.map(r => r.id), ['g', 'a', 'b', 'c', 'd', 'e', 'f']);
    assert.deepEqual(L.rows.map(r => r.row), [0, 1, 2, 3, 4, 5, 6]);
});

test('first child continues the lane, siblings branch to free lanes', () => {
    const L = laneLayout(tree);
    assert.equal(at(L, 'b').lane, at(L, 'a').lane);
    assert.notEqual(at(L, 'd').lane, at(L, 'a').lane);
    assert.notEqual(at(L, 'f').lane, at(L, 'd').lane);
    assert.equal(L.lanes, 3);
});

test('no edge passes through another node on its lane', () => {
    const L = laneLayout(tree);
    for (const e of L.edges) {
        for (const r of L.rows) {
            if (r.row > e.fromRow && r.row < e.toRow) assert.notEqual(r.lane, e.toLane, `${e.from}->${e.to} crosses ${r.id}`);
        }
    }
});

test('random forests never cross nodes and use few lanes', () => {
    let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let k = 0; k < 200; k++) {
        const list = [];
        for (let i = 0; i < 40; i++) list.push(n('n' + i, i && rnd() < 0.85 ? 'n' + Math.floor(rnd() * i) : null, i % 60));
        const L = laneLayout(list);
        assert.equal(L.rows.length, 40);
        for (const e of L.edges) for (const r of L.rows)
            if (r.row > e.fromRow && r.row < e.toRow) assert.notEqual(r.lane, e.toLane);
    }
});

test('collapsing hides descendants and counts them', () => {
    const L = laneLayout(tree, new Set(['a']));
    assert.deepEqual(L.rows.map(r => r.id), ['g', 'a']);
    assert.equal(at(L, 'a').hidden, 5);
    assert.equal(at(L, 'a').children, 3);
    assert.equal(L.edges.length, 0);
});

test('orphans (missing parent) become roots instead of vanishing', () => {
    const L = laneLayout([n('x', 'gone', 1), n('y', 'x', 2)]);
    assert.deepEqual(L.rows.map(r => r.id), ['x', 'y']);
});
