import * as fs from 'node:fs/promises';
import { modelFor } from '../config/ai-models.js';
import { geminiDownload, interactionOutput, runInteraction, type Interaction } from './gemini-rest.js';

/**
 * One AI video clip from Gemini Omni Flash (gemini-omni-1.1-flash), through the Interactions API.
 * Omni returns 3–10 s per call, in 16:9 or 9:16, at 360p/720p natively (1080p and 4k are provider upscales).
 * Length is steered by the prompt; the renderer trims every clip to its exact delivery length afterwards.
 */

export type OmniAspect = '16:9' | '9:16';
export type OmniResolution = '720p' | '1080p' | '4k';

/** Provider list price per generated second, USD (Omni video output $17.50 / 1M tokens; 5,792 tok/s at 720p, 8,688 at 1080p). */
export const OMNI_COST_PER_SECOND_USD: Record<OmniResolution, number> = {
  '720p': Number(process.env.OMNI_COST_720P_USD ?? 0.102),
  '1080p': Number(process.env.OMNI_COST_1080P_USD ?? 0.153),
  // Not published separately; tracked conservatively at twice the 1080p rate until Google lists it.
  '4k': Number(process.env.OMNI_COST_4K_USD ?? 0.306),
};

export const OMNI_MAX_CLIP_SECONDS = 10;
export const OMNI_MIN_CLIP_SECONDS = 3;

export interface OmniClipRequest {
  prompt: string;
  aspectRatio: OmniAspect;
  resolution: OmniResolution;
  /** JPEG images. With `imageMode: 'first_frame'` the first one opens the shot; with 'reference' up to 3 keep identity. */
  images?: Buffer[];
  imageMode?: 'first_frame' | 'reference';
  /** Seconds this clip should last (3–10). Steers the prompt; Omni has no duration field. */
  seconds?: number;
  model?: string;
}

export function omniClipSeconds(seconds: number | undefined): number {
  const value = Math.round(Number(seconds) || 8);
  return Math.max(OMNI_MIN_CLIP_SECONDS, Math.min(OMNI_MAX_CLIP_SECONDS, value));
}

/** The exact JSON body sent to POST /v1beta/interactions. Pure, so it is unit-tested. */
export function buildOmniRequest(request: OmniClipRequest): Record<string, unknown> {
  const images = (request.images ?? []).filter((image) => image?.length);
  const mode = request.imageMode ?? 'first_frame';
  const usable = mode === 'reference' ? images.slice(0, 3) : images.slice(0, 1);
  const seconds = omniClipSeconds(request.seconds);
  const text = `${request.prompt.trim()}\n\nLength: one continuous ${seconds}-second shot.`;
  const task = usable.length ? (mode === 'reference' ? 'reference_to_video' : 'image_to_video') : 'text_to_video';
  const input = usable.length
    ? [
        { type: 'text', text },
        ...usable.map((image) => ({ type: 'image', mime_type: 'image/jpeg', data: image.toString('base64') })),
      ]
    : text;
  return {
    model: request.model ?? modelFor('video'),
    input,
    response_format: { type: 'video', aspect_ratio: request.aspectRatio, resolution: request.resolution },
    generation_config: { video_config: { task } },
  };
}

export interface OmniClipResult {
  interactionId: string;
  model: string;
  bytes: number;
}

/** Generate one clip and write it to `outputPath`. Submits exactly one paid generation; never retries it. */
export async function generateOmniClip(request: OmniClipRequest, outputPath: string, options: {
  timeoutMs: number;
  pollMs?: number;
  onWaiting?: (elapsedSeconds: number) => void;
  shouldCancel?: () => Promise<boolean>;
}): Promise<OmniClipResult> {
  const body = buildOmniRequest(request);
  const interaction: Interaction = await runInteraction(body, {
    timeoutMs: options.timeoutMs,
    pollMs: options.pollMs,
    onWaiting: options.onWaiting,
    shouldCancel: options.shouldCancel,
  });
  const video = interactionOutput(interaction, 'video');
  if (!video) throw new Error('Gemini Omni returned no video.');
  let data: Buffer;
  if (video.data) {
    data = Buffer.from(video.data, 'base64');
  } else {
    let lastError: unknown;
    data = Buffer.alloc(0);
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        data = await geminiDownload(video.uri!, { timeoutMs: 180_000 });
        if (data.length) break;
      } catch (error) {
        lastError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 3_000));
    }
    if (!data.length) throw lastError instanceof Error ? lastError : new Error('Could not download the generated video.');
  }
  await fs.writeFile(outputPath, data);
  return { interactionId: interaction.id, model: String(body.model), bytes: data.length };
}
