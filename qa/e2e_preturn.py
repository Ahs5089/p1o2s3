from playwright.sync_api import sync_playwright
import re, json
B='http://localhost:4000'
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1440,'height':900})
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.on('response', lambda r: r.status>=400 and '/api/' in r.url and '/auth/me' not in r.url and errs.append(f'{r.status} {r.url}'))
    pg.goto(B+'/login'); pg.fill('#email','manager@demo.pk'); pg.fill('#password','Demo@12345'); pg.click('form button.btn-primary'); pg.wait_for_url(B+'/')
    for status, label in [('received','before bill'), ('invoiced','after bill')]:
        grns = pg.evaluate(f"fetch('/api/grns?status={status}&from=2000-01-01&to=2100-01-01',{{headers:{{'X-Requested-With':'fetch'}}}}).then(r=>r.json())")
        g = grns[0]
        pg.goto(f"{B}/purchasing/grns/{g['id']}"); pg.wait_for_load_state('networkidle')
        pg.get_by_role('button', name='Return to vendor').click(); pg.wait_for_timeout(300)
        dlg = pg.locator('[role=dialog]')
        dlg.get_by_role('button', name=re.compile(r'^All ')).first.click()
        pg.fill('input[placeholder^="Damaged"]', 'QA test return')
        if status == 'invoiced':
            dlg.get_by_text('Vendor refunded money now').click(); pg.wait_for_timeout(200)
        pg.screenshot(path=f'/tmp/shots/pr_modal_{status}.png')
        dlg.get_by_role('button', name='Post return').click()
        pg.wait_for_url(re.compile(r'/purchasing/returns/\d+$')); pg.wait_for_load_state('networkidle')
        print(label, '→', pg.locator('h1').inner_text().replace('\n',' '))
        pg.screenshot(path=f'/tmp/shots/pr_detail_{status}.png', full_page=True)
    pg.goto(B+'/purchasing/returns'); pg.wait_for_load_state('networkidle')
    print('list rows:', pg.locator('tbody tr').count())
    pg.screenshot(path='/tmp/shots/pr_list.png', full_page=True)
    # GRN before-bill: bill should be net
    pg.goto(B+'/purchasing/grns?status=received'); pg.wait_for_load_state('networkidle')
    integ = pg.evaluate("fetch('/api/system/integrity',{headers:{'X-Requested-With':'fetch'}}).then(r=>r.json())")
    print('integrity:', json.dumps({k:(v.get('ok') if isinstance(v,dict) else v) for k,v in integ.items()}), integ['inventory'])
    # cashier cannot post
    ctx2 = b.new_context(); c = ctx2.new_page()
    c.goto(B+'/login'); c.fill('#email','cashier@demo.pk'); c.fill('#password','Demo@12345'); c.click('form button.btn-primary'); c.wait_for_url(re.compile(B+'/.*'))
    c.wait_for_timeout(800)
    st = c.evaluate("fetch('/api/purchase-returns',{method:'POST',headers:{'X-Requested-With':'fetch','Content-Type':'application/json'},body:JSON.stringify({grnId:1,items:[{grnItemId:1,qty:1}]})}).then(r=>r.status)")
    print('cashier POST status:', st)
    pg.goto(B+'/print/pr/1'); pg.wait_for_timeout(1200); pg.screenshot(path='/tmp/shots/pr_print.png')
    print('errors:', errs)
