import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { chromium } from 'playwright';
import { makePromo } from './index.js';
import type { Plan, Ratio } from './types.js';

/**
 * Try the promo engine from a terminal, without the web app:
 *
 *   node promo-cli.mjs <url> <folder> [--ratios 16:9,9:16] [--pages 3] [--plan plan.json] [--stills] [--chrome]
 *
 * With no writer and no narrator connected it makes a silent preview with subtitles and music.
 */
async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const index = args.indexOf(`--${name}`); return index >= 0 ? args[index + 1] : undefined; };
  const has = (name: string) => args.includes(`--${name}`);
  const [url, folder] = args.filter((arg, index) => !arg.startsWith('--') && !(index > 0 && ['--ratios', '--pages', '--plan', '--seconds'].includes(args[index - 1])));
  if (!url || !folder) { console.error('Usage: promo-cli <url> <folder> [--ratios 16:9,9:16] [--pages 3] [--plan plan.json] [--stills] [--chrome]'); process.exit(2); }
  const ratios = (flag('ratios') ?? '16:9').split(',').filter((ratio): ratio is Ratio => ratio === '16:9' || ratio === '9:16');
  const plan = flag('plan') ? JSON.parse(await fs.readFile(flag('plan') as string, 'utf8')) as Plan : undefined;
  const browser = await chromium.launch({ headless: true, channel: has('chrome') ? 'chrome' : undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-color-profile=srgb', '--allow-file-access-from-files', ...(process.env.PROMO_CHROME_ARGS ?? '').split(';').filter(Boolean)] });
  const started = Date.now();
  try {
    const result = await makePromo({
      url, workDir: path.resolve(folder), browser, ratios, plan, stillsOnly: has('stills'), maxPages: flag('pages') ? Number(flag('pages')) : undefined,
      seconds: flag('seconds') ? Number(flag('seconds')) : undefined,
      onProgress: (stage, done, total) => process.stdout.write(`\r${stage} ${done}/${total}        `),
    });
    console.log(`\n${result.seconds.toFixed(1)} s of video in ${((Date.now() - started) / 1000).toFixed(0)} s`);
    for (const [ratio, file] of Object.entries(result.videos)) console.log(`${ratio}: ${file}`);
    if (result.stills.length) console.log(`${result.stills.length} stills in ${folder}`);
    for (const warning of result.warnings) console.log(`note: ${warning}`);
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exit(1); });
