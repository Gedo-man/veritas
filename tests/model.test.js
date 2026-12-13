import test from 'node:test';
import assert from 'node:assert/strict';

import {
    lineage,
    buildPayload,
    newNode,
    resolveAnchor
} from '../extension/model.js';

const anchor = {
    kind: 'p',
    text: 'Original source',
    selector: 'private-selector',
    url: 'https://private'
};

const root = newNode(
    null, 'root', 'a', anchor, [], 'mock'
);

const left = newNode(
    root.id, 'left', 'a', anchor, [], 'mock'
);

const right = newNode(
    root.id, 'right', 'a', anchor, [], 'mock'
);

const nodes = Object.fromEntries(
    [root, left, right].map(n => [n.id, n])
);

function payload(parent, selectedAnchor = anchor) {
    return buildPayload({
        provider: 'mock',
        question: 'q',
        anchor: selectedAnchor,
        nearby: [],
        nodes,
        parent,
        includeMemory: true
    });
}

test('branch lineage excludes sibling', () => {
    assert.deepEqual(
        lineage(nodes, right.id).map(n => n.question),
        ['root', 'right']
    );
});

test('invalid lineage rejected', () => {
    assert.throws(() => lineage(nodes, 'missing'));
});

test('follow-up inherits original anchor', () => {
    const p = payload(right.id, {
        kind: 'p',
        text: 'Different source'
    });

    assert.deepEqual(p.context.anchor, {
        kind: 'p',
        text: 'Original source'
    });
});

test('new conversation accepts a different anchor', () => {
    const selected = {kind: 'p', text: 'New source'};

    assert.deepEqual(
        payload(null, selected).context.anchor,
        selected
    );
});

test('payload strips private metadata and siblings', () => {
    const p = payload(right.id);

    assert.equal(p.context.anchor.selector, undefined);
    assert.equal(p.context.anchor.url, undefined);

    assert.deepEqual(
        p.context.history.map(t => t.question),
        ['root', 'right']
    );
});

test('learning memory remains disabled', () => {
    assert.deepEqual(payload(right.id).context.memory, {});
});

test('missing original anchor is rejected', () => {
    const invalid = newNode(
        null, 'q', 'a', undefined, [], 'mock'
    );

    assert.throws(() => resolveAnchor(
        {[invalid.id]: invalid},
        invalid.id,
        anchor
    ));
});

test('a plain question has no source, and its follow-ups have none either', () => {
    const plain = newNode(null, 'q', 'a', null, [], 'mock');
    assert.equal(resolveAnchor({[plain.id]: plain}, plain.id, anchor), null);
});

test('conversation history respects rolling limit', () => {
    const many = {...nodes};
    let parent = root.id;

    for (let i = 0; i < 20; i++) {
        const n = newNode(
            parent, String(i), 'a', anchor, [], 'mock'
        );
        many[n.id] = n;
        parent = n.id;
    }

    const p = buildPayload({
        provider: 'mock',
        question: 'q',
        anchor,
        nearby: [],
        nodes: many,
        parent,
        includeMemory: false
    });

    assert.deepEqual(
        p.context.history.map(t => t.question),
        ['16', '17', '18', '19']
    );
});
