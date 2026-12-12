/**
 * Compact conversation map for the side panel.
 *
 * One row per question, branches drawn as coloured lanes in a narrow gutter
 * (layout from model.laneLayout). Rows follow the WAI-ARIA tree pattern:
 * Up/Down move, Right expands or enters, Left collapses or goes to the parent,
 * Enter opens, Home/End jump. Hover or focus shows a preview card.
 */
import {laneLayout, lineage} from './model.js';

const ROW = 32;           // px per row
const LANE_MAX = 12;      // px between lanes (shrinks when many lanes)
const GUTTER_MAX = 112;   // px, gutter never grows past this
const COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#db2777', '#0891b2'];
const SVG = 'http://www.w3.org/2000/svg';

export function relativeTime(iso, now = Date.now()) {
    const s = Math.max(0, (now - Date.parse(iso)) / 1000);
    if (!Number.isFinite(s)) return '';
    if (s < 60) return 'now';
    for (const [unit, size] of [['y', 31536000], ['mo', 2592000], ['d', 86400], ['h', 3600], ['m', 60]]) {
        if (s >= size) return Math.floor(s / size) + unit;
    }
    return '';
}

/** Ids that match the query, plus their ancestors (so matches are never hidden). */
export function searchMatches(nodes, query) {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const hits = new Set();
    for (const n of Object.values(nodes)) {
        if ((n.question + '\n' + n.answer).toLowerCase().includes(q)) hits.add(n.id);
    }
    return hits;
}

let preview = null;
let previewTimer = null;
export function hidePreview({keepPending = false} = {}) {
    if (!keepPending) clearTimeout(previewTimer);
    preview?.remove();
    preview = null;
}

function showPreview(row, node, info) {
    hidePreview();
    preview = document.createElement('div');
    preview.className = 'graph-preview';
    preview.setAttribute('role', 'tooltip');
    const q = document.createElement('strong');
    q.textContent = node.question;
    const a = document.createElement('p');
    a.textContent = node.answer.length > 360 ? node.answer.slice(0, 360) + '…' : node.answer;
    const meta = document.createElement('small');
    meta.textContent = [
        info.children ? `${info.children} follow-up${info.children > 1 ? 's' : ''}` : 'leaf',
        node.provider,
        relativeTime(node.created) + ' ago'
    ].filter(Boolean).join(' · ');
    preview.append(q, a, meta);
    document.body.append(preview);
    const r = row.getBoundingClientRect();
    const h = preview.offsetHeight;
    const below = r.bottom + 6;
    preview.style.top = (below + h < innerHeight - 8 ? below : Math.max(8, r.top - h - 6)) + 'px';
}

/**
 * Render the map into `container`.
 * opts: {nodes, parent, busy, query, collapsed:Set, onOpen(id), onToggle(id), focusId}
 * Returns the number of visible rows.
 */
export function renderGraph(container, opts) {
    const {nodes, parent, busy, query = '', collapsed, onOpen, onToggle, focusId} = opts;
    hidePreview();
    container.replaceChildren();
    const list = Object.values(nodes);
    if (!list.length) return 0;

    const hits = searchMatches(nodes, query);
    const keep = new Set();
    if (hits) for (const id of hits) for (const n of lineage(nodes, id)) keep.add(n.id);
    const shown = hits ? list.filter(n => keep.has(n.id)) : list;
    const layout = laneLayout(shown, hits ? new Set() : collapsed);
    const active = new Set(parent ? lineage(nodes, parent).map(n => n.id) : []);
    const activeRoot = parent ? lineage(nodes, parent)[0].id : null;
    const rootOf = new Map();
    for (const r of layout.rows) rootOf.set(r.id, r.parent ? rootOf.get(r.parent) : r.id);

    const lane = Math.min(LANE_MAX, (GUTTER_MAX - 16) / Math.max(1, layout.lanes));
    const gutter = Math.ceil(10 + lane * Math.max(0, layout.lanes - 1) + 12);
    const x = l => 10 + l * lane;
    const y = r => r * ROW + ROW / 2;

    const canvas = document.createElement('div');
    canvas.className = 'graph-canvas';
    canvas.style.setProperty('--gutter', gutter + 'px');
    canvas.style.height = layout.rows.length * ROW + 'px';

    const svg = document.createElementNS(SVG, 'svg');
    svg.classList.add('graph-lanes');
    svg.setAttribute('width', gutter);
    svg.setAttribute('height', layout.rows.length * ROW);
    svg.setAttribute('aria-hidden', 'true');
    for (const e of layout.edges) {
        const path = document.createElementNS(SVG, 'path');
        const x1 = x(e.fromLane), y1 = y(e.fromRow), x2 = x(e.toLane), y2 = y(e.toRow);
        const d = x1 === x2
            ? `M${x1} ${y1}V${y2}`
            : `M${x1} ${y1}C${x1} ${y1 + ROW * .6} ${x2} ${y1 + ROW * .4} ${x2} ${y1 + ROW}V${y2}`;
        path.setAttribute('d', d);
        path.setAttribute('stroke', COLORS[e.toLane % COLORS.length]);
        path.dataset.active = String(active.has(e.to));
        svg.append(path);
    }
    for (const r of layout.rows) {
        const dot = document.createElementNS(SVG, 'circle');
        dot.setAttribute('cx', x(r.lane));
        dot.setAttribute('cy', y(r.row));
        dot.setAttribute('r', r.id === parent ? 6 : r.depth ? 4 : 5);
        dot.setAttribute('fill', COLORS[r.lane % COLORS.length]);
        dot.dataset.current = String(r.id === parent);
        dot.dataset.active = String(active.has(r.id));
        svg.append(dot);
    }
    canvas.append(svg);

    const items = [];
    const focusable = focusId && layout.rows.some(r => r.id === focusId) ? focusId
        : layout.rows.some(r => r.id === parent) ? parent : layout.rows[0].id;
    for (const r of layout.rows) {
        const n = nodes[r.id];
        const item = document.createElement('div');
        item.className = 'graph-row';
        item.setAttribute('role', 'treeitem');
        item.setAttribute('aria-level', String(r.depth + 1));
        item.setAttribute('aria-label', n.question);
        item.setAttribute('aria-selected', String(r.id === parent));
        if (r.children) item.setAttribute('aria-expanded', String(!r.hidden));
        item.tabIndex = r.id === focusable ? 0 : -1;
        item.dataset.id = r.id;
        item.dataset.active = String(active.has(r.id));
        item.dataset.dim = String(Boolean(activeRoot && rootOf.get(r.id) !== activeRoot) || Boolean(hits && !hits.has(r.id)));
        item.dataset.match = String(Boolean(hits?.has(r.id)));
        item.style.top = r.row * ROW + 'px';
        item.style.paddingLeft = gutter + 'px';

        const label = document.createElement('span');
        label.className = 'graph-label';
        label.textContent = n.question;
        item.append(label);
        if (r.hidden) {
            const badge = document.createElement('span');
            badge.className = 'graph-badge';
            badge.textContent = '+' + r.hidden;
            badge.title = `${r.hidden} hidden follow-up${r.hidden > 1 ? 's' : ''}`;
            item.append(badge);
        }
        const time = document.createElement('span');
        time.className = 'graph-time';
        time.textContent = relativeTime(n.created);
        item.append(time);
        if (r.children && !hits) {
            const toggle = document.createElement('button');
            toggle.className = 'graph-toggle';
            toggle.tabIndex = -1;
            toggle.textContent = r.hidden ? '▸' : '▾';
            toggle.setAttribute('aria-label', r.hidden ? 'Expand' : 'Collapse');
            toggle.disabled = busy;
            toggle.onclick = event => { event.stopPropagation(); onToggle(r.id); };
            item.append(toggle);
        }

        item.onclick = () => { if (!busy) onOpen(r.id); };
        const show = () => { previewTimer = setTimeout(() => showPreview(item, n, r), 220); };
        item.onpointerenter = show;
        item.onpointerleave = hidePreview;
        item.onfocus = () => showPreview(item, n, r);
        item.onblur = hidePreview;
        item.onkeydown = event => keyNav(event, r, layout, items, {busy, onOpen, onToggle});
        items.push(item);
        canvas.append(item);
    }
    container.append(canvas);
    return layout.rows.length;
}

function move(items, index) {
    const target = items[Math.max(0, Math.min(items.length - 1, index))];
    for (const i of items) i.tabIndex = -1;
    target.tabIndex = 0;
    target.focus();
    target.scrollIntoView({block: 'nearest'});
}

function keyNav(event, r, layout, items, {busy, onOpen, onToggle}) {
    const key = event.key;
    if (key === 'ArrowDown') move(items, r.row + 1);
    else if (key === 'ArrowUp') move(items, r.row - 1);
    else if (key === 'Home') move(items, 0);
    else if (key === 'End') move(items, items.length - 1);
    else if (key === 'ArrowRight') {
        if (r.hidden && !busy) onToggle(r.id, r.id);
        else if (r.children) move(items, r.row + 1);
    } else if (key === 'ArrowLeft') {
        if (r.children && !r.hidden && !busy) onToggle(r.id, r.id);
        else if (r.parent) move(items, layout.rows.find(x => x.id === r.parent).row);
    } else if ((key === 'Enter' || key === ' ') && !busy) onOpen(r.id);
    else return;
    event.preventDefault();
}
