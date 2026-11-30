import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, RotateCcw, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { readSheetFile, toCsv, type Grid } from '@/lib/sheet';
import { Badge, Card, DataTable, PageHeader, Select, Spinner, Tabs, Toggle, useToast } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface ColumnDef { key: string; label: string; required?: boolean; aliases: string[] }
interface Planned { line: number; action: 'create' | 'update' | 'skip' | 'error'; sku: string; name: string; errors: string[]; warnings: string[]; newCategory?: string; newSubcategory?: string; newBrand?: string }
interface Preview { summary: { total: number; create: number; update: number; skip: number; error: number }; rows: Planned[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function autoMap(headers: string[], cols: ColumnDef[]): (string | '')[] {
  const used = new Set<string>();
  return headers.map((h) => {
    const n = norm(h);
    const hit = cols.find((c) => !used.has(c.key) && (norm(c.key) === n || norm(c.label) === n || c.aliases.includes(n)));
    if (hit) used.add(hit.key);
    return hit?.key ?? '';
  });
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ACTION: Record<Planned['action'], { label: string; tone: 'green' | 'blue' | 'gray' | 'red' }> = {
  create: { label: 'New', tone: 'green' }, update: { label: 'Update', tone: 'blue' }, skip: { label: 'Skipped', tone: 'gray' }, error: { label: 'Error', tone: 'red' },
};

export function ProductImport() {
  const toast = useToast();
  const nav = useNavigate();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const { data: cols = [] } = useQuery({ queryKey: ['import-columns'], queryFn: () => api.get<ColumnDef[]>('/products-import/columns') });
  const [file, setFile] = useState<string>('');
  const [grid, setGrid] = useState<Grid | null>(null);
  const [map, setMap] = useState<(string | '')[]>([]);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [filter, setFilter] = useState<'all' | Planned['action']>('all');
  const [busy, setBusy] = useState<'' | 'read' | 'preview' | 'commit'>('');
  const [drag, setDrag] = useState(false);

  const headers = grid?.[0] ?? [];
  const body = useMemo(() => grid?.slice(1) ?? [], [grid]);
  const missing = cols.filter((c) => c.required && !map.includes(c.key));

  const rows = () => body.map((r) => {
    const o: Record<string, string> = {};
    map.forEach((k, i) => { if (k) o[k] = r[i] ?? ''; });
    return o;
  });

  const load = async (f: File | undefined) => {
    if (!f) return;
    setBusy('read'); setPreview(null);
    try {
      const g = await readSheetFile(f);
      if (g.length < 2) throw new Error('The file needs a header row and at least one product row');
      if (g.length - 1 > 3000) throw new Error(`The file has ${g.length - 1} rows: import at most 3,000 at a time`);
      setGrid(g); setFile(f.name); setMap(autoMap(g[0], cols));
    } catch (e) { toast.error(e); } finally { setBusy(''); if (input.current) input.current.value = ''; }
  };

  const runPreview = async () => {
    setBusy('preview');
    try { setPreview(await api.post<Preview>('/products-import/preview', { rows: rows(), updateExisting })); setFilter('all'); }
    catch (e) { toast.error(e); } finally { setBusy(''); }
  };

  const commit = async () => {
    setBusy('commit');
    try {
      const r = await api.post<{ created: number; updated: number; skipped: number }>('/products-import/commit', { rows: rows(), updateExisting });
      toast.success('Import complete', `${r.created} new, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped` : ''}.`);
      qc.invalidateQueries();
      nav('/products');
    } catch (e) { toast.error(e); } finally { setBusy(''); }
  };

  const reset = () => { setGrid(null); setFile(''); setMap([]); setPreview(null); };
  const template = () => download('product-import-template.csv', toCsv([
    cols.map((c) => c.label),
    ['FAN-001', 'Pak Fan 56" Ceiling Fan', 'پاک فین 56 انچ', '8964000123456', 'Fans', 'Ceiling', 'Pak Fan', 'pcs', 1, 9800, 10500, 12500, 5, 20],
    ['CBL-7/29', 'Cable 7/29 (per meter)', '', '', 'Cables', '', 'Pakistan Cables', 'm', 90, 310, 330, 380, 200, 0],
  ]));

  const shown = preview?.rows.filter((r) => filter === 'all' || r.action === filter) ?? [];
  const canImport = preview && !preview.summary.error && preview.summary.create + preview.summary.update > 0;

  return (
    <div>
      <PageHeader title="Import products" subtitle="Add or update many products at once from a CSV or Excel (.xlsx) file" actions={<>
        <button className="btn btn-secondary" onClick={template} disabled={!cols.length}><Download className="h-4 w-4" /> Download template</button>
        <Link className="btn btn-secondary" to="/products">Back to products</Link>
      </>} />

      {!grid ? (
        <Card>
          <div
            className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-14 text-center transition ${drag ? 'border-brand-500 bg-brand-50' : 'border-ink-200'}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); load(e.dataTransfer.files[0]); }}>
            {busy === 'read' ? <Spinner className="h-8 w-8" /> : <FileSpreadsheet className="h-10 w-10 text-ink-400" />}
            <div className="text-base font-medium text-ink-900">Drop a .csv or .xlsx file here</div>
            <div className="max-w-lg text-sm text-ink-500">The first row must hold column names. SKU, Name and Retail price are required. Categories and brands that don't exist yet are created for you. Up to 3,000 rows per file.</div>
            <button className="btn btn-primary mt-2" onClick={() => input.current?.click()}><Upload className="h-4 w-4" /> Choose file</button>
            <input ref={input} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => load(e.target.files?.[0])} />
          </div>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card title={<span className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-ink-500" /> {file} · {body.length} rows</span>} actions={<button className="btn btn-ghost btn-sm" onClick={reset}><RotateCcw className="h-4 w-4" /> Choose another file</button>}>
            <p className="mb-3 text-sm text-ink-600">Check how each column in your file maps to a product field. Columns set to “Ignore” are not imported.</p>
            <div className="overflow-x-auto rounded-lg border border-ink-200">
              <table className="table">
                <thead><tr><th>Column in file</th><th>Imports as</th><th>First values</th></tr></thead>
                <tbody>{headers.map((h, i) => (
                  <tr key={i}>
                    <td className="font-medium">{h || <span className="text-ink-400">(no name)</span>}</td>
                    <td className="w-64">
                      <Select value={map[i] ?? ''} aria-label={`Map ${h}`} onChange={(e) => { const v = e.target.value; setMap((m) => m.map((x, j) => (j === i ? v : x === v && v ? '' : x))); setPreview(null); }}>
                        <option value="">Ignore</option>
                        {cols.map((c) => <option key={c.key} value={c.key}>{c.label}{c.required ? ' *' : ''}</option>)}
                      </Select>
                    </td>
                    <td className="wrap text-ink-500">{body.slice(0, 3).map((r) => r[i]).filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <Toggle checked={updateExisting} onChange={(v) => { setUpdateExisting(v); setPreview(null); }} label="Update products whose SKU already exists" hint="Off: existing SKUs are skipped. On: their fields are overwritten by non-empty cells in the file." />
              <div className="flex items-center gap-3">
                {missing.length > 0 && <span className="text-sm text-red-700">Map {missing.map((m) => m.label).join(', ')} to continue</span>}
                <button className="btn btn-primary" disabled={!!missing.length || !!busy} onClick={runPreview}>{busy === 'preview' && <Spinner />}Check rows</button>
              </div>
            </div>
          </Card>

          {preview && (
            <Card pad={false} title="Preview" actions={
              <button className="btn btn-primary" disabled={!canImport || !!busy} onClick={commit}>{busy === 'commit' ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />}Import {preview.summary.create + preview.summary.update} products</button>
            }>
              <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-4 py-3">
                <Tabs value={filter} onChange={setFilter} items={[
                  { value: 'all', label: 'All', count: preview.summary.total },
                  { value: 'create', label: 'New', count: preview.summary.create },
                  { value: 'update', label: 'Update', count: preview.summary.update },
                  { value: 'skip', label: 'Skipped', count: preview.summary.skip },
                  { value: 'error', label: 'Errors', count: preview.summary.error },
                ]} />
                {preview.summary.error > 0
                  ? <span className="flex items-center gap-1.5 text-sm text-red-700"><AlertTriangle className="h-4 w-4" /> Nothing is saved until every error is fixed in the file and checked again.</span>
                  : <span className="text-sm text-ink-600">All rows are valid. Everything is saved together, or nothing is.</span>}
              </div>
              <DataTable rows={shown} rowKey={(r) => r.line} maxHeight="60vh" dense exportName="import-check"
                columns={[
                  { key: 'line', header: 'Row', num: true, cell: (r) => r.line, value: (r) => r.line },
                  { key: 'status', header: 'Result', cell: (r) => <Badge tone={ACTION[r.action].tone}>{ACTION[r.action].label}</Badge>, value: (r) => r.action },
                  { key: 'sku', header: 'SKU', cell: (r) => <span className="font-medium">{r.sku || '—'}</span>, value: (r) => r.sku },
                  { key: 'name', header: 'Name', className: 'wrap', cell: (r) => r.name || '—', value: (r) => r.name },
                  { key: 'notes', header: 'Notes', className: 'wrap', value: (r) => [...r.errors, ...r.warnings].join('; '), cell: (r) => (
                    <div className="space-y-0.5 text-xs">
                      {r.errors.map((e) => <div key={e} className="text-red-700">{e}</div>)}
                      {r.warnings.map((w) => <div key={w} className="text-amber-800">{w}</div>)}
                      {[r.newCategory && `New category: ${r.newCategory}`, r.newSubcategory && `New subcategory: ${r.newSubcategory}`, r.newBrand && `New brand: ${r.newBrand}`].filter(Boolean).map((n) => <div key={n as string} className="text-ink-500">{n}</div>)}
                    </div>
                  ) },
                ]} />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
