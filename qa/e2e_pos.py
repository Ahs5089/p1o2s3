from playwright.sync_api import sync_playwright, expect
import json
B='http://localhost:4000'
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1366,'height':800})
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.on('response', lambda r: r.status>=400 and '/api/' in r.url and '/auth/me' not in r.url and errs.append(f'{r.status} {r.url}'))
    pg.goto(B+'/login'); pg.fill('#email','cashier@demo.pk'); pg.fill('#password','Demo@12345'); pg.click('form button.btn-primary')
    pg.wait_for_url(B+'/pos'); pg.wait_for_load_state('networkidle')
    # open register modal appears automatically
    pg.get_by_role('button', name='Open register').last.click()
    pg.wait_for_timeout(500)
    # scan a barcode
    pg.fill('input[aria-label=Barcode]', '6955000150080'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    pg.fill('input[aria-label=Barcode]', '6955000150080'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    # tap product card
    pg.get_by_role('button', name='Pepsi 1.5L').first.click(); pg.wait_for_timeout(300)
    total = pg.locator('aside').get_by_text('Rs ', exact=False).last.inner_text()
    print('cart total', total)
    pg.screenshot(path='/tmp/shots/e2e_cart.png')
    pg.keyboard.press('F4'); pg.wait_for_timeout(400)
    pg.get_by_role('button', name='10,000').click()
    pg.screenshot(path='/tmp/shots/e2e_pay.png')
    pg.get_by_role('button', name='Complete sale').click()
    pg.wait_for_selector('text=Sale complete'); pg.wait_for_timeout(300)
    pg.screenshot(path='/tmp/shots/e2e_done.png')
    change = pg.locator('text=Change to return').locator('..').inner_text()
    print('change box:', change.replace('\n',' '))
    pg.get_by_role('button', name='New sale').click()
    # hold & recall
    pg.get_by_role('button', name='Philips 18W LED Bulb').first.click(); pg.wait_for_timeout(200)
    pg.keyboard.press('F8'); pg.wait_for_timeout(600)
    pg.get_by_role('button', name='Held').click(); pg.wait_for_timeout(400)
    pg.get_by_role('button', name='Recall').first.click(); pg.wait_for_timeout(400)
    print('after recall has bulb:', pg.locator('aside').get_by_text('Philips 18W LED Bulb').count() > 0)
    # walk-in credit should be blocked
    pg.keyboard.press('F4'); pg.wait_for_timeout(300)
    pg.get_by_role('dialog').locator('input[type=number]').first.fill('0'); pg.wait_for_timeout(200)
    print('credit warning shown:', pg.get_by_text('Credit (udhaar) needs a registered customer').count() > 0)
    pg.get_by_role('button', name='Exact').click(); pg.get_by_role('button', name='Complete sale').click(); pg.wait_for_selector('text=Sale complete'); pg.get_by_role('button', name='New sale').click()
    # return the first sale
    rec = pg.evaluate("fetch('/api/sales?channel=pos&pageSize=5',{headers:{'X-Requested-With':'XMLHttpRequest'}}).then(r=>r.json()).then(d=>d.rows.map(x=>x.sale_no))")
    print('my sales today:', rec)
    pg.get_by_role('button', name='Return').click(); pg.wait_for_timeout(300)
    pg.get_by_placeholder('Receipt / invoice no.').fill(rec[0]); pg.get_by_role('button', name='Find').click(); pg.wait_for_timeout(500)
    pg.get_by_role('dialog').locator('tbody input[type=number]').first.fill('1'); pg.wait_for_timeout(200)
    pg.get_by_role('button', name='Post return').click(); pg.wait_for_timeout(800)
    pg.screenshot(path='/tmp/shots/e2e_return.png')
    # close register
    pg.get_by_role('button', name='Close register').click(); pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/shots/e2e_close.png')
    exp = pg.get_by_text('Expected in drawer').locator('..').inner_text()
    print('expected:', exp.replace('\n',' '))
    pg.get_by_role('dialog').locator('input[type=number]').first.fill(exp.split()[-1].replace(',','').replace('−','-'))
    pg.wait_for_timeout(200)
    with pg.expect_popup() as pop:
        pg.get_by_role('button', name='Close & print Z-report').click()
    z = pop.value; z.wait_for_load_state('networkidle'); z.wait_for_timeout(500)
    z.screenshot(path='/tmp/shots/e2e_z.png')
    print('Z report has variance:', 'Variance' in z.inner_text('body'))
    b.close()
print('ERRORS', json.dumps(errs) if errs else 'none')
