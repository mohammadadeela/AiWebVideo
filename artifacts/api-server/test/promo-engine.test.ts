import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeWav, encodeWav, makeMusic, RATE } from '../src/promo/audio.js';
import { estimateBeats, parseSilences, pickBeats, resolveTime, splitClauses, toNarration } from '../src/promo/beats.js';
import { defaultPlan, direct, parsePlan, planPrompt, subtitles, timeScenes, toSrt } from '../src/promo/director.js';
import { buildWorlds, contrast, pickBrandColors } from '../src/promo/palette.js';
import { FONT_CSS } from '../src/promo/fonts.js';
import { FONTS_PLACEHOLDER, SCENE_PAGE, SPEC_PLACEHOLDER } from '../src/promo/scene-page.js';
import type { SiteCapture } from '../src/promo/types.js';

const shot = (file: string, width: number, height: number, scale: number) => ({ file, width, height, scale });
const site: SiteCapture = {
  warnings: [],
  brand: { name: 'Paper Harbor', host: 'paperharbor.example', colors: ['#1d2a2a', '#d9532b', '#ffffff', '#1f5c5a'], fonts: ['Lora'], logo: shot('logo.png', 347, 73, 1.5), logoBackground: '#faf6ef' },
  pages: [
    {
      url: 'https://paperharbor.example/', path: '/', title: 'Paper Harbor | Art prints for calm rooms', description: 'Paper Harbor sells art prints by independent artists. Framed in oak.', lang: 'en',
      desktop: shot('p0_top.jpg', 2160, 1350, 1.5), desktopTall: shot('p0_tall.jpg', 2160, 3900, 1.5), mobileTall: shot('p0_phone.jpg', 780, 7000, 2),
      headings: ['Art prints for calm rooms.', 'New this week', 'Framed and ready to hang'],
      boxes: [
        { id: 'header0', kind: 'header', text: 'Paper Harbor Cart', x: 0, y: 39, w: 1440, h: 86 },
        { id: 'cta0', kind: 'cta', text: 'Cart · 0', x: 1213, y: 61, w: 95, h: 40 },
        { id: 'heading0', kind: 'heading', level: 1, text: 'Art prints for calm rooms.', x: 132, y: 242, w: 574, h: 151 },
        { id: 'cta1', kind: 'cta', text: 'Shop new prints', x: 132, y: 509, w: 202, h: 60 },
        { id: 'heading1', kind: 'heading', level: 2, text: 'New this week', x: 132, y: 732, w: 310, h: 69 },
        { id: 'heading2', kind: 'heading', level: 3, text: 'Harbor Morning', x: 155, y: 1173, w: 227, h: 33 },
        { id: 'price0', kind: 'price', text: '$48', x: 155, y: 1241, w: 36, h: 29 },
      ],
    },
    {
      url: 'https://paperharbor.example/product', path: '/product', title: 'Harbor Morning | Paper Harbor', description: '', lang: 'en',
      desktop: shot('p1_top.jpg', 2160, 1350, 1.5), desktopTall: shot('p1_tall.jpg', 2160, 3000, 1.5), headings: ['Harbor Morning'],
      boxes: [
        { id: 'heading0', kind: 'heading', level: 1, text: 'Harbor Morning', x: 752, y: 263, w: 556, h: 61 },
        { id: 'price0', kind: 'price', text: '$48', x: 752, y: 379, w: 64, h: 51 },
        { id: 'cta1', kind: 'cta', text: 'Add to cart', x: 752, y: 715, w: 464, h: 62 },
      ],
    },
  ],
};

test('clauses split where a narrator breathes, and tiny fragments join their neighbour', () => {
  assert.deepEqual(splitClauses('Add to cart, and a drawer slides in.'), ['Add to cart,', 'and a drawer slides in.']);
  assert.deepEqual(splitClauses('Fast, and simple to use.'), ['Fast, and simple to use.']);
  assert.deepEqual(toNarration('Paper Harbor. Art prints from independent artists, framed and ready to hang.'), [['Paper Harbor.'], ['Art prints from independent artists,', 'framed and ready to hang.']]);
});

test('beats land on the real pauses of the recording, not on evenly spaced guesses', () => {
  const narration = [['The home page opens on one clear promise,', 'and one button to start shopping.'], ['New prints arrive every week.']];
  const log = [
    '[silencedetect @ 0x1] silence_start: 1.10', '[silencedetect @ 0x1] silence_end: 1.22 | silence_duration: 0.12',
    '[silencedetect @ 0x1] silence_start: 2.40', '[silencedetect @ 0x1] silence_end: 2.71 | silence_duration: 0.31',
    '[silencedetect @ 0x1] silence_start: 4.55', '[silencedetect @ 0x1] silence_end: 5.20 | silence_duration: 0.65',
  ].join('\n');
  const silences = parseSilences(log);
  assert.equal(silences.length, 3);
  // The comma pause is the short one at 2.71; the sentence break is the long one at 5.20. The blip at 1.22 is ignored.
  assert.deepEqual(pickBeats(narration, 7.4, silences), [0, 2.71, 5.2]);
  // Fewer pauses than boundaries: fall back to the share of characters, still in order.
  const fallback = pickBeats(narration, 7.4, silences.slice(0, 1));
  assert.equal(fallback.length, 3);
  assert.ok(fallback[1] < fallback[2] && fallback[2] < 7.4);
  assert.equal(estimateBeats(narration, 7.4).length, 3);
});

test('cues resolve against the beats and never leave the scene', () => {
  const beats = [0, 2.71, 5.2];
  assert.equal(resolveTime('T(1)+0.3', beats, 8, 0.2), 3.21);
  assert.equal(resolveTime('T(1)-0.05', beats, 8, 0.2), 2.86);
  assert.equal(resolveTime('T(9)', beats, 8, 0.2), 8); // a cue after the last clause is the end of the scene
  assert.equal(resolveTime('end', beats, 8, 0.2), 8);
  assert.equal(resolveTime(1.5, beats, 8, 0.2), 1.5);
  assert.throws(() => resolveTime('soon', beats, 8, 0.2));
});

test('the palette comes from the brand: grays are not brand colors, and every world stays readable', () => {
  const brand = pickBrandColors(site.brand.colors);
  assert.equal(brand.primary, '#d9532b');
  assert.equal(brand.secondary, '#1f5c5a');
  assert.notEqual(pickBrandColors(['#ffffff', '#111111', 'rgb(240, 240, 240)']).primary, '#ffffff');
  const worlds = buildWorlds(brand.primary, brand.secondary);
  assert.equal(worlds.length, 4);
  assert.equal(worlds.filter((world) => world.mode === 'light').length, 2);
  for (const world of worlds) {
    assert.ok(contrast(world.ink, world.from) >= 7, `${world.id} text on its lightest side`);
    assert.ok(contrast(world.ink, world.to) >= 7, `${world.id} text on its darkest side`);
    assert.ok(contrast(world.accent, world.from) >= 2.5, `${world.id} highlight is visible`);
  }
});

test('the fallback plan points only at real elements and skips the header buttons', () => {
  const plan = defaultPlan(site);
  assert.equal(plan.tagline, 'Art prints for calm rooms');
  assert.equal(plan.scenes.length, 2);
  const focused = plan.scenes[0].sentences.flat().map((clause) => clause.focus);
  assert.ok(focused.includes('heading0') && focused.includes('cta1'));
  assert.ok(!focused.includes('cta0'), 'the cart button in the header is not the call to action');
  assert.ok(!focused.includes('heading2'), 'a product card title is not a section heading');
});

test('a writer answer is trusted only where it is usable', () => {
  const answer = `Here is the plan: {"tagline":"Art for calm rooms","intro":"Paper Harbor. Prints, framed.","scenes":[
    {"page":0,"title":"Storefront","sentences":[[{"say":"One clear promise.","focus":"heading0","caption":"One promise"},{"say":"One button.","focus":"does-not-exist"}]]},
    {"page":7,"title":"Ghost","sentences":[[{"say":"Nothing."}]]}],"mobile":{"title":"On a phone","say":"It fits one thumb.","bullets":["New this week",5]},"outro":"Paper Harbor."}`;
  const plan = parsePlan(answer, site);
  assert.equal(plan.scenes.length, 1, 'a page that does not exist is dropped');
  assert.equal(plan.scenes[0].sentences[0][1].focus, null, 'an unknown element id is dropped, the words stay');
  assert.deepEqual(plan.mobile?.bullets, ['New this week']);
  assert.deepEqual(parsePlan('not json at all', site), defaultPlan(site));
  assert.match(planPrompt(site), /heading0 \| heading/);
  assert.match(planPrompt(site), /Never invent prices/);
});

test('scenes are timed from the narration, layers outlive the last frame, and highlights sit on their element', () => {
  const brand = pickBrandColors(site.brand.colors);
  const project = direct(site, defaultPlan(site), buildWorlds(brand.primary, brand.secondary));
  assert.deepEqual(project.scenes.map((scene) => scene.kind), ['intro', 'tour', 'tour', 'mobile', 'outro']);
  for (let index = 1; index < project.scenes.length; index++) assert.notEqual(project.scenes[index].world, project.scenes[index - 1].world, 'neighbours never share a world');

  const voiced = timeScenes(project, { page0: { seconds: 9.0, beats: [0, 3.0, 6.0, 7.5] } });
  const home = voiced.find((scene) => scene.id === 'page0');
  assert.ok(home);
  assert.equal(home.duration, 9.5, 'narration plus half a second');
  const layer = home.layers?.[0];
  assert.ok(layer && (layer.show[1] as number) > home.duration, 'the screenshot must not fade before the cut');
  const times = (layer?.camera ?? []).map((key) => key.t as number);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  const ring = home.rings?.[0];
  assert.ok(ring && ring.x === (132 - 8) * 1.5 && ring.y === (242 - 8) * 1.5, 'ring coordinates are the element box in image pixels');
  assert.ok((ring.from as number) >= 0.2 && (ring.to as number) <= home.duration);

  const silent = timeScenes(project);
  const total = silent.reduce((sum, scene) => sum + scene.duration, 0);
  assert.ok(total > 15 && total < 90);
  const cues = subtitles(silent);
  assert.equal(cues.length, silent.reduce((sum, scene) => sum + scene.narration.flat().length, 0));
  for (let index = 1; index < cues.length; index++) assert.ok(cues[index].start >= cues[index - 1].start);
  assert.match(toSrt(cues), /^1\n00:00:00,200 --> /);
});

test('music has the exact length asked for, never clips, and survives a WAV round trip', () => {
  const music = makeMusic(12.5, [4, 8]);
  assert.equal(music.left.length, Math.ceil(12.5 * RATE));
  let peak = 0;
  for (let i = 0; i < music.left.length; i++) peak = Math.max(peak, Math.abs(music.left[i]), Math.abs(music.right[i]));
  assert.ok(peak > 0.5 && peak <= 0.7201);
  assert.equal(music.left[0], 0, 'fades in from silence');
  assert.ok(Math.abs(music.left[music.left.length - 1]) < 0.001, 'fades out to silence');
  const round = decodeWav(encodeWav(music));
  assert.equal(round.left.length, music.left.length);
  assert.ok(Math.abs(round.right[40000] - music.right[40000]) < 1 / 16000);
});

test('a short video is one page with a brief opening and closing, and the writer is told the length and the language', () => {
  const brand = pickBrandColors(site.brand.colors);
  const home: SiteCapture = { ...site, pages: [{ ...site.pages[0], mobileTall: undefined }] };
  const plan = defaultPlan(home, 15);
  assert.equal(plan.intro, 'Paper Harbor.', 'the opening is the name alone');
  assert.equal(plan.mobile, null);
  const project = direct(home, plan, buildWorlds(brand.primary, brand.secondary));
  assert.deepEqual(project.scenes.map((scene) => scene.kind), ['intro', 'tour', 'outro']);
  const short = timeScenes(project, {}, true).reduce((sum, scene) => sum + scene.duration, 0);
  const long = timeScenes(project, {}, false).reduce((sum, scene) => sum + scene.duration, 0);
  assert.ok(short < long && short <= 20, `short ${short}, long ${long}`);

  const prompt = planPrompt(home, { seconds: 15, language: 'ar', brief: 'Title: Store tour' });
  assert.match(prompt, /15-second promo video/);
  assert.match(prompt, /language with the code "ar"/);
  assert.match(prompt, /1 or 2 sentences/);
  assert.match(prompt, /Title: Store tour/);
  assert.match(planPrompt(site), /45-second promo video/);
  assert.match(planPrompt(site), /- English\./);
});

test('narration in other scripts is split at its own punctuation', () => {
  assert.equal(toNarration('متجر جميل وبسيط. كل شيء واضح، والطلب في خطوة واحدة.').length, 2);
  assert.deepEqual(splitClauses('كل شيء واضح للزائر، والطلب في خطوة واحدة.'), ['كل شيء واضح للزائر،', 'والطلب في خطوة واحدة.']);
});

test('the scene page is safe to embed and exposes the frame function', () => {
  assert.equal(SCENE_PAGE.split(FONTS_PLACEHOLDER).length, 2, 'exactly one place for the fonts');
  assert.match(FONT_CSS, /font-family: "Promo Display"; font-weight: 600 700/);
  assert.match(FONT_CSS, /font-family: "Promo Serif"; font-weight: 400; font-style: italic/);
  assert.ok(FONT_CSS.length > 100_000, 'the fonts travel with the code: nothing to install on the server');
  assert.equal(SCENE_PAGE.split(SPEC_PLACEHOLDER).length, 2, 'exactly one place for the scene data');
  assert.ok(!SCENE_PAGE.includes('requestAnimationFrame') && !SCENE_PAGE.includes('setInterval') && !/animation\s*:/.test(SCENE_PAGE), 'every frame is a pure function of time');
  assert.match(SCENE_PAGE, /window\.seek = function/);
  assert.match(SCENE_PAGE, /window\.READY = true/);
});
