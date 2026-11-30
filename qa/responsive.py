"""Responsive sweep: every page at several widths. Reports page-level horizontal overflow,
elements that stick out of the viewport (outside a scroll container), tiny tap targets,
console / API errors, and saves screenshots."""
import sys, json
from playwright.sync_api import sync_playwright
BASE = 'http://localhost:4000'
sys.path.insert(0, '.')
import ast, re
_src = open(__file__.replace('responsive.py', 'smoke.py')).read()
BASE_PAGES = ast.literal_eval(re.search(r"else (\[.*?\])\n", _src, re.S).group(1))
EXTRA = ['/products/import', '/purchasing/grns/1', '/purchasing/invoices/1', '/purchasing/orders/1', '/sales/docs/quotations/new', '/settings/password']
PAGES = [p for p in BASE_PAGES if not p.startswith('/print')] + EXTRA
WIDTHS = [int(w) for w in (sys.argv[1] if len(sys.argv) > 1 else '360,390,768,1440').split(',')]
ONLY = sys.argv[2].split(',') if len(sys.argv) > 2 and sys.argv[2] else None
SHOTS = '--shots' in sys.argv
PROBE = """(vw) => {
  const out = [];
  const doc = document.documentElement.scrollWidth;
  const scroller = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && p.clientWidth < p.scrollWidth + 1) return true; } return false; };
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const st = getComputedStyle(el); if (st.position === 'fixed' && el.closest('[role=dialog]') === null && r.right > vw + 1) {}
    if (r.right > vw + 1 || r.left < -1) { if (!scroller(el)) out.push((el.tagName.toLowerCase() + '.' + (el.className && el.className.baseVal === undefined ? String(el.className).split(' ').slice(0,3).join('.') : '')) + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + '] ' + (el.innerText || '').slice(0, 40).replace(/\\n/g, ' ')); }
  }
  const small = [];
  if (vw < 500) for (const el of document.querySelectorAll('button, a, input, select')) { const r = el.getBoundingClientRect(); if (r.width && r.height && r.height < 28 && r.width < 28 && getComputedStyle(el).visibility !== 'hidden') small.push((el.getAttribute('aria-label') || el.innerText || el.tagName).slice(0, 25)); }
  return { doc, vw, out: out.slice(0, 6), small: [...new Set(small)].slice(0, 6) };
}"""
report = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for w in WIDTHS:
        ctx = b.new_context(viewport={'width': w, 'height': 820 if w < 800 else 900}, device_scale_factor=1, is_mobile=w < 800, has_touch=w < 800)
        page = ctx.new_page(); errs = []
        cur = {'u': ''}
        page.on('pageerror', lambda e: errs.append((cur['u'], 'pageerror', str(e)[:160])))
        page.on('console', lambda m: m.type == 'error' and errs.append((cur['u'], 'console', m.text[:160])))
        page.on('response', lambda r: r.status >= 400 and '/api/' in r.url and '/auth/me' not in r.url and errs.append((cur['u'], r.status, r.url.replace(BASE, ''))))
        page.goto(BASE + '/login'); page.wait_for_load_state('networkidle')
        if SHOTS and (not ONLY or '/login' in ONLY): page.screenshot(path=f'/tmp/rs/{w}_login.png', full_page=True)
        page.fill('#email', 'owner@demo.pk'); page.fill('#password', 'Demo@12345'); page.click('form button.btn-primary')
        page.wait_for_url(lambda u: '/login' not in u, timeout=10000)
        for path in (ONLY or PAGES):
            if path == '/login': continue
            cur['u'] = path
            page.goto(BASE + path); page.wait_for_load_state('networkidle'); page.wait_for_timeout(300)
            r = page.evaluate(PROBE, w)
            issues = {}
            if r['doc'] > r['vw'] + 1: issues['page_overflow'] = r['doc'] - r['vw']
            if r['out']: issues['sticking_out'] = r['out']
            if r['small']: issues['small_targets'] = r['small']
            if issues: report.setdefault(path, {})[w] = issues
            if SHOTS: page.screenshot(path=f"/tmp/rs/{w}_{path.strip('/').replace('/', '_').replace('?', '_').replace('=', '-') or 'home'}.png", full_page=True)
        if errs: report.setdefault('_errors', {})[w] = errs
        ctx.close()
print(json.dumps(report, indent=1, ensure_ascii=False))
