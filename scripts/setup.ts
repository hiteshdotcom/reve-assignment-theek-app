// One-time local setup: create .env with a fresh APP_SECRET (if missing), then migrate + seed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const envPath = resolve(root, '.env');

if (existsSync(envPath)) {
  console.log('.env already exists — keeping it.');
} else {
  const template = readFileSync(resolve(root, '.env.example'), 'utf8');
  const secret = randomBytes(32).toString('base64url');
  writeFileSync(envPath, template.replace(/^APP_SECRET=.*$/m, `APP_SECRET=${secret}`));
  console.log('Created .env with a freshly generated APP_SECRET.');
}

execFileSync(process.execPath, [resolve(root, 'server/seed-cli.ts')], { stdio: 'inherit' });
console.log('Setup complete. Next: `npm run build && npm start` (or `npm run dev`).');
