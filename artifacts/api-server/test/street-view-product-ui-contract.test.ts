import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const fe = (file: string) => readFile(path.resolve(process.cwd(), '../aiwebvideo/src', file), 'utf8');

async function sourceFiles(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await sourceFiles(full));
    else if (/\.(tsx?|css|html)$/.test(entry.name)) found.push(full);
  }
  return found;
}

test('the Google key can never reach the browser: no page code talks to Google\'s image servers or contains anything shaped like a key', async () => {
  for (const file of await sourceFiles(path.resolve(process.cwd(), '../aiwebvideo/src'))) {
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, /maps\.googleapis\.com/, file);
    assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20,}/, file);                          // the shape of a Google API key
    // the variable NAME appears once, in the hint only the site owner is shown; its VALUE never exists in page code
    if (!file.endsWith('SiteStreetView.tsx')) assert.doesNotMatch(text, /GOOGLE_MAPS_API_KEY/, file);
  }
  const client = await fe('lib/api-client.ts');
  assert.match(client, /return `\/api\/architecture\/street-view\/image\?pano=/);          // pictures come from our own server
  assert.doesNotMatch(client.slice(client.indexOf('export function streetViewImageSrc')), /key=/);
});

