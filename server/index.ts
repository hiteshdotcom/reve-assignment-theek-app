import { config } from './config.ts';
import { openDb } from './db.ts';
import { resetAndSeed, seedIfEmpty } from './seed.ts';
import { createApp } from './app.ts';

const db = openDb(config.dbPath);
const seeded = config.resetOnStart ? resetAndSeed(db) : seedIfEmpty(db);
if (seeded.seededSlots > 0) console.log(`Seeded ${seeded.seededSlots} appointments.`);

const app = createApp({ db, secret: config.appSecret, staticDir: config.staticDir, testHooks: config.testHooks });
if (config.testHooks) console.log('E2E test hooks enabled (/api/__test__/*). Do not use in normal runs.');
const server = app.listen(config.port, () => {
  console.log(`Theek booking server listening on http://localhost:${config.port}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
