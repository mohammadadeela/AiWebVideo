import { GoogleGenAI } from '@google/genai';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ASSETS_DIR } from './capture.js';
import { GEMINI_COST_CATALOG, recordGenerationCost, recordGeminiTextUsage } from './costs.js';
import { runQueuedProviderCall } from './provider-queue.js';
import { interactionOutput, runInteraction } from './gemini-rest.js';
import { modelFor } from '../config/ai-models.js';

const execFileAsync = promisify(execFile);

let _client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
  if (!_client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY environment variable is not set.');
    _client = new GoogleGenAI({ apiKey });
  }
  return _client;
}

/** Reuses the same text model as storyboard planning — this is a plain text-generation call, not a TTS call. */
export function scriptModelName() {
  return modelFor('planner');
}
export function ttsModelName() {
  return modelFor('tts');
}
const TTS_VOICE = process.env.GEMINI_TTS_VOICE?.trim() || 'Kore';

export interface NarrationLanguage { code: string; label: string; }

// Explicit-request detection first ("make it in French"), then the captured
// page's own <html lang> attribute, then English. This is intentionally a
// short, practical list, not a general-purpose language detector — Gemini's
// TTS model auto-detects pronunciation from the script text itself, so the
// only thing this decides is what language the SCRIPT gets written in.
const LANGUAGE_KEYWORDS: Array<{ code: string; label: string; patterns: RegExp[] }> = [
  { code: 'ar', label: 'Arabic', patterns: [/\barabic\b/i, /بالعربي/i, /باللغة العربية/i, /عربي/i] },
  { code: 'en', label: 'English', patterns: [/\benglish\b/i, /بالانجليزي/i, /بالإنجليزية/i] },
  { code: 'fr', label: 'French', patterns: [/\bfrench\b/i, /français/i] },
  { code: 'es', label: 'Spanish', patterns: [/\bspanish\b/i, /español/i] },
  { code: 'de', label: 'German', patterns: [/\bgerman\b/i, /deutsch/i] },
  { code: 'it', label: 'Italian', patterns: [/\bitalian\b/i] },
  { code: 'tr', label: 'Turkish', patterns: [/\bturkish\b/i, /türkçe/i] },
  { code: 'hi', label: 'Hindi', patterns: [/\bhindi\b/i] },
  { code: 'ur', label: 'Urdu', patterns: [/\burdu\b/i] },
  { code: 'pt', label: 'Portuguese', patterns: [/\bportuguese\b/i] },
  { code: 'ru', label: 'Russian', patterns: [/\brussian\b/i] },
  { code: 'zh', label: 'Chinese', patterns: [/\bchinese\b/i, /mandarin/i] },
  { code: 'ja', label: 'Japanese', patterns: [/\bjapanese\b/i] },
  { code: 'ko', label: 'Korean', patterns: [/\bkorean\b/i] },
];

const LATIN_STOPWORDS: Array<{ code: string; words: string[] }> = [
  { code: 'fr', words: ['le', 'la', 'les', 'des', 'une', 'un', 'et', 'pour', 'avec', 'dans', 'est', 'une', 'sur', 'vous', 'nous', 'votre'] },
  { code: 'es', words: ['el', 'la', 'los', 'las', 'una', 'un', 'para', 'con', 'que', 'por', 'del', 'esta', 'como', 'muy', 'nuestro'] },
  { code: 'de', words: ['der', 'die', 'das', 'und', 'ein', 'eine', 'mit', 'für', 'ist', 'nicht', 'auf', 'wir', 'sie', 'ihr'] },
  { code: 'it', words: ['il', 'lo', 'gli', 'una', 'per', 'con', 'che', 'del', 'della', 'sono', 'questo', 'nel', 'molto'] },
  { code: 'pt', words: ['os', 'as', 'uma', 'para', 'com', 'que', 'não', 'você', 'muito', 'nosso', 'está', 'mais'] },
  { code: 'tr', words: ['bir', 've', 'için', 'ile', 'bu', 'çok', 'gibi', 'daha', 'olan', 'bizim'] },
];

/**
 * Detects the language a customer wrote their brief in from its script (and, for
 * Latin scripts, common function words). Returns null when the text is English or
 * too short/ambiguous — callers then fall back to English.
 */
export function detectBriefLanguage(text: string | null | undefined): NarrationLanguage | null {
  const brief = (text ?? '').trim();
  if (brief.length < 3) return null;
  const counts: Record<string, number> = { arabic: 0, urdu: 0, cyrillic: 0, devanagari: 0, hangul: 0, kana: 0, han: 0 };
  for (const char of brief) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x0600 && code <= 0x06ff) {
      counts.arabic += 1;
      if ([0x0679, 0x0688, 0x0691, 0x06ba, 0x06be, 0x06c1, 0x06d2].includes(code)) counts.urdu += 1;
    } else if (code >= 0x0400 && code <= 0x04ff) counts.cyrillic += 1;
    else if (code >= 0x0900 && code <= 0x097f) counts.devanagari += 1;
    else if ((code >= 0xac00 && code <= 0xd7af) || (code >= 0x1100 && code <= 0x11ff)) counts.hangul += 1;
    else if (code >= 0x3040 && code <= 0x30ff) counts.kana += 1;
    else if (code >= 0x4e00 && code <= 0x9fff) counts.han += 1;
  }
  const scripts: Array<[string, number]> = [
    ['arabic', counts.arabic], ['cyrillic', counts.cyrillic], ['devanagari', counts.devanagari],
    ['hangul', counts.hangul], ['kana', counts.kana], ['han', counts.han],
  ];
  const [dominant, total] = scripts.sort((a, b) => b[1] - a[1])[0];
  if (total >= 3) {
    if (dominant === 'arabic') return counts.urdu >= 2 ? { code: 'ur', label: 'Urdu' } : { code: 'ar', label: 'Arabic' };
    if (dominant === 'cyrillic') return { code: 'ru', label: 'Russian' };
    if (dominant === 'devanagari') return { code: 'hi', label: 'Hindi' };
    if (dominant === 'hangul') return { code: 'ko', label: 'Korean' };
    if (dominant === 'kana' || (dominant === 'han' && counts.kana > 0)) return { code: 'ja', label: 'Japanese' };
    if (dominant === 'han') return { code: 'zh', label: 'Chinese' };
  }
  const tokens = brief.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  if (tokens.length < 3) return null;
  if (/[ğşıİ]/i.test(brief)) return { code: 'tr', label: 'Turkish' };
  const scored = LATIN_STOPWORDS.map(({ code, words }) => ({
    code,
    hits: tokens.filter((token) => words.includes(token)).length,
  })).sort((a, b) => b.hits - a.hits);
  const englishHits = tokens.filter((token) => ['the', 'and', 'for', 'with', 'your', 'you', 'is', 'of', 'to', 'in', 'a'].includes(token)).length;
  if (scored[0].hits >= 2 && scored[0].hits > englishHits) {
    const entry = LANGUAGE_KEYWORDS.find((item) => item.code === scored[0].code);
    if (entry) return { code: entry.code, label: entry.label };
  }
  return null;
}

export function resolveNarrationLanguage(creativeBrief: string | null | undefined, htmlLang: string | null | undefined, explicitCode?: string | null): NarrationLanguage {
  const requested = (explicitCode ?? '').trim().toLowerCase();
  if (requested && requested !== 'auto') {
    const selected = LANGUAGE_KEYWORDS.find((entry) => entry.code === requested);
    if (selected) return { code: selected.code, label: selected.label };
  }
  const brief = creativeBrief ?? '';
  // "Make it in French" style requests always win over detection.
  for (const entry of LANGUAGE_KEYWORDS) {
    if (entry.patterns.some((pattern) => pattern.test(brief))) return { code: entry.code, label: entry.label };
  }
  // Otherwise speak the language the customer actually wrote in.
  const detected = detectBriefLanguage(brief);
  if (detected) return detected;
  const normalized = (htmlLang ?? '').trim().toLowerCase().split('-')[0];
  const byHtmlLang = LANGUAGE_KEYWORDS.find((entry) => entry.code === normalized);
  if (byHtmlLang) return { code: byHtmlLang.code, label: byHtmlLang.label };
  return { code: 'en', label: 'English' };
}

export interface VoiceoverScriptInput {
  jobId: string;
  siteTitle: string;
  concept: string;
  vibe: string;
  scenes: Array<{ shotDescription: string; sceneType?: string }>;
  targetDurationSeconds: number;
  language: NarrationLanguage;
  creativeBrief?: string | null;
  /**
   * 'custom' productions are the customer's own personal/creative video, not
   * a website ad — the script must not default to "marketing voiceover"
   * framing (a narrator pitching a product/price/CTA). Every other mode
   * keeps the exact original marketing-script prompt, unchanged.
   */
  mode?: string;
}

/**
 * Writes a short narration script sized to the video's real length, grounded
 * strictly in the storyboard's own scenes/concept — never inventing a claim,
 * price, or feature beyond what the scenes already describe.
 */
export async function generateVoiceoverScript(input: VoiceoverScriptInput): Promise<string> {
  const { siteTitle, concept, vibe, scenes, targetDurationSeconds, language, creativeBrief, mode } = input;
  // Leave real breathing room for punctuation and natural TTS delivery. The
  // previous 2.3 words/second target often produced audio longer than the
  // video, forcing an unnaturally fast final mix.
  const targetWords = Math.max(8, Math.round(targetDurationSeconds * 1.9));
  const sceneList = scenes.map((scene, index) => `${index + 1}. (${scene.sceneType ?? 'feature'}) ${scene.shotDescription}`).join('\n');

  const prompt = mode === 'custom'
    ? `Write the spoken audio for a ${targetDurationSeconds}-second personal AI-generated video in ${language.label} (${language.code}). This is the customer's own idea — NOT a website or product ad, so do not write third-person marketing copy or a sales pitch unless the idea itself is explicitly a product pitch.

THE CUSTOMER'S IDEA: ${siteTitle}
CONCEPT: ${concept}
MOOD: ${vibe}
${creativeBrief?.trim() ? `CUSTOMER NOTES: ${creativeBrief.trim()}\n` : ''}
SCENES THE AUDIO WILL PLAY OVER, IN ORDER:
${sceneList}

RULES:
- Target length: about ${targetWords} words total — this must fit naturally inside ${targetDurationSeconds} seconds spoken at a natural, unhurried pace. Being a little under is safer than running over.
- Write ONLY in ${language.label}. Do not mix languages.
- If the idea describes two or more people talking or a conversation, write natural back-and-forth dialogue. Label each line with who says it (e.g. "Friend 1:", "Friend 2:", or names/roles implied by the idea) so a narrator reading it aloud can shift tone between speakers. Keep lines short and conversational, the way real people actually talk.
- If the idea describes a single person speaking (a testimonial, a narrator, someone explaining something), write it as natural first-person speech in their voice.
- If the idea has no people talking at all (e.g. a pure visual/product concept), write a short mood-matched narration or leave it minimal — do not force in a marketing pitch that wasn't asked for.
- Stay true to the customer's idea and the scene descriptions above. Do not invent unrelated claims, prices, or a call to action unless the idea itself asks for one.
- Return ONLY the spoken script text (with speaker labels only if there is dialogue) — no scene numbers, no stage directions beyond speaker labels, no markdown.`
    : `Write a short marketing voiceover script in ${language.label} (${language.code}) for a ${targetDurationSeconds}-second video about "${siteTitle}".

CONCEPT: ${concept}
MOOD: ${vibe}
${creativeBrief?.trim() ? `CUSTOMER NOTES: ${creativeBrief.trim()}\n` : ''}
SCENES THE VOICEOVER WILL PLAY OVER, IN ORDER:
${sceneList}

RULES:
- Target length: about ${targetWords} words total — this must fit naturally inside ${targetDurationSeconds} seconds spoken at a natural, unhurried pace. Being a little under is safer than running over.
- Write ONLY in ${language.label}. Do not mix languages.
- Ground every claim in the scenes/concept above. NEVER invent a feature, price, discount, guarantee, user count, or capability that isn't clearly implied by the scenes/concept.
- No generic filler ("in today's fast-paced world..."). Open with something concrete about this real site, move through 2-3 real highlights following the scene order, end with a simple, natural closing line — no fabricated CTA like a discount code or fake urgency.
- Return ONLY the spoken script text — no scene numbers, no stage directions, no quotation marks, no markdown.`;

  const client = getClient();
  const model = scriptModelName();
  const response = await runQueuedProviderCall({
    kind: 'storyboard',
    model,
    operation: 'voiceover_script',
    jobId: input.jobId,
    task: () => client.models.generateContent({
      model,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: { temperature: 0.65 },
    }),
  });
  await recordGeminiTextUsage(input.jobId, model, 'voiceover_script', response.usageMetadata);
  const text = (response.text ?? '').trim();
  if (!text) throw new Error(`Gemini script model "${model}" returned an empty voiceover script.`);
  return text;
}

export interface SynthesizedVoiceover { path: string; durationSeconds: number; }

/** Speaker labels ("Friend 1:", "Narrator:") are cues for us, not words to speak. 3.8 TTS reads text verbatim. */
export function ttsTranscript(script: string): string {
  return script
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[A-Z][\p{L}0-9 ]{0,24}|\p{L}[\p{L}0-9 ]{0,24})\s*:\s+/u, '').trim())
    .filter(Boolean)
    .join('\n');
}

/** The Interactions API body for Gemini 3.8 TTS: transcript only in `text`, delivery in speech_metadata. Pure. */
export function buildTtsRequest(script: string, mode?: string, model = ttsModelName(), voice = TTS_VOICE): Record<string, unknown> {
  const style = mode === 'custom'
    ? 'warm, natural and conversational, unhurried, with real pauses; shift tone slightly between speakers'
    : 'premium, confident brand voiceover: warm, clear, moderate unhurried pace, natural pauses';
  return {
    model,
    input: [{
      type: 'user_input',
      content: [{ type: 'text', text: mode === 'custom' ? ttsTranscript(script) : script.trim(), annotations: [{ type: 'speech_metadata', style }] }],
    }],
    // Raw 16-bit PCM at 24 kHz mono, converted to WAV below with ffmpeg.
    response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: 24000 },
    generation_config: { speech_config: [{ voice }] },
  };
}

/**
 * Turns a finished script into a narration audio file. This is intentionally
 * never allowed to fail the overall render — callers must catch and continue
 * with a silent/music-only master, surfacing the exact error as a note
 * rather than losing the whole production over a voice synthesis hiccup.
 */
export async function synthesizeVoiceover(jobId: string, script: string, label = 0, mode?: string): Promise<SynthesizedVoiceover> {
  const model = ttsModelName();
  const interaction = await runQueuedProviderCall({
    kind: 'tts',
    model,
    operation: 'voiceover_tts',
    jobId,
    task: () => runInteraction(buildTtsRequest(script, mode, model), { timeoutMs: 180_000, pollMs: 2_000 }),
  });
  const audio = interactionOutput(interaction, 'audio');
  if (!audio?.data) throw new Error(`Gemini TTS model "${model}" returned no audio.`);

  const dir = path.join(ASSETS_DIR, jobId);
  await fs.mkdir(dir, { recursive: true });
  const rawPath = path.join(dir, `narration-${label}.pcm`);
  const wavPath = path.join(dir, `narration-${label}.wav`);
  const bytes = Buffer.from(audio.data, 'base64');
  const isWav = bytes.subarray(0, 4).toString('ascii') === 'RIFF';
  await fs.writeFile(rawPath, bytes);
  try {
    // audio/l16 is headerless 16-bit PCM (24 kHz mono as requested); a WAV answer is read as-is.
    await execFileAsync('ffmpeg', [
      '-y', ...(isWav ? [] : ['-f', 's16le', '-ar', '24000', '-ac', '1']), '-i', rawPath,
      '-c:a', 'pcm_s16le', wavPath,
    ]);
  } finally {
    await fs.rm(rawPath, { force: true }).catch(() => {});
  }
  const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', wavPath]);
  const durationSeconds = Number(stdout.trim()) || 0;
  if (!(durationSeconds > 0)) throw new Error('Generated narration audio has no measurable duration.');
  await recordGenerationCost({
    jobId, provider: 'gemini', model, operation: 'voiceover_tts',
    quantity: durationSeconds, unit: 'audio_second', unitCostUsd: GEMINI_COST_CATALOG.ttsAudioSecond,
  });
  return { path: wavPath, durationSeconds };
}
