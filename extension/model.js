/** Pure conversation-tree and request-payload operations. */
export function lineage(nodes, id) {
    const path = [];
    const seen = new Set();
    while (id) {
        if (seen.has(id) || !nodes[id]) throw Error('Invalid branch');
        seen.add(id);
        const node = nodes[id];
        path.push(node);
        id = node.parent;
    }
    return path.reverse();
}

export function newNode(parent, question, answer, anchor, memory, provider, summary = '') {
    return {
        id: crypto.randomUUID(), parent: parent || null,
        question, answer, anchor, memory, provider, summary,
        created: new Date().toISOString()
    };
}

/**
 * Remove question `id` and every follow-up under it: those answers were built on it (its text is in
 * their history and memory), so they go too. On a root this is the whole conversation and its anchor.
 * Returns new nodes; the input is unchanged.
 */
export function removeNodes(nodes, id) {
    const out = {...nodes};
    const kids = p => Object.values(nodes).filter(c => c.parent === p);
    for (const stack = nodes[id] ? [id] : []; stack.length;) { const x = stack.pop(); delete out[x]; stack.push(...kids(x).map(c => c.id)); }
    return out;
}

/** How many questions sit under `id`. */
export const followUps = (nodes, id) => Object.values(nodes).filter(n => n.parent === id).reduce((sum, c) => sum + 1 + followUps(nodes, c.id), 0);

// Conversation state has two layers: the last HISTORY turns as raw text, and
// `summary`, a running summary of every older turn. Each node stores the summary
// for the conversation that ends at it, so a branch starts from its parent's state.
export const HISTORY = 4, SUMMARY_LIMIT = 4000;
const turnOf = n => ({question: n.question.slice(0, 2000), answer: n.answer.slice(0, 3500)});

// The turn that leaves the raw window when a new answer is added under `parent`, or null.
export function droppedTurn(nodes, parent) {
    const path = lineage(nodes, parent);
    return path.length >= HISTORY ? turnOf(path.at(-HISTORY)) : null;
}

export const summaryOf = (nodes, parent) => (parent && nodes[parent]?.summary) || '';

// Used when the summary model fails: keep the turn as plain text, newest text kept.
export function fallbackSummary(summary, turn) {
    const text = (summary ? summary + '\n' : '') + 'Q: ' + turn.question + '\nA: ' + turn.answer;
    return text.slice(-SUMMARY_LIMIT);
}

// A follow-up inherits the original source, never a newly selected block.
// null = a plain question that was asked without a source.
export function resolveAnchor(nodes, parent, selectedAnchor) {
    if (!parent) return selectedAnchor;
    const root = lineage(nodes, parent)[0];
    if (root?.anchor === undefined) throw Error('Conversation has no original anchor.');
    return root.anchor;
}

// sourceSummary: the summary of the whole page or PDF (source-summary.js), '' when there is none.
export function buildPayload({provider, question, anchor, nearby, nodes, parent, sourceSummary = ''}) {
    const source = resolveAnchor(nodes, parent, anchor);
    return {
        provider,
        context: {
            question,
            anchor: source ? {kind: source.kind, text: source.text.slice(0, 4000)} : null,
            nearby: nearby.map(b => ({kind: b.kind, text: b.text.slice(0, 2000)})),
            source_summary: sourceSummary.slice(0, 8000),   // source-summary.js SUMMARY_TEXT_LIMIT
            summary: summaryOf(nodes, parent).slice(0, SUMMARY_LIMIT),
            history: lineage(nodes, parent).slice(-HISTORY).map(turnOf),
            // Reserved for V0 protocol compatibility; no learning memory is sent.
            memory: {}
        }
    };
}

/**
 * Lay out one page's conversation forest as rows and lanes (like `git log --graph`).
 * Each node gets one row (pre-order). The first child continues its parent's lane;
 * every other child takes the lowest lane free from the parent's row to the end of
 * its own subtree, so edges never cross a node. Roots are ordered newest activity first.
 * `collapsed` holds ids whose descendants are hidden; `hidden` counts them.
 */
export function laneLayout(list, collapsed = new Set()) {
    const byId = new Map(list.map(n => [n.id, n]));
    const kids = new Map();
    for (const n of list) {
        const p = byId.has(n.parent) ? n.parent : null;
        if (!kids.has(p)) kids.set(p, []);
        kids.get(p).push(n);
    }
    const byTime = (a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id);
    for (const group of kids.values()) group.sort(byTime);
    const latest = new Map();
    const newest = n => {
        if (!latest.has(n.id)) latest.set(n.id, (kids.get(n.id) || []).map(newest).reduce((a, b) => a > b ? a : b, n.created));
        return latest.get(n.id);
    };
    const size = n => (kids.get(n.id) || []).reduce((s, c) => s + 1 + size(c), 0);
    const roots = [...(kids.get(null) || [])].sort((a, b) => newest(b).localeCompare(newest(a)) || byTime(a, b));

    const rows = [], edges = [], busy = [];
    let lanes = 0;
    const take = () => { let l = 0; while (busy[l]) l++; busy[l] = true; lanes = Math.max(lanes, l + 1); return l; };
    function visit(n, lane, depth, from) {
        const row = rows.length;
        const children = collapsed.has(n.id) ? [] : (kids.get(n.id) || []);
        rows.push({id: n.id, row, lane, depth, parent: from ? from.id : null,
            children: (kids.get(n.id) || []).length,
            hidden: collapsed.has(n.id) ? size(n) : 0});
        if (from) edges.push({from: from.id, to: n.id, fromRow: from.row, fromLane: from.lane, toRow: row, toLane: lane});
        const branchLanes = children.slice(1).map(take);
        children.forEach((c, i) => {
            const l = i ? branchLanes[i - 1] : lane;
            visit(c, l, depth + 1, {id: n.id, row, lane});
            if (i) busy[l] = false;
        });
    }
    for (const r of roots) { const l = take(); visit(r, l, 0, null); busy[l] = false; }
    return {rows, edges, lanes};
}
