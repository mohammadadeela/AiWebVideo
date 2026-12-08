import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import { modelFor, tokenCostUsd } from '../config/ai-models.js';
import { saveImageFile } from '../lib/capture.js';
import { imageCostUsd, ttsCostPerSecondUsd } from '../lib/costs.js';
import { interactionOutput, runInteraction } from '../lib/gemini-rest.js';
import { buildTtsRequest } from '../lib/voiceover.js';
import type { MediaCard } from './cards.js';

/**
 * Making what a media card describes: one image (optionally from the chat's photos), a room redesign from a photo,
 * or a voiceover. Files are stored next to the chat's attachments; the caller charges before and refunds on failure.
 */
const execFileAsync = promisify(execFile);

/**
 * A voiceover leaves at broadcast level, not at whatever the model gave (measured live: peaks at -0.3 dB, no
 * headroom): rumble cut, loudness evened to -16 LUFS with peaks under -1.5 dB, so it sits right under any video and
 * sounds the same from one take to the next. Done by ffmpeg: no AI, no cost.
 */
export const VOICE_MASTER = 'highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:d=0.02';

export interface Reference { data: Buffer; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
export interface MadeMedia { outputs: MediaCard['outputs']; model: string; costUsd: number }

let client: GoogleGenAI | null = null;
function ai(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not configured.');
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

/** The instruction the image model receives (pure, tested). The person's words stay the creative contract. */
export function imageInstruction(card: Pick<MediaCard, 'kind' | 'prompt' | 'style'>, withReferences: boolean): string {
  if (card.kind === 'room') {
    return [
      `Redesign the space in the photo. Style: ${card.style || 'tasteful, modern'}.`,
      card.prompt,
      'Keep exactly: the room shape, walls, windows, doors, ceiling height, floor plan and the camera angle. Change only furniture, decor, colors, materials and lighting.',
      'Photorealistic, like a professional interior photograph. No text, no watermark, no people.',
    ].filter(Boolean).join('\n');
  }
  return [
    card.prompt,
    withReferences ? 'The attached images are the reference: keep the real product, building or layout exactly as shown (shape, proportions, colors, logo, printed text); a floor plan or sketch is the exact layout to build in 3D. Change only what the request asks.' : '',
    'One finished image. No random text, no watermark, no invented logos. Physically believable light and shadows.',
  ].filter(Boolean).join('\n');
}

/** One image from the image model: an instruction, up to three reference photos, a frame shape. */
export async function generateImage(instruction: string, references: Reference[], format: string, size: '1K' | '2K' = '2K'): Promise<{ data: Buffer; model: string; costUsd: number }> {
  const model = modelFor('image');
  const input: Array<{ type: 'image'; data: string; mime_type: string } | { type: 'text'; text: string }> = references.slice(0, 3).map((reference) => ({
    type: 'image' as const,
    data: reference.data.toString('base64'),
    mime_type: reference.mimeType,
  }));
  input.push({ type: 'text', text: instruction });
  const output = await ai().interactions.create({
    model,
    input,
    response_format: { type: 'image', aspect_ratio: format, image_size: size },
  } as never) as unknown as { output_image?: { data?: string } };
  const data = output.output_image?.data;
  if (!data) throw new Error('The image model returned no image.');
  const cost = imageCostUsd(model, references.slice(0, 3).length, instruction.length);
  return { data: Buffer.from(data, 'base64'), model, costUsd: size === '1K' ? cost * 0.75 : cost };
}

export async function makeImage(chatId: string, card: MediaCard, references: Reference[]): Promise<MadeMedia> {
  const model = modelFor('image');
  const input: Array<{ type: 'image'; data: string; mime_type: string } | { type: 'text'; text: string }> = references.slice(0, 3).map((reference) => ({
    type: 'image' as const,
    data: reference.data.toString('base64'),
    mime_type: reference.mimeType,
  }));
  input.push({ type: 'text', text: imageInstruction(card, references.length > 0) });
  const output = await ai().interactions.create({
    model,
    input,
    response_format: { type: 'image', aspect_ratio: card.format, image_size: '2K' },
  } as never) as unknown as { output_image?: { data?: string } };
  const data = output.output_image?.data;
  if (!data) throw new Error('The image model returned no image.');
  const url = await saveImageFile(chatId, `${card.kind}-${card.id.slice(0, 12)}-${Date.now()}.png`, Buffer.from(data, 'base64'));
  return { outputs: [{ type: 'image', url }], model, costUsd: imageCostUsd(model, references.slice(0, 3).length, imageInstruction(card, references.length > 0).length) };
}

export async function makeVoice(chatId: string, card: MediaCard): Promise<MadeMedia> {
  const model = modelFor('tts');
  const body = buildTtsRequest(card.prompt, undefined, model);
  if (card.style) {
    const content = ((body.input as Array<{ content: Array<{ annotations: Array<{ style: string }> }> }>)[0]).content[0];
    content.annotations = [{ ...content.annotations[0], style: `${card.style}; clear, natural pauses` }];
  }
  const interaction = await runInteraction(body, { timeoutMs: 120_000, pollMs: 1_500 });
  const audio = interactionOutput(interaction, 'audio');
  if (!audio?.data) throw new Error('The voice model returned no audio.');
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'linklest-voice-'));
  try {
    const raw = path.join(work, 'voice.raw');
    const out = path.join(work, 'voice.m4a');
    const bytes = Buffer.from(audio.data, 'base64');
    await fs.writeFile(raw, bytes);
    const isWav = bytes.subarray(0, 4).toString('ascii') === 'RIFF';
    await execFileAsync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...(isWav ? [] : ['-f', 's16le', '-ar', '24000', '-ac', '1']), '-i', raw, '-af', VOICE_MASTER, '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], { timeout: 60_000 });
    const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', out]);
    const seconds = Number(stdout.trim()) || 0;
    if (!(seconds > 0)) throw new Error('The voiceover has no sound.');
    const url = await saveImageFile(chatId, `voice-${card.id.slice(0, 12)}-${Date.now()}.m4a`, await fs.readFile(out));
    // Audio out at the TTS rate (25 tokens a second) plus the script in at the text rate.
    const costUsd = seconds * ttsCostPerSecondUsd(model) + tokenCostUsd(model, Math.ceil(card.prompt.length / 4), 0);
    return { outputs: [{ type: 'audio', url }], model, costUsd };
  } finally {
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
