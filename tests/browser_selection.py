"""DOM interaction test with simulated Chrome messaging (no provider requests)."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright
shots=Path(sys.argv[1]) if len(sys.argv)>1 else None

ext=Path(__file__).resolve().parents[1]/'extension'
source=(ext/'selection-ui.js').read_text()
math=[(ext/'vendor/katex.min.js').read_text(),(ext/'math.js').read_text()]   # injected before selection-ui.js, as worker.js does
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1000,'height':750})
    page.set_content('<main><p id="target">A residual connection preserves the input.</p><p id="other">Another concept.</p><form><p id="excluded">Excluded text</p></form></main>')
    page.evaluate('''()=>{
      const original=Element.prototype.attachShadow;Element.prototype.attachShadow=function(o){return original.call(this,{...o,mode:'open'});};
      let nodes=[],pending=null;window.calls=[];
      const path=id=>{const n=nodes.find(n=>n.id===id);return n?[...path(n.parent),n]:[];};
      window.chrome={runtime:{sendMessage:async msg=>{
        calls.push(msg.type);const text=getSelection().toString().trim();const matches=nodes.filter(n=>n.text===text);const options=matches.map(({id,question,parent})=>({id,question,parent}));
        if(msg.type==='db-anchors')return {ok:true,anchors:nodes.map(n=>({selector:n.text==='Another concept.'?'#other':'#target',text:n.text}))};
        if(msg.type==='db-resume'||msg.type==='db-branch'){const parent=msg.type==='db-branch'?msg.parent:matches.at(-1)?.id||null;return {ok:true,parent,thread:path(parent),options};}
        if(msg.type==='db-review'){pending={...msg,text};return {ok:true,reviewId:'review',body:{context:{question:msg.question,anchor:{text},history:path(msg.parent)}}};}
        if(msg.type==='db-confirm'){const n={id:String(nodes.length+1),parent:pending.parent,question:pending.question,answer:'Mock answer: '+pending.question,text:pending.text};nodes.push(n);return {ok:true,parent:n.id,thread:path(n.id),options:nodes.filter(x=>x.text===n.text)};}
        if(msg.type==='veritas-selection'){window.sent={...msg,selected:text};return {ok:true};}
        return {ok:false,error:'Unknown test action'};
      }}};
    }''')
    for script in math: page.add_script_tag(content=script)
    page.evaluate(source)
    def select(selector):
        page.evaluate('''selector=>{const r=document.createRange();r.selectNodeContents(document.querySelector(selector));getSelection().removeAllRanges();getSelection().addRange(r);}''',selector)
    def submit(q):
        page.get_by_role('textbox',name='Question about selected text').fill(q)
        page.get_by_role('button',name='Review',exact=True).click()
        page.get_by_role('button',name='Confirm & send').wait_for(state='visible')
        count=page.evaluate("calls.filter(x=>x==='db-confirm').length")
        page.get_by_role('button',name='Confirm & send').click()
        page.get_by_text('Mock answer: '+q,exact=True).wait_for()
        assert page.evaluate("calls.filter(x=>x==='db-confirm').length")==count+1
    select('#target');ask=page.get_by_role('button',name='Ask',exact=True);ask.wait_for(state='visible');bounds=ask.bounding_box();assert bounds['x']>=0 and bounds['x']+bounds['width']<=1000
    ask.click();page.get_by_text('Ask a short question about this text.').wait_for();submit('Why?');submit('How?')
    page.get_by_role('button',name='Close',exact=True).click();page.mouse.move(900,650);page.locator('#target').hover(position={'x':40,'y':8})
    page.get_by_text('Continue this conversation or select a branch.').wait_for(timeout=5000)
    assert page.get_by_text('Mock answer: How?',exact=True).is_visible()
    assert page.evaluate("calls.filter(x=>x==='db-confirm').length")==2
    page.get_by_role('combobox',name='Conversation branch').select_option(label='↳ Why?');page.get_by_text('Mock answer: How?',exact=True).wait_for(state='hidden');submit('Alternative?')
    page.get_by_role('button',name='Continue in side panel').click();page.wait_for_function('window.sent !== undefined');assert page.evaluate('window.sent')=={'type':'veritas-selection','draft':'','parent':'3','selected':'A residual connection preserves the input.'}
    select('#excluded');page.wait_for_timeout(200);assert not ask.is_visible()
    select('#other');ask.wait_for(state='visible');ask.click();page.get_by_text('Ask a short question about this text.').wait_for();assert not page.get_by_text('Mock answer: Why?',exact=True).is_visible();page.keyboard.press('Escape');assert not page.get_by_role('textbox',name='Question about selected text').is_visible()
    # Keyboard-only flow: Ctrl+Enter reviews, Ctrl+Enter again confirms; readable review summary.
    select('#target');ask.wait_for(state='visible');ask.click();page.get_by_text('Continue this conversation or select a branch.').wait_for()
    box=page.get_by_role('textbox',name='Question about selected text');box.fill('Keyboard?');box.press('Control+Enter')
    page.get_by_text('Check what will be sent, then confirm.').wait_for();assert page.get_by_text('The selected text (42 characters)').is_visible()
    if shots: page.screenshot(path=str(shots/'popup-review.png'))
    box.press('Control+Enter');page.get_by_text('Mock answer: Keyboard?',exact=True).wait_for()
    if shots: page.screenshot(path=str(shots/'popup-thread.png'))
    # Dragging the header moves the popup and it stays there when the page scrolls.
    pop=page.get_by_role('region',name='veritas quick question');before=pop.bounding_box()
    page.mouse.move(before['x']+60,before['y']+18);page.mouse.down();page.mouse.move(before['x']+260,before['y']+118,steps=5);page.mouse.up()
    after=pop.bounding_box();assert abs(after['x']-before['x']-200)<3 and abs(after['y']-before['y']-100)<3,(before,after)
    if shots: page.screenshot(path=str(shots/'popup-dragged.png'))
    # Math in an answer is drawn as an equation (MathML); a broken formula stays as its text.
    # This test page has no doctype (quirks mode), like some real pages.
    page.mouse.move(900,650);page.mouse.move(before['x']+260,before['y']+118)
    box.fill('Is $$\\frac{a}{b}$$ with $x^2$ or $\\frac{1}{$ ok?');box.press('Control+Enter');page.get_by_text('Check what will be sent, then confirm.').wait_for();box.press('Control+Enter')
    pop.locator('.math-display math').wait_for();assert pop.locator('.math-inline math').count()>=1
    assert pop.get_by_text('$\\frac{1}{$',exact=False).count()>=1
    if shots: page.screenshot(path=str(shots/'popup-math.png'))
    page.get_by_role('button',name='Close',exact=True).click()
    browser.close()
print('DOM popup: review, answer display, follow-up, hover restoration without confirm, branch switching, handoff, exclusions and Escape passed (messaging stub).')
