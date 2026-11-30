import { createHmac, timingSafeEqual } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { modelFor, tokenCostUsd } from '../config/ai-models.js';
import { generateImage } from './media.js';
import { BUILDER_SYSTEM_PROMPT, EDITOR_SYSTEM_PROMPT } from './builder-prompt.js';

/**
 * Websites and apps from a description: the model writes whole files in a simple marked format (builder-prompt.ts),
 * we read them as they stream (so the person watches the build), keep only safe paths and file types, then fill the
 * photos the design asked for with the image model. Previews run in a sandbox on signed links (routes/linklest-sites).
 */

export type SiteFiles = Record<string, string>;
export interface SiteEvents {
  thinking: (text: string) => void;
  fileStart: (path: string) => void;
  progress: (path: string, bytes: number) => void;
  fileDone: (path: string, bytes: number) => void;
  /** New text of a file as it is written (the page shows index.html and styles.css live). */
  chunk?: (path: string, text: string) => void;
}

export const LIMITS = { files: 14, fileBytes: 90 * 1024, totalBytes: 320 * 1024 };

const TEXT_TYPES = /\.(html|css|js|mjs|json|svg|txt|md|webmanifest|sql|xml)$/i;

/** Relative, lowercase, at most 4 levels, no "..", known text types (plus server/.env.example). */
export function safePath(raw: string): string | null {
  const path = raw.trim().replace(/^\.?\/+/, '').toLowerCase();
  if (!path || path.length > 100 || path.includes('..') || path.includes('\\')) return null;
  const parts = path.split('/');
  if (parts.length > 4) return null;
  if (path === '.env.example' || path.endsWith('/.env.example')) return parts.slice(0, -1).every((part) => /^[a-z0-9][a-z0-9._-]*$/.test(part)) ? path : null;
  if (!parts.every((part) => /^[a-z0-9][a-z0-9._-]*$/.test(part))) return null;
  return TEXT_TYPES.test(path) ? path : null;
}

export interface ParsedOutput { files: SiteFiles; deletes: string[]; notes: string }

/**
 * Reads the marked output incrementally. feed() can be called with any slice of text; events fire when a file
 * starts, grows and ends. Unsafe or oversized files are dropped.
 */
export class OutputReader {
  private buffer = '';
  private current: { path: string | null; content: string } | null = null;
  readonly result: ParsedOutput = { files: {}, deletes: [], notes: '' };
  private inNotes = false;
  private total = 0;

  constructor(private readonly events?: Partial<SiteEvents>) {}

  feed(text: string) {
    this.buffer += text;
    for (;;) {
      if (this.current) {
        const end = this.buffer.indexOf('<<<END FILE>>>');
        if (end === -1) {
          // Keep a tail so a marker split across chunks is still found.
          const keep = 20;
          if (this.buffer.length > keep) {
            const added = this.buffer.slice(0, this.buffer.length - keep);
            this.current.content += added;
            if (this.current.path) this.events?.chunk?.(this.current.path, added);
            this.buffer = this.buffer.slice(this.buffer.length - keep);
            if (this.current.path) this.events?.progress?.(this.current.path, Buffer.byteLength(this.current.content));
          }
          return;
        }
        const last = this.buffer.slice(0, end);
        this.current.content += last;
        if (this.current.path && last) this.events?.chunk?.(this.current.path, last);
        this.buffer = this.buffer.slice(end + '<<<END FILE>>>'.length);
        this.finishFile();
        continue;
      }
      if (this.inNotes) {
        const end = this.buffer.indexOf('<<<END NOTES>>>');
        if (end === -1) return;
        this.result.notes = this.buffer.slice(0, end).trim().slice(0, 600);
        this.buffer = this.buffer.slice(end + '<<<END NOTES>>>'.length);
        this.inNotes = false;
        continue;
      }
      const file = this.buffer.match(/<<<FILE path="([^"]{1,200})">>>\r?\n?/);
      const del = this.buffer.match(/<<<DELETE path="([^"]{1,200})">>>/);
      const notes = this.buffer.indexOf('<<<NOTES>>>');
      const candidates = [
        file ? { at: file.index!, kind: 'file' as const } : null,
        del ? { at: del.index!, kind: 'delete' as const } : null,
        notes >= 0 ? { at: notes, kind: 'notes' as const } : null,
      ].filter(Boolean).sort((a, b) => a!.at - b!.at);
      const next = candidates[0];
      if (!next) {
        if (this.buffer.length > 400) this.buffer = this.buffer.slice(-200);
        return;
      }
      if (next.kind === 'file') {
        const path = safePath(file![1]);
        this.buffer = this.buffer.slice(file!.index! + file![0].length);
        this.current = { path, content: '' };
        if (path) this.events?.fileStart?.(path);
      } else if (next.kind === 'delete') {
        const path = safePath(del![1]);
        if (path) this.result.deletes.push(path);
        this.buffer = this.buffer.slice(del!.index! + del![0].length);
      } else {
        this.buffer = this.buffer.slice(notes + '<<<NOTES>>>'.length);
        this.inNotes = true;
      }
    }
  }

  /** The stream ended: keep a last file that was cut off only if it looks complete enough to use. */
  end(): ParsedOutput {
    if (this.current) {
      this.current.content += this.buffer;
      const content = this.current.content.trimEnd();
      if (/<\/html>\s*$/i.test(content) || /\.(css|js|json|svg)$/.test(this.current.path ?? '')) this.finishFile();
      this.current = null;
    }
    return this.result;
  }

  private finishFile() {
    const current = this.current!;
    this.current = null;
    const content = stripFences(current.content).replace(/^\r?\n/, '');
    const bytes = Buffer.byteLength(content);
    if (!current.path || !content.trim() || bytes > LIMITS.fileBytes) return;
    if (!(current.path in this.result.files) && Object.keys(this.result.files).length >= LIMITS.files) return;
    if (this.total + bytes > LIMITS.totalBytes) return;
    this.total += bytes;
    this.result.files[current.path] = content;
    this.events?.fileDone?.(current.path, bytes);
  }
}

function stripFences(content: string): string {
  return content.replace(/^\s*```[a-z]*\s*\n/i, '').replace(/\n```\s*$/i, '');
}

// ---------------------------------------------------------------------------------------------------------------

let client: GoogleGenAI | null = null;
function ai(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not configured.');
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

interface StreamChunk {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export interface Generated extends ParsedOutput { model: string; costUsd: number; usage: { input: number; output: number; thinking: number } }

/** One build or edit: streams thinking and files to `events`, returns what was written and what it cost. */
export async function generateFiles(input: { mode: 'build' | 'edit'; prompt: string; current?: SiteFiles; signal: AbortSignal; events: SiteEvents }): Promise<Generated> {
  const model = modelFor('pro');
  const reader = new OutputReader(input.events);
  const contextFiles = input.current
    ? Object.entries(input.current).map(([path, content]) => `<<<FILE path="${path}">>>\n${content}\n<<<END FILE>>>`).join('\n')
    : '';
  const user = input.mode === 'edit'
    ? `CURRENT FILES:\n${contextFiles}\n\nTHE PERSON'S REQUEST:\n${input.prompt}`
    : input.prompt;
  let usage = { input: 0, output: 0, thinking: 0 };
  const run = async (thinkingLevel: boolean) => {
    const stream = await ai().models.generateContentStream({
      model,
      contents: [{ role: 'user', parts: [{ text: user }] }],
      config: {
        systemInstruction: input.mode === 'edit' ? EDITOR_SYSTEM_PROMPT : BUILDER_SYSTEM_PROMPT,
        temperature: input.mode === 'edit' ? 0.5 : 0.85,
        maxOutputTokens: input.mode === 'edit' ? 49152 : 65536,
        thinkingConfig: thinkingLevel ? { includeThoughts: true, thinkingLevel: 'high' } : { includeThoughts: true },
        abortSignal: input.signal,
      },
    } as never) as unknown as AsyncIterable<StreamChunk>;
    for await (const chunk of stream) {
      if (chunk.usageMetadata) {
        usage = {
          input: Number(chunk.usageMetadata.promptTokenCount ?? 0),
          output: Number(chunk.usageMetadata.candidatesTokenCount ?? 0),
          thinking: Number(chunk.usageMetadata.thoughtsTokenCount ?? 0),
        };
      }
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        if (!part.text) continue;
        if (part.thought) input.events.thinking(part.text);
        else reader.feed(part.text);
      }
    }
  };
  try {
    await run(true);
  } catch (error) {
    // Some models do not take a thinking level: ask once more with the defaults (nothing was written yet).
    if (!/thinking/i.test(String((error as Error)?.message)) || Object.keys(reader.result.files).length) throw error;
    await run(false);
  }
  const parsed = reader.end();
  return { ...parsed, model, usage, costUsd: tokenCostUsd(model, usage.input, usage.output, usage.thinking) };
}

/** Apply an edit: changed files replace, deletes remove (index.html always stays). */
export function mergeFiles(current: SiteFiles, change: ParsedOutput): SiteFiles {
  const next: SiteFiles = { ...current, ...change.files };
  for (const path of change.deletes) if (path !== 'index.html' && !(path in change.files)) delete next[path];
  return next;
}

// ---------------------------------------------------------------------------------------------------------------
// Photos the design asked for: <img data-ai-image="..."> without a src.

const IMAGE_TAG = /<img\b[^>]*\bdata-ai-image="([^"]{8,600})"[^>]*>/gi;

export function missingImages(files: SiteFiles, limit: number): Array<{ file: string; tag: string; prompt: string; format: string }> {
  const found: Array<{ file: string; tag: string; prompt: string; format: string }> = [];
  for (const [file, content] of Object.entries(files)) {
    if (!file.endsWith('.html') && !file.endsWith('.js')) continue;
    for (const match of content.matchAll(IMAGE_TAG)) {
      if (/\ssrc\s*=\s*"(?!\s*")/i.test(match[0])) continue;
      if (found.some((item) => item.prompt === match[1])) continue;
      const width = Number(match[0].match(/\bwidth="(\d+)"/i)?.[1] ?? 0);
      const height = Number(match[0].match(/\bheight="(\d+)"/i)?.[1] ?? 0);
      found.push({ file, tag: match[0], prompt: match[1], format: aspect(width, height) });
      if (found.length >= limit) return found;
    }
  }
  return found;
}

function aspect(width: number, height: number): string {
  if (!width || !height) return '4:3';
  const ratio = width / height;
  const options: Array<[string, number]> = [['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16], ['3:2', 3 / 2], ['2:3', 2 / 3], ['21:9', 21 / 9]];
  return options.reduce((best, item) => (Math.abs(item[1] - ratio) < Math.abs(best[1] - ratio) ? item : best))[0];
}

/** Put a made picture into every tag that asked for it (the attribute stays, so the source of each photo is clear). */
export function fillImage(files: SiteFiles, prompt: string, path: string): SiteFiles {
  const next: SiteFiles = {};
  for (const [file, content] of Object.entries(files)) {
    next[file] = content.replace(IMAGE_TAG, (tag, wanted: string) => {
      if (wanted !== prompt || /\ssrc\s*=\s*"(?!\s*")/i.test(tag)) return tag;
      const depth = file.split('/').length - 1;
      const src = `${'../'.repeat(depth)}${path}`;
      return tag.replace(/\ssrc\s*=\s*""/i, '').replace(/^<img\b/i, `<img src="${src}"`);
    });
  }
  return next;
}

export async function makeSitePhoto(prompt: string, format: string): Promise<{ data: Buffer; model: string; costUsd: number }> {
  return generateImage(`${prompt}\nA real photograph for a premium website: natural light, true colors, sharp detail. No text, no letters, no logos, no watermark.`, [], format, '1K');
}

// ---------------------------------------------------------------------------------------------------------------
// Signed preview links: the preview runs as an opaque origin (no cookies), so the link itself carries access.

function previewKey(): string {
  return `linklest-site-preview:${process.env.CONNECTOR_SECRET || process.env.SESSION_SECRET || 'development-only-secret'}`;
}

export function previewToken(siteId: string, version: number, ttlSeconds = 12 * 3600): string {
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = `${siteId}.${version}.${expires}`;
  const sig = createHmac('sha256', previewKey()).update(body).digest('base64url').slice(0, 32);
  return `${Buffer.from(body).toString('base64url')}.${sig}`;
}

export function readPreviewToken(token: string): { siteId: string; version: number } | null {
  const [encoded, sig] = String(token).split('.');
  if (!encoded || !sig) return null;
  let body = '';
  try { body = Buffer.from(encoded, 'base64url').toString('utf8'); } catch { return null; }
  const expected = createHmac('sha256', previewKey()).update(body).digest('base64url').slice(0, 32);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const [siteId, version, expires] = body.split('.');
  if (!/^[0-9a-f-]{36}$/i.test(siteId ?? '') || Number(expires) * 1000 < Date.now()) return null;
  return { siteId, version: Number(version) };
}

/** Content types for site files. */
export function typeOf(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return ({
    html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
    json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json; charset=utf-8', svg: 'image/svg+xml',
    txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', sql: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  } as Record<string, string>)[ext] ?? 'text/plain; charset=utf-8';
}

/**
 * The sandbox every preview and published site runs in: its own opaque origin (no access to Linklest's cookies,
 * storage or API as the person), scripts allowed, only the approved CDNs, framed only by Linklest.
 */
export function sandboxCsp(siteOrigin: string): string {
  const cdn = 'https://cdn.jsdelivr.net https://unpkg.com https://esm.sh';
  return [
    'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-popups-to-escape-sandbox',
    `default-src ${siteOrigin}`,
    `script-src ${siteOrigin} 'unsafe-inline' 'unsafe-eval' ${cdn}`,
    `style-src ${siteOrigin} 'unsafe-inline' https://fonts.googleapis.com ${cdn}`,
    `font-src ${siteOrigin} https://fonts.gstatic.com ${cdn} data:`,
    `img-src ${siteOrigin} data: blob: https:`,
    `media-src ${siteOrigin} data: blob: https:`,
    `connect-src ${siteOrigin} https:`,
    `worker-src ${siteOrigin} blob:`,
    "frame-src 'none'",
    "object-src 'none'",
    `frame-ancestors ${siteOrigin}`,
    `base-uri ${siteOrigin}`,
    `form-action ${siteOrigin}`,
  ].join('; ');
}

// ---------------------------------------------------------------------------------------------------------------
// A zip of the project (stored, no compression: small text files), built without extra packages.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function zip(entries: Array<{ path: string; data: Buffer }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18); local.writeUInt32LE(entry.data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, entry.data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(entry.data.length, 20); central.writeUInt32LE(entry.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + entry.data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}
