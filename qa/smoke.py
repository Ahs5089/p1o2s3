import sys, json
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:4000'
PAGES = sys.argv[1].split(',') if len(sys.argv) > 1 and sys.argv[1] else [
  '/', '/sales', '/sales/invoice/new', '/sales/docs/quotations', '/sales/docs/orders', '/sales/docs/challans', '/sales/returns', '/sales/registers',
  '/customers', '/customers/1', '/vendors', '/vendors/1', '/purchasing/orders', '/purchasing/orders/new', '/purchasing/grns', '/purchasing/grns/new', '/purchasing/invoices', '/purchasing/returns', '/purchasing/returns/1', '/print/pr/1',
  '/products', '/products/1', '/products/new', '/products/setup', '/inventory/stock', '/inventory/ledger', '/inventory/adjustments', '/inventory/transfers', '/inventory/labels',
  '/accounting/vouchers', '/accounting/accounts', '/accounting/ledger?account=3', '/accounting/journals', '/accounting/trial-balance', '/accounting/profit-loss', '/accounting/balance-sheet',
  '/reports', '/reports?tab=category', '/reports?tab=products', '/reports?tab=tax', '/reports?tab=receivables', '/reports?tab=payables',
  '/settings', '/settings/payment-methods', '/settings/branches', '/settings/users', '/settings/roles', '/settings/audit', '/settings/health',
  '/sales/1', '/print/sale/1?format=thermal', '/print/sale/1?format=a4', '/print/po/1', '/print/grn/1', '/pos',
]
user = sys.argv[2] if len(sys.argv) > 2 else 'owner@demo.pk'
shots = '--shots' in sys.argv
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    page = ctx.new_page()
    cur = {'url': ''}
    page.on('console', lambda m: m.type == 'error' and errors.append((cur['url'], 'console', m.text[:200])))
    page.on('pageerror', lambda e: errors.append((cur['url'], 'pageerror', str(e)[:300])))
    page.on('response', lambda r: r.status >= 400 and '/api/' in r.url and errors.append((cur['url'], r.status, r.url.replace(BASE, ''))))
    page.goto(BASE + '/login'); page.wait_for_load_state('networkidle'); errors.clear()
    page.fill('#email', user); page.fill('#password', 'Demo@12345'); page.click('form button.btn-primary')
    page.wait_for_url(lambda u: '/login' not in u, timeout=10000)
    for path in PAGES:
        cur['url'] = path
        page.goto(BASE + path)
        page.wait_for_load_state('networkidle')
        page.wait_for_timeout(250)
        body = page.inner_text('body')[:20000]
        for bad in ['Could not load', 'Something went wrong', 'Page not found', 'do not have permission']:
            if bad in body: errors.append((path, 'text', bad))
        if shots:
            name = path.strip('/').replace('/', '_').replace('?', '_').replace('=', '-') or 'dashboard'
            page.screenshot(path=f'/tmp/shots/{name}.png', full_page=False)
    b.close()
print(json.dumps(errors, indent=1) if errors else 'NO ERRORS')
