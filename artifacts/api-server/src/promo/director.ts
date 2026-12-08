import { estimateBeats, estimateSpeechSeconds, resolveTime, splitClauses, toNarration } from './beats.js';
import type { Box, CameraKey, Caption, CursorKey, Layer, PageCapture, Plan, PlanClause, PlanScene, Project, Ring, SceneSpec, SiteCapture, Time, TimedScene, World } from './types.js';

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
const RING_KINDS = new Set(['cta', 'price', 'card', 'heading', 'form', 'image']);

const words = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().split(' ').slice(0, max).join(' ');
const sentence = (text: string) => { const t = text.replace(/\s+/g, ' ').trim().replace(/[.!?…]+$/, ''); return t ? `${t}.` : ''; };

function firstSentence(text: string, max = 110): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const end = clean.search(/[.!?](\s|$)/);
  const cut = end > 20 ? clean.slice(0, end) : clean;
  return cut.length > max ? `${cut.slice(0, max).replace(/\s+\S*$/, '')}` : cut;
}

/** A plan made from the page itself, used when no writer is available or its answer cannot be used. */
export function defaultPlan(site: SiteCapture, seconds = 45): Plan {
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
    const headings = page.boxes.filter((box) => box.kind === 'heading' && (box.level ?? 3) <= 2 && box.text.length > 3).slice(0, brief ? 1 : index === 0 ? 3 : 2);
    const cta = page.boxes.find((box) => box.kind === 'cta' && box.y >= below && box.y < 1400);
    const price = page.boxes.find((box) => box.kind === 'price');
    const sentences: PlanClause[][] = headings.map((box) => [{ say: sentence(words(box.text, 14)), focus: box.id, caption: words(box.text, 5) }]);
    if (price && index > 0) sentences.push([{ say: 'The price is clear from the start.', focus: price.id, caption: 'Clear pricing' }]);
    if (cta) sentences.push([{ say: sentence(`${words(cta.text, 4)}, in one tap`), focus: cta.id, caption: words(cta.text, 4) }]);
    if (sentences.length === 0) sentences.push([{ say: sentence(firstSentence(page.title || name)), focus: null, caption: null }]);
    const title = index === 0 ? 'Home' : words(page.headings[0] || page.title.split(/\s[|\-–—·:]\s/)[0] || 'Page', 4);
    return { page: index, title, sentences };
  });
  return {
    tagline,
    intro: brief ? sentence(name) : `${sentence(name)} ${sentence(pitch)}`.trim(),
    scenes,
    mobile: home.mobileTall ? { title: 'Made for phones', say: 'On a phone, everything stays one thumb away.', bullets: short(home.headings.slice(1)) } : null,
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
}

/** The request sent to the writer model. It answers with JSON in the shape of `Plan`. */
export function planPrompt(site: SiteCapture, options: WriteOptions = {}): string {
  const seconds = Math.min(90, Math.max(8, options.seconds ?? 45));
  const short = seconds <= 15;
  // About 3 spoken words a second with this narrator (measured live on 8 Dec 2026: a script written for 60 s at 2.3
  // words a second came out at 44 s). The opening and closing take a few seconds with almost no words.
  const perScene = Math.max(7, Math.round(((seconds - (short ? 5 : 8)) * WORDS_PER_SECOND) / site.pages.length));
  const language = options.language && options.language.toLowerCase() !== 'en' ? options.language : '';
  const pages = site.pages.map((page, index) => {
    const boxes = page.boxes
      .filter((box) => box.kind !== 'section' && box.kind !== 'nav' && box.text.length > 0)
      .slice(0, 60)
      .map((box) => `  ${box.id} | ${box.kind} | y=${box.y} | ${box.text.slice(0, 70)}`)
      .join('\n');
    return `PAGE ${index}: ${page.path}\ntitle: ${page.title}\ndescription: ${page.description}\nelements (id | kind | vertical position | text):\n${boxes}`;
  }).join('\n\n');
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
    '- No hype adjectives (amazing, stunning, seamless, revolutionary). No questions. No "welcome to".',
    `- One scene per page, in the order given. Each scene: ${short ? '1 or 2' : '2 to 4'} sentences, about ${perScene} spoken words in total. The length is fixed: do not write more.`,
    '- A sentence may have one or two clauses. Each clause may point at one element by its id, top of the page first.',
    '- "caption" is 2 to 5 words for an on-screen label, or null.',
    short
      ? '- "tagline" is one line of at most 6 words. "intro" is the brand name alone. "outro" is one line of at most 6 words.'
      : '- "tagline" is one line of at most 8 words. "intro" is the brand name as its own sentence, then one sentence on what the site offers. "outro" is the brand name, then one last short line, then the address.',
    site.pages[0].mobileTall ? '- "mobile": one sentence about using the site on a phone, a 2 to 4 word title, and up to 3 bullets of 2 to 4 words taken from the page.' : '- "mobile": null.',
    ...(options.brief ? ['', 'The person approved this outline. Keep its message and order wherever the pages show it; ignore anything in it that the pages do not show:', options.brief.slice(0, 1500)] : []),
    '',
    'Answer with JSON only:',
    '{"tagline": "", "intro": "", "scenes": [{"page": 0, "title": "2 to 4 words", "sentences": [[{"say": "", "focus": "id or null", "caption": "or null"}]]}], "mobile": {"title": "", "say": "", "bullets": [""]}, "outro": ""}',
    '',
    pages,
  ].join('\n');
}

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Read the writer's answer. Anything missing or unusable falls back to the default plan, piece by piece. */
export function parsePlan(answer: string, site: SiteCapture, seconds = 45): Plan {
  const fallback = defaultPlan(site, seconds);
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
    ? { title: text(mobileRaw.title, 32) || 'Made for phones', say: text(mobileRaw.say, 220), bullets: (Array.isArray(mobileRaw.bullets) ? mobileRaw.bullets : []).map((item) => text(item, 32)).filter(Boolean).slice(0, 3) }
    : fallback.mobile ?? null;
  return {
    tagline: text(raw.tagline, 80) || fallback.tagline,
    intro: text(raw.intro, 260) || fallback.intro,
    scenes,
    mobile,
    outro: text(raw.outro, 200) || fallback.outro,
  };
}

function cameraFor(box: Box, scale: number): { cx: number; cy: number; zoom: number } {
  let zoom = Math.min(1.7, Math.max(1, Math.min((0.62 * DESKTOP_CSS_WIDTH) / Math.max(box.w, 1), (0.8 * VISIBLE_CSS_HEIGHT) / Math.max(box.h, 1))));
  let cy = box.y + box.h / 2;
  // A heading introduces what is under it: stay wide and keep the heading in the upper part of the frame.
  if (box.kind === 'heading' && (box.level ?? 3) <= 2) {
    zoom = Math.min(zoom, 1.22);
    cy += (VISIBLE_CSS_HEIGHT / zoom) * 0.24;
  }
  return { cx: (box.x + box.w / 2) * scale, cy: cy * scale, zoom: Math.round(zoom * 100) / 100 };
}

function tourScene(page: PageCapture, plan: PlanScene, number: string, world: string): SceneSpec {
  const shot = page.desktopTall;
  const boxes = new Map(page.boxes.map((box) => [box.id, box]));
  const top = { cx: shot.width / 2, cy: (VISIBLE_CSS_HEIGHT / 2) * shot.scale, zoom: 1 };
  const camera: CameraKey[] = [{ t: 0, ...top }];
  const rings: Ring[] = [];
  const captions: Caption[] = [];
  const cursor: CursorKey[] = [];
  const narration: string[][] = [];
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
        camera.push({ t: `T(${k})`, ...previous }, { t: `T(${k})+1.0`, ...target });
        previous = target;
        if (RING_KINDS.has(box.kind) && box.w < DESKTOP_CSS_WIDTH * 0.9) {
          rings.push({ layer: 0, x: (box.x - 8) * shot.scale, y: (box.y - 8) * shot.scale, w: (box.w + 16) * shot.scale, h: (box.h + 16) * shot.scale, from: `T(${k})+0.75`, to: `${next}-0.05` });
        }
        if (box.kind === 'cta') {
          const point = { layer: 0, x: (box.x + box.w * 0.62) * shot.scale, y: (box.y + box.h * 0.6) * shot.scale };
          if (cursor.length === 0) cursor.push({ t: `T(${k})`, layer: 0, x: point.x + 260 * shot.scale, y: point.y + 200 * shot.scale });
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
  const layers: Layer[] = [{ img: shot.file, srcW: shot.width, srcH: shot.height, camera, show: [0, 'end'], fade: 0 }];
  return { id: `page${plan.page}`, kind: 'tour', world, tag: [number, plan.title], title: plan.title, url: page.url.replace(/^https?:\/\//, '').replace(/\/$/, ''), narration, layers, rings, captions, cursor };
}

/** Customer-facing scenes sit on light worlds, the opening and closing on dark ones; neighbours never share a world. */
export function direct(site: SiteCapture, plan: Plan, worlds: World[]): Project {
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
    scenes.push(tourScene(page, scenePlan, String(number).padStart(2, '0'), pick(light, number - 1, any)));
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
  return { brand: site.brand, worlds, scenes };
}

export interface VoiceTiming { seconds: number; beats: number[] }

const MIN_SECONDS: Record<SceneSpec['kind'], number> = { intro: 4.2, tour: 4.5, mobile: 4.5, outro: 4.8 };
/** For videos of fifteen seconds or less: the opening and closing are a beat, not a scene. */
const MIN_SECONDS_SHORT: Record<SceneSpec['kind'], number> = { intro: 2.2, tour: 3.4, mobile: 3.4, outro: 3.0 };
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
