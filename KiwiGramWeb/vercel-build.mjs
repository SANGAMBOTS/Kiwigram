import { build } from 'vite';

const env = process.env;
const apiId = env.TELEGRAM_API_ID?.trim();
const apiHash = env.TELEGRAM_API_HASH?.trim();
if (!/^[1-9][0-9]*$/.test(apiId || '') || !/^[a-f0-9]{32}$/i.test(apiHash || '')) {
  throw new Error('Set TELEGRAM_API_ID and TELEGRAM_API_HASH in Vercel project settings, then redeploy.');
}
const domain = (env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL) || env.VERCEL_URL;
const site = new URL(env.BASE_URL || (domain ? 'https://' + domain : 'http://localhost:5173'));
if (site.username || site.password || site.pathname !== '/' || site.search || site.hash
    || (site.protocol !== 'https:' && (env.VERCEL || site.hostname !== 'localhost'))) {
  throw new Error('BASE_URL must be the HTTPS origin of your KiwiGram site.');
}

Object.assign(env, {
  APP_ENV: 'production',
  APP_TITLE: 'KiwiGram Web',
  APP_NAME: 'KiwiGram Web',
  BASE_URL: site.origin + '/',
  TELEGRAM_API_ID: apiId,
  TELEGRAM_API_HASH: apiHash,
  TEST_SESSION: '',
});
await build({ build: { outDir: 'kiwi-dist', emptyOutDir: true, sourcemap: false } });
