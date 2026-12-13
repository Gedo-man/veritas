import test from 'node:test';
import assert from 'node:assert/strict';

// Browser drawing classes that pdf.js expects at load time; reading text does not use them.
for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globalThis[name] ??= class {};
const {readPdf} = await import('../extension/pdf-reader.js');

// Smallest useful PDF: each page is a list of drawing commands; info is the document title.
function makePdf(pages, title = '') {
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + 2 * i} 0 R`).join(' ')}] >>`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        `<< /Title (${title}) >>`
    ];
    for (const commands of pages) {
        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`);
        objects.push(`<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`);
    }
    let out = '%PDF-1.4\n';
    const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
        + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
        + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new TextEncoder().encode(out);
}
const text = (y, str, size = 10) => `BT /F1 ${size} Tf 72 ${y} Td (${str}) Tj ET`;
const sideways = str => `BT /F1 20 Tf 0 1 -1 0 30 300 Tm (${str}) Tj ET`;

test('reads headings, paragraphs, page numbers and title', async () => {
    const r = await readPdf(makePdf([
        [text(720, 'Method', 16), text(700, 'First line'), text(688, 'second line.')].join('\n'),
        [text(700, 'Page two text.'), text(688, 'More text.')].join('\n')], 'My paper'));
    assert.deepEqual(r.blocks.map(b => [b.kind, b.text, b.page]), [
        ['h', 'Method', 1], ['p', 'First line second line.', 1], ['p', 'Page two text. More text.', 2]]);
    assert.deepEqual([r.title, r.pagesRead, r.pageCount], ['My paper', 2, 2]);
});

test('sideways text such as the arXiv stamp is skipped', async () => {
    const r = await readPdf(makePdf([sideways('arXiv:2006.11239v2') + '\n' + text(700, 'Body text.')]));
    assert.deepEqual(r.blocks.map(b => b.text), ['Body text.']);
});

test('invisible latexit data inside figures is skipped', async () => {
    const r = await readPdf(makePdf([[text(700, 'Before.'), text(650, '<latexit sha1_base64="x">AAAB'),
        text(640, 'CCCC'), text(630, 'DD</latexit>'), text(580, 'After.')].join('\n')]));
    assert.equal(r.blocks.map(b => b.text).join(' '), 'Before. After.');
});

test('text that looks like a secret is dropped', async () => {
    const r = await readPdf(makePdf([text(700, 'Safe text.'), text(700, 'password: hunter2')]));
    assert.deepEqual(r.blocks.map(b => b.text), ['Safe text.']);
});

test('page and text limits stop on a page boundary and are reported', async () => {
    const pdf = () => makePdf([1, 2, 3].map(n => text(700, `Text of page ${n}.`)));
    const byPages = await readPdf(pdf(), {maxPages: 2});
    assert.deepEqual([byPages.pagesRead, byPages.pageCount, byPages.blocks.at(-1).page], [2, 3, 2]);
    const byChars = await readPdf(pdf(), {maxChars: 5});
    assert.deepEqual([byChars.pagesRead, byChars.pageCount], [1, 3]);
});

test('a PDF without text says it may be a scan', async () => {
    await assert.rejects(readPdf(makePdf(['0 0 100 100 re f'])), /may be a scan/);
});

test('a file that is not a PDF gives a clear error', async () => {
    await assert.rejects(readPdf(new TextEncoder().encode('<html>Sign in</html>')), /not a valid PDF/);
});
