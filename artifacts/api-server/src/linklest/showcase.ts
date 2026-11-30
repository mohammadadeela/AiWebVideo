import { query } from '../lib/pool.js';
import { logger } from '../lib/logger.js';
import { ASSETS_DIR, saveImageFile } from '../lib/capture.js';
import { variantFileName } from '../lib/media-variants.js';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { ensureLocalAsset } from '../lib/r2-storage.js';
import { readFile } from 'node:fs/promises';
import { generateImage, imageInstruction, type Reference } from './media.js';

/**
 * Real pictures for the Features page, made by Linklest's own image model on the server (not drawings): a product
 * photo and the ads made from it, a room before and after, a floor plan and its 3D render, a listing, and a frame of a
 * vertical video. Each "after" is made from its "before", exactly as a customer's request would be. They are made
 * once (about a dollar in AI cost, logged as "showcase" in the owner's costs) and kept in durable storage.
 */

export const SHOWCASE_FOLDER = '5ec0ca5e-0000-4000-8000-000000000001';

export interface ShowcaseItem { id: string; format: string; prompt: string; from?: string; room?: string }

const CLEAN = 'Photorealistic, natural light, sharp detail, true-to-life colors. No text, no letters, no logos, no watermark, no people.';

export const SHOWCASE: ShowcaseItem[] = [
  { id: 'video-frame', format: '9:16', prompt: `A frame from a vertical social video ad: a white knit running sneaker mid-stride on a city crosswalk at golden hour, shot low from the side, background softly blurred, warm sun flare. Commercial cinematography. ${CLEAN.replace('no people', 'only legs and feet of one person may show')}` },
  { id: 'product-photo', format: '1:1', prompt: `A plain online-store product photo: one white knit running sneaker with a white sole, side view, on a pure white background, soft even studio light, gentle shadow. ${CLEAN}` },
  { id: 'product-ad', format: '4:5', from: 'product-photo', prompt: `Keep the sneaker from the reference exactly (shape, knit, sole, colors). Advertising photo: the sneaker on wet dark asphalt at night, city lights reflected in the puddles, low angle, dramatic rim light. ${CLEAN}` },
  { id: 'product-lifestyle', format: '4:5', from: 'product-photo', prompt: `Keep the sneaker from the reference exactly (shape, knit, sole, colors). Lifestyle photo: the sneaker resting on a sunlit concrete step beside a paper coffee cup, morning light, shallow depth of field. ${CLEAN}` },
  { id: 'room-before', format: '4:3', prompt: `An ordinary smartphone photo of a plain, dated living room: beige walls, an old brown fabric sofa, a basic wooden coffee table, a big window with daylight on the left, laminate floor, a few random items. Realistic, unstaged, eye level. ${CLEAN}` },
  { id: 'room-after', format: '4:3', from: 'room-before', room: 'Japandi: light oak, warm white walls, linen sofa, paper lamp, a low wooden table, a large plant, soft warm light', prompt: 'Make it calm and bright.' },
  { id: 'floor-plan', format: '4:3', prompt: 'A clean architectural floor plan of a small two-bedroom apartment: top-down orthographic CAD drawing, crisp black walls on white paper, doors with swing arcs, windows, simple furniture symbols for sofa, beds, dining table, kitchen counter and bathroom. No text, no labels, no dimensions, no watermark.' },
  { id: 'plan-render', format: '4:3', from: 'floor-plan', prompt: 'Turn the floor plan in the reference into a photorealistic 3D cutaway model seen from above at about 45 degrees: the same walls, rooms, doors and windows, furnished as the symbols show, white walls, light oak floors, soft daylight and shadows, architectural visualization quality. No text, no labels, no watermark, no people.' },
  { id: 'estate-front', format: '16:9', prompt: `Real estate photography of a modern two-storey villa at blue hour: white render and wood facade, large glass windows glowing warm inside, landscaped front garden, wide angle. ${CLEAN}` },
  { id: 'estate-living', format: '16:9', prompt: `Real estate photography of a bright open-plan living room and kitchen in a modern villa: floor-to-ceiling windows with garden view, light oak floor, neutral furniture, wide angle, daylight. ${CLEAN}` },
  { id: 'estate-bedroom', format: '16:9', prompt: `Real estate photography of a calm main bedroom in a modern villa: made bed with white linen, wooden headboard, large window with soft morning light, wide angle. ${CLEAN}` },
];

const fileName = (id: string) => `${id}.png`;
export const showcaseUrl = (id: string) => `/api/showcase/${fileName(id)}`;

// Found files are remembered; a missing one is looked up again after a minute (it may be made meanwhile).
const known = new Map<string, { path: string | null; at: number }>();

export async function showcaseFile(id: string): Promise<string | null> {
  if (!SHOWCASE.some((item) => item.id === id)) return null;
  const cached = known.get(id);
  if (cached && (cached.path || Date.now() - cached.at < 60_000)) return cached.path;
  const found = await ensureLocalAsset(SHOWCASE_FOLDER, fileName(id)).catch(() => null);
  known.set(id, { path: found, at: Date.now() });
  return found;
}

export async function availableShowcase(): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  await Promise.all(SHOWCASE.map(async (item) => { if (await showcaseFile(item.id)) found[item.id] = showcaseUrl(item.id); }));
  return found;
}

function instructionFor(item: ShowcaseItem): string {
  if (item.room) return imageInstruction({ kind: 'room', prompt: item.prompt, style: item.room }, true);
  return item.prompt;
}

let running: Promise<number> | null = null;

/** Make the pictures that are missing (or all of them when forced). One at a time; a failure skips that picture. */
export function ensureShowcase(options: { force?: boolean } = {}): Promise<number> {
  if (running) return running;
  running = (async () => {
    if (!process.env.GEMINI_API_KEY || process.env.LINKLEST_SHOWCASE === 'off') return 0;
    let made = 0;
    for (const item of SHOWCASE) {
      known.delete(item.id);
      if (!options.force && await showcaseFile(item.id)) continue;
      try {
        const references: Reference[] = [];
        if (item.from) {
          const source = await showcaseFile(item.from);
          if (!source) continue;
          references.push({ data: await readFile(source), mimeType: 'image/png' });
        }
        const image = await generateImage(instructionFor(item), references, item.format);
        await saveImageFile(SHOWCASE_FOLDER, fileName(item.id), image.data);
        // A remade picture replaces the light copy pages get.
        await rm(join(ASSETS_DIR, SHOWCASE_FOLDER, 'previews', variantFileName(fileName(item.id), 960)), { force: true }).catch(() => {});
        known.delete(item.id);
        await query('INSERT INTO ai_usage (action, model, cost_usd, credits_charged) VALUES ($1, $2, $3, 0)', ['showcase', image.model, image.costUsd])
          .catch((error) => logger.warn({ error }, 'showcase cost not logged'));
        made += 1;
      } catch (error) {
        logger.warn({ err: error, id: item.id }, 'showcase picture failed');
      }
    }
    if (made) logger.info({ made }, 'showcase pictures ready');
    return made;
  })().finally(() => { running = null; });
  return running;
}
