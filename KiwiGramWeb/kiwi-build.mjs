import { readFileSync } from 'node:fs';
import { build, preview } from 'vite';

const source = readFileSync(new URL('../TMessagesProj/src/main/java/org/telegram/messenger/BuildVars.java', import.meta.url), 'utf8');
const apiId = source.match(/int APP_ID\s*=\s*(\d+);/)?.[1];
const apiHash = source.match(/String APP_HASH\s*=\s*"([a-f0-9]{32})";/i)?.[1];
if (!apiId || !apiHash) throw new Error('Missing KiwiGram API configuration');

Object.assign(process.env, {
  TELEGRAM_API_ID: apiId,
  TELEGRAM_API_HASH: apiHash,
  APP_ENV: 'production',
  APP_NAME: 'KiwiGram Web',
  APP_TITLE: 'KiwiGram Web',
  BASE_URL: 'http://127.0.0.1:5173/',
});
if (process.argv.includes('--serve')) {
  const server = await preview({ build: { outDir: '.cache/kiwi-web' } });
  server.printUrls();
} else await build({ build: { outDir: '.cache/kiwi-web', sourcemap: false } });
