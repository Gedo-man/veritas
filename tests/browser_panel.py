"""Side-panel conversation map test with simulated Chrome APIs (no provider requests).

Run: CHROMIUM_PATH=/path/to/chrome python tests/browser_panel.py [screenshot_dir]
"""
from pathlib import Path
import functools, http.server, os, sys, threading
from playwright.sync_api import sync_playwright

ext = Path(__file__).resolve().parents[1] / 'extension'
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
handler = functools.partial(Quiet, directory=str(ext))
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None

# Two conversations: a branching one (r1) and a short one (r2), plus enough nodes to fold.
MOCK = r'''
(() => {
  const t = i => new Date(Date.now() - (40 - i) * 3600e3).toISOString();
  const anchor = {kind: 'p', text: 'Residual connections add the input to the output.', selector: '#x'};
  const mk = (id, parent, i, q) => ({id, parent, question: q, answer: 'Answer to: ' + q + '. ' + 'Detail. '.repeat(20), anchor, provider: 'mock', created: t(i)});
  const list = [
    mk('r1', null, 1, 'Why do residual connections help optimisation?'),
    mk('a', 'r1', 2, 'What is the gradient through the skip path?'),
    mk('b', 'a', 3, 'Does this hold with layer norm before the block?'),
    mk('c', 'r1', 4, 'How does this relate to ODEs (neural ODE view)?'),
    mk('d', 'c', 5, 'What step size does one block correspond to?'),
    mk('e', 'r1', 6, 'Compare with highway networks'),
    mk('f', 'a', 7, 'What about vanishing gradients at depth 1000?'),
    mk('r2', null, 8, 'What is batch norm doing here?'),
    mk('g', 'r2', 9, 'Is it the same at inference time?'),
    mk('r3', null, 10, 'Who introduced ResNets?'),
    mk('h', 'r3', 11, 'Which year and venue?'),
    mk('i', 'h', 12, 'What was the ImageNet top-5 error?'),
    mk('j', 'c', 13, 'Is the Euler discretisation exact?'),
  ];
  list.at(-1).summary = 'Studied residual connections as an ODE: one block is one Euler step.';
  const tree = {nodes: Object.fromEntries(list.map(n => [n.id, n])), parent: null, revision: 'r'};
  // The page's captured source, with its summary.
  // Kept in sessionStorage, so a saved edit survives reloading the panel.
  const source = JSON.parse(sessionStorage.getItem('source') || 'null') || {link: 'https://example.org/resnet', title: 'ResNet', complete: true,
    blocks: [{id: 'b1', text: anchor.text, kind: 'p', order: 0}],
    summary: {hash: 'old', text: 'ResNets add skip connections.\n- Depth trains well.'}};
  const ev = () => ({addListener() {}});
  const store = area => ({
    onChanged: ev(),
    get: async k => { if (k === null) return {}; const keys = Array.isArray(k) ? k : [k]; const o = {};
      for (const key of keys) {
        if (area === 'local' && String(key).startsWith('qa:') && !key.includes('unsaved')) o[key] = tree;
        if (area === 'local' && String(key).startsWith('source:')) o[key] = JSON.parse(sessionStorage.getItem('source') || 'null') || source;
      } return o; },
    set: async x => { for (const [k, v] of Object.entries(x)) {
      if (area === 'local' && k.startsWith('source:')) sessionStorage.setItem('source', JSON.stringify(v));
      if (area === 'local' && k.startsWith('qa:') && window.keepQa) Object.assign(tree, v);   // only for the delete test
    } },
    remove: async () => {}
  });
  window.chrome = {
    storage: {session: store('session'), local: store('local'), onChanged: ev()},
    tabs: {query: async () => [{id: 1, url: 'https://example.org/resnet', title: 'ResNet'}], onActivated: ev(), onUpdated: ev()},
    // The summary model "rewrites" by returning the previous summary it was given, marked.
    runtime: {sendNativeMessage: async (host, body) => body.message === 'summarize-source' ? {summary: 'Rewritten: ' + body.previous}
      : body.context ? (window.lastContext = body.context, {answer: 'Answer to the new branch. Score $\\exp(\\sum w_n \\log P_n)$ and $$BP = e^{1 - r/c}$$ but $\\frac{1}{$ stays text.', memory: []}) : {ok: true}, sendMessage: async () => ({ok: true}), onMessage: ev()},
    permissions: {request: async () => true}
  };
})();
'''

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
    for scheme in ['light', 'dark']:
        page = browser.new_page(viewport={'width': 400, 'height': 760}, color_scheme=scheme)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script(MOCK)
        page.goto(f'http://127.0.0.1:{server.server_port}/panel.html')
        tree = page.get_by_role('tree', name='Conversation map')
        tree.wait_for()
        rows = page.get_by_role('treeitem')
        # 13 nodes > 12, so each multi-question conversation starts folded: 3 root rows.
        assert rows.count() == 3, rows.count()
        folded = page.locator('.graph-toggle[data-folded="true"]')
        assert folded.all_inner_texts() == ['+7', '+2', '+1'], folded.all_inner_texts()
        assert page.locator('.brand').count() == 0 and page.locator('#capture').is_visible()
        # Home: the count header, no search bar, no times, no symbols.
        assert page.locator('#graphTitle').is_visible()
        assert page.get_by_role('searchbox').count() == 0
        assert not any(c in tree.inner_text() for c in '⊟⊞▾▸'), tree.inner_text()
        assert not any(t.endswith(('h', 'd', 'm')) and t[:-1].isdigit() for t in tree.inner_text().split()), tree.inner_text()
        # Newest activity first: r1 has the most recent follow-up (j).
        assert rows.nth(0).get_attribute('aria-label') == 'Why do residual connections help optimisation?'
        if shots: page.screenshot(path=str(shots / f'home-folded-{scheme}.png'))
        while folded.count(): folded.first.click()      # "+N" unfolds
        assert rows.count() == 13
        if shots: page.screenshot(path=str(shots / f'home-expanded-{scheme}.png'))
        # Lanes: the branching conversation needs more than one lane, and stays compact.
        width = page.evaluate("document.querySelector('.graph-lanes').getAttribute('width')")
        assert 20 < int(width) <= 112, width
        # Opening a question: the thread shows, and the home header is gone.
        rows.filter(has_text='Is the Euler discretisation exact?').click()
        page.locator('#thread').get_by_text('Is the Euler discretisation exact?', exact=True).wait_for()
        assert page.locator('[aria-selected="true"]').get_attribute('aria-label') == 'Is the Euler discretisation exact?'
        assert not page.locator('#graphTitle').is_visible()
        # The chat jumps to the opened question, not the start of the conversation.
        # (it starts on screen, above the question box)
        top = lambda text: page.locator('#thread article', has_text=text).last.evaluate('e => e.getBoundingClientRect().top')
        box = lambda: page.locator('.question-composer').evaluate('e => e.getBoundingClientRect().top')
        assert 0 <= top('Is the Euler discretisation exact?') < box() - 30, (top('Is the Euler discretisation exact?'), box())
        if shots: page.screenshot(path=str(shots / f'thread-{scheme}.png'))
        # Advanced shows the running summary stored on the open answer, and it can be left out.
        page.get_by_role('button', name='Advanced').click()
        card = page.locator('.context-card', has_text='Earlier conversation (summary)')
        card.wait_for()
        body = card.locator('.card-body')
        assert 'one block is one Euler step' in body.inner_text()
        assert body.evaluate('e => e.tagName') == 'DIV'             # read-only
        # A two-line preview; hovering opens it as far as its text goes.
        short = body.bounding_box()['height']; card.hover(); page.wait_for_timeout(250)
        assert short < 50, short          # two short lines: nothing more to open
        # Long content opens to a scrollable box.
        qa = page.locator('.context-card', has_text='Previous Q&A'); qa.hover(); page.wait_for_timeout(250)
        assert qa.locator('.card-body').evaluate('e => e.scrollHeight > e.clientHeight && e.clientHeight > 150')
        # The question box comes last, after the context.
        order = page.evaluate("[...document.querySelectorAll('#consent .context-card, #reviewQuestionInput')].map(e => e.id || 'card')")
        assert order[-1] == 'reviewQuestionInput', order
        assert 'blur' in page.evaluate("getComputedStyle(document.querySelector('#consent'), '::backdrop').backdropFilter")
        if shots: page.screenshot(path=str(shots / f'advanced-summary-{scheme}.png'))
        page.keyboard.press('Escape')
        # Keyboard: Left goes to parent, Enter opens it.
        page.locator('[aria-selected="true"]').focus()
        page.keyboard.press('ArrowLeft')
        page.keyboard.press('Enter')
        assert page.locator('[aria-selected="true"]').get_attribute('aria-label').startswith('How does this relate to ODEs')
        # Hover preview shows the answer.
        rows.filter(has_text='highway').hover()
        page.locator('.graph-preview').get_by_text('Answer to: Compare with highway networks', exact=False).wait_for()
        if shots: page.screenshot(path=str(shots / f'preview-{scheme}.png'))
        # "hide" shows on hover only; it folds the follow-ups into a "+N".
        page.mouse.move(5, 5)
        assert not page.locator('[data-id="r3"] .graph-toggle').is_visible()
        page.locator('[data-id="r3"]').hover()
        page.locator('[data-id="r3"] .graph-toggle').click()
        assert page.locator('[data-id="r3"] .graph-toggle').inner_text() == '+2'
        # Branching from an earlier question: the new branch is selected and the chat shows it.
        page.mouse.move(5, 5)
        rows.filter(has_text='What is the gradient through the skip path?').click()
        page.locator('#question').fill('A new branch question')
        page.locator('#askDirect').click()
        page.locator('#status').get_by_text('Answer received', exact=False).wait_for()
        assert page.locator('[aria-selected="true"]').get_attribute('aria-label') == 'A new branch question'
        assert 0 <= top('A new branch question') < box() - 30, (top('A new branch question'), box())
        if shots: page.screenshot(path=str(shots / f'new-branch-{scheme}.png'))
        # LaTeX in the answer is drawn; a broken formula stays as text.
        last = page.locator('#thread article').last
        assert last.locator('.math-inline math').count() == 1 and last.locator('.math-display math').count() == 1
        assert '$\\frac{1}{$' in last.inner_text()
        if shots: last.scroll_into_view_if_needed(); page.screenshot(path=str(shots / f'math-{scheme}.png'))
        # Home returns to the whole map, with its header.
        page.get_by_role('button', name='Main menu').click()
        assert page.locator('[aria-selected="true"]').count() == 0
        assert page.locator('#graphTitle').is_visible()
        # Source summary: an edit is saved, rewritten by the model with it as context, and kept after reload.
        page.get_by_role('button', name='Summary').click()
        dialog = page.locator('#summaryDialog')
        assert dialog.get_by_label('Source summary').input_value() == 'ResNets add skip connections.\n- Depth trains well.'
        if shots: page.screenshot(path=str(shots / f'summary-{scheme}.png'))
        # Edit first asks: fix the summary, or add to My note.
        dialog.get_by_role('button', name='Edit', exact=True).click()
        dialog.get_by_text("Auto-generated. Edit only to add what's missing", exact=False).wait_for()
        if shots: page.screenshot(path=str(shots / f'summary-edit-ask-{scheme}.png'))
        dialog.get_by_role('button', name='Edit summary').click()
        dialog.get_by_label('Source summary').press('End')
        dialog.get_by_label('Source summary').type('\n- My extra point.')
        dialog.get_by_role('button', name='Save').click()
        page.locator('#status').get_by_text('Summary updated.', exact=True).wait_for()
        page.reload()
        page.get_by_role('tree', name='Conversation map').wait_for()
        page.get_by_role('button', name='Summary').click()
        assert dialog.get_by_label('Source summary').input_value() == 'Rewritten: ResNets add skip connections.\n- Depth trains well.\n- My extra point.'
        # My note: saved word for word, no rewrite, still there after reload.
        dialog.get_by_role('button', name='Edit', exact=True).click()
        dialog.get_by_role('button', name='Add to My note').click()
        page.keyboard.type('Compare with DenseNet.')
        if shots: page.screenshot(path=str(shots / f'summary-note-{scheme}.png'))
        dialog.get_by_role('button', name='Save').click()
        page.locator('#status').get_by_text('Note saved.', exact=False).wait_for()
        page.reload()
        page.get_by_role('tree', name='Conversation map').wait_for()
        page.get_by_role('button', name='Summary').click()
        assert dialog.get_by_label('My note on the summary').input_value() == 'Compare with DenseNet.'
        assert dialog.get_by_label('Source summary').input_value().startswith('Rewritten: ResNets')
        dialog.get_by_role('button', name='Close').click()
        # Advanced: the summary is read-only; My note is its own card, edited right there.
        page.get_by_role('button', name='Advanced').click()
        card = page.locator('.context-card', has_text='Source context')
        summary_box = card.get_by_role('textbox', name='Source summary')
        assert summary_box.input_value().startswith('Rewritten: ResNets add skip connections.')
        assert summary_box.evaluate('e => e.readOnly')                     # editing starts with Edit
        mine = page.get_by_role('textbox', name='My note on the summary')
        assert mine.input_value() == 'Compare with DenseNet.'
        # Edit on the summary shows the same advice as the Summary window first.
        card.get_by_role('button', name='Edit').click()
        card.get_by_text("Auto-generated. Edit only to add what's missing from the page.", exact=False).wait_for()
        if shots: page.mouse.move(5, 5); page.screenshot(path=str(shots / f'advanced-source-summary-{scheme}.png'))
        card.get_by_role('button', name='Add to My note').click()
        assert page.evaluate("document.activeElement.getAttribute('aria-label')") == 'My note on the summary'
        mine.fill('Compare with DenseNet and VGG.')
        page.get_by_label('Review question').fill('Note question?')       # leaving the note saves it
        page.locator('#send').click()
        page.get_by_text('Answer received', exact=False).wait_for()
        assert page.evaluate('window.lastContext.source_summary').endswith('Compare with DenseNet and VGG.')
        page.get_by_role('button', name='Summary').click()
        assert dialog.get_by_label('My note on the summary').input_value() == 'Compare with DenseNet and VGG.'
        dialog.get_by_role('button', name='Close').click()
        # "Edit summary" makes it editable in the card; the edit is sent and saved (then rewritten).
        page.get_by_role('button', name='Advanced').click()
        card = page.locator('.context-card', has_text='Source context')
        card.get_by_role('button', name='Edit').click()
        card.get_by_role('button', name='Edit summary').click()
        summary_box = card.get_by_role('textbox', name='Source summary')
        assert not summary_box.evaluate('e => e.readOnly')
        summary_box.fill('My fixed summary.')
        page.locator('#reviewQuestionInput').fill('Edited summary?')
        page.locator('#send').click()
        # (The mock store keeps no new answers, so this send ends in a revision error; what was sent is what counts.)
        page.wait_for_function("window.lastContext?.question === 'Edited summary?'")
        assert page.evaluate('window.lastContext.source_summary').startswith('My fixed summary.')
        page.wait_for_function("JSON.parse(sessionStorage.getItem('source')).summary.text.startsWith('Rewritten: My fixed summary.')")
        # One checkbox leaves out the whole source context.
        page.locator('#errorWindow button').click()
        page.get_by_role('button', name='Advanced').click()
        page.locator('.context-card', has_text='Source context').get_by_role('checkbox').uncheck()
        page.locator('#reviewQuestionInput').fill('No source context?')
        page.locator('#send').click()
        page.wait_for_function("window.lastContext?.question === 'No source context?'")
        assert page.evaluate('window.lastContext.source_summary') == ''
        # Delete, from the map: the row asks first.
        # (Reload first: the mock store kept none of the answers above, so it starts again from the fixture.)
        page.reload(); page.locator('.graph-row').first.wait_for()
        page.evaluate('window.keepQa = true')
        if page.get_by_role('button', name='Main menu').is_visible(): page.get_by_role('button', name='Main menu').click()
        folded = page.locator('.graph-toggle[data-folded="true"]')
        while folded.count(): folded.first.click()
        rows = page.locator('.graph-row')
        total = rows.count()
        # A question with no follow-ups.
        row = page.locator('.graph-row', has_text='Is it the same at inference time?')
        row.hover(); row.get_by_role('button', name='Delete').click()
        confirm = page.locator('.graph-confirm')
        assert confirm.locator('span').inner_text() == 'Delete this question?'
        assert confirm.get_by_role('button').all_inner_texts() == ['Delete', 'Cancel'], confirm.get_by_role('button').all_inner_texts()
        if shots: page.screenshot(path=str(shots / f'delete-confirm-{scheme}.png'))
        confirm.get_by_role('button', name='Cancel').click()
        assert rows.count() == total and page.locator('.graph-confirm').count() == 0
        row.hover(); row.get_by_role('button', name='Delete').click()
        page.keyboard.press('Escape')                                  # Esc backs out too
        assert page.locator('.graph-confirm').count() == 0
        row.hover(); row.get_by_role('button', name='Delete').click()
        page.locator('.graph-confirm').get_by_role('button', name='Delete').click()
        page.locator('#status').get_by_text('Deleted.').wait_for()
        assert rows.count() == total - 1
        # A question in the middle goes with the follow-ups built on it, and says how many.
        mid = page.locator('.graph-row', has_text='What is the gradient through the skip path?')
        mid.hover(); mid.get_by_role('button', name='Delete').click()
        assert page.locator('.graph-confirm span').inner_text() == 'Delete this and its 2 follow-ups?'
        page.locator('.graph-confirm').get_by_role('button', name='Delete').click()
        page.wait_for_function(f"document.querySelectorAll('.graph-row').length === {total - 4}")
        assert page.locator('.graph-row', has_text='Does this hold with layer norm before the block?').count() == 0
        assert page.locator('.graph-row', has_text='What about vanishing gradients at depth 1000?').count() == 0
        # A first question: the whole conversation.
        root = page.locator('.graph-row', has_text='Who introduced ResNets?')
        root.hover(); root.get_by_role('button', name='Delete').click()
        assert page.locator('.graph-confirm span').inner_text() == 'Delete this conversation and its 2 follow-ups?'
        if shots: page.screenshot(path=str(shots / f'delete-root-{scheme}.png'))
        page.locator('.graph-confirm').get_by_role('button', name='Delete').click()
        page.wait_for_function(f"document.querySelectorAll('.graph-row').length === {total - 7}")
        assert page.locator('.graph-row', has_text='Which year and venue?').count() == 0
        # Temporary conversation: incognito icon, very light when off, bright when on.
        toggle = page.locator('#sessionToggle')
        assert page.get_by_label('Temporary conversation').count() == 1
        if not page.locator('#unsaved').is_disabled():
            assert toggle.evaluate('e => getComputedStyle(e).opacity') == '0.3'
        assert not errors, errors
        page.close()
    browser.close()
server.shutdown()
print('browser_panel: ok')
