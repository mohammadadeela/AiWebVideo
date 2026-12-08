import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodePlusCode, isMapLink, readPlace, recoverPlusCode, splitPlusCode } from '../src/linklest/place.js';

const near = (a: number, b: number, by = 0.0005) => Math.abs(a - b) <= by;

test('a plus code is turned into a point by arithmetic alone, and a short one is completed from its town', () => {
  // Google's own headquarters example: 849VCWC8+R9 is 37.4220, -122.0841.
  const full = decodePlusCode('849VCWC8+R9');
  assert.ok(full && near(full.latitude, 37.42206, 0.0003) && near(full.longitude, -122.08406, 0.0003), JSON.stringify(full));
  // The same place the way Google shares it, short, with the town: "CWC8+R9 Mountain View".
  const short = recoverPlusCode('CWC8+R9', { latitude: 37.3861, longitude: -122.0839 });
  assert.ok(short && near(short.latitude, full!.latitude, 0.00001) && near(short.longitude, full!.longitude, 0.00001), JSON.stringify(short));
  // A town on the other side of a cell border still recovers the same point (the code is moved one cell).
  const border = recoverPlusCode('CWC8+R9', { latitude: 37.01, longitude: -121.99 });
  assert.ok(border && near(border.latitude, full!.latitude, 0.00001) && near(border.longitude, full!.longitude, 0.00001), JSON.stringify(border));
  assert.equal(decodePlusCode('not a code'), null);
  assert.equal(recoverPlusCode('849VCWC8+R9', { latitude: 0, longitude: 0 }), null, 'a full code needs no town');
  assert.deepEqual(splitPlusCode('W644+PG6 Lucerne Boutique, Ramallah'), { code: 'W644+PG6', rest: 'Lucerne Boutique, Ramallah' });
  assert.equal(splitPlusCode('Lucerne Boutique, Ramallah'), null);
});

test('only links to a place on a map are read as places', () => {
  for (const link of ['https://www.google.com/maps?q=W644+PG6+Lucerne+Boutique,+Ramallah&ftid=0x151d2bd4b68a7801:0xf87d7f2f2e26c296', 'https://maps.app.goo.gl/AbCdEf123', 'https://www.google.com/maps/place/Lucerne+Boutique/@31.9,35.2,17z', 'https://maps.google.com/?q=31.9038,35.2034', 'https://www.openstreetmap.org/#map=18/31.9038/35.2034']) assert.equal(isMapLink(link), true, link);
  for (const link of ['https://www.google.com/search?q=shoes', 'https://docs.google.com/document/d/abc', 'https://guess.com/product?q=maps', 'not a link']) assert.equal(isMapLink(link), false, link);
});

test('a shared Google Maps link becomes a named place with an exact point and its street photos, at no cost', async () => {
  const asked: string[] = [];
  const place = await readPlace('https://www.google.com/maps?q=W644+PG6+Lucerne+Boutique,+Ramallah&ftid=0x151d2bd4b68a7801:0xf87d7f2f2e26c296&entry=gps', {
    maps: { fetchPage: async () => { throw new Error('a long link needs no request'); } },
    search: async (text) => { asked.push(text); return /ramallah/i.test(text) ? { latitude: 31.9038, longitude: 35.2034, label: 'Ramallah' } : null; },
    photos: async (point) => [{ url: `/api/assets/place-x/street-1.jpg`, source: 'Mapillary', credit: 'someone', dateLabel: `at ${point.latitude.toFixed(2)}` }],
  });
  assert.equal(place.name, 'Lucerne Boutique, Ramallah');
  assert.deepEqual(asked, ['Ramallah'], 'only the town is looked up, once; the code does the rest');
  assert.equal(place.exact, true);
  // W644+PG6 near Ramallah is the cell 8G3QW644+PG6: about 31.9068 N, 35.2062 E.
  assert.ok(near(place.latitude!, 31.9068, 0.002) && near(place.longitude!, 35.2062, 0.002), `${place.latitude}, ${place.longitude}`);
  assert.equal(place.photos.length, 1);

  // Coordinates in the link: no lookup at all. No photo near the place: none is offered.
  const pinned = await readPlace('https://www.google.com/maps/place/Cafe/@31.9,35.2,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d31.90123!4d35.20456', {
    maps: { fetchPage: async () => { throw new Error('no request'); } }, search: async () => { throw new Error('no lookup'); }, photos: async () => [],
  });
  assert.ok(near(pinned.latitude!, 31.90123, 0.00001) && near(pinned.longitude!, 35.20456, 0.00001));
  assert.equal(pinned.exact, true);
  assert.deepEqual(pinned.photos, []);

  // A name with no code and no coordinates: the free search finds the town-level point, marked as not exact.
  const named = await readPlace('https://www.google.com/maps?q=Lucerne+Boutique,+Ramallah', {
    maps: { fetchPage: async () => { throw new Error('no request'); } }, search: async () => ({ latitude: 31.9, longitude: 35.2, label: 'Ramallah' }), photos: async () => [],
  });
  assert.equal(named.exact, false);
  assert.equal(named.latitude, 31.9);
});

test('the chat is told the truth about a place: real photos to work from, or a request for one', () => {
  const tools = readFileSync(new URL('../src/linklest/tools.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(tools, /Real street photos of this place are now in this chat/);
  assert.match(tools, /Do not draw or redesign it from its name: ask the person to attach a photo/);
  assert.match(tools, /if \(place\.photos\.length\) ctx\.hasPhotos = true;/);
  const render = readFileSync(new URL('../src/routes/linklest-render.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(render, /card\.kind === 'room' && !own\) continue;/, 'a new front is only ever drawn over a real stored photo of the place');
  const place = readFileSync(new URL('../src/linklest/place.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(place, /nominatim\.openstreetmap\.org/);
  assert.match(place, /lastSearch \+ 1100/, 'one request a second at most, as the free search asks');
});
