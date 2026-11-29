import { resolve } from 'node:path';

try {
  process.loadEnvFile(resolve(import.meta.dirname, '..', '.env'));
} catch {
  // No .env file — fall back to environment variables and defaults below.
}

const root = resolve(import.meta.dirname, '..');

export const config = {
  port: Number(process.env.PORT ?? 3000),
  dbPath: resolve(root, process.env.DB_PATH ?? 'data/theek.db'),
  appSecret: process.env.APP_SECRET ?? '',
  staticDir: resolve(root, 'dist'),
  resetOnStart: process.env.RESET_DB_ON_START === '1',
  testHooks: process.env.E2E_TEST_HOOKS === '1',
};

if (!config.appSecret || config.appSecret.length < 32) {
  console.error('APP_SECRET is missing or shorter than 32 characters. Run `npm run setup` to create .env.');
  process.exit(1);
}
