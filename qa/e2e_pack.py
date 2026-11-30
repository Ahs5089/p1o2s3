from playwright.sync_api import sync_playwright
import re
B='http://localhost:4000'
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1440,'height':900})
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.on('response', lambda r: r.status>=400 and '/api/' in r.url and '/auth/me' not in r.url and errs.append(f'{r.status} {r.url}'))
    pg.goto(B+'/login'); pg.fill('#email','manager@demo.pk'); pg.fill('#password','Demo@12345'); pg.click('form button.btn-primary'); pg.wait_for_url(B+'/')
    pg.goto(B+'/sales/invoice/new'); pg.wait_for_load_state('networkidle')
    s = pg.locator('label', has_text='Customer').locator('..').locator('select').first
    s.select_option(index=1); pg.wait_for_timeout(300)
    pg.get_by_placeholder('Search product, SKU or scan barcode…').fill('WTR-NS-15'); pg.wait_for_timeout(600); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    pg.locator('input[aria-label=Cartons]').first.fill('3'); pg.wait_for_timeout(150)
    print('after 3 ctn qty =', pg.locator('input[aria-label=Quantity]').first.input_value())
    pg.locator('input[aria-label=Quantity]').first.fill('22'); pg.wait_for_timeout(200)
    print('pack line:', pg.locator('tbody tr').first.inner_text().replace('\n',' | '))
    pg.screenshot(path='/tmp/shots/pack_invoice.png')
    pg.get_by_role('button', name='Post invoice').click(); pg.wait_for_url(re.compile(r'/sales/\d+$')); pg.wait_for_load_state('networkidle')
    sid = pg.url.rsplit('/',1)[1]
    pg.goto(f'{B}/print/sale/{sid}?format=a4'); pg.wait_for_timeout(1200)
    print('a4 item row:', pg.locator('tr', has_text='Nestl').first.inner_text().replace('\n',' | '))
    pg.goto(B+'/inventory/stock'); pg.wait_for_load_state('networkidle')
    print('stock row:', pg.locator('tr', has_text='WTR-NS-15').first.inner_text().replace('\n',' | ')[:200])
    # POS +1 ctn
    pg.goto(B+'/pos'); pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(500)
    if pg.get_by_role('button', name=re.compile('Open register')).count():
        print('register closed for manager - skipping POS')
    else:
        sc = pg.get_by_placeholder(re.compile('Scan|barcode', re.I)).first
        sc.fill('SD-PP-15'); sc.press('Enter'); pg.wait_for_timeout(600)
        pg.get_by_role('button', name='+1 ctn').first.click(); pg.wait_for_timeout(200)
        print('pos cart:', pg.locator('li', has_text='Pepsi 1.5L').first.inner_text().replace('\n',' | ')[:160])
        pg.screenshot(path='/tmp/shots/pack_pos.png')
    print('errors:', errs)
