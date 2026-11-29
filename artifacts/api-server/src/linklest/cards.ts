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
  kind: 'signup' | 'upgrade' | 'error';
  /** Short label keys the web app translates; the server never sends long copy. */
  code: string;
  credits?: number;
  needed?: number;
}

export type ChatCard = LinkCard | HooksCard | ScriptCard | StoryboardCard | VideoCard | NoticeCard;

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
