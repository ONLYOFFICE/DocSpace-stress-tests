// Bundles src/main.ts into dist/main.js for k6. k6 cannot resolve node_modules, so the SDK is
// bundled in; `axios` is replaced by the k6/http adapter (the SDK only calls `axios.request`).
import { build } from 'esbuild';
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

await build({
    entryPoints: [`${root}src/main.ts`],
    outfile: `${root}dist/main.js`,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['main'],
    target: 'es2020',
    external: ['k6', 'k6/*'],
    alias: { axios: `${root}src/lib/k6-axios-adapter.ts` },
    // Every VU parses the bundle: whitespace/syntax minification cuts it to under a third (2.5 MB to
    // 0.74 MB with j1-j9 on 2026-11-25) and keeps the identifiers readable in stack traces.
    minifyWhitespace: true,
    minifySyntax: true,
    legalComments: 'none',
    sourcemap: 'linked',
    logLevel: 'info',
});

// The upload journey reads its files with k6 `open()`, relative to dist/main.js.
cpSync(`${root}assets`, `${root}dist/assets`, { recursive: true, filter: src => !src.endsWith('README.md') });
