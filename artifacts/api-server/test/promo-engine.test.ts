import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeWav, encodeWav, makeMusic, RATE } from '../src/promo/audio.js';
import { estimateBeats, parseSilences, pickBeats, resolveTime, splitClauses, toNarration } from '../src/promo/beats.js';
import { chooseLook, defaultPlan, direct, parsePlan, planPrompt, subtitles, timeScenes, toSrt, toneStyle, wordBudget, wordsIn } from '../src/promo/director.js';
import { LOOKS, TONES } from '../src/promo/types.js';
import { contrast } from '../src/promo/palette.js';
import { normalizeStoryboard } from '../src/linklest/tools.js';
import { buildWorlds, contrast, pickBrandColors } from '../src/promo/palette.js';
import { FONT_CSS } from '../src/promo/fonts.js';
import { FONTS_PLACEHOLDER, SCENE_PAGE, SPEC_PLACEHOLDER } from '../src/promo/scene-page.js';
import { markFresh, NEVER_PRESS, pickStops, signatureOf } from '../src/promo/capture.js';
import type { PageCapture, SiteCapture } from '../src/promo/types.js';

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
  // The writer gets the whole word budget and a range per scene, so the video comes out at the length asked for.
  assert.equal(wordBudget(60, 9), Math.round((60 - 9 * 0.7 - 1.6) * 3));
  const minute = planPrompt(site, { seconds: 60 });
  assert.match(minute, new RegExp(`about ${wordBudget(60, 5)} spoken words`));
  assert.match(minute, /3 or 4 sentences, between \d+ and \d+ spoken words/);
  assert.equal(wordsIn({ tagline: 'x', intro: 'Paper Harbor. Prints for calm rooms.', scenes: [{ page: 0, title: 'Home', sentences: [[{ say: 'New prints every week.' }, { say: 'Framed in oak.' }]] }], mobile: { title: 'Phone', say: 'One thumb away.', bullets: [] }, outro: 'Paper Harbor.' }), 18);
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

test('the tour keeps the screens that show the most new things, in the order they were found', () => {
  const texts = (...items: string[]) => signatureOf({ boxes: items.map((text) => ({ text })) });
  const home = texts('Paste a link', 'For you', 'Video from a link', 'Product ads', 'TikTok ad', 'Log in');
  const candidates = [
    texts('Paste a link', 'For you', 'Video from a link', 'Product ads', 'TikTok ad', 'Log in', 'Plan my video'),                       // one new thing: not a scene
    texts('Paste a link', 'For you', 'Product ads', 'Studio photos', 'Customer review', 'Captions', 'Product video ad', 'Plan my ad'),      // a tab: five new
    texts('Paste a link', 'For you', 'Product ads', 'Studio photos', 'Customer review', 'Captions', 'Product video ad', 'Plan my ad'),      // the same tab under another button
    texts('Simple plans', 'Plus', 'Pro', 'Max', 'Get Plus', 'Get Pro', '2,500 credits', 'Log in'),                                          // pricing: seven new
    texts('Examples', 'Sneaker ad', 'Villa walkthrough', 'Cafe reel', 'Open', 'Log in'),                                                    // examples: five new
  ];
  assert.deepEqual(pickStops(home, candidates, 5), [1, 3, 4], 'the near-copy and the repeat are left out');
  assert.deepEqual(pickStops(home, candidates, 2), [1, 3], 'with two places, the two that add the most (the earlier one on a tie)');
  assert.deepEqual(pickStops(home, [], 4), []);

  const boxes = markFresh([
    { id: 'cta0', kind: 'cta', text: 'For you', x: 0, y: 0, w: 80, h: 30 },
    { id: 'card0', kind: 'card', text: 'Studio photos', x: 0, y: 200, w: 200, h: 160 },
    { id: 'section0', kind: 'section', text: 'Studio photos and more', x: 0, y: 0, w: 1440, h: 900 },
  ], home);
  assert.deepEqual(boxes.map((box) => Boolean(box.fresh)), [false, true, false], 'only what the press brought up, and never a whole section');
  for (const label of ['Delete chat', 'Buy now', 'Sign up free', 'Log in', 'Send', 'Download', 'Subscribe', 'Upgrade', 'Add to cart', 'Book now', 'Dark mode', 'English', 'Cookie settings', 'شراء الآن', 'تسجيل الدخول', 'أضف إلى السلة', 'العربية']) assert.match(label, NEVER_PRESS, label);
  for (const label of ['Pricing', 'Features', 'Product ads & photos', 'Examples', 'Interior design', 'Connectors', 'Bookings', 'Lighting', 'Addresses']) assert.doesNotMatch(label, NEVER_PRESS, label);
});

test('a screen that a press brought up is filmed as the press, then what it opened; with the code read, every feature gets a card', () => {
  const pricing: PageCapture = {
    url: 'https://paperharbor.example/', path: '/', title: 'Gift cards', description: '', lang: 'en',
    desktop: shot('c0_top.jpg', 2160, 1350, 1.5), desktopTall: shot('c0_tall.jpg', 2160, 3900, 1.5), headings: ['Art prints for calm rooms.'],
    opened: { label: 'Gift cards', from: 0, x: 900, y: 61, w: 110, h: 40 },
    boxes: [
      { id: 'heading0', kind: 'heading', level: 1, text: 'Art prints for calm rooms.', x: 132, y: 242, w: 574, h: 151 },
      { id: 'card0', kind: 'card', text: 'A card for any amount', x: 300, y: 620, w: 360, h: 240, fresh: true },
      { id: 'cta5', kind: 'cta', text: 'Choose an amount', x: 320, y: 790, w: 180, h: 48, fresh: true },
    ],
  };
  const toured: SiteCapture = { ...site, pages: [site.pages[0], pricing] };
  const features = [{ name: 'Gift cards', what: 'Send a card by email.' }, { name: 'Framing', what: 'Oak frames, fitted before shipping.' }, { name: 'Order tracking', what: 'Follow a parcel from the studio to the door.' }];
  const prompt = planPrompt(toured, { seconds: 60, features, summary: 'A print shop.' });
  assert.match(prompt, /PAGE 1: \/ \(what the visitor sees after pressing "Gift cards"\)/);
  assert.match(prompt, /card0 \| card \| y=620 \| NEW \| A card for any amount/);
  assert.match(prompt, /Never say the same idea twice/);
  assert.match(prompt, /read from its own code \(A print shop\.\)[\s\S]*- Order tracking: Follow a parcel/);
  assert.doesNotMatch(planPrompt(site, { seconds: 60 }), /after pressing|read from its own code/);

  const plan = parsePlan(JSON.stringify({
    tagline: 'Prints for calm rooms', intro: 'Paper Harbor. Art prints, framed in oak.',
    scenes: [
      { page: 0, title: 'Home', sentences: [[{ say: 'New prints arrive every week.', focus: 'heading1', caption: 'New this week' }]] },
      { page: 1, title: 'Gift cards', sentences: [[{ say: 'A gift card covers any amount.', focus: 'card0', caption: 'Any amount' }], [{ say: 'Choose it in one step.', focus: 'cta5', caption: null }]] },
    ],
    more: { title: 'Also inside', say: 'Framing and order tracking come with every print.' }, outro: 'Paper Harbor.',
  }), toured, 60, features);
  assert.deepEqual(plan.more, { title: 'Also inside', say: 'Framing and order tracking come with every print.' });
  assert.equal(parsePlan('{"scenes":[{"page":0,"sentences":[[{"say":"Hello."}]]}],"more":{"say":"Extra."}}', site, 60).more, null, 'no features scene without the code');
  assert.deepEqual(parsePlan('{"scenes":[{"page":0,"sentences":[[{"say":"Hello."}]]}],"mobile":{"title":"On a phone","say":"It fits one thumb.","bullets":["Sign up free","Pricing","Log in","Browse new prints"]}}', site, 60).mobile?.bullets, ['Browse new prints'], 'menu buttons are not selling points');

  const project = direct(toured, plan, buildWorlds('#d9532b', '#1f5c5a'), features);
  assert.deepEqual(project.scenes.map((scene) => scene.kind), ['intro', 'tour', 'tour', 'features', 'mobile', 'outro']);
  const opened = project.scenes[2];
  assert.equal(opened.layers?.length, 2);
  assert.equal(opened.layers?.[0].img, 'p0_tall.jpg', 'first the page the press happens on');
  assert.equal(opened.layers?.[1].img, 'c0_tall.jpg');
  assert.deepEqual(opened.cursor?.map((key) => [key.layer, Boolean(key.click)]), [[0, false], [0, true]], 'one press, on the first page');
  assert.ok(Math.abs((opened.cursor?.[1].x ?? 0) - (900 + 110 * 0.6) * 1.5) < 1);
  assert.ok(opened.rings?.length && opened.rings.every((ring) => ring.layer === 1), 'highlights sit on the opened screen');
  const timed = timeScenes(project);
  const scene = timed[2];
  const [before, after] = scene.layers ?? [];
  assert.ok((after.show[0] as number) < (before.show[1] as number), 'the two overlap, so the change dissolves');
  assert.ok((scene.rings?.[0].from as number) > (before.show[1] as number), 'nothing is pointed at before it is on screen');
  // While the new screen fades in, both layers are under the same camera: only what changed dissolves.
  const at = (layer: typeof after, t: number) => layer.camera.filter((key) => (key.t as number) <= t).pop();
  assert.equal(at(after, 1.5)?.cx, at(before, 1.5)?.cx);
  assert.equal(at(after, 1.5)?.zoom, at(before, 1.5)?.zoom);
  const cards = project.scenes[3];
  assert.equal(cards.title, 'Also inside');
  assert.deepEqual(cards.cards?.map((card) => card.name), ['Gift cards', 'Framing', 'Order tracking']);
  assert.ok(timed[3].duration >= 5.6);
  assert.match(SCENE_PAGE, /function buildFeatures\(\)/);
  // Without a writer, an opened screen still talks about what is new on it.
  const fallback = defaultPlan(toured, 60, features);
  assert.equal(fallback.scenes[1].title, 'Gift cards');
  assert.match(fallback.scenes[1].sentences[0][0].say, /A card for any amount/);
  assert.match(fallback.more?.say ?? '', /gift cards, framing, order tracking/);
});

test('a film has an art direction that fits the site and the person, and two films of one site are not twins', () => {
  // Every look builds its own four color worlds from the brand, each readable.
  const seen = new Set<string>();
  for (const look of LOOKS) {
    const worlds = buildWorlds('#d9532b', '#1f5c5a', look);
    assert.equal(worlds.length, 4, look);
    assert.equal(new Set(worlds.map((world) => world.id)).size, 4, look);
    for (const world of worlds) {
      assert.match(world.from, /^#[0-9a-f]{6}$/, `${look} ${world.id}`);
      assert.ok(contrast(world.ink, world.from) >= 4.5, `${look} ${world.id}: text must be readable on its background`);
      for (const glow of world.glows) assert.match(glow.color, /^#[0-9a-f]{6}$/);
    }
    seen.add(worlds.map((world) => world.from).join());
    assert.match(SCENE_PAGE, new RegExp(look === 'studio' ? 'softGlows\\(world\\.glows\\)' : `look === "${look}"`), `${look} is drawn`);
  }
  assert.equal(seen.size, LOOKS.length, 'no two looks share their backgrounds');
  assert.deepEqual(buildWorlds('#d9532b', '#1f5c5a'), buildWorlds('#d9532b', '#1f5c5a', 'studio'));

  // The person's choice always wins; otherwise the writer's, with its second choice about two times in five.
  const both = { look: 'editorial', look2: 'luxe' } as const;
  assert.equal(chooseLook(both, site, 3, 'night'), 'night');
  const picks = Array.from({ length: 10 }, (_, seed) => chooseLook(both, site, seed));
  assert.equal(picks.filter((look) => look === 'editorial').length, 6);
  assert.equal(picks.filter((look) => look === 'luxe').length, 4);
  assert.equal(chooseLook({ look: 'pop' }, site, 4), 'pop');
  // Without a writer the site's own words decide (an art print shop is not a software studio).
  const shop: SiteCapture = { ...site, pages: [{ ...site.pages[0], title: 'Handmade ceramic cups and bakery goods', description: '' }] };
  assert.equal(chooseLook({}, shop, 0), 'editorial');
  assert.equal(chooseLook({}, { ...site, brand: { ...site.brand, name: 'Acme' }, pages: [{ ...site.pages[0], title: 'Acme', description: 'Software for teams', headings: [] }] }, 0), 'studio');

  // The writer is asked to choose, in words it can act on, and is held to the person's choice when there is one.
  const prompt = planPrompt(site, { seconds: 30 });
  assert.match(prompt, /No two films should feel like one template/);
  for (const look of LOOKS) assert.match(prompt, new RegExp(`\\b${look} \\(`), look);
  for (const tone of TONES) assert.match(prompt, new RegExp(`\\b${tone}\\b`), tone);
  assert.match(planPrompt(site, { seconds: 30, look: 'luxe' }), /The person chose the look "luxe"/);
  assert.doesNotMatch(planPrompt(site, { seconds: 30, look: 'luxe' }), /"look2": your second choice/);
  const plan = parsePlan('{"look":"night","look2":"studio","tone":"bold","scenes":[{"page":0,"sentences":[[{"say":"Hello."}]]}]}', site, 30);
  assert.deepEqual([plan.look, plan.look2, plan.tone], ['night', 'studio', 'bold']);
  const odd = parsePlan('{"look":"vaporwave","tone":"shouty","scenes":[{"page":0,"sentences":[[{"say":"Hello."}]]}]}', site, 30);
  assert.deepEqual([odd.look, odd.tone], [undefined, undefined], 'an unknown look or tone is not used');
  assert.equal(direct(site, plan, buildWorlds('#d9532b', '#1f5c5a', 'night'), [], 'night').look, 'night');
  assert.equal(direct(site, plan, buildWorlds('#d9532b', '#1f5c5a')).look, 'studio');
  // The narrator is directed by the tone the script was written in.
  assert.equal(new Set(TONES.map((tone) => toneStyle(tone))).size, TONES.length);
  assert.match(toneStyle('lively'), /energetic/);
  for (const tone of TONES) assert.doesNotMatch(toneStyle(tone), /\b(slow|unhurried|quick|fast|relaxed pace)\b/, `${tone}: the voice's character changes, its speed does not`);
  assert.match(toneStyle(undefined), /brand voiceover/);
  // A look travels on the card only for a filmed video, and only a known one.
  assert.equal(normalizeStoryboard({ title: 'Promo', sourceUrl: 'a.com', look: 'editorial' }).look, 'editorial');
  assert.equal(normalizeStoryboard({ title: 'Promo', sourceUrl: 'a.com', look: 'vaporwave' }).look, undefined);
  assert.equal(normalizeStoryboard({ title: 'Ad', look: 'editorial' }).look, undefined);
});
