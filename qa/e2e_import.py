from playwright.sync_api import sync_playwright
import re
B='http://localhost:4000'
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1440,'height':900})
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.on('response', lambda r: r.status>=400 and '/api/' in r.url and '/auth/me' not in r.url and errs.append(f'{r.status} {r.url}'))
    pg.goto(B+'/login'); pg.fill('#email','owner@demo.pk'); pg.fill('#password','Demo@12345'); pg.click('form button.btn-primary'); pg.wait_for_url(B+'/')
    pg.goto(B+'/products'); pg.wait_for_load_state('networkidle')
    pg.get_by_role('button', name='Import').click(); pg.wait_for_url(B+'/products/import'); pg.wait_for_load_state('networkidle')
    pg.screenshot(path='/tmp/shots/imp_empty.png')
    pg.set_input_files('input[type=file]', '/tmp/imp/products.xlsx'); pg.wait_for_timeout(600)
    maps = [s.input_value() for s in pg.locator('select[aria-label^="Map"]').all()]
    print('auto-map:', maps)
    pg.get_by_text('Update products whose SKU already exists').click()
    pg.get_by_role('button', name='Check rows').click(); pg.wait_for_timeout(800)
    print('import btn disabled (has errors):', pg.get_by_role('button', name=re.compile(r'^Import \d+ products')).is_disabled())
    pg.screenshot(path='/tmp/shots/imp_preview_err.png', full_page=True)
    # CSV with semicolons and quoted quotes: should be all valid
    pg.get_by_role('button', name='Choose another file').click()
    pg.set_input_files('input[type=file]', '/tmp/imp/products.csv'); pg.wait_for_timeout(500)
    pg.get_by_role('button', name='Check rows').click(); pg.wait_for_timeout(800)
    print('csv preview text:', pg.locator('tbody').last.inner_text().replace('\n',' | ')[:300])
    btn = pg.get_by_role('button', name=re.compile(r'^Import \d+ products'))
    print('csv import enabled:', btn.is_enabled())
    btn.click(); pg.wait_for_url(B+'/products'); pg.wait_for_load_state('networkidle')
    r = pg.evaluate("fetch('/api/products?search=CSV-',{headers:{'X-Requested-With':'fetch'}}).then(r=>r.json())")
    print('imported:', [(x['sku'], x['name'], x['retail_price']) for x in r['rows']] if 'rows' in r else r)
    # cashier denied
    c = b.new_context().new_page()
    c.goto(B+'/login'); c.fill('#email','cashier@demo.pk'); c.fill('#password','Demo@12345'); c.click('form button.btn-primary'); c.wait_for_timeout(1200)
    print('cashier preview status:', c.evaluate("fetch('/api/products-import/preview',{method:'POST',headers:{'X-Requested-With':'fetch','Content-Type':'application/json'},body:JSON.stringify({rows:[{sku:'x',name:'y',retail_price:1}]})}).then(r=>r.status)"))
    print('bad key status:', pg.evaluate("fetch('/api/products-import/preview',{method:'POST',headers:{'X-Requested-With':'fetch','Content-Type':'application/json'},body:JSON.stringify({rows:[{sku:'x',name:'y',retail_price:1,avg_cost:5}]})}).then(r=>r.status)"))
    print('errors:', [e for e in errs if 'products-import/preview' not in e])
