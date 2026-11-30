import { DatabaseSync, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA_SQL, MIGRATIONS } from './schema.js';

type Param = string | number | bigint | null | Uint8Array;
type InParam = Param | boolean | undefined;

const DATA_DIR = process.env.POS_DATA_DIR ?? path.resolve(process.cwd(), 'data');
const DB_FILE = process.env.POS_DB_FILE ?? path.join(DATA_DIR, 'pos.db');

let _db: DatabaseSync | null = null;
const cache = new Map<string, StatementSync>();
let txDepth = 0;

export function openDb(file: string = DB_FILE): DatabaseSync {
  if (_db) return _db;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  _db = new DatabaseSync(file);
  _db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  for (const m of MIGRATIONS) {
    const exists = _db.prepare(`SELECT 1 FROM pragma_table_info('${m.table}') WHERE name = ?`).get(m.column);
    const tableExists = _db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(m.table);
    if (tableExists && !exists) _db.exec(m.ddl);
  }
  _db.exec(SCHEMA_SQL);
  return _db;
}

export function closeDb() {
  cache.clear();
  _db?.close();
  _db = null;
}

function db(): DatabaseSync {
  if (!_db) throw new Error('Database not opened');
  return _db;
}

/** node:sqlite rejects undefined/boolean — normalise them. */
function norm(params: InParam[]): Param[] {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

function stmt(sql: string): StatementSync {
  let s = cache.get(sql);
  if (!s) {
    s = db().prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

export const q = {
  get<T = Record<string, unknown>>(sql: string, ...params: InParam[]): T | undefined {
    return stmt(sql).get(...norm(params)) as T | undefined;
  },
  all<T = Record<string, unknown>>(sql: string, ...params: InParam[]): T[] {
    return stmt(sql).all(...norm(params)) as T[];
  },
  run(sql: string, ...params: InParam[]): { changes: number; id: number } {
    const r = stmt(sql).run(...norm(params));
    return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
  },
  exec(sql: string) {
    db().exec(sql);
  },
};

/**
 * Run fn inside a transaction. Nested calls use savepoints, so a service that
 * opens a transaction can be composed inside another without losing atomicity.
 */
export function tx<T>(fn: () => T): T {
  const d = db();
  const sp = `sp_${txDepth}`;
  if (txDepth === 0) d.exec('BEGIN IMMEDIATE');
  else d.exec(`SAVEPOINT ${sp}`);
  txDepth++;
  try {
    const result = fn();
    txDepth--;
    if (txDepth === 0) d.exec('COMMIT');
    else d.exec(`RELEASE ${sp}`);
    return result;
  } catch (err) {
    txDepth--;
    if (txDepth === 0) d.exec('ROLLBACK');
    else d.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw err;
  }
}

export function getSetting<T = unknown>(key: string, fallback: T): T {
  const row = q.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(key: string, value: unknown) {
  q.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}
