process.env.NODE_ENV ??= 'production';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { isInitialised } from './setup.js';
import { seedDemo } from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST || '127.0.0.1';

openDb();
if (!isInitialised()) {
  console.log('First run — creating database with demo data…');
  seedDemo();
}

const app = createApp({ staticDir: path.resolve(here, '..', 'dist') });
const server = app.listen(PORT, HOST, () => {
  console.log(`\n  POS & ERP running →  http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n`);
});

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use. The app is probably already running in another window:`);
    console.error(`  open http://localhost:${PORT} in your browser, or close the other window and try again.\n`);
    process.exit(2);
  }
  throw e;
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
