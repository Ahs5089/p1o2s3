import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, ClipboardEdit, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/hooks';
import { date, money, todayLocal } from '@/lib/format';
import { Card, DataTable, DateRange, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, monthRange, useToast, type Range } from '@/components/ui';
import { LineItems, type Line } from '@/components/LineItems';

/* eslint-disable @typescript-eslint/no-explicit-any */
function AdjustmentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { data: lk } = useLookups();
  const { me } = useAuth();
  const toast = useToast();
  const reasons = useQuery({ queryKey: ['adj-reasons'], queryFn: () => api.get<string[]>('/adjustments/reasons') });
  const [warehouseId, setWarehouseId] = useState<number | ''>('');
  const [reason, setReason] = useState('Inventory audit');
  const [direction, setDirection] = useState<'add' | 'remove'>('remove');
  const [adjDate, setAdjDate] = useState(todayLocal());
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const wh = warehouseId || lk?.currentWarehouseId;
  return (
    <Modal open onClose={onClose} title="Stock adjustment" subtitle="Correct stock after a count, damage or expiry. Valued at moving-average cost and posted to Inventory Adjustments." size="xl" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !lines.length || !notes.trim()} onClick={async () => {
        setBusy(true);
        try { const r = await api.post<{ adjNo: string; value: number }>('/adjustments', { warehouseId: wh, date: adjDate, reason, notes, items: lines.map((l) => ({ productId: l.productId, qtyChange: direction === 'add' ? Math.abs(l.qty) : -Math.abs(l.qty) })) }); toast.success(`${r.adjNo} posted`, `Value impact Rs ${money(r.value)}`); onDone(); } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy && <Spinner />}Post adjustment</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-4">
        <Field label="Godown"><Select value={wh ?? ''} onChange={(e) => setWarehouseId(Number(e.target.value))}>{lk?.warehouses.filter((w) => w.branch_id === me?.branchId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
        <Field label="Direction"><Select value={direction} onChange={(e) => setDirection(e.target.value as 'add')}><option value="remove">Remove stock (−)</option><option value="add">Add stock (+)</option></Select></Field>
        <Field label="Reason"><Select value={reason} onChange={(e) => setReason(e.target.value)}>{reasons.data?.filter((r) => r !== 'Opening stock').map((r) => <option key={r}>{r}</option>)}</Select></Field>
        <Field label="Date"><Input type="date" value={adjDate} max={todayLocal()} onChange={(e) => setAdjDate(e.target.value)} /></Field>
      </div>
      <div className="mt-4 rounded-lg border border-ink-200"><LineItems lines={lines} onChange={setLines} mode="qty" qtyLabel={direction === 'add' ? 'Add qty' : 'Remove qty'} /></div>
      <Field label="Explanation (required)" className="mt-4"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What happened, who counted, where it was found…" /></Field>
    </Modal>
  );
}

export function Adjustments() {
  const [range, setRange] = useState<Range>(monthRange());
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const { can } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ['adjustments', range], queryFn: () => api.get<any[]>('/adjustments', range) });
  return (
    <div>
      <PageHeader title="Stock adjustments" subtitle="Audited corrections with a reason and value impact" actions={<><DateRange value={range} onChange={setRange} />{can('inventory.adjust') && <button className="btn btn-primary" onClick={() => setOpen(true)}><ClipboardEdit className="h-4 w-4" /> New adjustment</button>}</>} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => window.open(`/print/adjustment/${r.id}`, '_blank', 'width=900,height=1000')} exportName="adjustments"
          columns={[
            { key: 'no', header: 'Number', cell: (r) => <span className="font-medium">{r.adj_no}</span>, value: (r) => r.adj_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'wh', header: 'Godown', cell: (r) => r.warehouse, value: (r) => r.warehouse },
            { key: 'reason', className: 'wrap', header: 'Reason', cell: (r) => r.reason, value: (r) => r.reason },
            { key: 'notes', className: 'wrap', header: 'Notes', cell: (r) => <span className="text-ink-600">{r.notes}</span>, value: (r) => r.notes },
            { key: 'items', header: 'Lines', num: true, cell: (r) => r.items, value: (r) => r.items },
            { key: 'user', header: 'By', cell: (r) => r.user, value: (r) => r.user },
            { key: 'val', header: 'Value impact', num: true, cell: (r) => <span className={r.value < 0 ? 'text-red-600' : 'text-emerald-700'}>{money(r.value, { sign: true })}</span>, value: (r) => r.value },
            { key: 'p', header: '', cell: () => <Printer className="h-4 w-4 text-ink-400" /> },
          ]} />
      </Card>
      {open && <AdjustmentModal onClose={() => setOpen(false)} onDone={() => { setOpen(false); qc.invalidateQueries({ queryKey: ['adjustments'] }); }} />}
    </div>
  );
}

function TransferModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { data: lk } = useLookups();
  const toast = useToast();
  const [from, setFrom] = useState<number | ''>('');
  const [to, setTo] = useState<number | ''>('');
  const [tDate, setTDate] = useState(todayLocal());
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="Godown transfer" subtitle="Moves stock between godowns or branches. No accounting entry — the goods stay at cost." size="xl" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !from || !to || from === to || !lines.length} onClick={async () => {
        setBusy(true);
        try { const r = await api.post<{ transferNo: string }>('/transfers', { fromWarehouseId: from, toWarehouseId: to, date: tDate, notes: notes || null, items: lines.map((l) => ({ productId: l.productId, qty: l.qty })) }); toast.success(`${r.transferNo} done`); onDone(); } catch (e) { toast.error(e); } finally { setBusy(false); }
      }}>{busy && <Spinner />}Transfer stock</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="From godown"><Select value={from} onChange={(e) => setFrom(Number(e.target.value))}><option value="">—</option>{lk?.warehouses.map((w) => <option key={w.id} value={w.id}>{w.branch} · {w.name}</option>)}</Select></Field>
        <Field label="To godown"><Select value={to} onChange={(e) => setTo(Number(e.target.value))}><option value="">—</option>{lk?.warehouses.filter((w) => w.id !== from).map((w) => <option key={w.id} value={w.id}>{w.branch} · {w.name}</option>)}</Select></Field>
        <Field label="Date"><Input type="date" value={tDate} max={todayLocal()} onChange={(e) => setTDate(e.target.value)} /></Field>
      </div>
      <div className="mt-4 rounded-lg border border-ink-200"><LineItems lines={lines} onChange={setLines} mode="qty" showStock={false} /></div>
      <Field label="Notes" className="mt-4"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Vehicle, reason…" /></Field>
    </Modal>
  );
}

export function Transfers() {
  const [range, setRange] = useState<Range>(monthRange());
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const { can } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ['transfers', range], queryFn: () => api.get<any[]>('/transfers', range) });
  return (
    <div>
      <PageHeader title="Godown transfers" subtitle="Stock moved between godowns and branches" actions={<><DateRange value={range} onChange={setRange} />{can('inventory.transfer') && <button className="btn btn-primary" onClick={() => setOpen(true)}><ArrowRightLeft className="h-4 w-4" /> New transfer</button>}</>} />
      <Card pad={false}>
        <DataTable rows={data} loading={isLoading} rowKey={(r) => r.id} onRowClick={(r) => window.open(`/print/transfer/${r.id}`, '_blank', 'width=900,height=1000')} exportName="transfers"
          columns={[
            { key: 'no', header: 'Number', cell: (r) => <span className="font-medium">{r.transfer_no}</span>, value: (r) => r.transfer_no },
            { key: 'date', header: 'Date', cell: (r) => date(r.date), value: (r) => r.date },
            { key: 'from', header: 'From', cell: (r) => r.from_wh, value: (r) => r.from_wh },
            { key: 'to', header: 'To', cell: (r) => r.to_wh, value: (r) => r.to_wh },
            { key: 'items', header: 'Lines', num: true, cell: (r) => r.items, value: (r) => r.items },
            { key: 'notes', className: 'wrap', header: 'Notes', cell: (r) => <span className="text-ink-600">{r.notes}</span>, value: (r) => r.notes },
            { key: 'user', header: 'By', cell: (r) => r.user, value: (r) => r.user },
          ]} />
      </Card>
      {open && <TransferModal onClose={() => setOpen(false)} onDone={() => { setOpen(false); qc.invalidateQueries({ queryKey: ['transfers'] }); }} />}
    </div>
  );
}
