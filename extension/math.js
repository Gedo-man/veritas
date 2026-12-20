/**
 * Math in answers: split text into plain text and LaTeX, and draw the LaTeX with KaTeX.
 * Delimiters: $$...$$ and \[...\] (display), $...$ and \(...\) (inline). A $ only opens math when
 * a non-space follows it and closes when a non-space comes before it and no digit after it,
 * so "$5 and $10" stays text. Anything KaTeX cannot read is shown as the original text.
 * KaTeX writes MathML, which Chrome draws itself: no fonts or stylesheet needed (also in the popup's shadow DOM).
 * Classic script (no import/export): loaded by panel.html and injected before selection-ui.js.
 */
(() => {
    const RULES = [
        ['display', /^\$\$([\s\S]+?)\$\$/],
        ['display', /^\\\[([\s\S]+?)\\\]/],
        ['inline', /^\\\(([\s\S]+?)\\\)/],
        ['inline', /^\$(?=\S)([^$\n]*?[^\s$])\$(?!\d)/]
    ];

    /** Text -> [{type: 'text' | 'inline' | 'display', value, raw}] */
    function splitMath(text) {
        const parts = [];
        let plain = '';
        for (let i = 0; i < text.length;) {
            if (text[i] === '\\' && text[i + 1] === '$') { plain += '\\$'; i += 2; continue; }   // an escaped dollar
            const rest = text.slice(i);
            const hit = (text[i] === '$' || text[i] === '\\') && RULES.map(([type, re]) => [type, re.exec(rest)]).find(([, m]) => m);
            if (hit) {
                if (plain) parts.push({type: 'text', value: plain, raw: plain});
                plain = '';
                parts.push({type: hit[0], value: hit[1][1].trim(), raw: hit[1][0]});
                i += hit[1][0].length;
            } else plain += text[i++];
        }
        if (plain) parts.push({type: 'text', value: plain, raw: plain});
        return parts;
    }

    /** Put `text` into `el`, with its math drawn. Without KaTeX, or on a LaTeX error, the text is kept as it is. */
    function renderMath(el, text) {
        el.replaceChildren();
        for (const part of splitMath(text)) {
            if (part.type === 'text' || !globalThis.katex) { el.append(part.raw); continue; }
            const box = document.createElement(part.type === 'display' ? 'div' : 'span');
            box.className = 'math math-' + part.type;
            try {
                // Built as DOM nodes (no innerHTML, so pages with Trusted Types work); katex.render() is not
                // used because it refuses pages in quirks mode, and the popup runs on any page.
                box.append(globalThis.katex.__renderToDomTree(part.value, {displayMode: part.type === 'display', output: 'mathml', throwOnError: true}).toNode());
                el.append(box);
            } catch {
                el.append(part.raw);
            }
        }
    }

    globalThis.veritasMath = {splitMath, renderMath};
})();
