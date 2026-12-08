import { randomUUID } from 'node:crypto';
import { BRAND } from '../lib/brand.js';
import { saveImageFile } from '../lib/capture.js';
import { fetchPanorama, fetchPhotoForDesign, findNearbyPanoramas, findNearbyPhotos, mapillaryEnabled, type NearbyPhoto } from '../lib/mapillary.js';
import { panoramaView, yawTo } from '../lib/panorama.js';
import { isGoogleMapsUrl } from '../lib/maps-url.js';
import { isAppleMapsUrl, isOpenStreetMapUrl, resolveMapsInput, type MapsDeps } from '../lib/maps-resolve.js';
import { defaultMapsDeps } from '../lib/maps-resolve-deps.js';
import { siteImageryEnabled } from '../lib/imagery-config.js';
import { fetchStreetViewSet } from '../lib/street-view.js';

/**
 * A map link in the chat (Google Maps, Apple Maps, OpenStreetMap) is a real place, not a page to read: the place
 * is found (its name and its exact point), real photos of the street in front of it are fetched, and they become
 * the chat's pictures, so the person can ask for a new shop front, a video or a post about it straight away.
 *
 * Finding the point costs nothing: most shared links carry either coordinates or a "plus code" (W644+PG6 Ramallah),
 * which is pure arithmetic once the town is known, and the town is looked up in OpenStreetMap's free search.
 * Street photos come from Google Street View when the owner has set a Maps key, otherwise from Mapillary (free,
 * photos by volunteers, always credited). Where a street was only filmed with 360° cameras, a normal photo looking
 * straight at the place is cut out of the 360° one (lib/panorama.ts): our own street view, at no cost. Nothing is
 * invented: no photo near the place means none is offered and the person is asked for their own.
 */

/** A link to a place on a map (not any Google page: a search or a document is read as a page like any other). */
export function isMapLink(raw: string): boolean {
  try {
    const url = new URL(raw);
    const google = isGoogleMapsUrl(raw) && (/^maps\./i.test(url.hostname) || /goo\.gl$/i.test(url.hostname) || url.pathname.startsWith('/maps'));
    return google || isAppleMapsUrl(raw) || isOpenStreetMapUrl(raw);
  } catch { return false; }
}

// ---- plus codes (Open Location Code): arithmetic, no service -----------------------------------------------------

const DIGITS = '23456789CFGHJMPQRVWX';
const STEPS = [20, 1, 0.05, 0.0025, 0.000125];

/** The centre of a full plus code such as "8G3QW644+PG6". null when it is not one. */
export function decodePlusCode(code: string): { latitude: number; longitude: number } | null {
  const clean = code.toUpperCase().trim();
  if (!/^[23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2,7}$/.test(clean)) return null;
  const digits = clean.replace('+', '');
  let latitude = -90;
  let longitude = -180;
  for (let pair = 0; pair < 5; pair++) {
    latitude += DIGITS.indexOf(digits[pair * 2]) * STEPS[pair];
    longitude += DIGITS.indexOf(digits[pair * 2 + 1]) * STEPS[pair];
  }
  let high = STEPS[4];
  let wide = STEPS[4];
  for (const digit of digits.slice(10)) {
    const index = DIGITS.indexOf(digit);
    high /= 5; wide /= 4;
    latitude += Math.floor(index / 4) * high;
    longitude += (index % 4) * wide;
  }
  return { latitude: latitude + high / 2, longitude: longitude + wide / 2 };
}

function plusPrefix(latitude: number, longitude: number, length: number): string {
  let lat = Math.min(179.999999, Math.max(0, latitude + 90));
  let lng = ((longitude + 180) % 360 + 360) % 360;
  let code = '';
  for (let pair = 0; pair < length / 2; pair++) {
    const a = Math.floor(lat / STEPS[pair]);
    const b = Math.floor(lng / STEPS[pair]);
    code += DIGITS[Math.min(19, a)] + DIGITS[Math.min(19, b)];
    lat -= a * STEPS[pair];
    lng -= b * STEPS[pair];
  }
  return code;
}

/**
 * A short plus code ("W644+PG6", as Google shares it with a town name) made whole again: the missing first
 * characters are those of the town, and the result is moved one cell when the town sits across a cell border.
 */
export function recoverPlusCode(short: string, near: { latitude: number; longitude: number }): { latitude: number; longitude: number } | null {
  const clean = short.toUpperCase().trim();
  const match = /^([23456789CFGHJMPQRVWX]{2,6})\+([23456789CFGHJMPQRVWX]{2,7})$/.exec(clean);
  if (!match || match[1].length % 2 !== 0) return null;
  const missing = 8 - match[1].length;
  const point = decodePlusCode(`${plusPrefix(near.latitude, near.longitude, missing)}${clean}`);
  if (!point) return null;
  const cell = 20 ** (2 - missing / 2);
  if (near.latitude + cell / 2 < point.latitude) point.latitude -= cell;
  else if (near.latitude - cell / 2 > point.latitude) point.latitude += cell;
  if (near.longitude + cell / 2 < point.longitude) point.longitude -= cell;
  else if (near.longitude - cell / 2 > point.longitude) point.longitude += cell;
  return point;
}

/** "W644+PG6 Lucerne Boutique, Ramallah" → the code, and the words around it. */
export function splitPlusCode(text: string): { code: string; rest: string } | null {
  const match = /(^|[\s,])([23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,7})(?=$|[\s,])/i.exec(text);
  if (!match) return null;
  return { code: match[2].toUpperCase(), rest: text.replace(match[2], ' ').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '') };
}

// ---- a free place search (OpenStreetMap), one request a second at most, as its rules ask ---------------------------

type Fetcher = typeof fetch;
let lastSearch = 0;
const found = new Map<string, { latitude: number; longitude: number; label: string } | null>();

export async function searchPlace(text: string, fetcher: Fetcher = fetch): Promise<{ latitude: number; longitude: number; label: string } | null> {
  const key = text.trim().toLowerCase().slice(0, 200);
  if (key.length < 2) return null;
  if (found.has(key)) return found.get(key) ?? null;
  const wait = lastSearch + 1100 - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastSearch = Date.now();
  try {
    const response = await fetcher(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(key)}`, {
      // The free search asks every caller to say who it is and where to reach it.
      headers: { 'User-Agent': `${BRAND.name}/1.0 (${BRAND.siteUrl}; place lookup for a link a person pasted)`, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(7_000),
    });
    if (!response.ok) return null;
    const rows = await response.json() as Array<{ lat?: string; lon?: string; display_name?: string }>;
    const latitude = Number(rows[0]?.lat);
    const longitude = Number(rows[0]?.lon);
    const result = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
      ? { latitude, longitude, label: String(rows[0]?.display_name ?? text).slice(0, 150) } : null;
    if (found.size > 500) found.clear();
    found.set(key, result);
    return result;
  } catch {
    return null;
  }
}

// ---- the place ---------------------------------------------------------------------------------------------------

export interface PlacePhoto { url: string; source: 'Google Street View' | 'Mapillary'; credit: string | null; dateLabel: string | null }
export interface PlaceRead { name: string; latitude: number | null; longitude: number | null; exact: boolean; photos: PlacePhoto[]; resolvedUrl: string }

export interface PlaceDeps {
  maps?: MapsDeps;
  search?: typeof searchPlace;
  /** Street photos near a point, already saved for the chat. */
  photos?: (point: { latitude: number; longitude: number }) => Promise<PlacePhoto[]>;
}

async function streetPhotos(point: { latitude: number; longitude: number }): Promise<PlacePhoto[]> {
  // Stored like every other picture of the product: in a folder of its own, reachable only through a signed link.
  const folder = randomUUID();
  const photos: PlacePhoto[] = [];
  if (siteImageryEnabled()) {
    const set = await fetchStreetViewSet(point).catch(() => null);
    for (const [index, image] of (set?.images ?? []).entries()) {
      photos.push({ url: await saveImageFile(folder, `street-${index + 1}.jpg`, image.buffer), source: 'Google Street View', credit: 'Google', dateLabel: set?.meta.dateLabel ?? null });
    }
    if (photos.length) return photos;
  }
  if (!mapillaryEnabled()) return [];
  const near: NearbyPhoto[] = await findNearbyPhotos(point).catch(() => []);
  // Ordinary photos that look at the place come first, nearest first.
  const facing = near.filter((item) => item.facesPlot).sort((a, b) => a.distanceM - b.distanceM).slice(0, 3);
  for (const item of facing) {
    const picture = await fetchPhotoForDesign(item.id).catch(() => null);
    if (picture) photos.push({ url: await saveImageFile(folder, `street-${photos.length + 1}.jpg`, picture.buffer), source: 'Mapillary', credit: picture.credit, dateLabel: picture.dateLabel });
  }
  // Then views cut out of 360° photos, each turned to look straight at the place and a little up, to take in the front.
  if (photos.length < 2) {
    for (const item of await findNearbyPanoramas(point).catch(() => [])) {
      if (photos.length >= 3) break;
      const whole = await fetchPanorama(item.id).catch(() => null);
      const view = whole ? await panoramaView(whole.buffer, { yaw: yawTo(item.bearing, item.heading), pitch: item.distanceM < 14 ? 10 : 6, hFov: item.distanceM < 14 ? 100 : 90 }) : null;
      if (whole && view) photos.push({ url: await saveImageFile(folder, `street-${photos.length + 1}.jpg`, view), source: 'Mapillary', credit: whole.credit, dateLabel: whole.dateLabel });
    }
  }
  // Last, any ordinary photo taken nearby, even one that looks along the street.
  if (!photos.length) {
    for (const item of [...near].sort((a, b) => a.distanceM - b.distanceM).slice(0, 2)) {
      const picture = await fetchPhotoForDesign(item.id).catch(() => null);
      if (picture) photos.push({ url: await saveImageFile(folder, `street-${photos.length + 1}.jpg`, picture.buffer), source: 'Mapillary', credit: picture.credit, dateLabel: picture.dateLabel });
    }
  }
  return photos;
}

/** Find the place a map link points at and its street photos. Never throws for a place that cannot be found. */
export async function readPlace(link: string, deps: PlaceDeps = {}): Promise<PlaceRead> {
  const search = deps.search ?? searchPlace;
  const resolved = await resolveMapsInput(link, deps.maps ?? defaultMapsDeps);
  // In a shared link the plus of the code and the spaces are the same character ("q=W644+PG6+Lucerne+Boutique"),
  // so the code arrives as "W644 PG6": it is put back together before anything else.
  let name = (resolved.label ?? '').replace(/\+/g, ' ').trim().replace(/^([23456789CFGHJMPQRVWX]{4}|[23456789CFGHJMPQRVWX]{6}|[23456789CFGHJMPQRVWX]{8}) ([23456789CFGHJMPQRVWX]{2,3})(?=$|[\s,])/i, '$1+$2');
  let point = typeof resolved.latitude === 'number' && typeof resolved.longitude === 'number' ? { latitude: resolved.latitude, longitude: resolved.longitude } : null;
  let exact = Boolean(point) && resolved.precision === 'pin';
  const plus = name ? splitPlusCode(name) : null;
  if (plus) {
    name = plus.rest || name;
    if (!exact) {
      // The words after the code start with the place's own name and end with its town: the town is the last part.
      const town = plus.rest.split(',').map((part) => part.trim()).filter(Boolean).pop() ?? plus.rest;
      const whole = decodePlusCode(plus.code);
      const near = whole ? null : await search(town);
      const decoded = whole ?? (near ? recoverPlusCode(plus.code, near) : null);
      if (decoded) { point = decoded; exact = true; }
    }
  }
  if (!point && name) {
    const hit = await search(name);
    if (hit) { point = { latitude: hit.latitude, longitude: hit.longitude }; exact = false; }
  }
  const photos = point ? await (deps.photos ?? streetPhotos)(point).catch(() => []) : [];
  return { name: name.slice(0, 120) || 'This place', latitude: point?.latitude ?? null, longitude: point?.longitude ?? null, exact, photos, resolvedUrl: resolved.resolvedUrl || link };
}
