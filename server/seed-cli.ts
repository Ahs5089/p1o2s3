import fs from 'node:fs';
import path from 'node:path';
import { openDb, closeDb } from './db.js';
import { isInitialised } from './setup.js';
import { seedDemo, DEMO_PASSWORD } from './seed.js';

const file = process.env.POS_DB_FILE ?? path.resolve(process.cwd(), 'data', 'pos.db');
if (process.argv.includes('--reset')) {
  for (const f of [file, `${file}-wal`, `${file}-shm`]) if (fs.existsSync(f)) fs.rmSync(f);
  console.log('Old database removed.');
}
openDb(file);
if (isInitialised()) {
  console.log('Database already has data. Run with --reset to rebuild the demo (this deletes all data).');
} else {
  const t = Date.now();
  seedDemo();
  console.log(`Seeded in ${((Date.now() - t) / 1000).toFixed(1)}s. Sign in as owner@demo.pk / ${DEMO_PASSWORD}`);
}
closeDb();
