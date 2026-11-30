import { q, tx } from '../db.js';
import { badRequest } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import type { Ctx } from '../lib/context.js';
import { createProduct, updateProduct, type ProductInput } from './masters.js';

/** Columns accepted in a product import file. Header matching ignores case, spaces and punctuation. */
export const PRODUCT_IMPORT_COLUMNS = [
  { key: 'sku', label: 'SKU', required: true, aliases: ['code', 'itemcode', 'productcode'] },
  { key: 'name', label: 'Name', required: true, aliases: ['productname', 'itemname', 'description'] },
  { key: 'name_ur', label: 'Urdu name', aliases: ['urdu', 'nameurdu'] },
  { key: 'barcode', label: 'Barcode', aliases: ['ean', 'upc'] },
  { key: 'category', label: 'Category', aliases: [] },
  { key: 'subcategory', label: 'Subcategory', aliases: ['subcat'] },
  { key: 'brand', label: 'Brand', aliases: ['company', 'manufacturer'] },
  { key: 'uom', label: 'Unit', aliases: ['uom', 'units'] },
  { key: 'pack_size', label: 'Pack size', aliases: ['packqty', 'cartonsize'] },
  { key: 'purchase_price', label: 'Cost price', aliases: ['purchaseprice', 'cost', 'costprice', 'tp'] },
  { key: 'trade_price', label: 'Trade price', aliases: ['wholesaleprice', 'wholesale'] },
  { key: 'retail_price', label: 'Retail price', required: true, aliases: ['saleprice', 'price', 'mrp', 'rp', 'retail'] },
  { key: 'alert_qty', label: 'Reorder level', aliases: ['alertqty', 'minstock', 'reorder'] },
  { key: 'opening_qty', label: 'Opening qty', aliases: ['openingstock', 'qty', 'stock'] },
] as const;

export type ImportKey = (typeof PRODUCT_IMPORT_COLUMNS)[number]['key'];
export type RawRow = Partial<Record<ImportKey, string | number | null>>;

export interface PlannedRow {
  line: number;
  action: 'create' | 'update' | 'skip' | 'error';
  sku: string;
  name: string;
  errors: string[];
  warnings: string[];
  input?: ProductInput;
  existingId?: number;
  newCategory?: string;
  newSubcategory?: string;
  newBrand?: string;
}

const MAX_ROWS = 3000;
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

function number(v: unknown, field: string, errors: string[], opts: { min?: number; integer?: boolean } = {}): number | undefined {
  const s = text(v).replace(/,/g, '').replace(/^rs\.?\s*/i, '');
  if (s === '') return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) { errors.push(`${field} "${text(v)}" is not a number`); return undefined; }
  if (opts.min !== undefined && n < opts.min) { errors.push(`${field} cannot be below ${opts.min}`); return undefined; }
  if (n > 1e10) { errors.push(`${field} is too large`); return undefined; }
  return n;
}

const lc = (s: string) => s.toLowerCase();

/**
 * Validates every row against the catalogue and against the other rows in the
 * file, without writing anything. The same function drives the commit, so what
 * the preview shows is exactly what gets saved.
 */
export function planProductImport(rows: RawRow[], opts: { updateExisting: boolean }): { rows: PlannedRow[]; summary: Record<string, number> } {
  if (!rows.length) throw badRequest('The file has no data rows');
  if (rows.length > MAX_ROWS) throw badRequest(`Import at most ${MAX_ROWS} rows at a time: split the file`);

  const categories = q.all<{ id: number; name: string; parent_id: number | null }>('SELECT id, name, parent_id FROM categories WHERE active = 1');
  const brands = new Map(q.all<{ id: number; name: string }>('SELECT id, name FROM brands').map((b) => [lc(b.name), b.id]));
  const uoms = q.all<{ id: number; name: string; symbol: string }>('SELECT id, name, symbol FROM uoms');
  const seenSku = new Map<string, number>();
  const seenBarcode = new Map<string, number>();

  const planned = rows.map((r, i): PlannedRow => {
    const line = i + 2; // header is line 1
    const errors: string[] = [];
    const warnings: string[] = [];
    const sku = text(r.sku);
    const name = text(r.name);
    if (!sku && !name && !text(r.retail_price)) return { line, action: 'skip', sku, name, errors, warnings };
    if (!sku) errors.push('SKU is required');
    else if (sku.length > 40) errors.push('SKU is longer than 40 characters');
    if (!name) errors.push('Name is required');
    else if (name.length > 160) errors.push('Name is longer than 160 characters');

    if (sku) {
      const dup = seenSku.get(lc(sku));
      if (dup) errors.push(`SKU repeats line ${dup}`);
      else seenSku.set(lc(sku), line);
    }
    const barcode = text(r.barcode);
    if (barcode) {
      if (barcode.length > 64) errors.push('Barcode is too long');
      const dup = seenBarcode.get(barcode);
      if (dup) errors.push(`Barcode repeats line ${dup}`);
      else seenBarcode.set(barcode, line);
    }

    const existing = sku ? q.get<Record<string, number | string | null> & { id: number }>('SELECT * FROM products WHERE sku = ?', sku) : undefined;
    if (existing && !opts.updateExisting) return { line, action: 'skip', sku, name, errors: [], warnings: ['SKU already exists: left unchanged'] };
    if (barcode) {
      const owner = q.get<{ id: number; sku: string }>('SELECT id, sku FROM products WHERE barcode = ?', barcode);
      if (owner && owner.id !== existing?.id) errors.push(`Barcode is already used by ${owner.sku}`);
    }

    const retail = number(r.retail_price, 'Retail price', errors, { min: 0 });
    const cost = number(r.purchase_price, 'Cost price', errors, { min: 0 });
    const trade = number(r.trade_price, 'Trade price', errors, { min: 0 });
    const pack = number(r.pack_size, 'Pack size', errors, { min: 0.001 });
    const alert = number(r.alert_qty, 'Reorder level', errors, { min: 0 });
    const opening = number(r.opening_qty, 'Opening qty', errors, { min: 0 });
    if (retail === undefined && !existing && !errors.some((e) => e.startsWith('Retail'))) errors.push('Retail price is required');
    if (retail !== undefined && cost !== undefined && cost > retail) warnings.push('Cost is higher than the retail price');
    if (opening && existing) warnings.push('Opening qty is ignored for existing products: use a stock adjustment');
    if (opening && !cost && !existing) warnings.push('Opening stock will be valued at zero cost');

    // Category / subcategory / brand / unit
    let newCategory: string | undefined;
    let newSubcategory: string | undefined;
    let newBrand: string | undefined;
    let categoryId: number | null | undefined;
    let subcategoryId: number | null | undefined;
    const catName = text(r.category);
    const subName = text(r.subcategory);
    if (catName) {
      const c = categories.find((x) => x.parent_id === null && lc(x.name) === lc(catName));
      if (c) categoryId = c.id; else newCategory = catName;
      if (subName) {
        const s = c && categories.find((x) => x.parent_id === c.id && lc(x.name) === lc(subName));
        if (s) subcategoryId = s.id; else newSubcategory = subName;
      }
    } else if (subName) errors.push('Subcategory given without a category');
    const brandName = text(r.brand);
    if (brandName) {
      const b = brands.get(lc(brandName));
      if (b) { /* resolved at commit */ } else newBrand = brandName;
    }
    let uomId: number | null | undefined;
    const uomName = text(r.uom);
    if (uomName) {
      const u = uoms.find((x) => lc(x.symbol) === lc(uomName) || lc(x.name) === lc(uomName));
      if (u) uomId = u.id; else errors.push(`Unknown unit "${uomName}": add it under Catalog setup first`);
    }

    const base: Record<string, number | string | null> = existing ?? {};
    const pick = <T,>(v: T | undefined, cur: unknown, dflt: T): T => (v !== undefined ? v : cur !== undefined && cur !== null ? (cur as T) : dflt);
    const input: ProductInput = {
      sku,
      name,
      name_ur: text(r.name_ur) || (base.name_ur as string | null) || null,
      barcode: barcode || (base.barcode as string | null) || null,
      category_id: catName ? categoryId ?? null : (base.category_id as number | null) ?? null,
      subcategory_id: catName ? subcategoryId ?? null : (base.subcategory_id as number | null) ?? null,
      brand_id: brandName ? brands.get(lc(brandName)) ?? null : (base.brand_id as number | null) ?? null,
      uom_id: uomName ? uomId ?? null : (base.uom_id as number | null) ?? null,
      pack_size: pick(pack, base.pack_size, 1),
      retail_price: pick(retail, base.retail_price, 0),
      trade_price: pick(trade, base.trade_price, retail ?? 0),
      purchase_price: pick(cost, base.purchase_price, 0),
      discount: (base.discount as number) ?? 0,
      discount_type: ((base.discount_type as 'fixed' | 'percent') ?? 'fixed'),
      alert_qty: pick(alert, base.alert_qty, 0),
      show_on_pos: existing ? !!existing.show_on_pos : true,
      allow_negative: existing ? !!existing.allow_negative : false,
      active: existing ? !!existing.active : true,
      opening_qty: existing ? undefined : opening,
    };
    return { line, action: errors.length ? 'error' : existing ? 'update' : 'create', sku, name, errors, warnings, input, existingId: existing?.id, newCategory, newSubcategory, newBrand };
  });

  const summary = { total: planned.length, create: 0, update: 0, skip: 0, error: 0 };
  for (const p of planned) summary[p.action]++;
  return { rows: planned, summary };
}

/** Saves a planned import in one transaction: all rows or none. */
export function commitProductImport(ctx: Ctx, rows: RawRow[], opts: { updateExisting: boolean }) {
  return tx(() => {
    const plan = planProductImport(rows, opts);
    if (plan.summary.error) throw badRequest(`${plan.summary.error} row${plan.summary.error > 1 ? 's have' : ' has'} errors: fix them and preview again`);
    if (!plan.summary.create && !plan.summary.update) throw badRequest('Nothing to import');

    const catId = (name: string, parentId: number | null) => {
      const found = q.get<{ id: number }>(`SELECT id FROM categories WHERE lower(name) = lower(?) AND ${parentId === null ? 'parent_id IS NULL' : 'parent_id = ?'}`, name, ...(parentId === null ? [] : [parentId]));
      return found?.id ?? q.run('INSERT INTO categories(name, parent_id) VALUES(?, ?)', name, parentId).id;
    };
    const brandId = (name: string) => q.get<{ id: number }>('SELECT id FROM brands WHERE name = ?', name)?.id ?? q.run('INSERT INTO brands(name) VALUES(?)', name).id;

    let created = 0;
    let updated = 0;
    for (const p of plan.rows) {
      if (p.action !== 'create' && p.action !== 'update') continue;
      const input = { ...p.input! };
      const raw = rows[p.line - 2];
      if (p.newCategory) input.category_id = catId(p.newCategory, null);
      if (p.newSubcategory || (p.newCategory && text(raw.subcategory))) input.subcategory_id = catId(text(raw.subcategory), input.category_id!);
      if (p.newBrand) input.brand_id = brandId(p.newBrand);
      if (p.action === 'create') { createProduct(ctx, input); created++; }
      else { updateProduct(ctx, p.existingId!, input); updated++; }
    }
    audit(ctx, 'import', 'product', null, `Imported products: ${created} new, ${updated} updated`);
    return { created, updated, skipped: plan.summary.skip };
  });
}
