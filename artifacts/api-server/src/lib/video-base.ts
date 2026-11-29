import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ASSETS_DIR } from './capture.js';
import { ensureLocalAsset } from './r2-storage.js';

/**
 * Shared finishing helpers for AI video: deadlines, transient-error classification, audio mixing,
 * the music-only bed and the closing identity card. Clip generation itself lives in omni-video.ts
 * (Gemini Omni Flash); the scene renderer that drives it lives in video-render.ts.
 */
const execFileAsync = promisify(execFile);
const VIDEO_CONCURRENCY = Math.max(1, Math.min(3, Number(process.env.AI_VIDEO_CONCURRENCY ?? 2)));
const GENERATION_TIMEOUT_MS = Math.max(60_000, Number(process.env.GEMINI_VIDEO_TIMEOUT_MS ?? 12 * 60_000));
const DEFAULT_TOTAL_GENERATION_TIMEOUT_MS = 24 * 60_000;
const TOTAL_GENERATION_TIMEOUT_ENV = process.env.AI_VIDEO_TOTAL_TIMEOUT_MS;
const FINISHING_BUFFER_MS = 6 * 60_000; // stitching, audio mix, narration, final mux

/**
 * Scale the total deadline with the actual number of provider operations.
 * `concurrency` defaults to the scene-rendering concurrency; callers that run
 * clips strictly one after another pass 1.
 */
export function totalGenerationTimeoutMs(operationCount: number, concurrency = VIDEO_CONCURRENCY): number {
  if (TOTAL_GENERATION_TIMEOUT_ENV) {
    return Math.max(5 * 60_000, Number(TOTAL_GENERATION_TIMEOUT_ENV));
  }
  const lanes = Math.max(1, Math.floor(concurrency));
  const batches = Math.max(1, Math.ceil(Math.max(1, operationCount) / lanes));
  const scaled = batches * GENERATION_TIMEOUT_MS + FINISHING_BUFFER_MS;
  return Math.max(DEFAULT_TOTAL_GENERATION_TIMEOUT_MS, scaled);
}

export type VideoAspectRatio = '16:9' | '9:16' | '1:1';

export interface GeneratedVideo {
  url: string;
  aspectRatio: VideoAspectRatio;
  clipCount: number;
  outputQuality: '1080p' | '4k';
  frameRate: 24 | 30 | 60;
  narrationError?: string;
}

export type AudioMode = 'voice_music' | 'native_audio' | 'music_only' | 'silent';

async function hasAudio(file: string) {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file,
  ]).catch(() => ({ stdout: '' }));
  return Boolean(stdout.trim());
}

async function duration(file: string) {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
  ]);
  const value = Number(stdout.trim());
  if (!Number.isFinite(value) || value <= 0) throw new Error(`Invalid generated video: ${path.basename(file)}.`);
  return value;
}


/** Minimum native short-edge we accept before mastering; never disguise 720p as 1080p/4K by upscaling. */
export function minimumProviderShortEdge(quality: '1080p' | '4k') {
  return quality === '4k' ? 2160 : 1080;
}

/**
 * Transient provider errors (overload, quota bursts, dropped connections). They are used only to decide
 * whether a *read* (a download, a status check) may be repeated. They are never used to submit a second
 * paid generation: a duplicate generation can be billed even when the first one later succeeds.
 */
export function isRetryableGeminiError(message: string): boolean {
  return /"code"\s*:\s*(?:14|429|503)|RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|spikes in demand|model (?:is )?(?:overloaded|busy)|ECONNRESET|ETIMEDOUT/i.test(message);
}

export async function finishAudio(
  source: string,
  output: string,
  silent: boolean,
  narrationPath: string | null,
  nativeAudioPresent: boolean,
  exactDurationSeconds?: number,
) {
  if (silent) {
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', source,
      '-map', '0:v:0', '-c:v', 'copy', '-an', '-movflags', '+faststart', output,
    ], { timeout: 10 * 60_000, maxBuffer: 8 * 1024 * 1024 });
    return;
  }

  if (narrationPath) {
    // TTS timing can legitimately run longer than the scripted target. Exact-
    // duration deliveries gently speed up that audio so every spoken word fits;
    // callers without an exact target retain the legacy frozen-frame behavior.
    const [videoSeconds, narrationSeconds] = await Promise.all([
      duration(source),
      duration(narrationPath).catch(() => 0),
    ]);
    const exactSeconds = Number.isFinite(exactDurationSeconds) && Number(exactDurationSeconds) > 0
      ? Number(exactDurationSeconds)
      : null;
    const fitNarration = exactSeconds !== null && narrationSeconds > exactSeconds + 0.25;
    const extendSeconds = exactSeconds === null && narrationSeconds > videoSeconds + 0.25 ? narrationSeconds - videoSeconds : 0;
    const videoLabel = extendSeconds > 0 ? '[v]' : '0:v:0';
    // Both audio legs are padded to the SAME bounded target duration before
    // mixing, so neither amix input can end early and cut the other off.
    // IMPORTANT: apad must be bounded with whole_dur here — apad with no
    // bound pads forever, and two unbounded apads feeding amix builds an
    // infinite filter graph that ffmpeg cannot materialize (it fails with a
    // misleading "No space left on device" rather than a clear filter error).
    const targetSeconds = (exactSeconds ?? Math.max(videoSeconds, narrationSeconds)).toFixed(2);
    const narrationSpeed = fitNarration ? narrationSeconds / Number(targetSeconds) : 1;
    const narrationTempoFilters: string[] = [];
    let remainingNarrationSpeed = narrationSpeed;
    while (remainingNarrationSpeed > 2) {
      narrationTempoFilters.push('atempo=2');
      remainingNarrationSpeed /= 2;
    }
    if (fitNarration) narrationTempoFilters.push(`atempo=${remainingNarrationSpeed.toFixed(6)}`);
    const narrationTiming = fitNarration ? `${narrationTempoFilters.join(',')},atrim=duration=${targetSeconds},` : '';
    // Keep the AI model's own music/ambience/UI effects as a quiet bed and put
    // narration clearly above it. If the provider generated no meaningful
    // audio, the normalized silent bed simply contributes nothing audible.
    const filters = [
      ...(extendSeconds > 0 ? [`[0:v]tpad=stop_mode=clone:stop_duration=${extendSeconds.toFixed(2)}[v]`] : []),
      nativeAudioPresent
        ? `[0:a]volume=0.32,apad=whole_dur=${targetSeconds}[bed];[1:a]${narrationTiming}volume=1.0,apad=whole_dur=${targetSeconds}[voice];[bed][voice]amix=inputs=2:duration=first:dropout_transition=2[a]`
        : `[1:a]${narrationTiming}volume=1.0,apad=whole_dur=${targetSeconds}[a]`,
    ];
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', source, '-i', narrationPath,
      '-filter_complex', filters.join(';'),
      '-map', videoLabel, '-map', '[a]',
      '-c:v', extendSeconds > 0 ? 'libx264' : 'copy', ...(extendSeconds > 0 ? ['-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p'] : []),
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
      '-shortest', ...(exactSeconds !== null ? ['-t', exactSeconds.toFixed(3)] : []), '-movflags', '+faststart', output,
    ], { timeout: 10 * 60_000, maxBuffer: 8 * 1024 * 1024 });
    if (fitNarration) {
      console.info(`[ai-video] narration ${narrationSeconds.toFixed(1)}s fitted into the exact ${targetSeconds}s delivery without dropping spoken content`);
    } else if (extendSeconds > 0) {
      console.info(`[ai-video] narration ${narrationSeconds.toFixed(1)}s exceeded assembled video ${videoSeconds.toFixed(1)}s — held final frame for ${extendSeconds.toFixed(1)}s instead of cutting narration`);
    }
    return;
  }

  await fs.copyFile(source, output);
}

export async function createMusicOnlyBed(jobId: string, seconds: number) {
  const output = path.join(ASSETS_DIR, jobId, 'music-only-bed.m4a');
  const configured = process.env.BACKGROUND_MUSIC_PATH?.trim();
  if (configured) {
    try {
      await fs.access(configured);
      await execFileAsync('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-stream_loop', '-1', '-i', configured,
        '-t', seconds.toFixed(3), '-vn', '-af', `volume=0.48,afade=t=in:st=0:d=0.8,afade=t=out:st=${Math.max(0, seconds - 1.2).toFixed(3)}:d=1.2`,
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', output,
      ], { timeout: 5 * 60_000, maxBuffer: 8 * 1024 * 1024 });
      return output;
    } catch (error) {
      console.warn(`[audio] configured background music unavailable, using generated instrumental bed: ${(error as Error).message}`);
    }
  }

  // A deterministic, royalty-free ambient instrumental fallback. It contains
  // no recorded voice or vocal model, guaranteeing the music-only choice is
  // actually free of talking even when an AI-video provider returns dialogue.
  const expression = '0.045*sin(2*PI*220*t)*(0.72+0.28*sin(2*PI*0.08*t))+0.030*sin(2*PI*277.18*t)+0.024*sin(2*PI*329.63*t)+0.014*sin(2*PI*440*t)*(0.5+0.5*sin(2*PI*0.13*t))';
  await execFileAsync('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
    '-i', `aevalsrc=${expression}|${expression}:s=48000:d=${seconds.toFixed(3)}`,
    '-af', `lowpass=f=4200,highpass=f=90,afade=t=in:st=0:d=0.8,afade=t=out:st=${Math.max(0, seconds - 1.2).toFixed(3)}:d=1.2`,
    '-c:a', 'aac', '-b:a', '192k', output,
  ], { timeout: 5 * 60_000, maxBuffer: 8 * 1024 * 1024 });
  return output;
}

function safeBrandName(siteTitle: string) {
  return siteTitle.split(/[|\-–—:]/)[0]?.replace(/[\r\n]+/g, ' ').trim().slice(0, 80) || siteTitle.slice(0, 80);
}

/**
 * Add an exact, deterministic identity card over the final seconds. The AI
 * creates the motion; this finishing pass protects the real captured icon and
 * website name from generative text/logo distortion.
 */
export async function addBrandClosingOverlay(source: string, output: string, jobId: string, siteTitle: string) {
  const iconPath = await ensureLocalAsset(jobId, 'website-icon.jpg') ?? path.join(ASSETS_DIR, jobId, 'website-icon.jpg');
  await fs.access(iconPath);
  const seconds = await duration(source);
  const start = Math.max(0, seconds - Math.min(3.2, Math.max(2, seconds * 0.28)));
  const { stdout: dimensionsText } = await execFileAsync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', source,
  ]);
  const [width, height] = dimensionsText.trim().split('x').map(Number);
  if (!width || !height) throw new Error('Could not read the video dimensions for the branded ending.');
  const iconSize = Math.round(Math.min(width, height) * 0.13);
  const cardHeight = Math.round(Math.min(width, height) * 0.24);
  const padding = Math.round(cardHeight * 0.22);
  const fontSize = Math.round(cardHeight * 0.22);
  const textFile = path.join(ASSETS_DIR, jobId, 'brand-name.txt');
  await fs.writeFile(textFile, safeBrandName(siteTitle), 'utf8');
  const fontFile = process.env.BRAND_FONT_FILE ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const filter = [
    `[0:v]drawbox=x=0:y=ih-${cardHeight}:w=iw:h=${cardHeight}:color=0x100c20@0.82:t=fill:enable='gte(t,${start.toFixed(3)})'[base]`,
    `[1:v]scale=${iconSize}:${iconSize}:force_original_aspect_ratio=decrease[mark]`,
    `[base][mark]overlay=x=${padding}:y=H-${cardHeight}+(${cardHeight}-h)/2:enable='between(t,${start.toFixed(3)},${seconds.toFixed(3)})'[withmark]`,
    `[withmark]drawtext=fontfile=${fontFile}:textfile=${textFile}:fontcolor=white:fontsize=${fontSize}:x=${padding + iconSize + Math.round(padding * 0.7)}:y=h-${cardHeight}+((${cardHeight}-text_h)/2):enable='between(t,${start.toFixed(3)},${seconds.toFixed(3)})'[v]`,
  ].join(';');
  await execFileAsync('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', source, '-loop', '1', '-i', iconPath,
    '-filter_complex', filter, '-map', '[v]', '-map', '0:a?', '-t', seconds.toFixed(3),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', output,
  ], { timeout: 10 * 60_000, maxBuffer: 8 * 1024 * 1024 });
  await duration(output);
}
