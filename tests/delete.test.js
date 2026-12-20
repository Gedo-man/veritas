import test from 'node:test';
import assert from 'node:assert/strict';
import {removeNodes, followUps} from '../extension/model.js';

// r -> a -> b, r -> c ; s (another conversation)
const n = (id, parent, anchor) => ({id, parent, anchor, question: id});
const nodes = {r: n('r', null, 'R'), a: n('a', 'r', 'R'), b: n('b', 'a', 'R'), c: n('c', 'r', 'R'), s: n('s', null, 'S')};

test('a question goes with every follow-up built on it; a root takes the whole conversation', () => {
    assert.deepEqual(Object.keys(removeNodes(nodes, 'a')).sort(), ['c', 'r', 's']);
    assert.deepEqual(Object.keys(removeNodes(nodes, 'b')).sort(), ['a', 'c', 'r', 's']);
    assert.deepEqual(Object.keys(removeNodes(nodes, 'r')), ['s']);
    assert.ok(nodes.a && nodes.r);                     // input unchanged
    assert.deepEqual(removeNodes(nodes, 'missing'), nodes);
});

test('the count of follow-ups shown before deleting', () => {
    assert.equal(followUps(nodes, 'r'), 3);
    assert.equal(followUps(nodes, 'a'), 1);
    assert.equal(followUps(nodes, 'b'), 0);
});
