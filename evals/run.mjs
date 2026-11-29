// Bundles evals/run.ts with the API server's own esbuild and runs it. Usage on the server:
//   cd /var/www/aiwebvideo && node --env-file=.env.local evals/run.mjs [--mode pro]
import { build } from '../artifacts/api-server/node_modules/esbuild/lib/main.js';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '.build', 'run.mjs');
await build({
  entryPoints: [path.join(here, 'run.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
  nodePaths: [path.join(here, '../artifacts/api-server/node_modules')],
  external: ['pg-native', 'pino-pretty'],
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
const result = spawnSync(process.execPath, [out, ...process.argv.slice(2)], { stdio: 'inherit', cwd: here, env: process.env });
process.exit(result.status ?? 1);
