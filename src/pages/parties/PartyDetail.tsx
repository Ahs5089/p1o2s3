import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Banknote, FilePlus2, Pencil, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, money } from '@/lib/format';
import { Badge, Card, DataTable, ErrorState, KeyVal, Loading, PageHeader, Stat, Tabs } from '@/components/ui';
import { PartyForm, type PartyKind } from './Parties';
import { VoucherModal } from '../accounting/Vouchers';
import { SaleStatus } from '../sales/SalesList';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SOURCE_LINK: Record<string, (id: number) => string> = {
  pos_sale: (id) => `/sales/${id}`, sale_invoice: (id) => `/sales/${id}`, purchase_invoice: (id) => `/purchasing/invoices/${id}`, purchase_return: (id) => `/purchasing/returns/${id}`,
};

export function PartyDetail({ kind }: { kind: PartyKind }) {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState(false);
  const [tab, setTab] = useState<'ledger' | 'open' | 'docs'>('ledger');
  const { data: p, isLoading, error, refetch } = useQuery({ queryKey: [kind, id], queryFn: () => api.get<any>(`/${kind}s/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !p) return <ErrorState error={error} retry={refetch} />;
  const isC = kind === 'customer';
  const overdue = p.open.items.filter((i: any) => Date.now() - Date.parse(i.date) > 30 * 864e5).reduce((s: number, i: any) => s + i.remaining, 0);
  return (
    <div>
      <PageHeader back={<button className="mb-1 flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800" onClick={() => nav(`/${kind}s`)}><ArrowLeft className="h-3 w-3" /> {isC ? 'Customers' : 'Vendors'}</button>}
        title={<span className="flex items-center gap-2">{p.name} {!p.active && <Badge tone="red">Inactive</Badge>}</span>} subtitle={`${p.code} · ${[p.phone, p.city].filter(Boolean).join(' · ')}`}
        actions={<>
          <button className="btn btn-secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Statement</button>
          {can(isC ? 'customers.manage' : 'vendors.manage') && <button className="btn btn-secondary" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" /> Edit</button>}
          {isC && can('sales.invoice') && <button className="btn btn-secondary" onClick={() => nav('/sales/invoice/new', { state: { prefill: { customerId: p.id } } })}><FilePlus2 className="h-4 w-4" /> New invoice</button>}
          {can('accounting.post') && <button className="btn btn-primary" onClick={() => setPay(true)}><Banknote className="h-4 w-4" /> {isC ? 'Receive payment' : 'Make payment'}</button>}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label={isC ? 'Balance receivable' : 'Balance payable'} value={`Rs ${money(p.balance)}`} tone={p.balance > 0 ? (isC ? 'violet' : 'amber') : 'green'} />
        <Stat label="Over 30 days" value={`Rs ${money(overdue)}`} tone={overdue > 0 ? 'red' : 'green'} />
        {isC ? <Stat label="Credit limit" value={p.credit_limit ? `Rs ${money(p.credit_limit)}` : 'No limit'} sub={p.credit_limit ? <span>{Math.round((p.balance / p.credit_limit) * 100)}% used</span> : undefined} tone="gray" />
          : <Stat label="Purchase invoices" value={p.invoices.length} tone="gray" />}
        {isC ? <Stat label="Lifetime billed" value={`Rs ${money(p.stats.billed)}`} sub={<span>{p.stats.bills} bills</span>} tone="blue" />
          : <Stat label="Open purchase orders" value={p.orders.filter((o: any) => ['sent', 'partial'].includes(o.status)).length} tone="blue" />}
      </div>
      <div className="grid gap-5 xl:grid-cols-4">
        <Card title="Profile" className="xl:col-span-1">
          <KeyVal cols={1} items={[
            ['Contact person', p.contact_person], ['Phone', p.phone], ['Email', p.email], ['Address', p.address], ['City', p.city],
            ...(isC ? [['CNIC', p.cnic], ['Sales tax', p.gst_status === 'none' ? 'N/A' : p.gst_status], ['Income tax', p.filer_status === 'none' ? 'N/A' : p.filer_status.replace('_', '-')]] as [string, string][] : []),
            ['Opening balance', `Rs ${money(p.opening_balance)}`], ['Since', date(p.created_at)],
          ]} />
        </Card>
        <div className="xl:col-span-3">
          <Tabs className="mb-3 w-fit" value={tab} onChange={setTab} items={[{ value: 'ledger', label: 'Account statement' }, { value: 'open', label: 'Open bills', count: p.open.items.length }, { value: 'docs', label: isC ? 'Sales' : 'Purchases' }]} />
          <Card pad={false}>
            {tab === 'ledger' && (
              <DataTable rows={[...p.ledger].reverse()} rowKey={(r: any) => `${r.entry_no}-${r.debit}-${r.credit}`} exportName={`${p.code}-statement`} maxHeight="60vh"
                columns={[
                  { key: 'date', header: 'Date', cell: (r: any) => date(r.date), value: (r: any) => r.date },
                  { key: 'ref', header: 'Reference', cell: (r: any) => (SOURCE_LINK[r.source_type] && r.source_id ? <Link className="font-medium text-brand-700 hover:underline" to={SOURCE_LINK[r.source_type](r.source_id)} onClick={(e) => e.stopPropagation()}>{r.source_no ?? r.entry_no}</Link> : <span className="font-medium">{r.source_no ?? r.entry_no}</span>), value: (r: any) => r.source_no ?? r.entry_no },
                  { key: 'desc', className: 'wrap', header: 'Description', cell: (r: any) => <span className="text-ink-600">{r.narration}</span>, value: (r: any) => r.narration },
                  { key: 'dr', header: isC ? 'Billed (Dr)' : 'Paid (Dr)', num: true, cell: (r: any) => (r.debit ? money(r.debit, { decimals: true }) : ''), value: (r: any) => r.debit },
                  { key: 'cr', header: isC ? 'Received (Cr)' : 'Billed (Cr)', num: true, cell: (r: any) => (r.credit ? money(r.credit, { decimals: true }) : ''), value: (r: any) => r.credit },
                  { key: 'bal', header: 'Balance', num: true, cell: (r: any) => <span className="font-medium">{money(r.balance, { decimals: true })}</span>, value: (r: any) => r.balance },
                ]} />
            )}
            {tab === 'open' && (
              <DataTable rows={p.open.items} rowKey={(r: any) => r.entry_no} empty={<div className="p-8 text-center text-sm text-ink-500">All bills are settled{p.open.advance > 0 ? ` · advance of Rs ${money(p.open.advance)}` : ''}.</div>}
                columns={[
                  { key: 'date', header: 'Date', cell: (r: any) => date(r.date) },
                  { key: 'ref', header: 'Document', cell: (r: any) => <span className="font-medium">{r.source_no ?? r.entry_no}</span> },
                  { key: 'age', header: 'Age', cell: (r: any) => { const d = Math.floor((Date.now() - Date.parse(r.date)) / 864e5); return <Badge tone={d > 60 ? 'red' : d > 30 ? 'amber' : 'gray'}>{d} days</Badge>; } },
                  { key: 'amt', header: 'Bill amount', num: true, cell: (r: any) => money(r.amount, { decimals: true }) },
                  { key: 'rem', header: 'Still open', num: true, cell: (r: any) => <span className="font-semibold">{money(r.remaining, { decimals: true })}</span> },
                ]} />
            )}
            {tab === 'docs' && (isC ? (
              <DataTable rows={p.sales} rowKey={(r: any) => r.id} onRowClick={(r: any) => nav(`/sales/${r.id}`)}
                columns={[
                  { key: 'no', header: 'Document', cell: (r: any) => <span className="font-medium">{r.sale_no}</span> },
                  { key: 'date', header: 'Date', cell: (r: any) => date(r.date) },
                  { key: 't', header: 'Type', cell: (r: any) => (r.channel === 'pos' ? 'POS' : 'Invoice') },
                  { key: 'tot', header: 'Total', num: true, cell: (r: any) => money(r.total) },
                  { key: 'due', header: 'On credit', num: true, cell: (r: any) => (r.due ? money(r.due) : '—') },
                  { key: 's', header: 'Status', cell: (r: any) => <SaleStatus s={r} /> },
                ]} />
            ) : (
              <DataTable rows={p.invoices} rowKey={(r: any) => r.id} onRowClick={(r: any) => nav(`/purchasing/invoices/${r.id}`)}
                columns={[
                  { key: 'no', header: 'Invoice', cell: (r: any) => <span className="font-medium">{r.pi_no}</span> },
                  { key: 'grn', header: 'GRN', cell: (r: any) => r.grn_no },
                  { key: 'date', header: 'Date', cell: (r: any) => date(r.date) },
                  { key: 'due', header: 'Due', cell: (r: any) => date(r.due_date) },
                  { key: 'tot', header: 'Total', num: true, cell: (r: any) => money(r.total) },
                  { key: 'paid', header: 'Paid on invoice', num: true, cell: (r: any) => money(r.paid_now) },
                ]} />
            ))}
          </Card>
        </div>
      </div>
      {edit && <PartyForm kind={kind} initial={p} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); refetch(); qc.invalidateQueries({ queryKey: ['lookups'] }); }} />}
      {pay && <VoucherModal type={isC ? 'receipt' : 'payment'} partyId={p.id} suggested={Math.max(0, p.balance)} onClose={() => setPay(false)} onDone={() => { setPay(false); refetch(); }} />}
    </div>
  );
}
