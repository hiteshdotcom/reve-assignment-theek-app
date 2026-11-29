import { config } from './config.ts';
import { openDb } from './db.ts';
import { resetAndSeed, seedIfEmpty } from './seed.ts';

const reset = process.argv.includes('--reset');
const db = openDb(config.dbPath);
const { seededSlots } = reset ? resetAndSeed(db) : seedIfEmpty(db);
const { n } = db.prepare('SELECT COUNT(*) AS n FROM slots').get() as { n: number };
console.log(
  reset
    ? `Reset database and seeded ${seededSlots} appointments (${config.dbPath}).`
    : seededSlots > 0
      ? `Seeded ${seededSlots} appointments (${config.dbPath}).`
      : `Appointments already exist (${n}); nothing seeded. Use \`npm run db:reset\` for fresh ones.`,
);
db.close();
