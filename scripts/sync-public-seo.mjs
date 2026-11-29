import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiPackage = path.join(root, 'artifacts/api-server/package.json');
const { build } = createRequire(apiPackage)('esbuild');
const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'aiwebvideo-seo-'));

try {
  const output = path.join(temporaryDirectory, 'seo.mjs');
  await build({
    entryPoints: [path.join(root, 'artifacts/api-server/src/lib/seo.ts')],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  const { BRAND, buildAiSummary, buildRobotsTxt, buildSitemapXml } = await import(pathToFileURL(output).href);
  const publicDirectory = path.join(root, 'artifacts/aiwebvideo/public');
  // The public origin comes from the brand file (artifacts/api-server/src/lib/brand.ts), the one place it is set.
  const canonical = BRAND.siteUrl.replace(/\/$/, '');
  const summary = buildAiSummary(canonical);
  writeFileSync(path.join(publicDirectory, 'sitemap.xml'), buildSitemapXml(canonical));
  writeFileSync(path.join(publicDirectory, 'robots.txt'), buildRobotsTxt(canonical));
  writeFileSync(path.join(publicDirectory, 'llms.txt'), summary);
  writeFileSync(path.join(publicDirectory, 'ai.txt'), summary);
  const manifest = {
    name: BRAND.name,
    short_name: BRAND.shortName,
    description: BRAND.tagline,
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: BRAND.colors.paper,
    theme_color: BRAND.colors.paper,
    icons: [
      { src: BRAND.logo.icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: BRAND.logo.icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: BRAND.logo.favicon, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
  writeFileSync(path.join(publicDirectory, 'site.webmanifest'), `${JSON.stringify(manifest, null, 2)}\n`);
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}
