// Module resolution hooks for `node --test`: resolve the Next.js `@/` path alias
// (jsconfig.json maps `@/*` to `./src/*`) and the extensionless imports the Next bundler
// allows, such as `next/server` or `./helpers`, which plain Node ESM rejects.
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = new URL('../../src/', import.meta.url);
const EXTENSIONS = ['', '.js', '.jsx', '.mjs', '/index.js', '/index.jsx'];

function findFile(url) {
  const base = fileURLToPath(url);
  for (const ext of EXTENSIONS) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile()) return pathToFileURL(candidate).href;
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const found = findFile(new URL(specifier.slice(2), SRC));
    if (found) return nextResolve(found, context);
  }
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND' || /\.[cm]?jsx?$/.test(specifier)) throw error;
    for (const ext of ['.js', '/index.js']) {
      try {
        return await nextResolve(specifier + ext, context);
      } catch { /* try the next candidate */ }
    }
    throw error;
  }
}
