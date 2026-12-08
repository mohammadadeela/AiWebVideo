import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { Browser, Page } from 'playwright';
import { FONT_CSS } from './fonts.js';
import { FONTS_PLACEHOLDER, SCENE_PAGE, SPEC_PLACEHOLDER } from './scene-page.js';
import { FPS, FRAME, type Brand, type Ratio, type TimedScene, type World } from './types.js';

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH ?? 'ffprobe';

export interface SceneDocument {
  scene: TimedScene;
  world: World;
  brand: Pick<Brand, 'name' | 'host' | 'logoBackground'> & { logo?: { img: string; w: number; h: number } };
  ratio: Ratio;
  subtitles: boolean;
  /** The base color of the next scene, so the intro can wash into it. */
  nextWash?: string;
  /** The film's art direction and its variation number (promo/types.ts, promo/index.ts). */
  look?: string;
  seed?: number;
}

/** Write the scene's page next to its images. The data is inlined, so the page needs no network and no server. */
export async function writeScenePage(dir: string, name: string, doc: SceneDocument): Promise<string> {
  const spec = { scene: doc.scene, world: doc.world, brand: doc.brand, frame: FRAME[doc.ratio], vertical: doc.ratio === '9:16', subtitles: doc.subtitles, nextWash: doc.nextWash, look: doc.look ?? 'studio', seed: doc.seed ?? 0 };
  // U+2028 and U+2029 end a line inside a script tag, and '<' could close it: escape all three.
  const json = JSON.stringify(spec).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
  const file = path.join(dir, `${name}.html`);
  await fs.writeFile(file, SCENE_PAGE.replace(FONTS_PLACEHOLDER, () => FONT_CSS).replace(SPEC_PLACEHOLDER, () => json), 'utf8');
  return file;
}

async function openScene(browser: Browser, htmlFile: string, ratio: Ratio): Promise<Page> {
  const context = await browser.newContext({ viewport: FRAME[ratio], deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(pathToFileURL(htmlFile).href);
  await page.waitForFunction('window.READY === true || typeof window.FAILED === "string"', undefined, { timeout: 30_000 });
  const failed = await page.evaluate('window.FAILED');
  if (typeof failed === 'string') { await context.close(); throw new Error(`Scene page failed: ${failed}`); }
  return page;
}

export async function probeSeconds(file: string): Promise<number> {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file]);
  const seconds = parseFloat(stdout.trim());
  if (!Number.isFinite(seconds)) throw new Error(`Cannot read the length of ${path.basename(file)}`);
  return seconds;
}

/**
 * Render one scene to an MP4 with no sound. Frames are photographed one by one and piped to ffmpeg. The file is
 * written under a temporary name and renamed only when ffmpeg finished cleanly and the length is right, because a
 * half-written MP4 still plays and must never be mistaken for a finished one. An existing finished file is reused,
 * so a stopped job resumes where it was.
 */
export async function renderScene(browser: Browser, htmlFile: string, outFile: string, ratio: Ratio, seconds: number, onFrame?: (done: number, total: number) => void): Promise<void> {
  const frames = Math.round(seconds * FPS);
  const expected = frames / FPS;
  const existing = await probeSeconds(outFile).catch(() => null);
  if (existing !== null && Math.abs(existing - expected) <= 0.1) return;

  const page = await openScene(browser, htmlFile, ratio);
  const temp = `${outFile}.${process.pid}.tmp.mp4`;
  const ffmpeg = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    // Film grain is added here, by the encoder: a moving grain layer in the page cost a quarter of the render time.
    '-vf', 'noise=c0s=5:c0f=t+u', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', temp], { stdio: ['pipe', 'ignore', 'pipe'] });
  let log = '';
  ffmpeg.stderr.on('data', (chunk: Buffer) => { log += chunk.toString(); });
  const exited = once(ffmpeg, 'exit') as Promise<[number | null]>;
  try {
    const session = await page.context().newCDPSession(page);
    for (let frame = 0; frame < frames; frame++) {
      await page.evaluate((t) => (window as unknown as { seek: (t: number) => void }).seek(t), frame / FPS);
      const shot = await session.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true });
      if (!ffmpeg.stdin.write(Buffer.from(shot.data, 'base64'))) await once(ffmpeg.stdin, 'drain');
      if (onFrame && frame % 15 === 0) onFrame(frame, frames);
    }
    ffmpeg.stdin.end();
    const [code] = await exited;
    if (code !== 0) throw new Error(`ffmpeg stopped with code ${code}: ${log.slice(-400)}`);
    const actual = await probeSeconds(temp);
    if (Math.abs(actual - expected) > 0.1) throw new Error(`Scene is ${actual.toFixed(2)} s, expected ${expected.toFixed(2)} s`);
    await fs.rename(temp, outFile);
  } catch (error) {
    ffmpeg.kill('SIGKILL');
    await fs.rm(temp, { force: true });
    throw error;
  } finally {
    await page.context().close();
  }
}

/** Single frames, for the review screen and for checking a scene before the full render. */
export async function renderStills(browser: Browser, htmlFile: string, ratio: Ratio, times: number[], outPrefix: string): Promise<string[]> {
  const page = await openScene(browser, htmlFile, ratio);
  try {
    const files: string[] = [];
    for (const [index, t] of times.entries()) {
      await page.evaluate((time) => (window as unknown as { seek: (t: number) => void }).seek(time), t);
      const file = `${outPrefix}_${index}.jpg`;
      await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
      files.push(file);
    }
    return files;
  } finally { await page.context().close(); }
}
