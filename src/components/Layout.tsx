import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Building2, ChevronDown, KeyRound, LogOut, Menu, Monitor, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { NAV, type NavGroup } from './nav';
import { cx, useToast } from './ui';
import { ChangePasswordModal } from '@/pages/settings/ChangePassword';

function Group({ g, onNavigate }: { g: NavGroup; onNavigate: () => void }) {
  const { can } = useAuth();
  const loc = useLocation();
  const items = g.items?.filter((i) => can(...i.perm)) ?? [];
  const active = items.some((i) => loc.pathname === i.to || (i.to !== '/' && loc.pathname.startsWith(i.to + '/')));
  const [open, setOpen] = useState(active);
  useEffect(() => { if (active) setOpen(true); }, [active]);
  const Icon = g.icon;

  if (g.to) {
    if (g.perm && !can(...g.perm)) return null;
    return (
      <NavLink to={g.to} end={g.to === '/'} onClick={onNavigate}
        className={({ isActive }) => cx('flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition', isActive ? 'bg-brand-600 text-white shadow-sm' : 'text-ink-300 hover:bg-white/5 hover:text-white')}>
        <Icon className="h-4 w-4" /> {g.label}
      </NavLink>
    );
  }
  if (!items.length) return null;
  return (
    <div>
      <button onClick={() => setOpen(!open)} className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition hover:bg-white/5', active ? 'text-white' : 'text-ink-300 hover:text-white')}>
        <Icon className="h-4 w-4" /> {g.label}
        <ChevronDown className={cx('ml-auto h-3.5 w-3.5 transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="ml-[1.1rem] mt-0.5 space-y-0.5 border-l border-white/10 pl-2.5">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end onClick={onNavigate}
              className={({ isActive }) => cx('block rounded-md px-2.5 py-1.5 text-[13px] transition', isActive ? 'bg-white/10 font-medium text-white' : 'text-ink-400 hover:text-white')}>
              {i.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { me, branch, switchBranch, logout, can } = useAuth();
  const [mobile, setMobile] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pw, setPw] = useState(false);
  const nav = useNavigate();
  const toast = useToast();
  if (!me) return null;

  const sidebar = (
    <div className="flex h-full flex-col bg-ink-950 text-white">
      <div className="flex items-center gap-2.5 px-4 py-4">
        <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600 text-sm font-bold">{me.store.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{me.store.name}</div>
          <div className="truncate text-[11px] text-ink-400">Retail POS & Distribution ERP</div>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-4" aria-label="Main">
        {NAV.map((g) => <Group key={g.label} g={g} onNavigate={() => setMobile(false)} />)}
      </nav>
      <div className="border-t border-white/10 px-4 py-3 text-[11px] text-ink-500">v0.1 · {me.user.role}</div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block no-print">{sidebar}</aside>
      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden no-print">
          <div className="absolute inset-0 bg-ink-950/50" onClick={() => setMobile(false)} />
          <div className="absolute inset-y-0 left-0 w-64">{sidebar}</div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-ink-200 bg-white/90 px-2 backdrop-blur sm:gap-3 sm:px-4 no-print">
          <button className="btn-ghost grid h-10 w-10 shrink-0 place-items-center rounded-md lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <Building2 className="hidden h-4 w-4 shrink-0 text-ink-400 sm:block" />
            {me.branches.length > 1 ? (
              <select aria-label="Branch" className="w-full min-w-0 max-w-[16rem] truncate rounded-md border-0 bg-transparent py-1 pl-1 pr-7 text-sm font-medium text-ink-800 focus:ring-2 focus:ring-brand-500" value={me.branchId}
                onChange={async (e) => { try { await switchBranch(Number(e.target.value)); toast.info('Branch switched'); } catch (err) { toast.error(err); } }}>
                {me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            ) : <span className="truncate text-sm font-medium text-ink-800">{branch?.name}</span>}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            {can('pos.sell') && <button className="btn btn-primary btn-sm h-9 px-2.5 sm:px-3" onClick={() => nav('/pos')} aria-label="Open POS" title="Open POS"><Monitor className="h-4 w-4" /><span className="hidden sm:inline"> Open POS</span></button>}
            <div className="relative">
              <button className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 hover:bg-ink-100 sm:gap-2 sm:px-2" onClick={() => setMenu(!menu)} aria-haspopup="menu" aria-expanded={menu} aria-label="Account menu">
                <div className="grid h-8 w-8 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{me.user.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</div>
                <div className="hidden text-left sm:block">
                  <div className="text-sm font-medium leading-tight text-ink-900">{me.user.name}</div>
                  <div className="text-[11px] leading-tight text-ink-500">{me.user.role}</div>
                </div>
                <ChevronDown className="hidden h-4 w-4 text-ink-400 sm:block" />
              </button>
              {menu && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
                  <div role="menu" className="card absolute right-0 z-20 mt-1 w-56 p-1 shadow-lg">
                    <div className="px-3 py-2 text-xs text-ink-500">{me.user.email}</div>
                    <button role="menuitem" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-ink-50" onClick={() => { setMenu(false); setPw(true); }}><KeyRound className="h-4 w-4" /> Change password</button>
                    <button role="menuitem" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-red-600 hover:bg-red-50" onClick={async () => { await logout(); nav('/login'); }}><LogOut className="h-4 w-4" /> Sign out</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
        <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 p-3 sm:p-4 md:p-6">
          <Outlet />
        </main>
      </div>
      {mobile && <button className="fixed right-3 top-3 z-50 rounded-full bg-white p-2 shadow lg:hidden" onClick={() => setMobile(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>}
      <ChangePasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}
