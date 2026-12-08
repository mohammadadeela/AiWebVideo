/**
 * The inline results shown in the chat. Shared by the server (which creates them) and the web app (which draws
 * them): types only, no runtime imports, so the browser bundle can import this file directly.
 */

export type VideoFormat = '9:16' | '1:1' | '16:9';

export interface LinkCard {
  id: string;
  type: 'link';
  url: string;
  host: string;
  title: string;
  description: string;
  price: string;
  siteName: string;
  images: string[];
}

export interface HooksCard {
  id: string;
  type: 'hooks';
  hooks: Array<{ text: string; angle: string }>;
  best: number;
}

export interface ScriptCard {
  id: string;
  type: 'script';
  title: string;
  lines: Array<{ seconds?: number; text: string }>;
  caption: string;
  hashtags: string[];
}

export interface StoryboardScene {
  seconds: number;
  visual: string;
  onScreen: string;
  voice: string;
}

export type RenderState = 'draft' | 'rendering' | 'ready' | 'failed' | 'cancelled';

export interface StoryboardCard {
  id: string;
  type: 'storyboard';
  title: string;
  format: VideoFormat;
  seconds: number;
  voice: boolean;
  language: string;
  scenes: StoryboardScene[];
  sourceUrl: string;
  /** Fixed price in visible credits, shown on the Create button. */
  credits: number;
  state: RenderState;
  jobId?: string;
  progress?: number;
  stage?: string;
  error?: string;
  /** Videos filmed from the real site: how many times the render was started (a restart can lose one). */
  attempts?: number;
  /** A filmed video's art direction, when the person chose one (promo/types.ts LOOKS). Without it the film chooses. */
  look?: string;
  /** The site's own code, when the person gave it, read to find every feature: a saved read (linklest/code-store.ts) or a public GitHub link. */
  codeId?: string;
  codeUrl?: string;
}

export interface VideoCard {
  id: string;
  type: 'video';
  jobId: string;
  url: string;
  downloadUrl: string;
  poster: string;
  format: VideoFormat;
  seconds: number;
  title: string;
}

export interface NoticeCard {
  id: string;
  type: 'notice';
  /** 'photos': the page could not be read, so the person is asked for the product's own pictures (a button opens the picker). */
  kind: 'signup' | 'upgrade' | 'error' | 'photos';
  /** Short label keys the web app translates; the server never sends long copy. */
  code: string;
  credits?: number;
  needed?: number;
}

/**
 * An image, a room redesign or a voiceover: planned by the AI as a draft with a fixed price, made only when the
 * person presses Create (the model can never spend credits).
 */
export type MediaKind = 'image' | 'room' | 'voice';
export type MediaState = 'draft' | 'making' | 'ready' | 'failed';

export interface MediaCard {
  id: string;
  type: 'media';
  kind: MediaKind;
  title: string;
  /** Image / room: what to make (editable before Create). Voice: the words to say. */
  prompt: string;
  format: VideoFormat;
  /** Room: the style, e.g. "warm minimal". Voice: the delivery, e.g. "friendly, upbeat". */
  style: string;
  language: string;
  /** Fixed price in visible credits, shown on the Create button. */
  credits: number;
  state: MediaState;
  /** `before`: for a room redesign, the person's own photo, so the card can show the change. */
  outputs: Array<{ type: 'image' | 'audio'; url: string; before?: string }>;
  error?: string;
}

/**
 * A website or app: planned by the AI as a draft with a fixed price, built only when the person presses Build.
 * 'change' cards apply a described change to a site already built in this chat (a new version).
 */
export interface SiteCard {
  id: string;
  type: 'site';
  mode: 'build' | 'change';
  kind: 'website' | 'app';
  title: string;
  /** What to build, or the change to make (editable before Build). */
  brief: string;
  style: string;
  pages: string[];
  features: string[];
  language: string;
  credits: number;
  state: 'draft' | 'building' | 'ready' | 'failed';
  siteId?: string;
  version?: number;
  files?: string[];
  notes?: string;
  error?: string;
}

export type ChatCard = LinkCard | HooksCard | ScriptCard | StoryboardCard | VideoCard | NoticeCard | MediaCard | SiteCard;

/** Server-sent events of one chat turn, in the order they can arrive. */
export type ChatEvent =
  | { event: 'chat'; data: { chatId: string; title: string; userMessageId: string; messageId: string } }
  | { event: 'thinking_delta'; data: { text: string } }
  | { event: 'thinking_done'; data: { ms: number } }
  | { event: 'text_delta'; data: { text: string } }
  | { event: 'status_step'; data: { id: string; text: string; done: boolean } }
  | { event: 'card'; data: ChatCard }
  | { event: 'card_update'; data: ChatCard }
  | { event: 'cost'; data: { charged: number; credits: number | null; free?: boolean } }
  | { event: 'suggestions'; data: { items: string[] } }
  | { event: 'title'; data: { chatId: string; title: string } }
  | { event: 'error'; data: { code: string; message: string } }
  | { event: 'done'; data: { messageId: string; status: 'done' | 'stopped' | 'error' } };
