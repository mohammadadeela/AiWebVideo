import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Browser } from 'playwright';
import { assemble, detectSilences, encodeWav, makeMusic, mixDown, placeVoices, prepareVoice } from './audio.js';
import { pickBeats } from './beats.js';
import { captureSite, type CaptureOptions } from './capture.js';
import { chooseLook, defaultPlan, direct, parsePlan, planPrompt, subtitles, timeScenes, toSrt, wordBudget, wordsIn, type VoiceTiming } from './director.js';
import { buildWorlds, pickBrandColors } from './palette.js';
import { renderScene, renderStills, writeScenePage } from './render.js';
import { FPS, type Feature, type Look, type Plan, type Project, type Ratio, type SiteCapture, type TimedScene, type Tone } from './types.js';

export interface PromoOptions {
  url: string;
  /** A folder for this job alone. Captures, scene pages, scene files and the result all live here. */
  workDir: string;
  browser: Browser;
  ratios?: Ratio[];
  maxPages?: number;
  guard?: CaptureOptions['guard'];
  /** The writer: a text model call. Without it, or when its answer cannot be used, the built-in plan is used. */
  write?: (prompt: string) => Promise<string>;
  /** The narrator: text in, the path of an audio file out. Without it the video is a silent preview with subtitles. */
  speak?: (text: string, sceneId: string, tone?: Tone) => Promise<string>;
  /** The look the person chose. Without one the film chooses what fits the site (promo/director.ts chooseLook). */
  look?: Look;
  /** This film's variation number: the same site filmed twice does not come out identical. Default: from the work folder's name. */
  seed?: number;
  /** Stop the job when the narrator fails (before any rendering), instead of delivering a silent version. */
  voiceRequired?: boolean;
  /** A ready plan (for example one a person edited). Skips the writer. */
  plan?: Plan;
  /** The length asked for (8 to 90). It sets how many pages are shown and how many words are written. */
  seconds?: number;
  /** Language code of the narration, e.g. "en" or "ar". */
  language?: string;
  /** An outline the person approved, for the writer to follow. */
  brief?: string;
  /** What the site does and which pages it has, read from its own code when the person gave it. */
  knowledge?: { summary?: string; features: Feature[]; paths: string[] };
  /** Only capture, plan and render three frames per scene: the cheap check before a full render. */
  stillsOnly?: boolean;
  parallel?: number;
  onProgress?: (stage: 'capture' | 'write' | 'voice' | 'render' | 'sound' | 'assemble', done: number, total: number) => void;
}

export interface PromoResult {
  videos: Partial<Record<Ratio, string>>;
  stills: string[];
  seconds: number;
  voiced: boolean;
  site: SiteCapture;
  plan: Plan;
  project: Project;
  scenes: TimedScene[];
  srt: string;
  warnings: string[];
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => {
    while (next < items.length) { const item = items[next++]; await work(item); }
  });
  await Promise.all(runners);
}

const suffix = (ratio: Ratio) => (ratio === '9:16' ? '9x16' : '16x9');

/**
 * A website address in, finished videos out: capture → plan → voice → timing → render each scene → music and
 * mix → join. Every step writes its result to the job folder, so a stopped job continues from the last finished
 * scene, and changing the voice or music later never re-renders a picture.
 */
export async function makePromo(options: PromoOptions): Promise<PromoResult> {
  const { workDir, browser } = options;
  const ratios = options.ratios?.length ? options.ratios : (['16:9'] as Ratio[]);
  const progress = options.onProgress ?? (() => {});
  await fs.mkdir(workDir, { recursive: true });

  // Short videos show fewer screens: one for fifteen seconds or less, three up to thirty. A full promo tours the
  // site feature by feature: six screens for a minute, eight for ninety seconds, with the phone scene. A screen is
  // a page or what a press on a tab or a menu brings up (capture.ts), and each one gets about eight seconds.
  const target = options.seconds;
  const short = target !== undefined && target <= 15;
  const maxPages = options.maxPages ?? (target === undefined ? 3 : target <= 15 ? 1 : target <= 30 ? 3 : target <= 60 ? 6 : 8);
  progress('capture', 0, 1);
  const features = options.knowledge?.features ?? [];
  const site = await captureSite(browser, options.url, workDir, { maxPages, guard: options.guard, mobile: target === undefined || target > 30, extraPaths: options.knowledge?.paths });
  const warnings = [...site.warnings];
  await fs.writeFile(path.join(workDir, 'site.json'), JSON.stringify(site, null, 2));
  progress('capture', 1, 1);

  progress('write', 0, 1);
  let plan = options.plan;
  if (!plan && options.write) {
    try {
      const prompt = planPrompt(site, { seconds: target, language: options.language, brief: options.brief, features, summary: options.knowledge?.summary, look: options.look });
      plan = parsePlan(await options.write(prompt), site, target, features);
      // The video lasts as long as its narration. A script well under the length that was asked for is written
      // once more with the count in hand; the longer of the two is kept.
      if (target !== undefined && target > 15) {
        const want = wordBudget(target, plan.scenes.length + 2 + (plan.mobile ? 1 : 0) + (plan.more ? 1 : 0));
        const have = wordsIn(plan);
        if (have < want * 0.86) {
          const again = `${prompt}\n\nYour last script had ${have} spoken words. It must have about ${want}. Write it again in full for the same pages, with one more sentence in each scene about something else that is visible on that page.`;
          const second = await options.write(again).then((answer) => parsePlan(answer, site, target, features)).catch(() => null);
          if (second && wordsIn(second) > have && wordsIn(second) <= want * 1.15) plan = second;
        } else if (have > want * 1.14) {
          // And the other way: a script well over the count makes the film run long. It is cut once, by the writer.
          const again = `${prompt}\n\nYour last script had ${have} spoken words. It must have about ${want}, no more. Write it again in full for the same pages, shorter: keep in each scene only its one or two most important sentences.`;
          const second = await options.write(again).then((answer) => parsePlan(answer, site, target, features)).catch(() => null);
          if (second && wordsIn(second) < have && wordsIn(second) >= want * 0.8) plan = { ...second, look: second.look ?? plan.look, look2: second.look2 ?? plan.look2, tone: second.tone ?? plan.tone };
        }
      }
    } catch { warnings.push('The writer did not answer: the script was made from the page headings.'); }
  }
  plan ??= defaultPlan(site, target, features);
  const brandColors = pickBrandColors(site.brand.colors);
  const seed = options.seed ?? [...path.basename(workDir)].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 7);
  const look = chooseLook(plan, site, seed, options.look);
  const project = direct(site, plan, buildWorlds(brandColors.primary, brandColors.secondary, look), features, look);
  await fs.writeFile(path.join(workDir, 'project.json'), JSON.stringify({ plan, project }, null, 2));
  progress('write', 1, 1);

  // One take per scene keeps tone and pace steady. If any take fails the whole video stays silent with subtitles:
  // a video narrated in some scenes and not in others would look broken.
  const voices: Record<string, VoiceTiming> = {};
  const voiceFiles: Record<string, string> = {};
  let voiced = Boolean(options.speak) && !options.stillsOnly;
  if (voiced && options.speak) {
    try {
      for (const [index, scene] of project.scenes.entries()) {
        progress('voice', index, project.scenes.length);
        const script = scene.narration.map((clauses) => clauses.join(' ')).join(' ');
        const file = path.join(workDir, `voice_${scene.id}.wav`);
        const seconds = await prepareVoice(await options.speak(script, scene.id, plan.tone), file);
        voices[scene.id] = { seconds, beats: pickBeats(scene.narration, seconds, await detectSilences(file)) };
        voiceFiles[scene.id] = file;
      }
    } catch (error) {
      if (options.voiceRequired) throw error;
      voiced = false;
      warnings.push('The voice could not be made: this version is silent with subtitles.');
    }
  }
  const scenes = timeScenes(project, voiced ? voices : {}, short);
  const seconds = scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const worldOf = (id: string) => project.worlds.find((world) => world.id === id) ?? project.worlds[0];
  const brand = {
    name: site.brand.name, host: site.brand.host, logoBackground: site.brand.logoBackground,
    // Every scene carries the logo small in a corner; the opening and the closing show it large.
    logo: site.brand.logo ? { img: site.brand.logo.file, w: site.brand.logo.width, h: site.brand.logo.height } : undefined,
  };

  const jobs: Array<{ ratio: Ratio; scene: TimedScene; html: string; mp4: string }> = [];
  for (const ratio of ratios) {
    for (const [index, scene] of scenes.entries()) {
      const name = `s${String(index + 1).padStart(2, '0')}_${suffix(ratio)}`;
      const html = await writeScenePage(workDir, name, {
        scene, world: worldOf(scene.world), brand, ratio,
        subtitles: ratio === '9:16' || !voiced,
        nextWash: scenes[index + 1] ? worldOf(scenes[index + 1].world).from : undefined,
        look, seed,
      });
      jobs.push({ ratio, scene, html, mp4: path.join(workDir, `${name}.mp4`) });
    }
  }

  const result: PromoResult = { videos: {}, stills: [], seconds, voiced, site, plan, project, scenes, srt: toSrt(subtitles(scenes)), warnings };
  await fs.writeFile(path.join(workDir, 'subtitles.srt'), result.srt);

  if (options.stillsOnly) {
    for (const job of jobs) {
      const d = job.scene.duration;
      result.stills.push(...await renderStills(browser, job.html, job.ratio, [Math.min(1.4, d * 0.3), d * 0.55, d - 0.5], job.html.replace(/\.html$/, '')));
    }
    return result;
  }

  // Progress is counted in frames, so a long scene does not look like a stalled job.
  const frames = jobs.map((job) => Math.round(job.scene.duration * FPS));
  const totalFrames = frames.reduce((sum, count) => sum + count, 0);
  const drawn = new Array<number>(jobs.length).fill(0);
  const report = () => progress('render', drawn.reduce((sum, count) => sum + count, 0), totalFrames);
  report();
  await pool(jobs.map((job, index) => ({ job, index })), options.parallel ?? 2, async ({ job, index }) => {
    await renderScene(browser, job.html, job.mp4, job.ratio, job.scene.duration, (done) => { drawn[index] = done; report(); });
    drawn[index] = frames[index];
    report();
  });

  progress('sound', 0, 1);
  const starts: number[] = [];
  scenes.reduce((offset, scene) => { starts.push(offset); return offset + scene.duration; }, 0);
  const music = path.join(workDir, 'music.wav');
  await fs.writeFile(music, encodeWav(makeMusic(seconds, starts.slice(1))));
  const mix = path.join(workDir, 'mix.wav');
  if (voiced) {
    const voice = path.join(workDir, 'voice_full.wav');
    await placeVoices(scenes.map((scene, index) => ({ file: voiceFiles[scene.id], at: starts[index] + scene.voiceAt })), seconds, voice);
    await mixDown({ voice, music, output: mix, seconds });
  } else await mixDown({ music, output: mix, seconds });
  progress('sound', 1, 1);

  for (const [index, ratio] of ratios.entries()) {
    progress('assemble', index, ratios.length);
    const output = path.join(workDir, `promo_${suffix(ratio)}.mp4`);
    await assemble(jobs.filter((job) => job.ratio === ratio).map((job) => job.mp4), mix, output);
    result.videos[ratio] = output;
  }
  progress('assemble', ratios.length, ratios.length);
  return result;
}

export { captureSite } from './capture.js';
export { defaultPlan, parsePlan, planPrompt, type WriteOptions } from './director.js';
export type { Plan, Project, Ratio, SiteCapture, TimedScene } from './types.js';
