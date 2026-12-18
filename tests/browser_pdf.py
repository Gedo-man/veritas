"""PDF capture test: loads the real extension in real Chrome with a temporary profile.

Run: CHROMIUM_PATH=/path/to/chrome python3 tests/browser_pdf.py [screenshot_dir]
"""
from pathlib import Path
import http.server, json, os, re, shutil, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.validation import validate

ext = Path(__file__).resolve().parents[1] / 'extension'
shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None


def make_pdf(pages):
    """Smallest useful PDF: each page is a string of drawing commands."""
    kids = ' '.join(f'{4 + 2 * i} 0 R' for i in range(len(pages)))
    objects = ['<< /Type /Catalog /Pages 2 0 R >>', f'<< /Type /Pages /Count {len(pages)} /Kids [{kids}] >>',
               '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    for c in pages:
        objects.append(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {len(objects) + 2} 0 R >>')
        objects.append(f'<< /Length {len(c)} >>\nstream\n{c}\nendstream')
    out, offsets = '%PDF-1.4\n', []
    for i, body in enumerate(objects):
        offsets.append(len(out))
        out += f'{i + 1} 0 obj\n{body}\nendobj\n'
    xref = len(out)
    out += f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n' + ''.join(f'{o:010} 00000 n \n' for o in offsets)
    return (out + f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF').encode()


text = lambda s: f'BT /F1 12 Tf 72 700 Td ({s}) Tj ET'
FILES = {
    '/paper.pdf': ('application/pdf', make_pdf([text('Residual learning.'), text('Second page text.')])),
    '/long.pdf': ('application/pdf', make_pdf([text(f'Text of page {i}.') for i in range(1, 303)])),
    '/scan.pdf': ('application/pdf', make_pdf(['0 0 300 300 re f'])),
    '/big.pdf': ('application/pdf', make_pdf([text('Big')]) + b'\n' * (41 * 1024 * 1024)),
    '/embedded': ('text/html', b'''<style>.textLayer{position:relative;height:200px}.textLayer span{position:absolute;font:10px/1 Arial;white-space:pre}</style>
        <h1>Journal</h1><div data-page-number="4"><div class="textLayer">
        <span style="left:20px;top:20px">Glioblastomas are the most com-</span><span style="left:20px;top:32px">mon tumors.</span>
        <span style="left:20px;top:80px">Next paragraph.</span><span style="left:5px;top:150px;transform:rotate(90deg)">Sideways</span></div></div>'''),
    '/many': ('text/html', ('<main>' + ''.join(f'<p>Paragraph {i}. {"word " * 20}</p>' for i in range(1000)) + '</main>').encode()),
    '/slow': ('text/html', b'<main><p>Slow page.</p></main>'),
    '/article': ('text/html', b'<title>Article</title><main><h1>Bayes</h1><p>Normal page text.</p></main>'),
}


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def do_GET(self):
        if self.path == '/slow': time.sleep(2)
        kind, body = FILES.get(self.path.split('?')[0], ('text/plain', b''))
        self.send_response(200 if body else 404)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try: self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError): pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}'

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as p:
    # Copy of the extension that already has site access: a test cannot click Chrome's permission prompt.
    copy = Path(tmp) / 'extension'
    shutil.copytree(ext, copy)
    manifest = json.loads((copy / 'manifest.json').read_text())
    manifest['host_permissions'] = ['http://127.0.0.1/*']
    (copy / 'manifest.json').write_text(json.dumps(manifest))

    context = p.chromium.launch_persistent_context(
        str(Path(tmp) / 'profile'), executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/google-chrome'),
        args=['--no-sandbox', '--enable-unsafe-extension-debugging'], ignore_default_args=['--disable-extensions'])
    cdp = context.browser.new_browser_cdp_session()
    ext_id = cdp.send('Extensions.loadUnpacked', {'path': str(copy)})['id']
    site = context.pages[0]
    # The panel runs in its own tab here, so point "the active tab" at the test site.
    panel = context.new_page()
    errors = []
    panel.on('pageerror', lambda e: errors.append(str(e)))
    panel.add_init_script("""const query = chrome.tabs.query.bind(chrome.tabs);
        window.sent = [];
        chrome.runtime.sendNativeMessage = async (host, body) => {
            if (body.context) window.sent.push(body);
            return {ok: true, answer: 'Test answer', memory: []};
        };
        chrome.tabs.query = async () => (await query({})).filter(t => t.url.startsWith('BASE'));""".replace('BASE', base))

    def capture(path):
        site.goto(base + path)
        site.bring_to_front()
        panel.goto(f'chrome-extension://{ext_id}/panel.html')
        panel.locator('#status', has_text='Page not captured.').wait_for()
        panel.locator('#capture').click()

    def status(expected):
        panel.locator('#status', has_text=expected).wait_for(timeout=20000)

    captured = lambda: panel.locator('#blockCount', has_text=re.compile(r': [1-9]')).wait_for(timeout=20000)
    options = lambda: panel.locator('#anchor option').all_text_contents()

    # These checks use the veritas reader (exact places in the page); defuddle is the default.
    panel.goto(f'chrome-extension://{ext_id}/panel.html'); panel.evaluate("chrome.storage.local.set({reader: 'veritas'})")
    capture('/paper.pdf'); captured()
    assert options() == ['p. 1 · p: Residual learning.', 'p. 2 · p: Second page text.'], options()
    panel.locator('#question').fill('What is this?')
    panel.locator('#blockCount').click()
    if shots: panel.screenshot(path=str(shots / 'pdf-anchors.png'))
    # Choosing a block opens its page in Chrome's PDF viewer and keeps the capture and the question.
    panel.locator('#anchor').select_option(index=1)
    site.wait_for_url('**/paper.pdf#page=2*')
    site.wait_for_timeout(1500)
    if shots: site.screenshot(path=str(shots / 'pdf-jump.png'))
    assert len(options()) == 2 and panel.locator('#anchorPicker[open]').count() == 1
    assert panel.locator('#question').input_value() == 'What is this?'

    capture('/long.pdf'); status('Long PDF: read pages 1–300 of 302.')
    capture('/scan.pdf'); status('No readable text in this PDF. It may be a scan.')
    if shots: panel.screenshot(path=str(shots / 'pdf-scan.png'))
    capture('/big.pdf'); status('This PDF is larger than 40 MB.')
    capture('/article'); captured()
    assert options() == ['h1: Bayes', 'p: Normal page text.'], options()
    # At side-panel width the block count is fully visible, and Ask/Advanced say what is missing.
    panel.set_viewport_size({'width': 320, 'height': 600})
    panel.mouse.move(5, 500)
    assert panel.locator('#blockCount').evaluate('e => e.scrollWidth <= e.clientWidth')
    assert panel.evaluate('document.documentElement.scrollWidth <= innerWidth')
    sent = lambda: panel.evaluate('window.sent.at(-1).context')
    panel.locator('#askDirect').click(); status('Type a question first.')
    # Advanced opens without a question; Send there needs one.
    panel.locator('#review').click()
    panel.locator('#consent[open]').wait_for()
    assert panel.locator('#send').is_disabled()
    panel.locator('#reviewQuestionInput').fill('From advanced')
    panel.locator('#send').click(); status('Answer received and saved.')
    assert sent()['question'] == 'From advanced' and sent()['anchor'] is None, sent()
    # A follow-up to a plain question also works. Advanced offers no anchor choice for it.
    panel.locator('#review').click()
    panel.locator('#consent[open]').wait_for()
    assert panel.locator('#reviewAnchor').count() == 0
    panel.locator('#cancel').click()
    panel.locator('#question').fill('Follow up')
    panel.locator('#askDirect').click()
    panel.locator('#thread article').nth(1).wait_for()
    assert sent()['anchor'] is None and len(sent()['history']) == 1, sent()
    # A picked block is shown above the question, sent with it, and can be removed.
    panel.locator('#home').click()
    for remove in [False, True]:
        panel.locator('#blockCount').click()
        panel.locator('#anchor').select_option(label='p: Normal page text.')
        panel.locator('#anchorContinue').click()
        panel.locator('#attachedText', has_text='Normal page text.').wait_for()
        if remove: panel.locator('#detach').click()
        panel.locator('#question').fill('About this')
        if shots: panel.screenshot(path=str(shots / f'composer-{remove}.png'))
        panel.locator('#askDirect').click(); panel.locator('#thread article').wait_for()
        assert sent()['anchor'] == (None if remove else {'kind': 'p', 'text': 'Normal page text.'}), sent()
        validate(panel.evaluate('window.sent.at(-1)'))   # the Python host accepts it
        panel.locator('#home').click()
    # Advanced can choose the anchor, keeps the question, and shows the block on the page.
    panel.locator('#review').click()
    panel.locator('#reviewQuestionInput').fill('Chosen in advanced')
    panel.locator('#reviewAnchor').select_option(label='h1: Bayes')
    site.wait_for_function('document.getAnimations().length')
    if shots: panel.screenshot(path=str(shots / 'advanced.png'))
    panel.locator('#send').click(); panel.locator('#thread article').wait_for()
    assert (sent()['question'], sent()['anchor']) == ('Chosen in advanced', {'kind': 'h1', 'text': 'Bayes'}), sent()
    # The capture button is just "C" until hovered, and the header still fits with the home button.
    label = panel.locator('#capture span')
    panel.mouse.move(5, 500); label.wait_for(state='hidden')
    panel.locator('#capture').hover(); label.wait_for(); assert panel.locator('#capture').inner_text().replace('\n', '') == 'Capture blocks'
    if shots: panel.screenshot(path=str(shots / 'header-hover.png'))
    assert panel.evaluate('document.documentElement.scrollWidth <= innerWidth')
    panel.locator('#home').click()
    # A plain question works on a page that was never captured.
    site.goto(base + '/article?new'); panel.reload(); status('Page not captured.')
    panel.locator('#question').fill('Plain prompt')
    panel.locator('#askDirect').click(); status('Answer received and saved.')
    assert sent()['anchor'] is None and sent()['nearby'] == [], sent()
    validate(panel.evaluate('window.sent.at(-1)'))
    capture('/embedded'); captured()
    assert options() == ['h1: Journal', 'p. 4 · p: Glioblastomas are the most common tumors.', 'p. 4 · p: Next paragraph.'], options()
    flashed = lambda: site.evaluate("document.getAnimations().map(a => a.effect.target.textContent.trim())")
    panel.locator('#blockCount').click()
    panel.locator('#anchor').select_option(index=1)
    site.wait_for_function('document.getAnimations().length')
    assert flashed() == ['Glioblastomas are the most com-', 'mon tumors.'], flashed()
    capture('/many'); captured()
    assert len(options()) == 1000, len(options())
    panel.locator('#blockCount').click()
    panel.locator('#anchor').select_option(index=900)
    site.wait_for_function('document.getAnimations().length')
    assert flashed()[0].startswith('Paragraph 900.') and site.evaluate('scrollY') > 1000, flashed()
    site.evaluate("document.querySelector('main').remove()")
    panel.locator('#showSource').click()
    panel.locator('#sourceNote', has_text='This block is no longer on the page.').wait_for()
    panel.locator('#anchorContinue').click()
    assert panel.locator('#anchorPicker[open]').count() == 0

    # The toolbar icon: works on pages, PDFs and during loading; "#section" links keep the capture.
    def icon():
        tabs = cdp.send('Target.getTargets', {'filter': [{'type': 'tab'}]})['targetInfos']
        cdp.send('Extensions.triggerAction', {'id': ext_id, 'targetId': next(t['targetId'] for t in tabs if t['url'].startswith(base))})
    count = lambda n: panel.locator('#blockCount', has_text=f'Blocks captured: {n}').wait_for(timeout=15000)
    panel.evaluate("chrome.storage.local.get(null).then(all => chrome.storage.local.remove(Object.keys(all).filter(k => k.startsWith('source:'))))")
    site.goto(base + '/article'); site.bring_to_front(); panel.reload(); count(0)
    icon(); count(2)
    site.evaluate("location.hash = 'part'"); site.wait_for_timeout(700); count(2)
    site.goto(base + '/paper.pdf'); count(0)
    icon(); count(2); captured()
    site.goto(base + '/scan.pdf'); count(0)
    icon(); status('No readable text in this PDF.')
    site.goto(base + '/article'); count(2)   # saved by the first click
    site.evaluate("setTimeout(() => location.href = '/slow', 0)"); site.wait_for_timeout(300)
    icon(); count(1)
    assert not errors, errors
    context.close()
server.shutdown()
print('browser_pdf: ok')
