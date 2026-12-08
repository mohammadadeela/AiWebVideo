import type { Prices } from './api';
import { findLink, withoutLink } from '../../../api-server/src/linklest/links';

/**
 * The tools of the chat box. "Tools" in the box, a starter card, a category or "Try it" do not open a page or a
 * window and do not write a sentence into the box: they switch the chat box itself to that tool. The box
 * then shows the tool's own choices as small menus (the length with its price, the shape, the sound, the style) and
 * asks only for the one thing it needs: a link, a few words or a photo.
 *
 * A tool ends in one of two ways:
 *   - 'chat': the AI has to read a page and plan (a video from a link, hooks, captions), so the request is sent as a
 *     message and the answer streams in the chat.
 *   - 'card': everything needed is already known (an image, a room, a render, a voiceover, a website), so the server
 *     draws the card at once, with no AI turn, and the creation starts.
 */

export type ToolId = 'video' | 'product' | 'image' | 'room' | 'render' | 'listing' | 'site' | 'voice';
export type ToolIcon = 'video' | 'bag' | 'image' | 'room' | 'building' | 'home' | 'globe' | 'voice';
export type Values = Record<string, string>;
export type Shape = '9:16' | '1:1' | '16:9';

export interface Choice { id: string; label: string; hint?: string }
type When = (values: Values) => boolean;

/** What a tool takes: choices become menus in the chat box; the link and the words are typed there; photos are attached there. */
export type Field =
  | { key: 'link'; kind: 'link' }
  | { key: string; kind: 'text'; max: number; when?: When }
  | { key: string; kind: 'choice'; label: string; options: Choice[]; when?: When }
  | { key: 'files'; kind: 'files'; max: number };

export type Run =
  | { via: 'chat'; text: string }
  | { via: 'card'; tool: 'image' | 'room' | 'render' | 'voice' | 'site'; prompt: string; style: string; format?: Shape; kind?: 'website' | 'app' };

/** What is still missing before the button can work (a label key), or null when everything is there. */
export type Missing = 'needSource' | 'needLinkOrPhoto' | 'needPhoto' | 'needDrawing' | 'needWords' | null;

export interface Tool {
  id: ToolId;
  icon: ToolIcon;
  /** The name on the chat box and in the Tools menu. */
  name: string;
  /** One line in the Tools menu. */
  about: string;
  /** What the chat box asks for while this tool is on. */
  placeholder: (values: Values) => string;
  fields: Field[];
  defaults: Values;
  missing: (values: Values, photos: number) => Missing;
  /** The words on the button. */
  action: (values: Values) => string;
  run: (values: Values, photos: number) => Run;
  /** Credits of the result this leads to (shown before anything is charged), or 0 for text answers. */
  price: (values: Values, prices: Prices) => number;
}

const SECONDS: Choice[] = [{ id: '8', label: '8 s' }, { id: '15', label: '15 s' }, { id: '30', label: '30 s' }];
/** A video of a link is filmed from the real site, so it can also be a full promo that tours several pages. */
const LINK_SECONDS: Choice[] = [...SECONDS, { id: '60', label: '60 s', hint: 'full promo' }, { id: '90', label: '90 s', hint: 'full promo' }];
/** Without a link the video is generated, and 30 seconds is the longest. */
const capped = (values: Values) => (has(values.link) || Number(values.seconds) <= 30 ? values.seconds : '30');
const SHAPES: Choice[] = [{ id: '9:16', label: 'Vertical', hint: '9:16' }, { id: '1:1', label: 'Square', hint: '1:1' }, { id: '16:9', label: 'Wide', hint: '16:9' }];
const NOTES: Field = { key: 'notes', kind: 'text', max: 400 };

const has = (value: string | undefined) => Boolean(value && value.trim());
const isLink = (value: string) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(value.trim());
const tail = (notes: string | undefined, lead = 'Focus on') => (has(notes) ? `\n${lead}: ${notes!.trim()}` : '');
const videoPrice = (seconds: string, prices: Prices) => prices.video?.[seconds] ?? 0;
/**
 * What a video costs. One about a link is filmed from the real site at one price, whatever its length
 * (api-server linklest/site-video.ts); one from photos or words alone is generated and priced by its length.
 */
const videoCost = (values: Values, seconds: string, prices: Prices) => (has(values.link) && prices.linkVideo ? prices.linkVideoBy?.[seconds] ?? prices.linkVideo : videoPrice(Number(seconds) > 30 ? '30' : seconds, prices));
/** True while the length decides the price: no link in the box. */
export const pricedByLength = (values: Values) => !has(values.link);

const VIDEO_GOALS: Array<Choice & { shape: Shape; words: string }> = [
  { id: 'tiktok', label: 'TikTok', hint: '9:16', shape: '9:16', words: 'TikTok video' },
  { id: 'reel', label: 'Instagram Reel', hint: '9:16', shape: '9:16', words: 'Instagram Reel' },
  { id: 'shorts', label: 'YouTube Short', hint: '9:16', shape: '9:16', words: 'YouTube Short' },
  { id: 'square', label: 'Square post', hint: '1:1', shape: '1:1', words: 'square video' },
  { id: 'wide', label: 'Website or YouTube', hint: '16:9', shape: '16:9', words: 'wide video' },
];

/**
 * The art direction of a video. "Auto" lets the film choose what fits the site and the person's words, and is not
 * always the same choice for the same site. The ids are the looks of the film engine (api-server promo/types.ts).
 */
const VIDEO_LOOKS: Array<Choice & { words: string }> = [
  { id: 'auto', label: 'Auto style', hint: 'fits the site', words: '' },
  { id: 'studio', label: 'Clean studio', words: 'soft, clean studio look' },
  { id: 'editorial', label: 'Editorial', hint: 'magazine', words: 'editorial look: paper and serif type, like a magazine' },
  { id: 'pop', label: 'Bold pop', hint: 'color blocks', words: 'pop look: flat, loud color blocks' },
  { id: 'night', label: 'Night neon', words: 'night look: dark with a glowing grid' },
  { id: 'luxe', label: 'Luxe', hint: 'quiet, dark', words: 'luxe look: dark, quiet, thin serif type' },
  { id: 'blueprint', label: 'Blueprint', hint: 'technical', words: 'blueprint look: a technical drafting sheet' },
];

const ROOM_STYLES: Array<Choice & { words: string }> = [
  { id: 'warm', label: 'Warm minimal', words: 'warm minimal' },
  { id: 'japandi', label: 'Japandi', words: 'Japandi' },
  { id: 'scandinavian', label: 'Scandinavian', words: 'Scandinavian' },
  { id: 'modern', label: 'Modern', words: 'modern' },
  { id: 'industrial', label: 'Industrial', words: 'industrial' },
  { id: 'classic', label: 'Classic', words: 'classic' },
  { id: 'staging', label: 'Furnish it', hint: 'empty room', words: 'furnished for a property listing, neutral and bright' },
];

const RENDER_VIEWS: Array<Choice & { words: string }> = [
  { id: 'top', label: 'Top view', hint: '3D from above', words: 'Top view from above, like a 3D floor plan' },
  { id: 'exterior', label: 'Exterior', words: 'Exterior view of the building from the street' },
  { id: 'interior', label: 'Interior', words: 'Interior view of the main room at eye level' },
  { id: 'facade', label: 'New facade', hint: 'from a photo', words: 'The same building and street with a redesigned modern facade' },
];
const RENDER_LIGHT: Array<Choice & { words: string }> = [
  { id: 'day', label: 'Daylight', words: 'soft daylight' },
  { id: 'golden', label: 'Golden hour', words: 'golden hour light' },
  { id: 'night', label: 'Night', words: 'night with warm interior lights' },
];

const IMAGE_LOOKS: Array<Choice & { words: string }> = [
  { id: 'any', label: 'Any look', words: '' },
  { id: 'photo', label: 'Photo', words: 'realistic photograph' },
  { id: 'studio', label: 'Studio product', words: 'studio product photography, clean background, soft shadows' },
  { id: 'cinematic', label: 'Cinematic', words: 'cinematic, dramatic light, shallow depth of field' },
  { id: 'illustration', label: 'Illustration', words: 'flat modern illustration' },
  { id: '3d', label: '3D', words: 'polished 3D render' },
];

const SITE_LOOKS: Array<Choice & { words: string }> = [
  { id: 'auto', label: 'Any look', words: '' },
  { id: 'minimal', label: 'Clean & minimal', words: 'clean and minimal, lots of white space' },
  { id: 'bold', label: 'Bold & colorful', words: 'bold and colorful, big type' },
  { id: 'dark', label: 'Dark & premium', words: 'dark and premium, with motion' },
  { id: 'warm', label: 'Warm & editorial', words: 'warm editorial, serif headings, soft colors' },
];

const SITE_TYPES: Array<Choice & { words: string }> = [
  { id: 'any', label: 'Any type', words: '' },
  { id: 'store', label: 'Online store', words: 'An online store with products, a cart and checkout' },
  { id: 'landing', label: 'Landing page', words: 'A landing page for one product: what it is, why it is better, reviews and one button' },
  { id: 'portfolio', label: 'Portfolio', words: 'A portfolio that shows the work first' },
  { id: 'booking', label: 'Booking', words: 'A booking site or app: services, prices, times and a way to book' },
  { id: 'menu', label: 'Restaurant or café', words: 'A restaurant or café site: the menu, photos, opening hours and the location' },
];

const VOICES: Array<Choice & { words: string }> = [
  { id: 'warm', label: 'Warm & upbeat', words: 'warm and upbeat' },
  { id: 'calm', label: 'Calm', words: 'calm and reassuring' },
  { id: 'energetic', label: 'Energetic', words: 'energetic and fast' },
  { id: 'serious', label: 'Serious', words: 'serious and confident' },
];

const pick = <T extends Choice>(list: T[], id: string | undefined): T => list.find((item) => item.id === id) ?? list[0];

export const TOOLS: Tool[] = [
  {
    id: 'video',
    icon: 'video',
    name: 'Video',
    about: 'From a link, photos or a few words',
    placeholder: () => 'Paste a link or describe the video…',
    fields: [
      { key: 'link', kind: 'link' },
      { key: 'goal', kind: 'choice', label: 'For', options: VIDEO_GOALS },
      { key: 'seconds', kind: 'choice', label: 'Length', options: LINK_SECONDS },
      { key: 'voice', kind: 'choice', label: 'Sound', options: [{ id: 'on', label: 'Voiceover' }, { id: 'off', label: 'No voice' }] },
      { key: 'look', kind: 'choice', label: 'Style', options: VIDEO_LOOKS },
      { key: 'details', kind: 'text', max: 500 },
      { key: 'files', kind: 'files', max: 4 },
    ],
    defaults: { link: '', goal: 'tiktok', seconds: '15', voice: 'on', look: 'auto', details: '' },
    missing: (values, photos) => (has(values.link) || photos > 0 || has(values.details) ? null : 'needSource'),
    action: () => 'Plan my video',
    run: (values, photos) => {
      const goal = pick(VIDEO_GOALS, values.goal);
      const full = has(values.link) && Number(values.seconds) > 30;
      const look = pick(VIDEO_LOOKS, values.look);
      const styled = look.words ? `, in the ${look.words} (look: ${look.id})` : '';
      const what = `Make a ${capped(values)}-second ${full ? 'full promo video of the site, touring its main pages and features' : goal.words} (${goal.shape}, ${values.voice === 'off' ? 'no voiceover' : 'with voiceover'}${styled})`;
      if (has(values.link)) return { via: 'chat', text: `${what} from this link: ${values.link.trim()}${tail(values.details)}` };
      if (photos > 0) return { via: 'chat', text: `${what} from the attached photos${tail(values.details)}` };
      return { via: 'chat', text: `${what} about: ${(values.details ?? '').trim()}` };
    },
    price: (values, prices) => videoCost(values, values.seconds, prices),
  },
  {
    id: 'product',
    icon: 'bag',
    name: 'Product ad',
    about: 'Ads and photos for a real product',
    placeholder: () => 'Paste the product page…',
    fields: [
      { key: 'link', kind: 'link' },
      { key: 'files', kind: 'files', max: 4 },
      { key: 'output', kind: 'choice', label: 'Make', options: [{ id: 'ad', label: 'Video ad' }, { id: 'review', label: 'Customer review', hint: 'UGC style' }, { id: 'photos', label: 'Studio photo' }, { id: 'captions', label: 'Captions', hint: 'with hashtags' }] },
      { key: 'seconds', kind: 'choice', label: 'Length', options: SECONDS, when: (values) => values.output === 'ad' || values.output === 'review' },
      { key: 'shape', kind: 'choice', label: 'Shape', options: SHAPES, when: (values) => values.output !== 'captions' },
      NOTES,
    ],
    defaults: { link: '', output: 'ad', seconds: '15', shape: '9:16', notes: '' },
    missing: (values, photos) => (has(values.link) || photos > 0 ? null : 'needLinkOrPhoto'),
    action: (values) => (values.output === 'captions' ? 'Write captions' : values.output === 'photos' ? 'Plan my photo' : 'Plan my ad'),
    run: (values) => {
      const source = has(values.link) ? values.link.trim() : '';
      const from = source ? `from this page: ${source}` : 'from the attached product photos';
      const text = values.output === 'review' ? `Make a ${values.seconds}-second UGC-style video (${values.shape}), like a real customer reviewing it, ${from}`
        : values.output === 'photos' ? `Make a studio-quality product photo for ads (${values.shape}) ${from}`
          : values.output === 'captions' ? `Write 5 captions with hashtags for TikTok and Instagram for this product${source ? `: ${source}` : ' (photos attached)'}`
            : `Make a ${values.seconds}-second product video ad (${values.shape}) ${from}`;
      return { via: 'chat', text: `${text}${tail(values.notes)}` };
    },
    price: (values, prices) => (values.output === 'captions' ? 0 : values.output === 'photos' ? prices.image : videoCost(values, values.seconds, prices)),
  },
  {
    id: 'image',
    icon: 'image',
    name: 'Image',
    about: 'A product shot, a poster or a post',
    placeholder: () => 'Describe the image…',
    fields: [
      { key: 'prompt', kind: 'text', max: 600 },
      { key: 'shape', kind: 'choice', label: 'Shape', options: [SHAPES[1], SHAPES[0], SHAPES[2]] },
      { key: 'look', kind: 'choice', label: 'Look', options: IMAGE_LOOKS },
      { key: 'files', kind: 'files', max: 3 },
    ],
    defaults: { prompt: '', shape: '1:1', look: 'any' },
    missing: (values) => (has(values.prompt) ? null : 'needWords'),
    action: () => 'Create image',
    run: (values) => ({ via: 'card', tool: 'image', prompt: values.prompt.trim(), style: pick(IMAGE_LOOKS, values.look).words, format: values.shape as Shape }),
    price: (_values, prices) => prices.image,
  },
  {
    id: 'room',
    icon: 'room',
    name: 'Room',
    about: 'A new look from one photo',
    placeholder: () => 'What should change? (optional)',
    fields: [
      { key: 'files', kind: 'files', max: 1 },
      { key: 'style', kind: 'choice', label: 'Style', options: ROOM_STYLES },
      NOTES,
    ],
    defaults: { style: 'warm', notes: '' },
    missing: (_values, photos) => (photos > 0 ? null : 'needPhoto'),
    action: () => 'Redesign',
    run: (values) => ({ via: 'card', tool: 'room', prompt: (values.notes ?? '').trim(), style: pick(ROOM_STYLES, values.style).words, format: '16:9' }),
    price: (_values, prices) => prices.image,
  },
  {
    id: 'render',
    icon: 'building',
    name: '3D render',
    about: 'From a floor plan or a sketch',
    placeholder: () => 'Materials and details (optional)',
    fields: [
      { key: 'files', kind: 'files', max: 2 },
      { key: 'view', kind: 'choice', label: 'View', options: RENDER_VIEWS },
      { key: 'light', kind: 'choice', label: 'Light', options: RENDER_LIGHT },
      NOTES,
    ],
    defaults: { view: 'top', light: 'day', notes: '' },
    missing: (_values, photos) => (photos > 0 ? null : 'needDrawing'),
    action: () => 'Create render',
    run: (values) => ({ via: 'card', tool: 'render', prompt: (values.notes ?? '').trim(), style: `${pick(RENDER_VIEWS, values.view).words}, ${pick(RENDER_LIGHT, values.light).words}`, format: '16:9' }),
    price: (_values, prices) => prices.image,
  },
  {
    id: 'listing',
    icon: 'home',
    name: 'Listing',
    about: 'A video or a post for a property',
    placeholder: () => 'Paste the listing link…',
    fields: [
      { key: 'link', kind: 'link' },
      { key: 'output', kind: 'choice', label: 'Make', options: [{ id: 'walkthrough', label: 'Walkthrough', hint: '30 s' }, { id: 'teaser', label: 'Open-house teaser', hint: '8 s' }, { id: 'post', label: 'Instagram post', hint: 'text' }] },
      NOTES,
      { key: 'files', kind: 'files', max: 4 },
    ],
    defaults: { link: '', output: 'walkthrough', notes: '' },
    missing: (values, photos) => (has(values.link) || photos > 0 ? null : 'needLinkOrPhoto'),
    action: (values) => (values.output === 'post' ? 'Write the post' : 'Plan my video'),
    run: (values) => {
      const source = has(values.link) ? values.link.trim() : '';
      const text = values.output === 'teaser' ? `Make an 8-second open-house teaser ${source ? `from this listing: ${source}` : 'from the attached listing photos'}`
        : values.output === 'post' ? `Write an Instagram post with hashtags for this listing${source ? `: ${source}` : ' (photos attached)'}`
          : `Make a 30-second listing video ${source ? `from this property page: ${source}` : 'from the attached listing photos'}`;
      return { via: 'chat', text: `${text}${tail(values.notes)}` };
    },
    price: (values, prices) => (values.output === 'post' ? 0 : videoCost(values, values.output === 'teaser' ? '8' : '30', prices)),
  },
  {
    id: 'site',
    icon: 'globe',
    name: 'Website',
    about: 'A site or app to try and publish',
    placeholder: (values) => (values.kind === 'app' ? 'Describe the app…' : 'Describe the website…'),
    fields: [
      { key: 'kind', kind: 'choice', label: 'Build', options: [{ id: 'website', label: 'Website' }, { id: 'app', label: 'Mobile app' }] },
      { key: 'type', kind: 'choice', label: 'Type', options: SITE_TYPES },
      { key: 'brief', kind: 'text', max: 2000 },
      { key: 'look', kind: 'choice', label: 'Look', options: SITE_LOOKS },
    ],
    defaults: { kind: 'website', type: 'any', brief: '', look: 'auto' },
    missing: (values) => (has(values.brief) ? null : 'needWords'),
    action: (values) => (values.kind === 'app' ? 'Build app' : 'Build website'),
    run: (values) => {
      const type = pick(SITE_TYPES, values.type).words;
      return { via: 'card', tool: 'site', prompt: type ? `${type}. ${values.brief.trim()}` : values.brief.trim(), style: pick(SITE_LOOKS, values.look).words, kind: values.kind === 'app' ? 'app' : 'website' };
    },
    price: (_values, prices) => prices.siteBuild ?? 0,
  },
  {
    id: 'voice',
    icon: 'voice',
    name: 'Voice & copy',
    about: 'Voiceover, hooks, script, captions',
    placeholder: (values) => (values.mode === 'voiceover' ? 'Write the words to say…' : 'Paste a link or describe it…'),
    fields: [
      { key: 'mode', kind: 'choice', label: 'Make', options: [{ id: 'voiceover', label: 'Voiceover', hint: 'audio' }, { id: 'hooks', label: 'Three hooks' }, { id: 'script', label: 'Ad script' }, { id: 'captions', label: 'Captions' }] },
      { key: 'script', kind: 'text', max: 900, when: (values) => values.mode === 'voiceover' },
      { key: 'delivery', kind: 'choice', label: 'Voice', options: VOICES, when: (values) => values.mode === 'voiceover' },
      { key: 'about', kind: 'text', max: 600, when: (values) => values.mode !== 'voiceover' },
      { key: 'seconds', kind: 'choice', label: 'Length', options: [SECONDS[1], SECONDS[2]], when: (values) => values.mode === 'script' },
    ],
    defaults: { mode: 'voiceover', script: '', delivery: 'warm', about: '', seconds: '15' },
    missing: (values) => (has(values.mode === 'voiceover' ? values.script : values.about) ? null : 'needWords'),
    action: (values) => (values.mode === 'voiceover' ? 'Create voiceover' : values.mode === 'hooks' ? 'Write hooks' : values.mode === 'script' ? 'Write script' : 'Write captions'),
    run: (values) => {
      if (values.mode === 'voiceover') return { via: 'card', tool: 'voice', prompt: values.script.trim(), style: pick(VOICES, values.delivery).words };
      const about = values.about.trim();
      const link = isLink(about);
      const text = values.mode === 'hooks' ? (link ? `Read this link and give me 3 scroll-stopping hooks: ${about}` : `Give me 3 scroll-stopping hooks for: ${about}`)
        : values.mode === 'script' ? `Write a ${values.seconds}-second ad script for this product: ${about}`
          : `Write 5 captions with hashtags for this ${link ? 'link' : 'product'}: ${about}`;
      return { via: 'chat', text };
    },
    price: (values, prices) => (values.mode === 'voiceover' ? prices.voice : 0),
  },
];

export const toolById = (id: ToolId): Tool => TOOLS.find((tool) => tool.id === id) ?? TOOLS[0];

/** The menus the chat box shows for a tool right now (some appear only with another choice, like the length of an ad). */
export function choicesOf(tool: Tool, values: Values): Array<Extract<Field, { kind: 'choice' }>> {
  return tool.fields.filter((field): field is Extract<Field, { kind: 'choice' }> => field.kind === 'choice' && (!field.when || field.when(values)));
}

/** How many photos a tool takes. */
export function photoLimit(tool: Tool): number {
  const files = tool.fields.find((field) => field.kind === 'files');
  return files && files.kind === 'files' ? files.max : 0;
}

/**
 * What was typed in the chat box, placed where the tool expects it: a link (for tools that read one) and the words.
 * The choices stay as they are.
 */
export function fill(tool: Tool, values: Values, typed: string): Values {
  const takesLink = tool.fields.some((field) => field.kind === 'link');
  const link = takesLink ? findLink(typed) : null;
  const words = (link ? withoutLink(typed, link) : typed).trim();
  const text = tool.fields.find((field) => field.kind === 'text' && (!field.when || field.when(values)));
  const next: Values = { ...values };
  if (takesLink) next.link = link ?? '';
  if (text && text.kind === 'text') next[text.key] = words.slice(0, text.max);
  return next;
}

/** A button that sets the chat box to a tool, with some choices already made (a starter card, an entry page, an example). */
export interface ToolLink { tool: ToolId; values?: Values }

/** The tool behind an older starter that only names an icon (a lead card sent by a server from before tools). */
export function toolForIcon(icon: string): ToolId {
  if (icon === 'bag') return 'product';
  if (icon === 'room') return 'room';
  if (icon === 'building') return 'render';
  if (icon === 'home') return 'listing';
  if (icon === 'globe' || icon === 'phone') return 'site';
  if (icon === 'voice') return 'voice';
  if (icon === 'image') return 'image';
  return 'video';
}
