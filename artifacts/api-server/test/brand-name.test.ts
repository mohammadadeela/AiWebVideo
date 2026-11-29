import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND, withoutBrandPrefix } from '../src/lib/brand.js';

/*
 * "AiWebVideo" is the repository's name, not the product's. People must never see it: not in the interface, page
 * titles, meta tags, structured data, emails, payment descriptions, the assistant's persona or the public files.
 * The only allowed occurrences are internal identifiers that would break something if renamed (cookie and storage
 * keys, DOM ids, file-system paths, the PayPal catalog lookup keys) and the old domain/inbox, which live in the
 * brand file until the owner moves them. Each allowed token is listed here with that reason.
 */
const ALLOWED: ReadonlyArray<RegExp> = [
  /aiwebvideo[_:-][a-z0-9_:-]*/gi, // storage keys, events, DOM ids, temp folders, lock keys, idempotency keys
  /data-aiwebvideo-[a-z-]+|aiwebvideoBrandIcon/g, // markers injected into the headless browser while reading a site
  /x-aiwebvideo-asset/g, // drag-and-drop MIME type inside the editor
  /@workspace\/aiwebvideo|artifacts\/aiwebvideo/g, // package and folder names
  /aiwebvideo0@gmail\.com/g, // the support inbox that exists today (brand file only)
  /(?:https?:\/\/)?(?:www\.)?aiwebvideo\.com/g, // the domain that exists today (brand file only)
  /'AiWebVideo Production Credits'|'Monthly production-credit plans for AiWebVideo'|PAYPAL_PLAN_NAME_PREFIX = 'AiWebVideo'/g, // PayPal lookup keys
  /AIWEBVIDEO/g, // all-caps markers inside model prompts (they split stored briefs and are stripped from model text)
  /-aiwebvideo`/g, // PayPal idempotency key of the catalog product created under the old name
  /DEFAULT_PREFIX = 'aiwebvideo'/g, // object-storage key prefix of files already stored
];

const here = path.dirname(fileURLToPath(import.meta.url));
const roots = [
  path.resolve(here, '../src'),
  path.resolve(here, '../../aiwebvideo/src'),
  path.resolve(here, '../../aiwebvideo/public'),
  path.resolve(here, '../../aiwebvideo/index.html'),
];

function files(entry: string): string[] {
  if (statSync(entry).isFile()) return [entry];
  return readdirSync(entry).flatMap((name) => files(path.join(entry, name)));
}

function isComment(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
}

test('no user-facing "AiWebVideo" anywhere in the product', () => {
  const offending: string[] = [];
  for (const file of roots.flatMap(files)) {
    if (!/\.(tsx?|css|html|txt|xml|json|webmanifest|svg)$/.test(file)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (isComment(line)) return;
      const rest = ALLOWED.reduce((text, pattern) => text.replace(pattern, ''), line);
      // also catches the name split across markup, e.g. <span>Ai</span><span>WebVideo</span> in an email header
      if (/ai\s?web\s?video|>\s*WebVideo\s*</i.test(rest)) offending.push(`${path.relative(path.resolve(here, '../..'), file)}:${index + 1}: ${line.trim().slice(0, 140)}`);
    });
  }
  assert.deepEqual(offending, [], `Show ${BRAND.name}, not the repository name:\n${offending.join('\n')}`);
});

test('the previous product name "Linkreel" is gone everywhere people can see', () => {
  const offending: string[] = [];
  for (const file of roots.flatMap(files)) {
    if (!/\.(tsx?|css|html|txt|xml|json|webmanifest|svg)$/.test(file)) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (/linkreel/i.test(line)) offending.push(`${path.relative(path.resolve(here, '../..'), file)}:${index + 1}`);
    });
  }
  assert.deepEqual(offending, []);
  assert.equal(BRAND.name, 'Linklest');
  assert.equal(BRAND.aiName, 'Linklest');
});

test('the old domain and inbox appear only in the brand file', () => {
  const brandFile = path.resolve(here, '../src/lib/brand.ts');
  const outside: string[] = [];
  for (const file of roots.flatMap(files)) {
    if (file === brandFile || !/\.(tsx?)$/.test(file)) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (!isComment(line) && /aiwebvideo\.com|aiwebvideo0@gmail\.com/.test(line)) outside.push(`${path.basename(file)}:${index + 1}`);
    });
  }
  assert.deepEqual(outside, [], 'Read BRAND.siteUrl / BRAND.supportEmail instead of writing them out');
});

test('model names are stored with the brand in front and shown without it', () => {
  assert.equal(withoutBrandPrefix(`${BRAND.name} Cinema 2`), 'Cinema 2');
  assert.equal(withoutBrandPrefix('Cinema 2'), 'Cinema 2');
});
