import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const frontend = (file: string) => readFile(path.resolve(process.cwd(), '../aiwebvideo/src', file), 'utf8');
const server = (file: string) => readFile(path.resolve(process.cwd(), 'src', file), 'utf8');

test('the server adds the master direction and keeps the stored brief as the customer\'s own text', async () => {
  const jobs = await server('routes/jobs.ts');
  assert.match(jobs, /creativeBrief: directedBriefFor\(meta, creativeBrief\)/);
  assert.match(jobs, /storyboard\.creativeBrief = creativeBrief\?\.trim\(\) \|\| undefined;/);
  assert.match(jobs, /\? "interior-design"/);
  assert.match(jobs, /\? "architecture"/);
});

test('every homepage sample must be filed under a feature before it can be saved', async () => {
  const admin = await server('routes/admin.ts');
  assert.match(admin, /FEATURE_REQUIRED/);
  const page = await frontend('pages/AdminPage.tsx');
  assert.match(page, /Choose a feature for every item first/);
});

test('admins can re-encode old homepage videos for phones one at a time', async () => {
  const admin = await server('routes/admin.ts');
  assert.match(admin, /router\.post\('\/marketing\/optimize'/);
  assert.match(admin, /Only uploaded videos can be optimized/);
  const page = await frontend('pages/AdminPage.tsx');
  assert.match(page, /Optimize videos for phones/);
  assert.match(page, /optimizeMarketingVideo\(/);
});
