import { estimateBeats, estimateSpeechSeconds, resolveTime, splitClauses, toNarration } from './beats.js';
import { LOOKS, TONES, type Look, type Tone } from './types.js';
import type { Box, CameraKey, Caption, CursorKey, Feature, Layer, PageCapture, Plan, PlanClause, PlanScene, Project, Ring, SceneSpec, SiteCapture, Time, TimedScene, World } from './types.js';

/**
 * The director turns a written plan into scenes. The writer (Gemini, or the fallback below) only says what to
 * narrate and which element each clause is about; the director knows where that element is from the capture and
 * decides the camera move, the highlight ring, the cursor and the caption. So the writer can never point at the
 * wrong place, and a plan is small, cheap to generate and easy for a person to edit.
 */

const DESKTOP_CSS_WIDTH = 1440;
const VISIBLE_CSS_HEIGHT = 716; // what the 16:9 window shows of a 1440-wide page at zoom 1 (scene-page.ts: 1680 x 880)
/** How fast the narrator speaks, for sizing a script to the length that was asked for. */
export const WORDS_PER_SECOND = 3;
/** Close enough to read a card, wide enough to still see where it sits on the page. */
const MAX_ZOOM = 1.45;
const RING_KINDS = new Set(['cta', 'price', 'card', 'heading', 'form', 'image']);

const words = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().split(' ').slice(0, max).join(' ');
const sentence = (text: string) => { const t = text.replace(/\s+/g, ' ').trim().replace(/[.!?…]+$/, ''); return t ? `${t}.` : ''; };

function firstSentence(text: string, max = 110): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const end = clean.search(/[.!?](\s|$)/);
  const cut = end > 20 ? clean.slice(0, end) : clean;
  return cut.length > max ? `${cut.slice(0, max).replace(/\s+\S*$/, '')}` : cut;
}

const asLook = (value: unknown): Look | undefined => ((LOOKS as readonly string[]).includes(String(value)) ? (value as Look) : undefined);

/** What a site is about, read from its own words, for the films made without a writer. */
const LOOK_WORDS: Array<[Look, RegExp]> = [
  ['luxe', /\b(jewel|jewelry|jewellery|diamond|perfume|fragrance|luxury|villa|estate|property|hotel|resort|watch(es)?|yacht)\b/i],
  ['blueprint', /\b(architect|engineering|construction|contractor|cad|floor plan|hardware|industrial|machin|analytics|database)\b/i],
  ['night', /\b(game|gaming|esports|music|dj|club|nightlife|developer|api|crypto|stream)\b/i],
  ['pop', /\b(kids|toys?|candy|snack|party|festival|streetwear|comic|fun)\b/i],
  ['editorial', /\b(fashion|boutique|shoes?|sneakers?|bakery|cafe|coffee|restaurant|recipe|book|magazine|handmade|craft|ceramic|florist|beauty|skincare)\b/i],
];

/**
 * The look of this film. What the person chose always wins. Otherwise the writer's choice, and so that two films of
 * one site are not twins, its second choice about two times in five (by the film's own number). Without a writer,
 * the site's own words decide.
 */
export function chooseLook(plan: Pick<Plan, 'look' | 'look2'>, site: SiteCapture, seed: number, asked?: Look): Look {
  if (asked) return asked;
  if (plan.look) return plan.look2 && plan.look2 !== plan.look && seed % 5 >= 3 ? plan.look2 : plan.look;
  const words = `${site.brand.name} ${site.pages[0]?.title ?? ''} ${site.pages[0]?.description ?? ''} ${(site.pages[0]?.headings ?? []).join(' ')}`;
  return LOOK_WORDS.find(([, pattern]) => pattern.test(words))?.[0] ?? 'studio';
}

/** How the narrator is asked to speak, by tone. */
export function toneStyle(tone: Tone | undefined): string {
  switch (tone) {
    // The character of the voice changes, its speed does not: the film's length is counted in words (wordBudget),
    // and a voice told to be slow made a 30-second film run 43 (live, 8 Dec 2026).
    case 'lively': return 'bright and energetic, smiling, like a creator talking to camera; steady natural pace';
    case 'friendly': return 'warm, friendly and conversational, like a helpful person explaining to a friend; steady natural pace';
    case 'premium': return 'low, assured luxury brand voice, understated; steady natural pace';
    case 'bold': return 'confident, punchy and direct, strong emphasis on key words; steady natural pace';
    case 'calm': return 'calm, clear documentary voice; steady natural pace';
    default: return 'premium, confident brand voiceover: warm and clear; steady natural pace';
  }
}

/** How many words the narrator says in a video of this length: each scene has a breath before and after the voice. */
export function wordBudget(seconds: number, scenes: number): number {
  return Math.round(Math.max(4, seconds - scenes * 0.7 - 1.6) * WORDS_PER_SECOND);
}

/** The spoken words of a plan. */
export function wordsIn(plan: Plan): number {
  const spoken = [plan.intro, plan.outro, plan.mobile?.say ?? '', plan.more?.say ?? '', ...plan.scenes.flatMap((scene) => scene.sentences.flat().map((clause) => clause.say))];
  return spoken.join(' ').split(/\s+/).filter(Boolean).length;
}

/** A plan made from the page itself, used when no writer is available or its answer cannot be used. */
export function defaultPlan(site: SiteCapture, seconds = 45, features: Feature[] = []): Plan {
  const brief = seconds <= 15;
  const home = site.pages[0];
  const name = site.brand.name;
  const pitch = firstSentence(home.description || home.headings[0] || home.title || name, 150);
  const headline = home.boxes.find((box) => box.kind === 'heading' && box.level === 1 && box.text.split(' ').length <= 9)?.text;
  const tagline = (headline ?? words(pitch, 8)).replace(/[.!]+$/, '');
  const short = (items: string[]) => items.filter((item) => item.split(' ').length <= 4).slice(0, 3);
  const scenes: PlanScene[] = site.pages.map((page, index) => {
    const header = page.boxes.find((box) => box.kind === 'header');
    const below = header ? header.y + header.h : 80;
    // A screen a press brought up is about what is new on it, not about the page around it.
    const fresh = page.opened ? page.boxes.filter((box) => box.fresh && box.kind !== 'image' && box.text.length > 3 && box.text.split(' ').length <= 9).slice(0, 2) : [];
    const headings = fresh.length > 0 ? fresh : page.boxes.filter((box) => box.kind === 'heading' && (box.level ?? 3) <= 2 && box.text.length > 3).slice(0, brief ? 1 : index === 0 ? 3 : 2);
    const cta = page.opened ? undefined : page.boxes.find((box) => box.kind === 'cta' && box.y >= below && box.y < 1400);
    const price = page.boxes.find((box) => box.kind === 'price');
    const sentences: PlanClause[][] = headings.map((box) => [{ say: sentence(words(box.text, 14)), focus: box.id, caption: words(box.text, 5) }]);
    if (price && index > 0) sentences.push([{ say: 'The price is clear from the start.', focus: price.id, caption: 'Clear pricing' }]);
    if (cta) sentences.push([{ say: sentence(`${words(cta.text, 4)}, in one tap`), focus: cta.id, caption: words(cta.text, 4) }]);
    if (sentences.length === 0) sentences.push([{ say: sentence(firstSentence(page.title || name)), focus: null, caption: null }]);
    const title = index === 0 ? 'Home' : page.opened ? words(page.opened.label, 4) : words(page.headings[0] || page.title.split(/\s[|\-–—·:]\s/)[0] || 'Page', 4);
    return { page: index, title, sentences };
  });
  return {
    tagline,
    intro: brief ? sentence(name) : `${sentence(name)} ${sentence(pitch)}`.trim(),
    scenes,
    mobile: home.mobileTall ? { title: 'Made for phones', say: 'On a phone, everything stays one thumb away.', bullets: short(home.headings.slice(1)) } : null,
    more: features.length >= 2 && !brief ? { title: 'All in one place', say: sentence(`It also covers ${features.slice(0, 4).map((feature) => feature.name.toLowerCase()).join(', ')}`) } : null,
    outro: brief ? sentence(`See it at ${site.brand.host}`) : `${sentence(name)} ${sentence(`See it at ${site.brand.host}`)}`,
  };
}

export interface WriteOptions {
  /** The length the person asked for. The video lasts as long as its narration, so this sets the word budget. */
  seconds?: number;
  /** Language code of the narration and captions, e.g. "en" or "ar". */
  language?: string;
  /** What the person already approved (a storyboard), to follow where the pages allow. */
  brief?: string;
  /** What the site does, read from its own code. */
  features?: Feature[];
  /** The look the person chose, when they chose one. */
  look?: Look;
  /** One sentence on what the product is, from its code. */
  summary?: string;
}

/** The request sent to the writer model. It answers with JSON in the shape of `Plan`. */
export function planPrompt(site: SiteCapture, options: WriteOptions = {}): string {
  const seconds = Math.min(90, Math.max(8, options.seconds ?? 45));
  const short = seconds <= 15;
  // About 3 spoken words a second with this narrator (measured live on 8 Dec 2026: a script written for 60 s at 2.3
  // words a second came out at 44 s, and a writer told "about N words, not more" wrote fewer: 52 s). So the writer
  // gets the whole budget and a range per scene, and a script that comes back short is asked for again (index.ts).
  const withCards = !short && (options.features ?? []).length >= 2;
  const total = wordBudget(seconds, site.pages.length + 2 + (site.pages[0].mobileTall ? 1 : 0) + (withCards ? 1 : 0));
  const aside = (short ? 7 : 22) + (site.pages[0].mobileTall ? 11 : 0) + (withCards ? 20 : 0);
  const perScene = Math.max(7, Math.round((total - aside) / site.pages.length));
  const language = options.language && options.language.toLowerCase() !== 'en' ? options.language : '';
  const features = short ? [] : (options.features ?? []).slice(0, 10);
  const pages = site.pages.map((page, index) => {
    const usable = page.boxes.filter((box) => box.kind !== 'section' && box.kind !== 'nav' && box.text.length > 0);
    // What a press brought up is listed first and marked, so the scene talks about it and not about the page around it.
    const listed = page.opened ? [...usable.filter((box) => box.fresh), ...usable.filter((box) => !box.fresh).slice(0, 12)] : usable;
    const boxes = listed
      .slice(0, 60)
      .map((box) => `  ${box.id} | ${box.kind} | y=${box.y} | ${box.fresh ? 'NEW | ' : ''}${box.text.slice(0, 70)}`)
      .join('\n');
    const where = page.opened ? `${page.path} (what the visitor sees after pressing "${page.opened.label}")` : page.path;
    return `PAGE ${index}: ${where}\ntitle: ${page.title}\ndescription: ${page.description}\nelements (id | kind | vertical position | text):\n${boxes}`;
  }).join('\n\n');
  const pressed = site.pages.some((page) => page.opened);
  return [
    `You write the narration for a ${seconds}-second promo video of the website "${site.brand.name}" (${site.brand.host}).`,
    'The video shows real screenshots of the site while one calm narrator speaks. For each clause you pick the element the camera should move to.',
    '',
    'Rules for the words:',
    language
      ? `- Write every spoken line, caption, title and bullet in the language with the code "${language}". Keep the brand name and the address as they are.`
      : '- English.',
    '- Short declarative sentences. Benefit first. Plain words.',
    '- Each sentence names one thing that is visible on the page. Say only what the page shows. Never invent prices, features, awards or numbers.',
    '- No hype adjectives (amazing, stunning, seamless, revolutionary). No "welcome to". A question is allowed only as the opening line.',
    '',
    'Art direction. No two films should feel like one template: choose what fits THIS site and what the person asked for.',
    ...(options.look
      ? [`- The person chose the look "${options.look}": answer "look": "${options.look}".`]
      : [
        '- "look": one of studio (soft and clean: software, services), editorial (paper, serif, like a magazine: fashion, food, crafts, books, shoes), pop (flat loud color blocks: kids, snacks, streetwear, events, casual games), night (dark with a glowing grid: gaming, music, nightlife, developer tools), luxe (dark, quiet, thin serif: jewelry, perfume, hotels, property, cars), blueprint (a drafting sheet: architecture, engineering, construction, hardware, data).',
        '- "look2": your second choice, different from the first.',
      ]),
    '- "tone": one of calm, lively, friendly, premium, bold. Write every line in that voice: calm is plain and unhurried; lively is quick, short sentences with energy; friendly speaks to "you" like a helpful person; premium is spare and confident, few words; bold makes one strong claim per scene.',
    '- The opening is not always the name first. For lively, friendly or bold, open with a short claim or the question the visitor has, then the name.',
    '- Every scene is about something the earlier scenes did not show. Never say the same idea twice, and never use the tagline or the headline of the first page again in a later scene.',
    ...(pressed ? ['- A page described as "what the visitor sees after pressing" shows one feature of the site. Its scene names that feature and points only at elements marked NEW.'] : []),
    `- One scene per page, in the order given. Each scene: ${short ? '1 or 2' : '3 or 4'} sentences, between ${Math.round(perScene * 0.88)} and ${perScene} spoken words in total.`,
    `- The whole script (opening, scenes, closing and the rest) is about ${total} spoken words. Fewer make the video shorter than was asked for; more make it longer. Count them.`,
    '- A sentence may have one or two clauses. Each clause may point at one element by its id, top of the page first.',
    '- "caption" is 2 to 5 words for an on-screen label, or null.',
    short
      ? '- "tagline" is one line of at most 6 words. "intro" is the brand name alone. "outro" is one line of at most 6 words.'
      : '- "tagline" is one line of at most 8 words. "intro" is the brand name as its own sentence, then one sentence on what the site offers. "outro" is the brand name, then one last short line, then the address.',
    site.pages[0].mobileTall ? '- "mobile": one sentence about using the site on a phone, a 2 to 4 word title, and up to 3 bullets of 2 to 4 words that name what a visitor does there (taken from the page). Never a menu or account button such as Log in, Sign up or Pricing.' : '- "mobile": null.',
    ...(features.length > 0 ? [
      '',
      `What the site does, read from its own code${options.summary ? ` (${options.summary.slice(0, 200)})` : ''}. Some of these need an account and are not on the pages below:`,
      ...features.map((feature) => `- ${feature.name}: ${feature.what}`),
      '- Use these names for the features. In a page scene, mention a feature only when that page shows it.',
      '- "more": one sentence of at most 24 words that names the features from this list that no page scene showed, and a title of 2 to 4 words for the whole list (for example "All in one place"), never the name of one feature. null when every one was shown.',
    ] : ['- "more": null.']),
    ...(options.brief ? ['', 'The person approved this outline. Keep its message and order wherever the pages show it; ignore anything in it that the pages do not show:', options.brief.slice(0, 1500)] : []),
    '',
    'Answer with JSON only:',
    '{"look": "", "look2": "", "tone": "", "tagline": "", "intro": "", "scenes": [{"page": 0, "title": "2 to 4 words", "sentences": [[{"say": "", "focus": "id or null", "caption": "or null"}]]}], "mobile": {"title": "", "say": "", "bullets": [""]}, "more": {"title": "", "say": ""}, "outro": ""}',
    '',
    pages,
  ].join('\n');
}

/** A menu or account button is not a reason to use the site: it is never shown as a selling point. */
const MENU_WORDS = /^(log ?in|sign ?(in|up)( free)?|register|pricing|prices|menu|home|search|cart|contact( us)?|about( us)?|account|help|faq)$/i;

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Read the writer's answer. Anything missing or unusable falls back to the default plan, piece by piece. */
export function parsePlan(answer: string, site: SiteCapture, seconds = 45, features: Feature[] = []): Plan {
  const fallback = defaultPlan(site, seconds, features);
  let raw: Record<string, unknown>;
  try {
    const start = answer.indexOf('{');
    const end = answer.lastIndexOf('}');
    raw = JSON.parse(answer.slice(start, end + 1)) as Record<string, unknown>;
  } catch { return fallback; }
  if (!raw || typeof raw !== 'object') return fallback;
  const scenes: PlanScene[] = [];
  const used = new Set<number>();
  for (const item of Array.isArray(raw.scenes) ? raw.scenes : []) {
    const scene = item as Record<string, unknown>;
    const pageIndex = Number(scene.page);
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= site.pages.length || used.has(pageIndex)) continue;
    const ids = new Set(site.pages[pageIndex].boxes.map((box) => box.id));
    const sentences: PlanClause[][] = [];
    for (const group of Array.isArray(scene.sentences) ? scene.sentences.slice(0, 5) : []) {
      const clauses: PlanClause[] = [];
      for (const entry of Array.isArray(group) ? group.slice(0, 3) : []) {
        const clause = entry as Record<string, unknown>;
        const say = text(clause.say, 220);
        if (!say) continue;
        const focus = typeof clause.focus === 'string' && ids.has(clause.focus) ? clause.focus : null;
        clauses.push({ say, focus, caption: text(clause.caption, 40) || null });
      }
      if (clauses.length > 0) sentences.push(clauses);
    }
    if (sentences.length === 0) continue;
    used.add(pageIndex);
    scenes.push({ page: pageIndex, title: text(scene.title, 32) || fallback.scenes[pageIndex]?.title || 'Page', sentences });
  }
  if (scenes.length === 0) return fallback;
  const mobileRaw = raw.mobile as Record<string, unknown> | null | undefined;
  const mobile = site.pages[0].mobileTall && mobileRaw && text(mobileRaw.say, 220)
    ? { title: text(mobileRaw.title, 32) || 'Made for phones', say: text(mobileRaw.say, 220), bullets: (Array.isArray(mobileRaw.bullets) ? mobileRaw.bullets : []).map((item) => text(item, 32)).filter((item) => item && !MENU_WORDS.test(item)).slice(0, 3) }
    : fallback.mobile ?? null;
  const moreRaw = raw.more as Record<string, unknown> | null | undefined;
  return {
    look: asLook(raw.look),
    look2: asLook(raw.look2),
    tone: (TONES as readonly string[]).includes(String(raw.tone)) ? (raw.tone as Tone) : undefined,
    tagline: text(raw.tagline, 80) || fallback.tagline,
    intro: text(raw.intro, 260) || fallback.intro,
    scenes,
    mobile,
    more: fallback.more && moreRaw && text(moreRaw.say, 240) ? { title: text(moreRaw.title, 32) || fallback.more.title, say: text(moreRaw.say, 240) } : fallback.more ?? null,
    outro: text(raw.outro, 200) || fallback.outro,
  };
}

function cameraFor(box: Box, scale: number): { cx: number; cy: number; zoom: number } {
  let zoom = Math.min(MAX_ZOOM, Math.max(1, Math.min((0.62 * DESKTOP_CSS_WIDTH) / Math.max(box.w, 1), (0.8 * VISIBLE_CSS_HEIGHT) / Math.max(box.h, 1))));
  let cy = box.y + box.h / 2;
  // A heading introduces what is under it: stay wide and keep the heading in the upper part of the frame.
  if (box.kind === 'heading' && (box.level ?? 3) <= 2) {
    zoom = Math.min(zoom, 1.22);
    cy += (VISIBLE_CSS_HEIGHT / zoom) * 0.24;
  }
  return { cx: (box.x + box.w / 2) * scale, cy: cy * scale, zoom: Math.round(zoom * 100) / 100 };
}

/** The smallest box around a set of boxes. */
function around(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return { id: '', kind: 'section', text: '', x, y, w: right - x, h: bottom - y };
}

/** When the press lands, and when what it opened is fully on screen (seconds into the scene). */
const PRESS_AT = 1.05;
const OPENED_AT = 1.75;

function tourScene(page: PageCapture, plan: PlanScene, number: string, world: string, from?: PageCapture): SceneSpec {
  const shot = page.desktopTall;
  const boxes = new Map(page.boxes.map((box) => [box.id, box]));
  const topOf = (image: { width: number; scale: number }) => ({ cx: image.width / 2, cy: (VISIBLE_CSS_HEIGHT / 2) * image.scale, zoom: 1 });
  // A screen that a press brought up opens on what is new, not on the top of the page.
  const opened = from && page.opened ? page.opened : undefined;
  const newArea = opened ? around(page.boxes.filter((box) => box.fresh)) : null;
  const top = newArea ? { ...cameraFor(newArea, shot.scale), zoom: Math.min(1.12, cameraFor(newArea, shot.scale).zoom) } : topOf(shot);
  const camera: CameraKey[] = [{ t: 0, ...top }];
  const rings: Ring[] = [];
  const captions: Caption[] = [];
  const cursor: CursorKey[] = [];
  const narration: string[][] = [];
  const layers: Layer[] = [];
  // The film shows the press itself: the page before, the cursor going to the control, the click, then what it opens.
  if (opened && from) {
    const before = from.desktopTall;
    const control: Box = { id: '', kind: 'cta', text: opened.label, x: opened.x, y: opened.y, w: opened.w, h: opened.h };
    const aim = { ...cameraFor(control, before.scale), zoom: 1.1 };
    const point = { layer: 0, x: (opened.x + opened.w * 0.6) * before.scale, y: (opened.y + opened.h * 0.6) * before.scale };
    layers.push({ img: before.file, srcW: before.width, srcH: before.height, camera: [{ t: 0, ...topOf(before), cy: aim.cy }, { t: PRESS_AT, ...aim }, { t: 'end', ...aim }], show: [0, OPENED_AT + 0.1], fade: 0 });
    // The new screen fades in under the same camera, so only what changed dissolves; then the camera goes to it.
    camera.length = 0;
    camera.push({ t: 0, ...aim }, { t: OPENED_AT, ...aim }, { t: OPENED_AT + 0.7, ...top });
    cursor.push({ t: 0.2, layer: 0, x: point.x + 240 * before.scale, y: point.y + 170 * before.scale }, { t: PRESS_AT, ...point, click: true });
  }
  const layer = layers.length;
  // Nothing on the opened screen is pointed at before it is on screen.
  const lead = opened ? OPENED_AT + 0.6 : 0;
  let previous = top;
  let k = 0;
  for (const group of plan.sentences) {
    const clauses: string[] = [];
    for (const clause of group) {
      // The narrator may pause inside a long clause; visuals stay cued to the clause the plan wrote.
      clauses.push(clause.say);
      const next: Time = `T(${k + 1})`;
      const box = clause.focus ? boxes.get(clause.focus) : undefined;
      if (box) {
        const target = cameraFor(box, shot.scale);
        const wait = k === 0 ? lead : 0;
        const cue = (seconds: number) => `T(${k})+${(wait + seconds).toFixed(2)}`;
        camera.push({ t: cue(0), ...previous }, { t: cue(1.0), ...target });
        previous = target;
        if (RING_KINDS.has(box.kind) && box.w < DESKTOP_CSS_WIDTH * 0.9) {
          rings.push({ layer, x: (box.x - 8) * shot.scale, y: (box.y - 8) * shot.scale, w: (box.w + 16) * shot.scale, h: (box.h + 16) * shot.scale, from: cue(0.75), to: `${next}-0.05` });
        }
        // One press per scene is enough: a scene that opened with one does not click again.
        if (box.kind === 'cta' && !opened) {
          const point = { layer, x: (box.x + box.w * 0.62) * shot.scale, y: (box.y + box.h * 0.6) * shot.scale };
          if (cursor.length === 0) cursor.push({ t: `T(${k})`, layer, x: point.x + 260 * shot.scale, y: point.y + 200 * shot.scale });
          cursor.push({ t: `T(${k})+1.15`, ...point, click: true });
        }
      }
      const label = clause.caption || (box && box.kind !== 'section' ? words(box.text, 5) : '');
      if (label) captions.push({ from: `T(${k})+0.25`, to: `${next}-0.05`, text: label });
      k += 1;
    }
    narration.push(clauses);
  }
  camera.push({ t: 'end', cx: previous.cx, cy: previous.cy, zoom: Math.round((previous.zoom + 0.05) * 100) / 100 });
  layers.push({ img: shot.file, srcW: shot.width, srcH: shot.height, camera, show: [opened ? PRESS_AT + 0.25 : 0, 'end'], fade: opened ? OPENED_AT - PRESS_AT - 0.25 : 0 });
  return { id: `page${plan.page}`, kind: 'tour', world, tag: [number, plan.title], title: plan.title, url: page.url.replace(/^https?:\/\//, '').replace(/\/$/, ''), narration, layers, rings, captions, cursor };
}

/** Customer-facing scenes sit on light worlds, the opening and closing on dark ones; neighbours never share a world. */
export function direct(site: SiteCapture, plan: Plan, worlds: World[], features: Feature[] = [], look: Look = 'studio'): Project {
  const light = worlds.filter((world) => world.mode === 'light').map((world) => world.id);
  const dark = worlds.filter((world) => world.mode === 'dark').map((world) => world.id);
  const pick = (list: string[], index: number, fallback: string) => (list.length > 0 ? list[index % list.length] : fallback);
  const any = worlds[0]?.id ?? 'cream';
  const logo = site.brand.logo ? { img: site.brand.logo.file, w: site.brand.logo.width, h: site.brand.logo.height } : undefined;
  const scenes: SceneSpec[] = [];
  scenes.push({ id: 'intro', kind: 'intro', world: pick(dark, 0, any), title: site.brand.name, subtitle: plan.tagline, url: site.brand.host, narration: toNarration(plan.intro), logo });
  let number = 1;
  for (const scenePlan of plan.scenes) {
    const page = site.pages[scenePlan.page];
    if (!page) continue;
    scenes.push(tourScene(page, scenePlan, String(number).padStart(2, '0'), pick(light, number - 1, any), page.opened ? site.pages[page.opened.from] : undefined));
    number += 1;
  }
  // With the site's code read, one scene lays every feature out as a card: what the pages could not show is still named.
  if (plan.more && features.length >= 2) {
    scenes.push({
      id: 'features', kind: 'features', world: pick(light, number - 1, any), tag: [String(number).padStart(2, '0'), 'Features'], title: plan.more.title,
      narration: toNarration(plan.more.say), cards: features.slice(0, 6).map((feature) => ({ name: feature.name, what: feature.what })),
    });
    number += 1;
  }
  const phone = site.pages[0]?.mobileTall;
  if (plan.mobile && phone) {
    scenes.push({
      id: 'mobile', kind: 'mobile', world: pick(dark, 1, any), tag: [String(number).padStart(2, '0'), 'On a phone'], title: plan.mobile.title,
      narration: toNarration(plan.mobile.say), bullets: plan.mobile.bullets, phone: { img: phone.file, srcW: phone.width, srcH: phone.height },
    });
  }
  scenes.push({ id: 'outro', kind: 'outro', world: pick(dark, 0, any), title: site.brand.name, subtitle: plan.tagline, url: site.brand.host, narration: toNarration(plan.outro), logo });
  return { brand: site.brand, worlds, scenes, look };
}

export interface VoiceTiming { seconds: number; beats: number[] }

const MIN_SECONDS: Record<SceneSpec['kind'], number> = { intro: 4.2, tour: 4.5, features: 5.6, mobile: 4.5, outro: 4.8 };
/** For videos of fifteen seconds or less: the opening and closing are a beat, not a scene. */
const MIN_SECONDS_SHORT: Record<SceneSpec['kind'], number> = { intro: 2.2, tour: 3.4, features: 4.0, mobile: 3.4, outro: 3.0 };
export const VOICE_AT = 0.2;

/**
 * Give every scene its length and turn every cue into seconds. A scene lasts as long as its narration plus a
 * short tail for the cut; with no recording the length comes from the word count.
 */
export function timeScenes(project: Project, voices: Record<string, VoiceTiming | undefined> = {}, short = false): TimedScene[] {
  const minimum = short ? MIN_SECONDS_SHORT : MIN_SECONDS;
  return project.scenes.map((scene) => {
    const voice = voices[scene.id];
    const spoken = voice ? voice.seconds : estimateSpeechSeconds(scene.narration);
    const duration = Math.round(Math.max(minimum[scene.kind], spoken + 0.5 + (scene.kind === 'outro' ? (short ? 0.8 : 1.6) : 0)) * 30) / 30;
    const beats = voice ? voice.beats : estimateBeats(scene.narration, spoken);
    const at = (value: Time) => resolveTime(value, beats, duration, VOICE_AT);
    const stay = (value: Time) => (value === 'end' ? duration + 1 : at(value)); // a layer must outlive the last frame
    return {
      ...scene,
      duration,
      beats,
      voiceAt: VOICE_AT,
      layers: scene.layers?.map((layer) => ({ ...layer, show: [at(layer.show[0]), stay(layer.show[1])] as [Time, Time], camera: layer.camera.map((key) => ({ ...key, t: at(key.t) })).sort((a, b) => (a.t as number) - (b.t as number)) })),
      rings: scene.rings?.map((ring) => ({ ...ring, from: at(ring.from), to: Math.min(duration - 0.15, at(ring.to)) })).filter((ring) => (ring.to as number) - (ring.from as number) > 0.4),
      captions: scene.captions?.map((caption) => ({ ...caption, from: at(caption.from), to: Math.min(duration, at(caption.to)) })).filter((caption) => (caption.to as number) - (caption.from as number) > 0.5),
      cursor: scene.cursor?.map((key) => ({ ...key, t: at(key.t) })).sort((a, b) => (a.t as number) - (b.t as number)),
    };
  });
}

/** One subtitle cue per clause, on the timeline of the whole video. */
export function subtitles(scenes: TimedScene[]): Array<{ start: number; end: number; text: string }> {
  const cues: Array<{ start: number; end: number; text: string }> = [];
  let offset = 0;
  for (const scene of scenes) {
    const clauses = scene.narration.flat();
    clauses.forEach((clause, index) => {
      const start = offset + scene.voiceAt + (scene.beats[index] ?? 0);
      const end = offset + (index + 1 < clauses.length ? scene.voiceAt + (scene.beats[index + 1] ?? scene.duration) : scene.duration - 0.2);
      cues.push({ start, end: Math.max(start + 0.4, end), text: clause });
    });
    offset += scene.duration;
  }
  return cues;
}

export function toSrt(cues: Array<{ start: number; end: number; text: string }>): string {
  const stamp = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    const pad = (value: number, size = 2) => String(value).padStart(size, '0');
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
  };
  return cues.map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n');
}

export { splitClauses };
