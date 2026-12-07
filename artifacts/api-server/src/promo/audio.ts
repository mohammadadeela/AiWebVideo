import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { parseSilences, type Silence } from './beats.js';

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';
export const RATE = 44100;

export interface Stereo { left: Float32Array; right: Float32Array }

export function encodeWav({ left, right }: Stereo): Buffer {
  const frames = left.length;
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + frames * 4, 4); buffer.write('WAVE', 8);
  buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(RATE, 24); buffer.writeUInt32LE(RATE * 4, 28); buffer.writeUInt16LE(4, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
  }
  return buffer;
}

/** Read a 16-bit stereo 44.1 kHz WAV (the format `prepareVoice` writes). */
export function decodeWav(buffer: Buffer): Stereo {
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === 'data') {
      const frames = Math.floor(Math.min(size, buffer.length - offset - 8) / 4);
      const left = new Float32Array(frames), right = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        left[i] = buffer.readInt16LE(offset + 8 + i * 4) / 32768;
        right[i] = buffer.readInt16LE(offset + 10 + i * 4) / 32768;
      }
      return { left, right };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('Not a WAV file with audio data');
}

const CHORDS = [[48, 52, 55, 59], [45, 48, 52, 55], [41, 45, 48, 52], [43, 47, 50, 52]]; // Cmaj7, Am7, Fmaj7, G6
const BEAT = 0.6; // 100 BPM
const BAR = BEAT * 4;
const CHORD_SECONDS = BAR * 2;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function random(seed: number) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}

/**
 * Original music made from sine waves and noise, so there is nothing to license. Layers enter one by one (pad,
 * bells, plucked arpeggio and bass, hats, kick), the rhythm stops a bar before the end and the last chord rings out.
 * `cuts` are the scene changes: each gets a soft whoosh so the picture and the sound move together.
 */
export function makeMusic(seconds: number, cuts: number[] = []): Stereo {
  const total = Math.ceil(seconds * RATE);
  const dryL = new Float32Array(total), dryR = new Float32Array(total); // kick, bass, hats: no reverb
  const wetL = new Float32Array(total), wetR = new Float32Array(total); // pad, bells, arpeggio: into the reverb
  const long = seconds >= 60;
  const enter = long ? { rhythm: BAR * 2, hats: BAR * 4, kick: BAR * 6 } : { rhythm: BAR, hats: BAR * 3, kick: BAR * 5 };
  const stop = Math.max(BAR, Math.floor((seconds - 2.6) / BAR) * BAR);
  const chordAt = (t: number) => (t >= stop ? CHORDS[0] : CHORDS[Math.floor(t / CHORD_SECONDS) % CHORDS.length]);
  const add = (L: Float32Array, R: Float32Array, start: number, length: number, pan: number, voice: (t: number) => number) => {
    const from = Math.max(0, Math.floor(start * RATE)), to = Math.min(total, Math.floor((start + length) * RATE));
    const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = from; i < to; i++) { const v = voice((i - from) / RATE); L[i] += v * gl; R[i] += v * gr; }
  };

  // Pad: every chord, three slightly detuned sines per note, slow attack, tails overlap the next chord.
  for (let start = 0; start < seconds; start += CHORD_SECONDS) {
    const chord = chordAt(start + 0.01);
    const hold = Math.min(CHORD_SECONDS, seconds - start);
    // Most phone speakers play little below 200 Hz, so the pad lives an octave up and the low root stays quiet.
    const notes: Array<[number, number]> = [[chord[0] - 12, 0.3], [chord[0], 0.55], [chord[1], 0.6], [chord[2], 0.7], [chord[3], 0.8], [chord[0] + 12, 1], [chord[1] + 12, 0.9], [chord[2] + 12, 0.8], [chord[3] + 12, 0.6]];
    notes.forEach(([note, level], index) => {
      const f = hz(note);
      add(wetL, wetR, start, hold + 1.8, (index % 2 ? 0.35 : -0.35), (t) => {
        const env = Math.min(1, t / 1.2) * (t > hold ? Math.max(0, 1 - (t - hold) / 1.8) : 1);
        return env * 0.016 * level * (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.004 * t) + Math.sin(2 * Math.PI * f * 0.996 * t));
      });
    });
  }
  // Bells: a few bright notes in the opening, then one every bar or two.
  const rand = random(20261207);
  for (let t = 0.3; t < seconds - 2; t += t < 5 ? 0.45 + rand() * 0.5 : BAR * (1 + Math.floor(rand() * 2))) {
    const chord = chordAt(t), f = hz(chord[Math.floor(rand() * 4)] + 24);
    add(wetL, wetR, t, 2.2, rand() * 1.4 - 0.7, (x) => 0.045 * Math.exp(-x / 0.55) * (Math.sin(2 * Math.PI * f * x) + 0.3 * Math.sin(4 * Math.PI * f * x)));
  }
  // Plucked arpeggio (eighth notes) and bass.
  const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
  for (let step = 0, t = enter.rhythm; t < stop; step++, t = enter.rhythm + step * (BEAT / 2)) {
    const f = hz(chordAt(t)[pattern[step % pattern.length]] + 12);
    add(wetL, wetR, t, 0.9, step % 2 ? 0.32 : -0.32, (x) => 0.1 * (Math.exp(-x / 0.18) * Math.sin(2 * Math.PI * f * x) + 0.4 * Math.exp(-x / 0.1) * Math.sin(4 * Math.PI * f * x)));
  }
  for (let t = enter.rhythm; t <= stop + 0.001; t += BAR) {
    const f = hz(chordAt(t)[0] - 12);
    const note = (length: number, amp: number) => (x: number) => amp * Math.min(1, x / 0.008) * Math.exp(-x / length) * (Math.sin(2 * Math.PI * f * x) + 0.5 * Math.sin(4 * Math.PI * f * x) + 0.2 * Math.sin(6 * Math.PI * f * x));
    add(dryL, dryR, t, 1.8, 0, note(t >= stop ? 0.9 : 0.5, 0.1));
    if (t < stop) add(dryL, dryR, t + BEAT * 2.5, 0.8, 0, note(0.22, 0.07));
  }
  // Hats and kick.
  const noise = random(99);
  for (let step = 0, t = enter.hats; t < stop; step++, t = enter.hats + step * (BEAT / 2)) {
    let previous = 0;
    add(dryL, dryR, t, 0.12, 0.2, (x) => { const n = noise() * 2 - 1, high = n - previous; previous = n; return (step % 2 ? 0.045 : 0.026) * Math.exp(-x / 0.022) * high; });
  }
  for (let t = enter.kick; t <= stop + 0.001; t += BEAT * 2) {
    add(dryL, dryR, t, 0.5, 0, (x) => 0.2 * Math.exp(-x / 0.17) * Math.sin(2 * Math.PI * (45 * x + 90 * 0.035 * (1 - Math.exp(-x / 0.035)))));
  }
  // A soft whoosh into every scene change.
  for (const cut of cuts) {
    if (cut < 0.5 || cut > seconds - 1) continue;
    let low = 0;
    add(wetL, wetR, cut - 0.45, 0.9, 0, (x) => {
      const env = x < 0.45 ? (x / 0.45) ** 2 : Math.exp(-(x - 0.45) / 0.14);
      low += (0.04 + 0.5 * Math.min(1, x / 0.45)) * ((noise() * 2 - 1) - low);
      return 0.07 * env * low;
    });
  }
  // Reverb: four damped comb filters and two all-pass filters per side.
  const reverb = (input: Float32Array, shift: number) => {
    const out = new Float32Array(total);
    for (const delay of [1557, 1617, 1491, 1422]) {
      const size = delay + shift, line = new Float32Array(size);
      let position = 0, damp = 0;
      for (let i = 0; i < total; i++) {
        const y = line[position];
        damp = y * 0.8 + damp * 0.2;
        line[position] = input[i] + damp * 0.84;
        out[i] += y * 0.25;
        position = (position + 1) % size;
      }
    }
    for (const delay of [225, 556]) {
      const size = delay + shift, line = new Float32Array(size);
      let position = 0;
      for (let i = 0; i < total; i++) {
        const buffered = line[position], x = out[i];
        line[position] = x + buffered * 0.5;
        out[i] = buffered - x * 0.5;
        position = (position + 1) % size;
      }
    }
    return out;
  };
  const tailL = reverb(wetL, 0), tailR = reverb(wetR, 23);
  const left = new Float32Array(total), right = new Float32Array(total);
  let peak = 0;
  for (let i = 0; i < total; i++) {
    const t = i / RATE;
    const fade = Math.min(1, t / 1.2) * Math.min(1, Math.max(0, (seconds - t) / 3.0));
    left[i] = (dryL[i] + wetL[i] * 0.74 + tailL[i] * 0.5) * fade;
    right[i] = (dryR[i] + wetR[i] * 0.74 + tailR[i] * 0.5) * fade;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const gain = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < total; i++) { left[i] *= gain; right[i] *= gain; }
  return { left, right };
}

/** Even out a voice clip, cut the silence around it, and bring it to the working format. Returns its length. */
export async function prepareVoice(input: string, output: string): Promise<number> {
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02';
  await run(FFMPEG, ['-v', 'error', '-y', '-i', input, '-af', `${trim},areverse,${trim},areverse,loudnorm=I=-16:TP=-1.5:LRA=11`, '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s16le', output]);
  const { left } = decodeWav(await fs.readFile(output));
  return left.length / RATE;
}

export async function detectSilences(file: string): Promise<Silence[]> {
  const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-af', 'silencedetect=noise=-35dB:d=0.1', '-f', 'null', '-']);
  return parseSilences(stderr);
}

/**
 * Put every voice clip at its exact sample position. Doing this with array offsets (and not with a chain of delay
 * and pad filters) is what keeps sound and picture together to the last scene.
 */
export async function placeVoices(clips: Array<{ file: string; at: number }>, seconds: number, output: string): Promise<void> {
  const total = Math.ceil(seconds * RATE);
  const left = new Float32Array(total), right = new Float32Array(total);
  for (const clip of clips) {
    const audio = decodeWav(await fs.readFile(clip.file));
    const start = Math.round(clip.at * RATE);
    for (let i = 0; i < audio.left.length && start + i < total; i++) { left[start + i] += audio.left[i]; right[start + i] += audio.right[i]; }
  }
  await fs.writeFile(output, encodeWav({ left, right }));
}

/** Music under the voice (it ducks while the narrator speaks), at broadcast loudness, exactly as long as the picture. */
export async function mixDown(input: { voice?: string; music: string; output: string; seconds: number }): Promise<void> {
  const length = input.seconds.toFixed(3);
  if (!input.voice) {
    await run(FFMPEG, ['-v', 'error', '-y', '-i', input.music, '-af', `loudnorm=I=-17:TP=-1.5:LRA=11,apad,atrim=0:${length}`, '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s16le', input.output]);
    return;
  }
  const graph = '[0:a]asplit=2[v][sc];[1:a]volume=0.55[m];[m][sc]sidechaincompress=threshold=0.04:ratio=8:attack=20:release=400[d];'
    + `[v][d]amix=inputs=2:duration=longest:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad,atrim=0:${length}[out]`;
  await run(FFMPEG, ['-v', 'error', '-y', '-i', input.voice, '-i', input.music, '-filter_complex', graph, '-map', '[out]', '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s16le', input.output]);
}

/** Join the scene files and add the sound. `crf` 23 is the delivery size; scene files themselves stay untouched. */
export async function assemble(sceneFiles: string[], mix: string, output: string, crf = 23): Promise<void> {
  const list = `${output}.txt`;
  await fs.writeFile(list, sceneFiles.map((file) => `file '${path.resolve(file).replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
  const temp = `${output}.${process.pid}.tmp.mp4`;
  try {
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', mix, '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-crf', String(crf), '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', temp], { maxBuffer: 16 * 1024 * 1024 });
    await fs.rename(temp, output);
  } finally {
    await fs.rm(temp, { force: true });
    await fs.rm(list, { force: true });
  }
}
