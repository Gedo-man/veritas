"""DOM interaction test of the page popup with simulated Chrome messaging (no provider requests)."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright
shots=Path(sys.argv[1]) if len(sys.argv)>1 else None
if shots: shots.mkdir(parents=True, exist_ok=True)

ext=Path(__file__).resolve().parents[1]/'extension'
source=(ext/'selection-ui.js').read_text()
math=[(ext/'vendor/katex.min.js').read_text(),(ext/'math.js').read_text()]   # injected before selection-ui.js, as worker.js and menu.js do
for scheme in ['light','dark']:
  with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1000,'height':750},color_scheme=scheme)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    # No doctype: quirks mode, like some real pages.
    page.set_content('<main><p id="target">A residual connection preserves the input.</p><p id="other">Another concept.</p>'
      # As on arXiv: hidden marks and extra spaces make the raw text differ from the selected text as shown.
      '<p id="tricky"><sup>†</sup>Equal <span style="display:none">hidden </span>contribution.   Listing\n   order is random.</p>'
      '<form><p id="excluded">Excluded text</p></form></main>')
    page.evaluate('''()=>{
      const original=Element.prototype.attachShadow;Element.prototype.attachShadow=function(o){return original.call(this,{...o,mode:'open'});};
      let nodes=[],pending=null;window.calls=[];window.listeners=[];
      const path=id=>{const n=nodes.find(n=>n.id===id);return n?[...path(n.parent),n]:[];};
      window.chrome={runtime:{onMessage:{addListener:f=>listeners.push(f)},sendMessage:async msg=>{
        calls.push(msg.type);const text=getSelection().toString().trim();const matches=nodes.filter(n=>n.text===text);const options=matches.map(({id,question,parent})=>({id,question,parent}));
        if(msg.type==='db-anchors')return {ok:true,anchors:nodes.map(n=>({selector:n.text==='Another concept.'?'#other':'#target',text:n.text}))};
        if(msg.type==='db-resume'||msg.type==='db-branch'){const parent=msg.type==='db-branch'?msg.parent:matches.at(-1)?.id||null;return {ok:true,parent,thread:path(parent),options};}
        if(msg.type==='db-review'){pending={...msg,text};window.lastProvider=msg.provider;return {ok:true,reviewId:'review',body:{provider:msg.provider,context:{question:msg.question,anchor:{text},history:path(msg.parent),
          source_summary:'Residual networks, summarised.\\n\\nMy note on the summary:\\nCompare with DenseNet.'}}};}
        if(msg.type==='db-confirm'){window.lastWithout=msg.without;const n={id:String(nodes.length+1),parent:pending.parent,question:pending.question,answer:'Mock answer: '+pending.question,text:pending.text};nodes.push(n);return {ok:true,parent:n.id,thread:path(n.id),options:nodes.filter(x=>x.text===n.text)};}
        if(msg.type==='db-unsaved'){if(typeof msg.set==='boolean')window.unsaved=msg.set;return {ok:true,unsaved:!!window.unsaved};}
        if(msg.type==='veritas-selection'){window.sent={...msg,selected:text};return {ok:true};}
        return {ok:false,error:'Unknown test action'};
      }}};
    }''')
    for script in math: page.add_script_tag(content=script)
    page.evaluate(source)
    pop=page.get_by_role('region',name='veritas quick question')
    box=page.get_by_role('textbox',name='Question about selected text')
    def select(selector):
        page.evaluate('''selector=>{const r=document.createRange();r.selectNodeContents(document.querySelector(selector));getSelection().removeAllRanges();getSelection().addRange(r);}''',selector)
    def ask_enter(q):
        count=page.evaluate("calls.filter(x=>x==='db-confirm').length")
        box.fill(q);box.press('Enter')
        page.get_by_text('Mock answer: '+q,exact=True).wait_for()
        assert page.evaluate("calls.filter(x=>x==='db-confirm').length")==count+1
    # 1. Select text: only an "Ask" button. Ask, type, Enter: the answer shows. No review step, no extra controls.
    select('#target');ask=page.get_by_role('button',name='Ask',exact=True);ask.wait_for(state='visible')
    assert page.locator('.toolbar button:visible').count()==1
    ask.click();box.wait_for()
    assert [o.strip() for o in pop.locator('.head select').locator('option').all_inner_texts()]==['Gemini','Gemini 🔍','Mock']   # the model, next to the title
    assert pop.locator('select:visible').count()==1 and pop.locator('.head .title svg').count()==1               # and the veritas icon
    assert pop.locator('.composer').get_by_role('button',name='Open side panel').is_visible()                    # side panel next to Send
    box.press('Enter');pop.get_by_text('Type a question first.').wait_for()
    ask_enter('Why?')
    assert page.evaluate('window.lastProvider')=='gemini'                 # Gemini unless changed in Advanced
    ask_enter('How?')
    if shots: page.screenshot(path=str(shots/f'popup-answer-{scheme}.png'))
    # Colors: black, white and red only.
    red=pop.get_by_role('button',name='Send question').evaluate('e=>getComputedStyle(e).backgroundColor')
    assert red=='rgb(37, 99, 235)',red                                # the one blue, light and dark
    # Temporary conversation: the incognito toggle next to the model, the same setting as the side panel's.
    clock=pop.get_by_role('button',name='Temporary conversation')
    assert clock.evaluate('e=>getComputedStyle(e).opacity')=='0.3'          # very light when off
    assert clock.get_attribute('aria-pressed')=='false'
    resumes=page.evaluate("calls.filter(x=>x==='db-resume').length")
    clock.click();page.wait_for_function("window.unsaved===true")
    assert clock.get_attribute('aria-pressed')=='true' and clock.evaluate('e=>getComputedStyle(e).opacity')=='1'   # bright when on
    page.wait_for_function(f"calls.filter(x=>x==='db-resume').length>{resumes}")   # reloads that mode's conversation
    clock.click();page.wait_for_function("window.unsaved===false")
    page.get_by_text('Mock answer: How?',exact=True).wait_for()
    # 2. Hovering text already asked about reopens its conversation.
    page.get_by_role('button',name='Close',exact=True).click();page.mouse.move(900,650);page.locator('#target').hover(position={'x':40,'y':8})
    page.get_by_text('Mock answer: How?',exact=True).wait_for(timeout=5000)
    assert page.evaluate("calls.filter(x=>x==='db-confirm').length")==2
    # 3. Advanced: what will be sent, background blurred; the selected text is the anchor (no picker).
    box.fill('Alternative?');pop.get_by_role('button',name='Advanced').click()
    sheet=pop.get_by_role('dialog',name='What will be sent');sheet.wait_for()
    assert 'blur' in pop.locator('.sheet').evaluate('e=>getComputedStyle(e).backdropFilter')
    assert [t.strip() for t in sheet.locator('.card label').all_inner_texts()]==['Selected text','Source context','Previous Q&A']
    assert sheet.locator('.part').all_inner_texts()==['Summary','My note']
    assert sheet.locator('select').count()==0                            # no anchor picker
    if shots: page.screenshot(path=str(shots/f'popup-advanced-{scheme}.png'))
    sheet.locator('.card',has_text='Source context').get_by_role('checkbox').uncheck()
    sheet.get_by_role('button',name='Send',exact=True).click()
    page.get_by_text('Mock answer: Alternative?',exact=True).wait_for()
    assert page.evaluate('window.lastWithout')==['source_summary']
    # 4. The header icon continues in the side panel.
    pop.get_by_role('button',name='Open side panel').click();page.wait_for_function('window.sent !== undefined')
    assert page.evaluate('window.sent')=={'type':'veritas-selection','draft':'','parent':'3','selected':'A residual connection preserves the input.'}
    # 5. Exclusions, other text, Escape.
    select('#excluded');page.wait_for_timeout(200);assert not ask.is_visible()
    select('#other');ask.wait_for(state='visible');ask.click();box.wait_for();assert not page.get_by_text('Mock answer: Why?',exact=True).is_visible()
    page.keyboard.press('Escape');assert not box.is_visible()
    # 6. Right-click "Ask veritas" (menu.js sends this message after injecting the script).
    select('#other');page.wait_for_timeout(200);page.evaluate("listeners.forEach(f=>f({type:'veritas-ask'}))");box.wait_for()
    assert pop.locator('.quote').inner_text()=='Another concept.'
    page.keyboard.press('Escape')
    # 6b. Text whose raw form differs from what the page shows still works (was "Selection changed").
    select('#tricky');ask.wait_for(state='visible');ask.click();box.wait_for()
    assert page.evaluate("getSelection().toString().trim()!==document.querySelector('#tricky').textContent.trim()")
    box.fill('Tricky?');box.press('Enter');page.get_by_text('Mock answer: Tricky?',exact=True).wait_for()
    assert not pop.get_by_text('Selection changed',exact=False).is_visible()
    page.keyboard.press('Escape')
    # 7. Dragging the header moves the popup.
    select('#target');ask.wait_for(state='visible');ask.click();box.wait_for()
    before=pop.bounding_box()
    page.mouse.move(before['x']+40,before['y']+16);page.mouse.down();page.mouse.move(before['x']+240,before['y']+116,steps=5);page.mouse.up()
    after=pop.bounding_box();assert abs(after['x']-before['x']-200)<3 and abs(after['y']-before['y']-100)<3,(before,after)
    # 8. Math in an answer is drawn as an equation (MathML); a broken formula stays as its text.
    page.mouse.move(after['x']+60,after['y']+60)
    box.fill('Is $$\\frac{a}{b}$$ with $x^2$ or $\\frac{1}{$ ok?');box.press('Enter')
    pop.locator('.math-display math').wait_for();assert pop.locator('.math-inline math').count()>=1
    assert pop.get_by_text('$\\frac{1}{$',exact=False).count()>=1
    if shots: page.screenshot(path=str(shots/f'popup-math-{scheme}.png'))
    page.get_by_role('button',name='Close',exact=True).click()
    assert not errors,errors
    browser.close()
print('DOM popup: ask on Enter, Advanced sheet (source context, no anchor picker, leave-out), hover restoration, right-click, handoff, exclusions, drag, math and colors passed (messaging stub).')
