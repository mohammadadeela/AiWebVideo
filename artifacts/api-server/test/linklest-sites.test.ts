import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OutputReader, crc32, fillImage, mergeFiles, missingImages, previewToken, readPreviewToken, safePath, sandboxCsp, zip } from '../src/linklest/builder.js';
import { BUILDER_SYSTEM_PROMPT, EDITOR_SYSTEM_PROMPT, buildBrief } from '../src/linklest/builder-prompt.js';
import { normalizeSite } from '../src/linklest/tools.js';
import { DEFAULT_PRICING } from '../src/linklest/pricing.js';
import { withBadge } from '../src/routes/linklest-sites.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('the build stream is read file by file, even when markers are split across chunks', () => {
  const events: string[] = [];
  const reader = new OutputReader({ fileStart: (p) => events.push(`start:${p}`), fileDone: (p) => events.push(`done:${p}`), chunk: () => undefined });
  const output = '<<<FILE path="index.html">>>\n<!doctype html><html><body><h1>Hi</h1></body></html>\n<<<END FILE>>>\n<<<FILE path="styles.css">>>\nbody{color:red}\n<<<END FILE>>>\n<<<FILE path="../etc/passwd">>>\nnope\n<<<END FILE>>>\n<<<DELETE path="old.html">>>\n<<<NOTES>>>\nA calm landing page.\n<<<END NOTES>>>';
  for (let i = 0; i < output.length; i += 7) reader.feed(output.slice(i, i + 7));
  const result = reader.end();
  assert.deepEqual(Object.keys(result.files), ['index.html', 'styles.css']);
  assert.match(result.files['index.html'], /^<!doctype html>/);
  assert.equal(result.files['styles.css'].trim(), 'body{color:red}');
  assert.deepEqual(result.deletes, ['old.html']);
  assert.equal(result.notes, 'A calm landing page.');
  assert.deepEqual(events, ['start:index.html', 'done:index.html', 'start:styles.css', 'done:styles.css']);
});

test('only safe relative paths and text files are kept', () => {
  assert.equal(safePath('index.html'), 'index.html');
  assert.equal(safePath('./Assets/Logo.svg'), 'assets/logo.svg');
  assert.equal(safePath('server/.env.example'), 'server/.env.example');
  assert.equal(safePath('server/index.js'), 'server/index.js');
  for (const bad of ['../x.html', '/etc/passwd', 'a\\b.js', 'x.php', 'x.exe', '.env', 'a/b/c/d/e.html', 'server/.env']) assert.equal(safePath(bad), null, bad);
});

test('an edit replaces changed files, deletes what was asked, and never removes the home page', () => {
  const merged = mergeFiles({ 'index.html': 'a', 'about.html': 'b', 'app.js': 'c' }, { files: { 'app.js': 'C' }, deletes: ['about.html', 'index.html'], notes: '' });
  assert.deepEqual(merged, { 'index.html': 'a', 'app.js': 'C' });
});

test('photos the design asks for are found once, sized by their frame, and filled in every place', () => {
  const files = {
    'index.html': '<img data-ai-image="A sunlit bakery counter with fresh bread" alt="Bakery" width="1600" height="900"><img data-ai-image="A sunlit bakery counter with fresh bread" alt="again">',
    'about.html': '<img src="assets/x.png" data-ai-image="Already has a picture, skip me">',
  };
  const wanted = missingImages(files, 4);
  assert.equal(wanted.length, 1);
  assert.equal(wanted[0].format, '16:9');
  const filled = fillImage(files, wanted[0].prompt, 'assets/ai-1.png');
  assert.equal((filled['index.html'].match(/src="assets\/ai-1\.png"/g) ?? []).length, 2);
  assert.equal(filled['about.html'], files['about.html']);
  const nested = fillImage({ 'blog/post.html': '<img data-ai-image="A quiet reading corner with plants">' }, 'A quiet reading corner with plants', 'assets/ai-2.png');
  assert.match(nested['blog/post.html'], /src="\.\.\/assets\/ai-2\.png"/);
});

test('preview links are signed and expire; the sandbox never shares the Linklest origin', () => {
  const token = previewToken('11111111-1111-4111-8111-111111111111', 3);
  assert.deepEqual(readPreviewToken(token), { siteId: '11111111-1111-4111-8111-111111111111', version: 3 });
  assert.equal(readPreviewToken(`${token}x`), null);
  assert.equal(readPreviewToken(previewToken('11111111-1111-4111-8111-111111111111', 3, -10)), null);
  const csp = sandboxCsp('https://linklest.com');
  assert.match(csp, /^sandbox allow-scripts/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.match(csp, /frame-ancestors https:\/\/linklest\.com/);
  assert.match(withBadge('<html><body><p>x</p></body></html>', 'abc'), /Built with Linklest · Report<\/a><\/body>/);
});

test('the download is a real zip', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const archive = zip([{ path: 'index.html', data: Buffer.from('<h1>Hi</h1>') }, { path: 'assets/a.txt', data: Buffer.from('a') }]);
  const dir = mkdtempSync(path.join(tmpdir(), 'site-zip-'));
  writeFileSync(path.join(dir, 'site.zip'), archive);
  try {
    const listing = execFileSync('python3', ['-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip()); print(" ".join(z.namelist()))', path.join(dir, 'site.zip')], { encoding: 'utf8' });
    assert.match(listing, /^None\nindex\.html assets\/a\.txt/);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    assert.equal(archive.readUInt32LE(0), 0x04034b50);
  }
});

test('the master prompt holds the quality bar, the format, safety and secrets rules', () => {
  for (const rule of [/design system/i, /prefers-reduced-motion/, /autocomplete/, /Three\.js/, /data-ai-image/, /\.env\.example/, /Hostinger/, /SAFETY/, /<<<FILE path=/]) assert.match(BUILDER_SYSTEM_PROMPT, rule);
  assert.match(EDITOR_SYSTEM_PROMPT, /<<<DELETE path=/);
  const brief = buildBrief({ kind: 'app', title: 'Fade', brief: 'Barber bookings', style: 'dark gold', pages: ['Home', 'Book'], features: ['Booking'], language: 'ar', photos: 2, pageText: 'Fade Barbers — $15 haircut' });
  assert.match(brief, /installable mobile-first PWA/);
  assert.match(brief, /assets\/photo-1\.jpg to assets\/photo-2\.jpg/);
  assert.match(brief, /language: ar/);
  const card = normalizeSite({ kind: 'website', title: 'Bakery', brief: 'A bakery site', pages: ['Home', 'Menu'], features: ['Order online'] }, DEFAULT_PRICING);
  assert.equal(card.credits, DEFAULT_PRICING.siteBuild);
  assert.equal(card.state, 'draft');
  const routes = readFileSync(path.resolve(here, '../src/routes/linklest-sites.ts'), 'utf8');
  assert.match(routes, /refundCredits\(userId, card\.credits/, 'a failed build is refunded');
  assert.match(routes, /requireAuth/);
});
