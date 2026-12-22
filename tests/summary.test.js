import test from 'node:test';
import assert from 'node:assert/strict';

let reply = null;
const sent = [];
globalThis.chrome = {
    storage: {session: {}, local: {}},
    runtime: {sendNativeMessage: async (host, body) => { sent.push(body); return reply(body); }}
};
const {buildPayload, newNode, droppedTurn, fallbackSummary, HISTORY} = await import('../extension/model.js');
const {nextSummary} = await import('../extension/conversation.js');

// A chain of `n` answers; the last one carries `summary`.
function chain(n, summary = '') {
    const nodes = {};
    let parent = null;
    for (let i = 1; i <= n; i++) {
        const node = newNode(parent, 'q' + i, 'a' + i, null, [], 'mock', i === n ? summary : '');
        nodes[node.id] = node;
        parent = node.id;
    }
    return {nodes, parent};
}
const ask = ({nodes, parent}) => buildPayload({provider: 'mock', question: 'next', anchor: null, nearby: [], nodes, parent});

test('short chat: raw turns only, nothing leaves the window', () => {
    const c = chain(HISTORY - 1);
    assert.equal(droppedTurn(c.nodes, c.parent), null);
    assert.equal(ask(c).context.history.length, HISTORY - 1);
    assert.equal(ask(c).context.summary, '');
    assert.equal(droppedTurn({}, null), null);
});

test('long chat: the oldest turn in the window is the one folded in', () => {
    const c = chain(6, 'S');
    assert.deepEqual(droppedTurn(c.nodes, c.parent), {question: 'q3', answer: 'a3'});
    const p = ask(c).context;
    assert.deepEqual(p.history.map(t => t.question), ['q3', 'q4', 'q5', 'q6']);
    assert.equal(p.summary, 'S');                       // q1, q2 live in the summary
});

test('a branch starts from its parent state, not its sibling', () => {
    const c = chain(5, 'parent state');
    const left = newNode(c.parent, 'left', 'a', null, [], 'mock', 'left state');
    const nodes = {...c.nodes, [left.id]: left};
    assert.equal(ask({nodes, parent: c.parent}).context.summary, 'parent state');
});

test('nextSummary calls the summary model only when a turn leaves the window', async () => {
    sent.length = 0;
    reply = () => ({summary: 'new state'});
    const short = chain(2, '');
    assert.equal(await nextSummary(short.nodes, short.parent, 'mock'), '');
    assert.equal(sent.length, 0);
    const long = chain(5, 'old');
    assert.equal(await nextSummary(long.nodes, long.parent, 'gemini'), 'new state');
    assert.deepEqual(sent[0], {message: 'summarize', provider: 'gemini', summary: 'old', turn: {question: 'q2', answer: 'a2'}, source: ''});
});

test('a failed summary call keeps the turn as text and still saves', async () => {
    const long = chain(5, 'old');
    for (const r of [() => ({error: 'quota'}), () => { throw Error('host missing'); }]) {
        reply = r;
        assert.equal(await nextSummary(long.nodes, long.parent, 'gemini'), 'old\nQ: q2\nA: a2');
    }
    assert.equal(fallbackSummary('x'.repeat(5000), {question: 'q', answer: 'a'}).length, 4000);
    assert.ok(fallbackSummary('x'.repeat(5000), {question: 'q', answer: 'a'}).endsWith('Q: q\nA: a'));
});
