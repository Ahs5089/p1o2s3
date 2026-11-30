from playwright.sync_api import sync_playwright
B='http://localhost:4000'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1440,'height':900})
    pg.goto(B+'/login'); pg.wait_for_timeout(600); pg.screenshot(path='/tmp/shots/login.png')
    m=b.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True)
    m.goto(B+'/login'); m.fill('#email','cashier@demo.pk'); m.fill('#password','Demo@12345'); m.click('form button.btn-primary'); m.wait_for_url(B+'/pos'); m.wait_for_timeout(800)
    if m.get_by_role('button', name='Open register').count(): m.get_by_role('button', name='Open register').last.click(); m.wait_for_timeout(500)
    m.get_by_role('button', name='Pepsi 1.5L').first.click(); m.get_by_role('button', name='Philips 18W LED Bulb').first.click(); m.wait_for_timeout(300)
    m.screenshot(path='/tmp/shots/m_pos_catalog.png')
    m.get_by_role('button', name='Cart (2)').click(); m.wait_for_timeout(300); m.screenshot(path='/tmp/shots/m_pos_cart.png')
    m.get_by_role('button', name='Pay').last.click(); m.wait_for_timeout(500); m.screenshot(path='/tmp/shots/m_pos_pay.png')
    vis = m.get_by_role('button', name='Complete sale').is_visible(); print('complete sale visible on phone:', vis)
    m.get_by_role('button', name='Complete sale').click(); m.wait_for_timeout(1200)
    print('after sale cart tab:', m.get_by_role('button', name='Cart (0)').count() == 1)
    b.close()
