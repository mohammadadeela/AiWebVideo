import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { rankPanoramas } from '../src/lib/mapillary.js';
import { jpegSize, panoramaView, viewSize, yawTo } from '../src/lib/panorama.js';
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
  assert.match(tools, /a new shop front or facade is plan_room_redesign/, 'the tool that redraws the real photo is named, by its real name');
  assert.match(tools, /or of a shop front, facade or building from the street photos of a place read from a map link/);
  assert.match(tools, /Do not draw or redesign it from its name: ask the person to attach a photo/);
  assert.match(tools, /if \(place\.photos\.length\) ctx\.hasPhotos = true;/);
  const render = readFileSync(new URL('../src/routes/linklest-render.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(render, /card\.kind === 'room' && !own\) continue;/, 'a new front is only ever drawn over a real stored photo of the place');
  const place = readFileSync(new URL('../src/linklest/place.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(place, /nominatim\.openstreetmap\.org/);
  assert.match(place, /const folder = randomUUID\(\);/, 'the stored-picture address only accepts such a folder');
  const chat = readFileSync(new URL('../src/routes/linklest.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(chat, /send\?\.\('card', signAssetTree\(card\)\)/, 'the street photos open as soon as the card arrives');
  assert.match(place, /lastSearch \+ 1100/, 'one request a second at most, as the free search asks');
});

test('a street filmed only in 360° still gives a photo: the nearest cameras are chosen and turned to face the place', () => {
  const plot = { latitude: 31.90679, longitude: 35.20627 };
  const north = (metres: number) => plot.latitude + metres / 111_320;
  const east = (metres: number) => plot.longitude + metres / (111_320 * Math.cos((plot.latitude * Math.PI) / 180));
  const now = Date.UTC(2026, 11, 1);
  const pano = (id: string, n: number, e: number, heading: number | null, year = 2021, more: object = {}) => ({ id, is_pano: true, computed_compass_angle: heading ?? undefined, captured_at: Date.UTC(year, 5, 1), computed_geometry: { coordinates: [east(e), north(n)] }, ...more });
  const picked = rankPanoramas({ data: [
    pano('1000001', -20, 0, 90),                 // 20 m south of the place, driving east
    pano('1000002', -21, 3, 90),                 // the next frame of the same drive: the same angle, not worth a second view
    pano('1000003', 0, 2, 0),                    // on top of the place: too close to see it
    pano('1000004', -60, 40, 45, 2020),          // far down the street
    pano('1000005', 18, -14, 200),               // from the other side
    pano('1000006', -15, 0, null),               // no compass: it cannot be aimed
    { id: '1000007', is_pano: false, computed_compass_angle: 0, computed_geometry: { coordinates: [east(0), north(-18)] } },
    pano('1000008', -300, 0, 0),                 // another street
  ] }, plot, now);
  assert.deepEqual(picked.map((item) => item.id), ['1000001', '1000005', '1000004']);
  const first = picked[0];
  assert.ok(Math.abs(first.distanceM - 20) < 0.5 && Math.abs(first.bearing - 0) < 1, JSON.stringify(first));
  // The camera drives east (its photo's middle looks east); the place is to the north: a quarter turn to the left.
  assert.equal(Math.round(yawTo(first.bearing, first.heading)), -90);
  assert.equal(yawTo(10, 350), 20);
  assert.equal(yawTo(350, 10), -20);
  assert.equal(yawTo(180, 0), -180);
  // The view is never drawn larger than the 360° photo can fill.
  assert.deepEqual(viewSize(5760), { width: 1600, height: 900 });
  assert.deepEqual(viewSize(2048), { width: 800, height: 450 });
  assert.deepEqual(viewSize(4096), { width: 1312, height: 738 });
});

test('the view cut out of a 360° photo looks where it is told (checked on a painted test photo)', async (t) => {
  if (spawnSync('ffmpeg', ['-version']).status !== 0) return t.skip('the video tool is not installed here');
  // A grey 360° photo with a red stripe a quarter turn to the right of its middle and a blue one a quarter turn to the left.
  const painted = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=2000x1000,drawbox=x=1450:y=0:w=100:h=1000:c=red:t=fill,drawbox=x=450:y=0:w=100:h=1000:c=blue:t=fill', '-frames:v', '1', '-q:v', '2', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'], { maxBuffer: 20 * 1024 * 1024 }).stdout;
  assert.deepEqual(jpegSize(painted), { width: 2000, height: 1000 });
  const middle = (jpeg: Buffer) => [...spawnSync('ffmpeg', ['-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0', '-vf', 'crop=40:40:iw/2-20:ih/2-20,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { input: jpeg }).stdout];
  const right = await panoramaView(painted, { yaw: 90 });
  const left = await panoramaView(painted, { yaw: -90, pitch: 6 });
  assert.ok(right && left);
  assert.deepEqual(jpegSize(right!), { width: 800, height: 450 }, 'the shape a redesign is drawn in, so before and after line up');
  const [r, , b] = middle(right!);
  assert.ok(r > 200 && b < 60, `red is in the middle of the view to the right: ${middle(right!)}`);
  const [r2, , b2] = middle(left!);
  assert.ok(b2 > 200 && r2 < 60, `blue is in the middle of the view to the left: ${middle(left!)}`);
  // An ordinary photo is not a 360° photo: nothing is cut from it.
  const ordinary = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=1600x1200', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'], { maxBuffer: 20 * 1024 * 1024 }).stdout;
  assert.equal(await panoramaView(ordinary, { yaw: 0 }), null);
  assert.equal(await panoramaView(Buffer.from('not a picture'), { yaw: 0 }), null);
});
