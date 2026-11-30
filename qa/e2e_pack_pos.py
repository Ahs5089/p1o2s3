from playwright.sync_api import sync_playwright
B='http://localhost:4000'
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1440,'height':900})
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.goto(B+'/login'); pg.fill('#email','cashier@demo.pk'); pg.fill('#password','Demo@12345'); pg.click('form button.btn-primary')
    pg.wait_for_url(B+'/pos'); pg.wait_for_load_state('networkidle')
    if pg.get_by_role('button', name='Open register').count(): pg.get_by_role('button', name='Open register').last.click(); pg.wait_for_timeout(500)
    pg.get_by_role('button', name='Pepsi 1.5L').first.click(); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='+1 ctn').first.click(); pg.wait_for_timeout(300)
    print('pos cart:', pg.locator('li', has_text='Pepsi 1.5L').first.inner_text().replace('\n',' | ')[:160])
    pg.screenshot(path='/tmp/shots/pack_pos.png')
    print('errors:', errs)
