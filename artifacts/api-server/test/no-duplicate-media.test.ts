import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const fe = (file: string) => readFile(path.resolve(process.cwd(), '../aiwebvideo/src', file), 'utf8');
const be = (file: string) => readFile(path.resolve(process.cwd(), 'src', file), 'utf8');

test('previews live in a normal folder (Express refuses to send files from inside a dot-folder) and are sent by a function that cannot throw', async () => {
  const variants = await be('lib/media-variants.ts');
  assert.match(variants, /path\.join\(ASSETS_DIR, jobId, 'previews'\)/);
  assert.doesNotMatch(variants, /'\.variants'/);
  assert.match(variants, /dotfiles: 'allow'/);
  const route = await be('routes/index.ts');
  assert.match(route, /await sendVariantFile\(res, variant,/);
  assert.doesNotMatch(route, /res\.type\('image\/jpeg'\)\.sendFile\(variant\)/);
});
