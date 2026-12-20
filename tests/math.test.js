import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

await import('../extension/math.js');                 // classic script: sets globalThis.veritasMath
const {splitMath} = globalThis.veritasMath;
const kinds = text => splitMath(text).map(p => [p.type, p.value]);

test('inline and display math are found with every delimiter', () => {
    assert.deepEqual(kinds('Precision $P_n$ then $$BP = e^{1-r/c}$$ end'),
        [['text', 'Precision '], ['inline', 'P_n'], ['text', ' then '], ['display', 'BP = e^{1-r/c}'], ['text', ' end']]);
    assert.deepEqual(kinds('a \\(x^2\\) b \\[\\frac{1}{2}\\]'),
        [['text', 'a '], ['inline', 'x^2'], ['text', ' b '], ['display', '\\frac{1}{2}']]);
    assert.deepEqual(kinds('$$\na\n$$'), [['display', 'a']]);
    assert.deepEqual(kinds('$x$'), [['inline', 'x']]);
});

test('money and stray dollars stay text', () => {
    for (const t of ['It costs $5 and $10.', 'between $ 3 and 4 $', 'a lone $ sign', 'escaped \\$x\\$ here', 'no math at all'])
        assert.deepEqual(splitMath(t).map(p => p.type), ['text'], t);
    // the original text is always kept, piece by piece
    const t = 'Score $\\exp(\\sum w_n \\log P_n)$ costs $5';
    assert.equal(splitMath(t).map(p => p.raw).join(''), t);
});

test('KaTeX reads the formulas from a real answer', () => {
    vm.runInThisContext(readFileSync(new URL('../extension/vendor/katex.min.js', import.meta.url), 'utf8'));   // as the browser loads it
    const {katex} = globalThis;
    const bleu = '$$\\text{BLEU} = BP \\cdot \\exp\\left( \\sum_{n=1}^{N} w_n \\log P_n \\right)$$ and $$BP = \\begin{cases} 1 & \\text{if } c > r \\\\ \\exp(1 - r/c) & \\text{if } c \\le r \\end{cases}$$';
    for (const p of splitMath(bleu).filter(p => p.type !== 'text'))
        assert.match(katex.renderToString(p.value, {displayMode: true, output: 'mathml', throwOnError: true}), /<math/);
    assert.throws(() => katex.renderToString('\\frac{1}{', {output: 'mathml', throwOnError: true}));
});
