import type { Time } from './types.js';

/**
 * Timing comes from the narration, never from guesses. A scene's sentences are split into clauses; each clause
 * gets a start time (a "beat") taken from the real pauses in the voice recording, and every visual event is
 * anchored to a beat. Without a recording (a silent preview) the beats are estimated from the length of the words.
 */

/** Split a sentence where a narrator breathes: at commas, semicolons, dashes and before "and". */
export function splitClauses(sentence: string): string[] {
  const text = sentence.replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const count = (part: string) => part.split(' ').length;
  // A clause of one or two words is not worth a cue of its own: it stays with its neighbour.
  const join = (parts: string[]) => {
    const merged: string[] = [];
    for (const part of parts) {
      if (merged.length > 0 && (count(part) < 3 || count(merged[merged.length - 1]) < 3)) merged[merged.length - 1] += ` ${part}`;
      else merged.push(part);
    }
    return merged;
  };
  const pieces = text.split(/(?<=[,;:])\s+|\s+[–—]\s+/).map((part) => part.trim()).filter(Boolean);
  return join(pieces.flatMap((piece) => join(piece.split(/\s+(?=and\s)/i))));
}

export function splitSentences(text: string): string[] {
  return text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"'“])/).map((part) => part.trim()).filter(Boolean);
}

export function toNarration(text: string): string[][] {
  return splitSentences(text).map(splitClauses).filter((clauses) => clauses.length > 0);
}

/** A calm brand-film pace: about 2.5 words a second, a breath after each sentence. */
export function estimateSpeechSeconds(narration: string[][]): number {
  const words = narration.flat().join(' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1.6, words / 2.5 + narration.length * 0.28);
}

export interface Silence { start: number; end: number; duration: number }

/** Read `silencedetect` lines from ffmpeg's log. */
export function parseSilences(log: string): Silence[] {
  const silences: Silence[] = [];
  let start: number | null = null;
  for (const line of log.split('\n')) {
    const began = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (began) { start = Math.max(0, parseFloat(began[1])); continue; }
    const ended = /silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/.exec(line);
    if (ended && start !== null) {
      silences.push({ start, end: parseFloat(ended[1]), duration: parseFloat(ended[2]) });
      start = null;
    }
  }
  return silences;
}

function expectedStarts(clauses: string[], duration: number): number[] {
  const cumulative = [0];
  for (const clause of clauses) cumulative.push(cumulative[cumulative.length - 1] + clause.length + 2);
  const total = cumulative[cumulative.length - 1] || 1;
  return clauses.slice(1).map((_, index) => (duration * 0.97 * cumulative[index + 1]) / total);
}

/** Beats when there is no recording: each clause starts after its share of the characters. */
export function estimateBeats(narration: string[][], duration: number): number[] {
  const clauses = narration.flat();
  if (clauses.length === 0) return [0];
  return [0, ...expectedStarts(clauses, duration).map((value) => Math.round(value * 1000) / 1000)];
}

/**
 * Choose which pauses in the recording are the clause boundaries. A pause is a good boundary when it ends near
 * where the clause is expected to start (by share of characters) and when it is long; sentence starts expect a
 * longer pause than clause starts. Solved exactly with a small dynamic program over (boundary, pause) pairs.
 */
export function pickBeats(narration: string[][], duration: number, silences: Silence[]): number[] {
  const clauses = narration.flat();
  const sentenceStart: boolean[] = [];
  for (const sentence of narration) sentence.forEach((_, index) => sentenceStart.push(index === 0));
  const boundaries = clauses.length - 1;
  if (boundaries <= 0) return [0];
  const expected = expectedStarts(clauses, duration);
  const pauses = silences.filter((s) => s.start > 0.3 && s.end < duration - 0.3 && s.duration >= 0.1);
  if (boundaries > pauses.length) return [0, ...expected.map((value) => Math.round(value * 1000) / 1000)];

  const cost = (k: number, j: number) => {
    const pause = pauses[j];
    let value = ((pause.end - expected[k]) / 1.1) ** 2 - (sentenceStart[k + 1] ? 4.0 : 2.0) * pause.duration;
    if (sentenceStart[k + 1] && pause.duration < 0.3) value += 1.5;
    return value;
  };
  const dp: number[][] = Array.from({ length: boundaries }, () => new Array<number>(pauses.length).fill(Infinity));
  const back: number[][] = Array.from({ length: boundaries }, () => new Array<number>(pauses.length).fill(-1));
  for (let j = 0; j < pauses.length; j++) dp[0][j] = cost(0, j);
  for (let k = 1; k < boundaries; k++) {
    let best = Infinity, bestJ = -1;
    for (let j = 0; j < pauses.length; j++) {
      if (j > 0 && dp[k - 1][j - 1] < best) { best = dp[k - 1][j - 1]; bestJ = j - 1; }
      if (best < Infinity) { dp[k][j] = best + cost(k, j); back[k][j] = bestJ; }
    }
  }
  let j = 0;
  for (let index = 1; index < pauses.length; index++) if (dp[boundaries - 1][index] < dp[boundaries - 1][j]) j = index;
  if (!Number.isFinite(dp[boundaries - 1][j])) return [0, ...expected.map((value) => Math.round(value * 1000) / 1000)];
  const chosen: number[] = [];
  for (let k = boundaries - 1; k >= 0; k--) { chosen.push(j); j = back[k][j]; }
  chosen.reverse();
  return [0, ...chosen.map((index) => Math.round(pauses[index].end * 1000) / 1000)];
}

/**
 * Turn a cue into seconds inside the scene. `beats` are relative to the start of the voice, which itself starts
 * `voiceAt` seconds into the scene. A cue past the last clause resolves to the end of the scene.
 */
export function resolveTime(value: Time, beats: number[], duration: number, voiceAt: number): number {
  if (typeof value === 'number') return value;
  const match = /^\s*(?:T\((\d+)\)|(end)|(\d+(?:\.\d+)?))\s*(?:([+-])\s*(\d+(?:\.\d+)?))?\s*$/.exec(value);
  if (!match) throw new Error(`Bad time cue: ${value}`);
  let base: number;
  if (match[1] !== undefined) {
    const index = Number(match[1]);
    base = index < beats.length ? voiceAt + beats[index] : duration;
  } else if (match[2]) base = duration;
  else base = Number(match[3]);
  if (match[4]) base += (match[4] === '-' ? -1 : 1) * Number(match[5]);
  return Math.round(Math.min(duration + 5, Math.max(0, base)) * 1000) / 1000;
}
