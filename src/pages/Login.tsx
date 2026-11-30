import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { Spinner } from '@/components/ui';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [demo, setDemo] = useState<{ name: string; email: string; role: string }[]>([]);

  useEffect(() => { api.get<typeof demo>('/auth/demo').then(setDemo).catch(() => undefined); }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email.trim(), password);
      nav(loc.state?.from && loc.state.from !== '/login' ? loc.state.from : '/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink-950 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600/30 blur-3xl" />
        <div className="absolute -bottom-32 left-10 h-80 w-80 rounded-full bg-brand-400/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 font-bold">POS</div>
          <div className="text-lg font-semibold">Retail POS & Distribution ERP</div>
        </div>
        <div className="relative mt-auto max-w-lg">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Sell, stock and account — on one ledger that always balances.</h1>
          <ul className="mt-8 space-y-3 text-sm text-ink-300">
            {['Fast barcode POS with split payments, udhaar and Urdu receipts', 'Multi-outlet, multi-godown stock with moving-average costing', 'Purchase orders → GRN → vendor bills, with automatic double-entry', 'Live profit & loss, balance sheet and aging — no month-end surprises'].map((t) => (
              <li key={t} className="flex gap-3"><ShieldCheck className="h-5 w-5 shrink-0 text-brand-400" />{t}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-1 text-sm text-ink-500">Use your work email and password.</p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <div>
              <label className="label" htmlFor="email">Email</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
                <input id="email" type="email" autoComplete="username" required autoFocus className="input h-10 pl-9" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
                <input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" required className="input h-10 px-9" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="absolute right-2.5 top-2.5 text-ink-400 hover:text-ink-700" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
              </div>
            </div>
            {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</div>}
            <button className="btn btn-primary btn-lg w-full" disabled={busy}>{busy && <Spinner />} Sign in</button>
          </form>
          {demo.length > 0 && (
            <div className="mt-8 rounded-xl border border-dashed border-ink-300 p-4">
              <div className="text-xs text-ink-500"><span className="font-semibold uppercase tracking-wide">Demo accounts</span> · password <code className="rounded bg-ink-100 px-1 font-mono text-ink-800">Demo@12345</code></div>
              <div className="mt-2 space-y-1">
                {demo.map((d) => (
                  <button key={d.email} type="button" className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-ink-100" onClick={() => { setEmail(d.email); setPassword('Demo@12345'); }}>
                    <span className="font-medium text-ink-800">{d.role}</span><span className="text-ink-500">{d.email}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
