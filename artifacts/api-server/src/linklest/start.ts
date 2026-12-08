import { normalizeMedia, normalizeSite } from './tools.js';
import type { LinklestPricing } from './pricing.js';
import type { MediaCard, SiteCard, VideoFormat } from './cards.js';

/**
 * The chat box set to a tool (Create image, Redesign a room, 3D render, Voiceover, Build a website) gets its card
 * drawn at once. No AI turn is needed to fill a card from choices the person just made, so nothing is charged,
 * nothing waits and nothing can be misread. The card is the same draft the AI would have planned, with the same
 * server-owned price, and it is made on the usual endpoint (the press on the box's button, which carries the price,
 * is the confirmation).
 */
export type StartTool = 'image' | 'room' | 'render' | 'voice' | 'site';

export interface StartInput {
  tool: StartTool;
  /** Image: what to make. Room and render: notes. Voice: the words to say. Site: the brief. */
  prompt: string;
  /** Image: the look. Room: the style. Render: the view and the light. Voice: the delivery. Site: the visual direction. */
  style: string;
  format?: VideoFormat;
  kind?: 'website' | 'app';
  title: string;
  language: string;
  /** How many photos (JPG, PNG, WebP) came with the request. */
  photos: number;
}

export type StartPlan =
  | { ok: true; card: MediaCard | SiteCard; /** The person's message, as it shows in the chat. */ text: string; /** What the AI is told happened, for later turns. */ note: string }
  | { ok: false; error: 'prompt' | 'photo' };

const clean = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max);
const sentence = (value: string) => (/[.!?…]$/.test(value) ? value : `${value}.`);

/** The first words of a brief as a name: "A booking app for my barber shop in Jerusalem" → "Booking app for my barber shop". */
export function titleFrom(text: string, fallback: string): string {
  // The first clause, without a leading "a" or "the", and never ending on a word that needs another after it.
  const clause = clean(text, 200).split(/[:.;!?\n]| - /)[0] ?? '';
  const words = clause.split(' ').filter(Boolean);
  if (/^(a|an|the)$/i.test(words[0] ?? '') && words.length > 2) words.shift();
  const kept = words.slice(0, 6);
  while (kept.length > 2 && /^(a|an|the|as|of|with|and|or|in|on|at|for|to|from|by|that|is|are|my|our|your)$/i.test(kept[kept.length - 1].replace(/[,]+$/, ''))) kept.pop();
  if (!kept.length) return fallback;
  const short = kept.join(' ').replace(/[,.;:!?]+$/, '');
  const named = short.charAt(0).toUpperCase() + short.slice(1);
  return named.length > 60 ? `${named.slice(0, 57).trimEnd()}…` : named;
}

export function planStart(input: StartInput, pricing: LinklestPricing): StartPlan {
  const prompt = clean(input.prompt, 3000);
  const style = clean(input.style, 160);
  switch (input.tool) {
    case 'image': {
      if (!prompt) return { ok: false, error: 'prompt' };
      const card = normalizeMedia('image', { title: clean(input.title, 80) || titleFrom(prompt, 'Image'), prompt: style ? `${sentence(prompt)} Style: ${style}.` : prompt, format: input.format ?? '1:1' }, pricing);
      return { ok: true, card, text: `Create an image: ${prompt}${style ? ` (${style})` : ''}`, note: `[An image card was prepared from the person's own choices: "${card.prompt}", ${card.format}. It is made from the card, by their own press, never by you.]` };
    }
    case 'room': {
      if (input.photos < 1) return { ok: false, error: 'photo' };
      const look = style || 'warm minimal';
      const card = normalizeMedia('room', { title: clean(input.title, 80) || `Room redesign: ${look}`, style: look, prompt, format: input.format ?? '16:9' }, pricing);
      return { ok: true, card, text: `Redesign this room: ${look}${prompt ? `. ${prompt}` : ''}`, note: `[A room redesign card was prepared from the person's photo and choices: style "${look}". It is made from the card, by their own press, never by you.]` };
    }
    case 'render': {
      if (input.photos < 1) return { ok: false, error: 'photo' };
      const direction = [
        'Photorealistic 3D architectural render of the attached drawing.',
        'Follow the drawing as the exact layout: the same walls, rooms, doors, windows and proportions.',
        style ? sentence(style) : '',
        prompt ? sentence(prompt) : '',
      ].filter(Boolean).join(' ');
      const card = normalizeMedia('image', { title: clean(input.title, 80) || '3D render', prompt: direction, format: input.format ?? '16:9' }, pricing);
      return { ok: true, card, text: `Turn my drawing into a photorealistic 3D render${style ? `: ${style}` : ''}${prompt ? `. ${prompt}` : ''}`, note: '[A 3D render card was prepared from the person\'s drawing and choices. It is made from the card, by their own press, never by you.]' };
    }
    case 'voice': {
      if (!prompt) return { ok: false, error: 'prompt' };
      const card = normalizeMedia('voice', { title: clean(input.title, 80) || 'Voiceover', script: prompt, style, language: clean(input.language, 10) }, pricing);
      if (!card.prompt) return { ok: false, error: 'prompt' };
      return { ok: true, card, text: `Make a voiceover${style ? ` (${style})` : ''}: ${card.prompt}`, note: '[A voiceover card with the person\'s own script was prepared from their own words. It is made from the card, by their own press, never by you.]' };
    }
    case 'site': {
      if (!prompt) return { ok: false, error: 'prompt' };
      const kind = input.kind === 'app' ? 'app' : 'website';
      const card = normalizeSite({ kind, title: clean(input.title, 80) || titleFrom(prompt, kind === 'app' ? 'App' : 'Website'), brief: prompt, style, language: clean(input.language, 10) }, pricing);
      return { ok: true, card, text: `Build ${kind === 'app' ? 'an app' : 'a website'}: ${prompt}${style ? ` (${style})` : ''}`, note: `[A ${kind} card was prepared from the person's brief. It is built from the card, by their own press, never by you.]` };
    }
  }
}
