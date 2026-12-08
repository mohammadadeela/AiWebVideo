import type { ChatCard } from '../../../api-server/src/linklest/cards';
import type { LinkKind } from '../../../api-server/src/linklest/links';

/** The browser side of the Linklest API. Same-origin, cookie session; nothing secret ever lives in the page. */

export interface Prices {
  fast: number;
  pro: number;
  image: number;
  voice: number;
  linkRead: number;
  freeDaily: number;
  siteBuild?: number;
  siteEdit?: number;
  video: Record<string, number>;
  linkVideo?: number;
  /** The price of a video filmed from a link, by length (60 and 90 are the full promo). */
  linkVideoBy?: Record<string, number>;
}

export interface Me {
  user: { id: string; email: string; plan: string; isAdmin: boolean } | null;
  credits: number;
  freeMessagesLeft?: number;
  guest?: { messagesLeft: number; linkReadsLeft: number };
  starterCredits?: number;
  /** Extra credits in percent on the first purchase (0 when this account already bought). */
  firstPurchaseBonus?: number;
  /** Credits each person gets when an invited friend buys (0 = invites are off). */
  referralReward?: number;
  /** The plan this account is on now (renewing, or cancelled but still inside its paid month). */
  subscription?: { id: string; name: string; credits: number; autoRenew: boolean; periodEnd: string | null } | null;
  prices: Prices;
}

/** What the assistant keeps about this account between chats (Settings, Memory). */
export interface MemoryState { enabled: boolean; notes: Array<{ id: string; note: string; createdAt: string }> }

/** The catalog (from the products PayPal charges): prices include the payment fee. */
export interface CatalogPlan { id: string; name: string; tagline: string; price: number; credits: number; popular: boolean; usageVsFree: number; current: boolean; available: boolean; points: string[] }
export interface CatalogTopup { id: string; price: number; credits: number }
export interface CurrentPlanInfo { id: string; name: string; price: number; credits: number; autoRenew: boolean; periodEnd: string | null; legacy: boolean }
export interface Catalog { plans: CatalogPlan[]; topups: CatalogTopup[]; member: boolean; currentPlan: CurrentPlanInfo | null }
/** @deprecated name kept for older imports */
export type Plans = Catalog;

/** The in-page checkout's settings (no secret: the PayPal client id is public by design). */
export interface CheckoutConfig {
  configured: boolean;
  clientId: string | null;
  environment: 'sandbox' | 'live';
  sdkBase: string;
  advancedCardsEnabled: boolean;
  vaultEnabled: boolean;
  googlePayEnabled: boolean;
  userIdToken: string | null;
}
export interface CardOrder { orderId: string; amountUsd: number; baseAmountUsd?: number; creditsGranted: number }
export interface CaptureResult { ok: boolean; orderId: string; amountUsd: number; creditsGranted: number }

export interface CodeRef { id: string; name: string; files: number; pages: number }
export interface ChatSummary { id: string; title: string; pinned: boolean; thumbnail_url: string | null; updated_at: string }

export interface Attachment { name: string; type: string; url?: string; data?: string; preview?: string }

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thinking: string;
  thinkingMs: number | null;
  cards: ChatCard[];
  attachments: Attachment[];
  mode?: string | null;
  credits?: number;
  status: string;
  feedback?: number | null;
  /** Client-only while streaming. */
  steps?: Array<{ id: string; text: string; done: boolean }>;
  suggestions?: string[];
  thinkingLive?: boolean;
  error?: string;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'network');
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new ApiError(response.status, String(body.code ?? 'ERROR'), String(body.error ?? 'error'));
  return body as T;
}

export const api = {
  me: () => request<Me>('/api/me'),
  chats: (q = '') => request<{ chats: ChatSummary[] }>(`/api/chats${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  chat: (id: string) => request<{ chat: { id: string; title: string; pinned: boolean; shareId: string | null }; messages: Message[] }>(`/api/chats/${id}`),
  updateChat: (id: string, patch: { title?: string; pinned?: boolean }) => request(`/api/chats/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteChat: (id: string) => request(`/api/chats/${id}`, { method: 'DELETE' }),
  plans: () => request<Catalog>('/api/plans'),
  memory: () => request<MemoryState>('/api/memory'),
  setMemory: (enabled: boolean) => request<MemoryState>('/api/memory', { method: 'PUT', body: JSON.stringify({ enabled }) }),
  forgetMemory: (id: string) => request<MemoryState>(`/api/memory/${id}`, { method: 'DELETE' }),
  clearMemory: () => request<MemoryState>('/api/memory', { method: 'DELETE' }),
  /** The person's own code, for a video of their site: a public GitHub link or a zip. Read once on the server, never run. */
  addCode: (body: { repo: string } | { zip: string; name: string }) => request<CodeRef>('/api/code', { method: 'POST', body: JSON.stringify(body) }),
  projects: () => request<{ projects: Array<{ id: string; name: string; instructions: string; updatedAt: string; chats: number }> }>('/api/projects'),
  createProject: (name: string, instructions: string) => request<{ project: { id: string; name: string; instructions: string; updatedAt: string; chats: number } }>('/api/projects', { method: 'POST', body: JSON.stringify({ name, instructions }) }),
  project: (id: string) => request<{ project: { id: string; name: string; instructions: string; updatedAt: string }; chats: ChatSummary[] }>(`/api/projects/${id}`),
  updateProject: (id: string, patch: { name?: string; instructions?: string }) => request(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteProject: (id: string) => request(`/api/projects/${id}`, { method: 'DELETE' }),
  moveChat: (id: string, projectId: string | null) => request(`/api/chats/${id}/project`, { method: 'POST', body: JSON.stringify({ projectId }) }),
  usage: (days = 30) => request<{ days: number; total: number; groups: Array<{ label: string; spent: number; count: number }>; daily: Array<{ day: string; spent: number }>; recent: Array<{ units: number; label: string; refund: boolean; at: string }> }>(`/api/account/usage?days=${days}`),
  deleteAllChats: () => request<{ ok: boolean; deleted: number }>('/api/account/delete-chats', { method: 'POST', body: JSON.stringify({ confirm: 'DELETE' }) }),
  connectorRequests: () => request<{ requested: string[] }>('/api/connectors/requests'),
  files: () => request<{ files: Array<{ name: string; type: string; url: string; kind: 'upload' | 'made'; chatId: string; chatTitle: string; at: string }> }>('/api/account/files'),
  site: (id: string, version?: number) => request<SiteInfo>(`/api/sites/${id}${version ? `?version=${version}` : ''}`),
  siteRestore: (id: string, version: number) => request<{ ok: boolean; version: number; preview: string }>(`/api/sites/${id}/restore`, { method: 'POST', body: JSON.stringify({ version }) }),
  sitePublish: (id: string, on: boolean) => request<{ ok: boolean; url: string | null }>(`/api/sites/${id}/publish`, { method: 'POST', body: JSON.stringify({ on }) }),
  connectors: () => request<{ providers: Array<{ id: string; state: 'ready' | 'needs_setup' | 'needs_approval'; connected: boolean; label: string; error: string | null; logo?: string | null }>; requested: string[] }>('/api/connectors'),
  /** Which apps can be connected today and their pictures: readable without an account. */
  connectorCatalog: () => request<{ providers: Array<{ id: string; state: 'ready' | 'needs_setup'; logo: string | null }> }>('/api/connectors/catalog'),
  connectShopify: (shop: string, token: string) => request<{ ok: boolean; label: string }>('/api/connectors/shopify', { method: 'POST', body: JSON.stringify({ shop, token }) }),
  connectWoo: (url: string, key: string, secret: string) => request<{ ok: boolean; label: string }>('/api/connectors/woocommerce', { method: 'POST', body: JSON.stringify({ url, key, secret }) }),
  connectHook: (provider: string, url: string) => request<{ ok: boolean; label: string }>(`/api/connectors/hook/${provider}`, { method: 'POST', body: JSON.stringify({ url }) }),
  disconnect: (provider: string) => request<{ ok: boolean }>(`/api/connectors/${provider}`, { method: 'DELETE' }),
  storeProducts: () => request<{ products: Array<{ id: string; title: string; url: string; image: string | null; price: string | null; store: string }>; errors: string[]; connected: boolean }>('/api/connectors/products'),
  saveToDrive: (url: string, title: string, kind: 'video' | 'image' | 'audio') => request<{ ok: boolean; link: string }>('/api/connectors/google_drive/save', { method: 'POST', body: JSON.stringify({ url, title, kind }) }),
  uploadToYouTube: (url: string, title: string) => request<{ ok: boolean; link: string }>('/api/connectors/youtube/upload', { method: 'POST', body: JSON.stringify({ url, title, kind: 'video' }) }),
  publish: (provider: string, body: { url: string; title: string; kind: 'video' | 'image' | 'audio'; format?: string; caption?: string }) => request<{ ok: boolean; link: string | null }>(`/api/connectors/${provider}/publish`, { method: 'POST', body: JSON.stringify(body) }),
  sendToHook: (provider: string, url: string, title: string, kind: 'video' | 'image' | 'audio') => request<{ ok: boolean }>(`/api/connectors/hook/${provider}/send`, { method: 'POST', body: JSON.stringify({ url, title, kind }) }),
  requestConnector: (id: string) => request<{ ok: boolean }>(`/api/connectors/${id}/request`, { method: 'POST', body: '{}' }),
  checkoutConfig: () => request<CheckoutConfig>('/api/paypal-card/config'),
  /** One-time top-up order: 'card' for the card fields, 'paypal' for the PayPal button. */
  topupOrder: (plan: string, source: 'card' | 'paypal') => request<CardOrder>('/api/paypal-card/orders', { method: 'POST', body: JSON.stringify({ plan, source }) }),
  captureOrder: (orderId: string) => request<CaptureResult>(`/api/paypal-card/orders/${encodeURIComponent(orderId)}/capture`, { method: 'POST', body: '{}' }),
  /** Monthly plan paid by card in the page (needs PayPal Vault on the merchant account). */
  planCardOrder: (plan: string) => request<CardOrder>('/api/paypal-card/subscription-orders', { method: 'POST', body: JSON.stringify({ plan, source: 'card' }) }),
  capturePlanCardOrder: (orderId: string) => request<CaptureResult>(`/api/paypal-card/subscription-orders/${encodeURIComponent(orderId)}/capture`, { method: 'POST', body: '{}' }),
  /** Monthly plan approved in the PayPal button: the server creates the subscription and returns its id. */
  planSubscription: (plan: string) => request<{ subscriptionId: string }>('/api/paypal/checkout', { method: 'POST', body: JSON.stringify({ plan }) }),
  savedCards: () => request<{ methods: Array<{ id: string; brand: string; lastDigits: string; expiry: string | null }> }>('/api/paypal-card/methods'),
  removeCard: (id: string) => request<{ deleted: true }>(`/api/paypal-card/methods/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Card payments with a saved card, or a new card the customer chose to keep. */
  topupOrderWith: (plan: string, options: { source: 'card' | 'saved_card' | 'paypal' | 'google_pay'; paymentMethodId?: string; saveCard?: boolean }) => request<CardOrder & { payerActionRequired?: boolean; payerActionUrl?: string | null }>('/api/paypal-card/orders', { method: 'POST', body: JSON.stringify({ plan, ...options }) }),
  planCardOrderWith: (plan: string, options: { source: 'card' | 'saved_card'; paymentMethodId?: string }) => request<CardOrder & { payerActionRequired?: boolean; payerActionUrl?: string | null }>('/api/paypal-card/subscription-orders', { method: 'POST', body: JSON.stringify({ plan, ...options }) }),
  resumeSubscription: (id: string) => request<{ ok: boolean }>(`/api/paypal/subscriptions/${id}/resume`, { method: 'POST', body: '{}' }),
  confirmSubscription: (subscriptionId: string) => request<{ ok: boolean; active: boolean; plan: string }>('/api/paypal/subscriptions/confirm', { method: 'POST', body: JSON.stringify({ subscriptionId }) }),
  subscriptions: () => request<{ subscriptions: Array<{ id: string; plan: string; status: string; autoRenew: boolean; currentPeriodEnd: string | null; source?: 'card' | 'paypal'; card?: { brand: string; lastDigits: string } | null }> }>('/api/paypal/subscriptions'),
  billingHistory: () => request<{ payments: Array<{ id: string; kind: string; amountUsd: number; creditsGranted: number; status: string; createdAt: string }> }>('/api/paypal/billing-history'),
  cancelSubscription: (id: string) => request<{ ok: boolean }>(`/api/paypal/subscriptions/${id}/cancel`, { method: 'POST', body: '{}' }),
  referral: () => request<{ code: string; link: string; reward: number; joined: number; rewarded: number }>('/api/referral'),
  claimReferral: (code: string) => request<{ linked: boolean }>('/api/referral/claim', { method: 'POST', body: JSON.stringify({ code }) }),
  share: (id: string) => request<{ shareId: string; url: string }>(`/api/chats/${id}/share`, { method: 'POST', body: '{}' }),
  shared: (id: string) => request<{ chat: { title: string }; messages: Message[] }>(`/api/share/${id}`),
  feedback: (id: string, value: 1 | -1 | 0, reason?: string) => request(`/api/messages/${id}/feedback`, { method: 'POST', body: JSON.stringify({ value, reason }) }),
  requestCode: (email: string) => request<{ sent: boolean }>('/api/auth/code/request', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyCode: (email: string, code: string) => request<{ ok: boolean; created: boolean }>('/api/auth/code/verify', { method: 'POST', body: JSON.stringify({ email, code }) }),
  firebase: (idToken: string) => request('/api/auth/firebase', { method: 'POST', body: JSON.stringify({ idToken }) }),
  logout: () => request('/api/auth/logout', { method: 'POST', body: '{}' }),
  health: () => request<{ commit: string; builtAt: string }>('/api/health'),
  render: (messageId: string, cardId: string, card?: unknown) => request<{ card: ChatCard; credits: number }>('/api/chat/render', { method: 'POST', body: JSON.stringify({ messageId, cardId, card }) }),
  media: (messageId: string, cardId: string, card?: { prompt?: string; style?: string }) => request<{ card: ChatCard; credits: number }>('/api/chat/media', { method: 'POST', body: JSON.stringify({ messageId, cardId, card }) }),
  renderStatus: (messageId: string, cardId: string) => request<{ card: ChatCard; video?: ChatCard }>(`/api/chat/render/${messageId}/${cardId}`),
  /** A page tool starts a chat with its card already drawn (no AI turn). */
  start: (body: { tool: 'image' | 'room' | 'render' | 'voice' | 'site'; prompt: string; style: string; format?: string; kind?: 'website' | 'app'; attachments: Array<{ name: string; type: string; data: string }>; projectId?: string; chatId?: string }) =>
    request<{ chat: { id: string; title: string }; messages: Message[] }>('/api/chat/start', { method: 'POST', body: JSON.stringify(body) }),
  linkPreview: (url: string) => request<{ host: string; title: string; image: string; kind: LinkKind }>(`/api/link-preview?url=${encodeURIComponent(url)}`),
};

export type StreamEvent = { event: string; data: Record<string, unknown> };

/**
 * POST /api/chat and read the Server-Sent Events as they arrive. Abort the signal to stop: the server keeps what
 * was produced and charges only for that.
 */
export async function streamChat(
  body: { chatId?: string; text: string; mode: 'fast' | 'pro'; attachments: Array<{ name: string; type: string; data: string }>; replaces?: string; projectId?: string; code?: string },
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
    throw new ApiError(0, 'NETWORK', 'network');
  }
  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(response.status, String(payload.code ?? 'ERROR'), String(payload.error ?? 'error'));
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseEvent(chunk);
        if (parsed) onEvent(parsed);
        boundary = buffer.indexOf('\n\n');
      }
    }
  } catch (error) {
    if ((error as Error).name !== 'AbortError') throw new ApiError(0, 'NETWORK', 'network');
  }
}

export interface SiteInfo {
  site: { id: string; title: string; kind: string; version: number; published: string | null; publishedVersion: number | null };
  version: number;
  files: Record<string, string>;
  assets: string[];
  notes: string;
  preview: string;
  versions: Array<{ version: number; request: string; at: string }>;
}

/** Build a planned site (or apply a planned change), streamed: thinking, files as they are written, photos, done. */
export async function streamSite(body: { messageId: string; cardId: string; card?: { brief?: string; style?: string; title?: string } }, onEvent: (event: StreamEvent) => void): Promise<void> {
  let response: Response;
  try {
    response = await fetch('/api/sites/run', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'network');
  }
  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(response.status, String(payload.code ?? 'ERROR'), String(payload.error ?? 'error'));
  }
  // Already built (a second tab or a double tap): the card comes back as plain JSON.
  if (!/event-stream/.test(response.headers.get('Content-Type') ?? '')) {
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    onEvent({ event: 'done', data: payload });
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const parsed = parseEvent(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        if (parsed) onEvent(parsed);
        boundary = buffer.indexOf('\n\n');
      }
    }
  } catch {
    throw new ApiError(0, 'NETWORK', 'network');
  }
}

export function parseEvent(chunk: string): StreamEvent | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of chunk.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
  }
  if (!data.length) return null;
  try {
    return { event, data: JSON.parse(data.join('\n')) as Record<string, unknown> };
  } catch {
    return null;
  }
}
