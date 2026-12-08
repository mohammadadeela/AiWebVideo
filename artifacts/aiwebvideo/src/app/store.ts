import { useSyncExternalStore } from 'react';
import { api, ApiError, streamChat, streamSite, type Attachment, type ChatSummary, type CodeRef, type Me, type Message, type StreamEvent } from './api';
import type { ChatCard, MediaCard, SiteCard, StoryboardCard } from '../../../api-server/src/linklest/cards';
import { t } from './i18n';
import { fill, toolById, type ToolId, type Values } from './tools';

/** App state in one small store (no framework): the page subscribes with useStore(selector). */

export type Modal =
  | null
  | { type: 'auth'; reason?: 'signup' | 'login' | 'limit' }
  | { type: 'upgrade'; topup?: boolean; needed?: number }
  | { type: 'checkout'; product: string }
  | { type: 'settings'; tab?: 'general' | 'account' | 'usage' | 'billing' | 'data' }
  | { type: 'legal'; id: 'terms' | 'privacy' | 'refund' }
  | { type: 'thanks'; before: number }
  | { type: 'invite' }
  | { type: 'billing' }
  | { type: 'connect'; provider: string }
  | { type: 'products' }
  | { type: 'files' };

/** Full pages shown in the main area instead of a chat. */
export type Page = 'features' | 'pricing' | 'help' | 'projects' | 'project' | 'connectors' | 'examples';
export interface Project { id: string; name: string; instructions: string; updatedAt: string; chats: number }

export interface Connection { id: string; state: 'ready' | 'needs_setup' | 'needs_approval'; connected: boolean; label: string; error: string | null; /** The app's picture, when the owner has added one. */ logo?: string | null }

/** A site being built right now: what the person watches (thinking, each file as it is written, photos). */
export interface SiteLive { thinking: string; files: Array<{ path: string; bytes: number; done: boolean }>; images: { total: number; done: number }; preview: string | null; text: Record<string, string> }

export interface State {
  /** Live progress of builds, by card id. */
  siteLive: Record<string, SiteLive>;
  /** Connected apps (loaded with the account): stores for the product picker, Drive/YouTube/automations for "Send to". */
  connections: Connection[];
  /** Files picked from "My files", on their way into the chat box. */
  attach: File[];
  attachVersion: number;
  page: Page | null;
  /** The project open on the project page, or the project a new chat will start in. */
  projectId: string | null;
  projects: Project[];
  me: Me | null;
  chats: ChatSummary[];
  chatId: string | null;
  messages: Message[];
  loadingChat: boolean;
  notFound: boolean;
  shared: { title: string } | null;
  streaming: boolean;
  mode: 'fast' | 'pro';
  sidebar: boolean;
  modal: Modal;
  toast: string | null;
  /** An optional button on the toast ("Open" after saving to Drive). */
  toastAction: { label: string; onClick: () => void } | null;
  draft: string;
  draftVersion: number;
  /** The tool the chat box is set to (Video, Image, Website…), with its choices; null for a plain message. */
  tool: ActiveTool | null;
  /** Goes up when someone who was asked to sign up in the middle of a tool has signed in: the chat box carries on. */
  toolResume: number;
  /** Goes up when a card asks for photos: the chat box opens its picture picker. */
  photoAsk: number;
  /** The person's own code, read for the video they are setting up (the Video tool). Gone when the tool is left. */
  code: CodeRef | null;
  online: boolean;
}

const desktop = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 900px)').matches;

let state: State = {
  siteLive: {},
  connections: [],
  attach: [],
  attachVersion: 0,
  page: null,
  projectId: null,
  projects: [],
  me: null,
  chats: [],
  chatId: null,
  messages: [],
  loadingChat: false,
  notFound: false,
  shared: null,
  streaming: false,
  mode: 'fast',
  sidebar: Boolean(desktop) && readSidebarPreference(),
  modal: null,
  toast: null,
  toastAction: null,
  draft: '',
  draftVersion: 0,
  tool: null,
  toolResume: 0,
  photoAsk: 0,
  code: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
};

function readSidebarPreference(): boolean {
  try { return localStorage.getItem('aiwebvideo_sidebar') !== 'closed'; } catch { return true; }
}

const listeners = new Set<() => void>();
export function getState(): State { return state; }
function setState(patch: Partial<State> | ((current: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  listeners.forEach((listener) => listener());
}
export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => selector(state), () => selector(state));
}

function updateMessage(id: string, patch: Partial<Message> | ((message: Message) => Partial<Message>)) {
  setState((current) => ({
    messages: current.messages.map((message) => (message.id === id ? { ...message, ...(typeof patch === 'function' ? patch(message) : patch) } : message)),
  }));
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, action: { label: string; onClick: () => void } | null = null) {
  clearTimeout(toastTimer);
  setState({ toast: text, toastAction: action });
  toastTimer = setTimeout(() => setState({ toast: null, toastAction: null }), action ? 8000 : 2600);
}

// ---------------------------------------------------------------------------------------------------------------
// Routing: one page; the address only says which chat (or overlay) is open.

export type Route =
  | { name: 'home' }
  | { name: 'page'; page: Exclude<Page, 'project'> }
  | { name: 'project'; id: string }
  | { name: 'chat'; id: string }
  | { name: 'share'; id: string }
  | { name: 'legal'; id: 'terms' | 'privacy' | 'refund' };

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  const chat = path.match(/^\/c\/([0-9a-f-]{36})$/i);
  if (chat) return { name: 'chat', id: chat[1] };
  const share = path.match(/^\/share\/([A-Za-z0-9_-]{8,24})$/);
  if (share) return { name: 'share', id: share[1] };
  if (path === '/terms') return { name: 'legal', id: 'terms' };
  if (path === '/privacy') return { name: 'legal', id: 'privacy' };
  if (path === '/refund') return { name: 'legal', id: 'refund' };
  if (path === '/features') return { name: 'page', page: 'features' };
  if (path === '/pricing') return { name: 'page', page: 'pricing' };
  if (path === '/help') return { name: 'page', page: 'help' };
  if (path === '/projects') return { name: 'page', page: 'projects' };
  if (path === '/connectors') return { name: 'page', page: 'connectors' };
  if (path === '/examples') return { name: 'page', page: 'examples' };
  const project = path.match(/^\/projects\/([0-9a-f-]{36})$/i);
  if (project) return { name: 'project', id: project[1] };
  return { name: 'home' };
}

function go(path: string, replace = false) {
  if (window.location.pathname === path) return;
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
}

export async function applyRoute() {
  const route = parseRoute(window.location.pathname);
  if (route.name === 'chat') await openChat(route.id, false);
  else if (route.name === 'share') await openShared(route.id);
  else if (route.name === 'page') openPage(route.page, false);
  else if (route.name === 'project') openProject(route.id, false);
  else if (route.name === 'legal') setState({ modal: { type: 'legal', id: route.id } });
  else setState({ page: null, projectId: null });
}

// ---------------------------------------------------------------------------------------------------------------
// Account

// Invite links (?ref=CODE): remembered on this device until the visitor has an account, then linked once.
const REF_KEY = 'aiwebvideo_ref';
export function rememberReferral(code: string | null) {
  if (!code || !/^[A-Za-z0-9]{8}$/.test(code)) return;
  try { localStorage.setItem(REF_KEY, code.toUpperCase()); } catch { /* ignore */ }
}
async function claimStoredReferral() {
  let code: string | null = null;
  try { code = localStorage.getItem(REF_KEY); localStorage.removeItem(REF_KEY); } catch { return; }
  if (code) await api.claimReferral(code).catch(() => null);
}

export async function loadMe() {
  try {
    const me = await api.me();
    setState({ me, mode: me.user ? state.mode : 'fast' });
    if (me.user) void claimStoredReferral();
    if (me.user && !state.projects.length) void loadProjects();
    if (me.user) void loadConnections();
  } catch { /* offline or server restarting: keep what we have */ }
}

export async function loadChats(q = '') {
  try {
    const { chats } = await api.chats(q);
    if (!q) setState({ chats });
    return chats;
  } catch {
    return [];
  }
}

export async function afterSignIn() {
  // Close the sign-in window and drop every "create an account" card from the open chat: you are in now.
  setState({
    modal: state.modal?.type === 'auth' ? null : state.modal,
    messages: state.messages.map((message) => ({ ...message, cards: message.cards.filter((card) => !(card.type === 'notice' && card.kind === 'signup')) })),
  });
  await loadMe();
  await loadChats();
  if (state.chatId) await openChat(state.chatId, false);
  try { sessionStorage.removeItem('aiwebvideo_pending'); } catch { /* ignore */ }
  if (awaitingAccount && state.me?.user && state.tool) setState({ toolResume: state.toolResume + 1 });
  awaitingAccount = false;
}

export async function logout() {
  await api.logout().catch(() => null);
  setState({ chatId: null, messages: [], chats: [], modal: null });
  go('/');
  await loadMe();
}

// ---------------------------------------------------------------------------------------------------------------
// Chats

export function newChat() {
  if (state.streaming) stop();
  setState({ page: null, projectId: null, chatId: null, messages: [], notFound: false, shared: null, draft: '', draftVersion: state.draftVersion + 1, tool: null, code: null });
  go('/');
  closeSidebarOnMobile();
}

/** A new, empty chat with the cursor in the box ("Start free"). */
export function startWith(prompt: string) {
  newChat();
  setDraft(prompt);
}

// ---------------------------------------------------------------------------------------------------------------
// Tools: "Tools" in the chat box, a starter card, a category or "Try it" switch the chat box to a tool
// (tools.ts, components/Composer.tsx). No page and no window open, and no sentence is written into the box: the box
// shows the tool's own choices and asks for the one thing it needs.

export interface ActiveTool { id: ToolId; values: Values }

/** True from the moment a tool asked for an account until they sign in (it carries on) or close the window (it does not). */
let awaitingAccount = false;
export function forgetToolRun() { awaitingAccount = false; }

/** Set the chat box to a tool (or back to a plain message with null), where the person is. */
export function setTool(id: ToolId | null, values: Values = {}) {
  awaitingAccount = false;
  if (!id) { setState({ tool: null, code: null }); return; }
  const tool = toolById(id);
  // Choices go to the menus; a link or words (a product picked from a store, an example's description) go into the box.
  const typed = tool.fields.filter((field) => field.kind !== 'choice' && field.kind !== 'files').map((field) => (values[field.key] ?? '').trim()).filter(Boolean).join(' ');
  const choices = Object.fromEntries(Object.entries(values).filter(([key]) => tool.fields.some((field) => field.kind === 'choice' && field.key === key)));
  setState({ tool: { id, values: { ...tool.defaults, ...choices } }, code: id === 'video' ? state.code : null, ...(typed ? { draft: typed, draftVersion: state.draftVersion + 1 } : {}) });
}

/** A button outside the chat box (the sidebar, a starter card, "Try it", an example): a fresh chat set to that tool. */
export function openTool(id: ToolId, values: Values = {}) {
  const emptyChat = state.page === null && !state.chatId && !state.messages.length;
  const emptyProject = state.page === 'project' && Boolean(state.projectId) && !state.chatId;
  if (!emptyChat && !emptyProject) newChat();
  closeSidebarOnMobile();
  setState({ modal: null });
  setTool(id, values);
}

export function setCode(code: CodeRef | null) { setState({ code }); }

/** A card asks for photos (a page that could not be read): the chat box opens its picture picker. */
export function askForPhotos() { setState({ photoAsk: state.photoAsk + 1 }); }

export function setToolValue(key: string, value: string) {
  if (!state.tool) return;
  setState({ tool: { ...state.tool, values: { ...state.tool.values, [key]: value } } });
}

/**
 * Send the chat box in tool mode. 'sent': it is on its way and the box can be emptied. 'account': a free account is
 * needed first (the box keeps everything and goes on by itself after signing in). 'kept': nothing was sent.
 */
export async function runTool(typed: string, files: OutgoingFile[]): Promise<'sent' | 'account' | 'kept'> {
  const active = state.tool;
  if (!active || state.streaming) return 'kept';
  const tool = toolById(active.id);
  const values = fill(tool, active.values, typed);
  const photos = files.filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type)).length;
  if (tool.missing(values, photos)) return 'kept';
  const run = tool.run(values, photos);
  if (run.via === 'chat') {
    // The AI reads the page and plans: the request goes out as a message and the answer streams in the chat.
    // The code that was read goes with this one request, for the storyboard the AI draws from it.
    const code = tool.id === 'video' && values.link ? state.code?.id : undefined;
    setState({ tool: null, code: null });
    void send(run.text, files, { code });
    return 'sent';
  }
  if (!state.me?.user) {
    openModal({ type: 'auth', reason: 'signup' });
    awaitingAccount = true;
    return 'account';
  }
  try {
    const chatId = state.chatId ?? undefined;
    const projectId = !chatId && state.page === 'project' && state.projectId ? state.projectId : undefined;
    const data = await api.start({ tool: run.tool, prompt: run.prompt, style: run.style, format: run.format, kind: run.kind, attachments: files.map(({ name, type, data: bytes }) => ({ name, type, data: bytes })), projectId, chatId });
    const id = data.chat.id;
    setState((current) => ({
      tool: null, code: null, modal: null, page: null, projectId: null, chatId: id, loadingChat: false, notFound: false, shared: null,
      messages: chatId && current.chatId === chatId ? [...current.messages.map((message) => ({ ...message, suggestions: undefined })), ...data.messages] : data.messages,
      chats: [{ id, title: data.chat.title, pinned: current.chats.find((chat) => chat.id === id)?.pinned ?? false, thumbnail_url: current.chats.find((chat) => chat.id === id)?.thumbnail_url ?? null, updated_at: new Date().toISOString() }, ...current.chats.filter((chat) => chat.id !== id)],
    }));
    go(`/c/${id}`);
    // The press on the button, with its price on it, was the confirmation: the card starts at once. Not enough
    // credits is handled there (the card stays, the window to continue opens).
    const message = [...data.messages].reverse().find((item) => item.role === 'assistant');
    const card = message?.cards[0];
    if (message && card?.type === 'media') void createMedia(message.id, card, {});
    else if (message && card?.type === 'site') void runSite(message.id, card);
    return 'sent';
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'NETWORK';
    if (error instanceof ApiError && error.status === 401) { openModal({ type: 'auth', reason: 'signup' }); awaitingAccount = true; return 'account'; }
    toast(t(code === 'NETWORK' ? 'errNetwork' : code === 'RATE_LIMITED' ? 'errLimit' : code === 'FILE_TOO_LARGE' ? 'errFileSize' : code === 'FILE_TYPE' ? 'errFileType' : code === 'PHOTO_NEEDED' ? 'stNeedPhoto' : 'errGeneric'));
    return 'kept';
  }
}

const PAGE_PATHS: Record<Exclude<Page, 'project'>, string> = { features: '/features', pricing: '/pricing', help: '/help', projects: '/projects', connectors: '/connectors', examples: '/examples' };

export function openPage(page: Exclude<Page, 'project'>, push = true) {
  if (state.streaming) stop();
  setState({ page, projectId: null, chatId: null, messages: [], notFound: false, shared: null, tool: null, code: null });
  if (push) go(PAGE_PATHS[page]);
  closeSidebarOnMobile();
  if (page === 'projects') void loadProjects();
}

export function openProject(id: string, push = true) {
  if (state.streaming) stop();
  setState({ page: 'project', projectId: id, chatId: null, messages: [], notFound: false, shared: null, draft: '', draftVersion: state.draftVersion + 1, tool: null, code: null });
  if (push) go(`/projects/${id}`);
  closeSidebarOnMobile();
}

export async function loadConnections(): Promise<Connection[]> {
  try {
    // Without an account: which apps exist and can be connected, so the page is honest before sign-up.
    const providers: Connection[] = state.me?.user
      ? (await api.connectors()).providers
      : (await api.connectorCatalog()).providers.map((item) => ({ ...item, connected: false, label: '', error: null }));
    setState({ connections: providers });
    return providers;
  } catch { return state.connections; }
}

export async function loadProjects(): Promise<Project[]> {
  if (!state.me?.user) return [];
  try {
    const { projects } = await api.projects();
    setState({ projects });
    return projects;
  } catch { return state.projects; }
}

export async function createProject(name: string, instructions: string): Promise<Project | null> {
  if (!state.me?.user) { openModal({ type: 'auth', reason: 'signup' }); return null; }
  try {
    const { project } = await api.createProject(name, instructions);
    setState((current) => ({ projects: [project, ...current.projects] }));
    return project;
  } catch { toast(t('errGeneric')); return null; }
}

export async function openChat(id: string, push = true) {
  if (state.streaming) stop();
  // Opening another chat is a plain chat again; coming back to the same one (after signing in) keeps the tool.
  setState({ page: null, chatId: id, messages: [], loadingChat: true, notFound: false, shared: null, ...(push ? { tool: null, code: null } : {}) });
  if (push) go(`/c/${id}`);
  closeSidebarOnMobile();
  try {
    const { messages } = await api.chat(id);
    if (state.chatId === id) setState({ messages, loadingChat: false });
    resumeRenders(messages);
  } catch (error) {
    if (state.chatId === id) setState({ loadingChat: false, notFound: error instanceof ApiError && error.status === 404 });
  }
}

async function openShared(id: string) {
  setState({ loadingChat: true, chatId: null, messages: [] });
  try {
    const shared = await api.shared(id);
    setState({ messages: shared.messages, shared: shared.chat, loadingChat: false });
  } catch {
    setState({ loadingChat: false, notFound: true });
  }
}

export async function renameChat(id: string, title: string) {
  setState((current) => ({ chats: current.chats.map((chat) => (chat.id === id ? { ...chat, title } : chat)) }));
  await api.updateChat(id, { title }).catch(() => loadChats());
}

export async function pinChat(id: string, pinned: boolean) {
  setState((current) => ({ chats: current.chats.map((chat) => (chat.id === id ? { ...chat, pinned } : chat)) }));
  await api.updateChat(id, { pinned }).catch(() => null);
  await loadChats();
}

export async function deleteChat(id: string) {
  setState((current) => ({ chats: current.chats.filter((chat) => chat.id !== id) }));
  if (state.chatId === id) newChat();
  await api.deleteChat(id).catch(() => loadChats());
}

export async function shareChat(id: string): Promise<string | null> {
  if (!state.me?.user) { openModal({ type: 'auth', reason: 'signup' }); return null; }
  try {
    const { url } = await api.share(id);
    return `${window.location.origin}${url}`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// UI

export function openModal(modal: Modal) { setState({ modal }); }
export function closeModal() {
  if (state.modal?.type === 'legal' && parseRoute(window.location.pathname).name === 'legal') go('/', true);
  setState({ modal: null });
}
export function setMode(mode: 'fast' | 'pro') {
  if (mode === 'pro' && !state.me?.user) { openModal({ type: 'auth', reason: 'signup' }); return; }
  setState({ mode });
}
export function toggleSidebar(open?: boolean) {
  const next = open ?? !state.sidebar;
  setState({ sidebar: next });
  if (window.matchMedia('(min-width: 900px)').matches) {
    try { localStorage.setItem('aiwebvideo_sidebar', next ? 'open' : 'closed'); } catch { /* ignore */ }
  }
}
function closeSidebarOnMobile() {
  if (!window.matchMedia('(min-width: 900px)').matches) setState({ sidebar: false });
}
export function setDraft(text: string) { setState({ draft: text, draftVersion: state.draftVersion + 1 }); }
/** Put files in the chat box (from "My files"). */
export function attachToComposer(files: File[]) { setState({ attach: files, attachVersion: state.attachVersion + 1 }); }
export function setOnline(online: boolean) { setState({ online }); }

// ---------------------------------------------------------------------------------------------------------------
// Sending a message

let controller: AbortController | null = null;
let liveAssistantId: string | null = null;

export interface OutgoingFile { name: string; type: string; data: string; preview: string }

export async function send(text: string, files: OutgoingFile[] = [], options: { replaces?: string; code?: string } = {}) {
  const clean = text.trim();
  if ((!clean && !files.length) || state.streaming) return;
  const userId = `local-${Date.now()}`;
  const assistantId = `${userId}-a`;
  liveAssistantId = assistantId;
  const attachments: Attachment[] = files.map((file) => ({ name: file.name, type: file.type, preview: file.preview }));
  setState((current) => ({
    streaming: true,
    messages: [
      ...current.messages.map((message) => ({ ...message, suggestions: undefined })),
      { id: userId, role: 'user', text: clean, thinking: '', thinkingMs: null, cards: [], attachments, status: 'done' },
      { id: assistantId, role: 'assistant', text: '', thinking: '', thinkingMs: null, cards: [], attachments: [], status: 'streaming', steps: [], thinkingLive: true },
    ],
  }));
  try { sessionStorage.setItem('aiwebvideo_pending', clean); } catch { /* ignore */ }

  controller = new AbortController();
  let messageId = assistantId;
  const onEvent = (event: StreamEvent) => {
    const data = event.data;
    switch (event.event) {
      case 'chat': {
        const chatId = String(data.chatId);
        const realUser = String(data.userMessageId);
        const realAssistant = String(data.messageId);
        messageId = realAssistant;
        liveAssistantId = realAssistant;
        setState((current) => ({
          chatId,
          messages: current.messages.map((message) => (message.id === userId ? { ...message, id: realUser } : message.id === assistantId ? { ...message, id: realAssistant } : message)),
          chats: current.chats.some((chat) => chat.id === chatId)
            ? [current.chats.find((chat) => chat.id === chatId)!, ...current.chats.filter((chat) => chat.id !== chatId)].map((chat) => (chat.id === chatId ? { ...chat, updated_at: new Date().toISOString() } : chat))
            : [{ id: chatId, title: String(data.title || clean.slice(0, 60)), pinned: false, thumbnail_url: null, updated_at: new Date().toISOString() }, ...current.chats],
        }));
        go(`/c/${chatId}`, Boolean(data.isNew));
        break;
      }
      case 'thinking_delta':
        updateMessage(messageId, (message) => ({ thinking: message.thinking + String(data.text ?? ''), thinkingLive: true }));
        break;
      case 'thinking_done':
        updateMessage(messageId, { thinkingMs: Number(data.ms) || null, thinkingLive: false });
        break;
      case 'text_delta':
        updateMessage(messageId, (message) => ({ text: message.text + String(data.text ?? ''), thinkingLive: false }));
        break;
      case 'status_step':
        updateMessage(messageId, (message) => {
          const steps = [...(message.steps ?? [])];
          const at = steps.findIndex((step) => step.id === data.id);
          const step = { id: String(data.id), text: String(data.text), done: Boolean(data.done) };
          if (at >= 0) steps[at] = step; else steps.push(step);
          return { steps };
        });
        break;
      case 'card':
        updateMessage(messageId, (message) => ({ cards: [...message.cards, data as unknown as ChatCard], thinkingLive: false }));
        if ((data as { type?: string; code?: string }).code === 'out_of_credits') outOfCredits(Number((data as { needed?: number }).needed ?? 0));
        break;
      case 'cost':
        setState((current) => current.me ? {
          me: {
            ...current.me,
            credits: typeof data.credits === 'number' ? data.credits : current.me.credits,
            freeMessagesLeft: data.free && current.me.freeMessagesLeft ? current.me.freeMessagesLeft - 1 : current.me.freeMessagesLeft,
            guest: current.me.guest ? { ...current.me.guest, messagesLeft: Math.max(0, current.me.guest.messagesLeft - 1) } : undefined,
          },
        } : {});
        break;
      case 'suggestions':
        updateMessage(messageId, { suggestions: (data.items as string[]) ?? [] });
        break;
      case 'title':
        setState((current) => ({ chats: current.chats.map((chat) => (chat.id === data.chatId ? { ...chat, title: String(data.title) } : chat)) }));
        break;
      case 'error':
        updateMessage(messageId, { error: data.code === 'RATE_LIMITED' ? 'errLimit' : 'errAi' });
        break;
      case 'done':
        updateMessage(messageId, (message) => ({ status: String(data.status || 'done'), thinkingLive: false, steps: message.steps?.map((step) => ({ ...step, done: true })) }));
        break;
    }
  };

  try {
    // A first message on a project page starts the chat inside that project.
    const projectId = !state.chatId && state.page === 'project' && state.projectId ? state.projectId : undefined;
    if (projectId) setState({ page: null });
    await streamChat({ chatId: state.chatId ?? undefined, text: clean, mode: state.mode, attachments: files.map(({ name, type, data }) => ({ name, type, data })), replaces: options.replaces, projectId, code: options.code }, onEvent, controller.signal);
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'NETWORK';
    if (options.replaces && (code === 'HAS_RESULTS' || code === 'NOT_LAST')) {
      // The edit was refused (the answer holds something made): show the chat as it really is, and say why.
      toast(t('editRefused'));
      if (state.chatId) void openChat(state.chatId, false);
      return;
    }
    updateMessage(messageId, { status: 'error', thinkingLive: false, error: code === 'NETWORK' ? 'errNetwork' : code === 'RATE_LIMITED' ? 'errLimit' : code === 'FILE_TOO_LARGE' ? 'errFileSize' : code === 'FILE_TYPE' ? 'errFileType' : 'errAi' });
  } finally {
    controller = null;
    liveAssistantId = null;
    setState((current) => ({
      streaming: false,
      messages: current.messages.map((message) => (message.id === messageId && message.status === 'streaming' ? { ...message, status: 'done', thinkingLive: false } : message)),
    }));
    try { sessionStorage.removeItem('aiwebvideo_pending'); } catch { /* ignore */ }
    void loadMe();
  }
}

export function stop() {
  controller?.abort();
  if (liveAssistantId) updateMessage(liveAssistantId, { status: 'stopped', thinkingLive: false });
}

export function regenerate(assistantId: string) {
  const index = state.messages.findIndex((message) => message.id === assistantId);
  const previousUser = [...state.messages.slice(0, index)].reverse().find((message) => message.role === 'user');
  if (!previousUser) return;
  const isLast = state.messages.filter((message) => message.role === 'user').at(-1)?.id === previousUser.id;
  const made = state.messages.slice(index).some((message) => message.cards.some((card) => card.type === 'video'
    || (card.type === 'media' && card.state !== 'draft') || (card.type === 'storyboard' && card.state !== 'draft')));
  // A new answer replaces the old one (like ChatGPT) unless the old one holds something made; then ask again below it.
  if (isLast && !made && !previousUser.id.startsWith('local-') && !previousUser.attachments?.length) void editLastMessage(previousUser.id, previousUser.text);
  else void send(previousUser.text);
}

/** Edit the last question: its old answer is set aside and the new text is answered (charged like any message). */
export async function editLastMessage(userMessageId: string, text: string) {
  if (state.streaming || !text.trim()) return;
  const index = state.messages.findIndex((message) => message.id === userMessageId);
  if (index < 0) return;
  setState((current) => ({ messages: current.messages.slice(0, index) }));
  await send(text, [], { replaces: userMessageId });
}

/** 👍/👎 toggles; a reason (from the chips after 👎) keeps the 👎 and is saved for the admin. */
export async function rate(messageId: string, value: 1 | -1, reason?: string) {
  const current = state.messages.find((message) => message.id === messageId)?.feedback;
  const next = reason ? value : current === value ? 0 : value;
  updateMessage(messageId, { feedback: next });
  await api.feedback(messageId, next, reason).catch(() => null);
}

// ---------------------------------------------------------------------------------------------------------------
// Rendering a storyboard (the money moment for videos): the click comes from the page, never from the AI.

const polling = new Set<string>();

/**
 * Out of credits: the notice stays in the chat, and the window to continue opens by itself. Members see "add
 * credits" first and bigger plans below; everyone else sees the plans (credits come with a plan).
 */
export function outOfCredits(needed = 0) {
  if (!state.me?.user || state.modal) return;
  const shortfall = Math.max(0, needed - (state.me?.credits ?? 0));
  openModal({ type: 'upgrade', topup: Boolean(state.me.subscription), ...(shortfall ? { needed: shortfall } : {}) });
}

function updateLive(cardId: string, change: (live: SiteLive) => SiteLive) {
  setState((current) => {
    const live = current.siteLive[cardId] ?? { thinking: '', files: [], images: { total: 0, done: 0 }, preview: null, text: {} };
    return { siteLive: { ...current.siteLive, [cardId]: change(live) } };
  });
}

/** Build a planned website or app, or apply a planned change (the click is the confirmation; price on the button). */
export async function runSite(messageId: string, card: SiteCard, edits: { brief?: string; style?: string; title?: string } = {}) {
  if (!state.me?.user) { openModal({ type: 'auth', reason: 'signup' }); return; }
  if ((state.me?.credits ?? 0) < card.credits) {
    updateMessage(messageId, (message) => ({ cards: [...message.cards.filter((c) => c.type !== 'notice'), { id: `notice-${card.id}`, type: 'notice', kind: 'upgrade', code: 'out_of_credits', credits: state.me?.credits ?? 0, needed: card.credits }] }));
    outOfCredits(card.credits);
    return;
  }
  replaceCard(messageId, { ...card, ...edits, state: 'building', error: undefined });
  updateLive(card.id, () => ({ thinking: '', files: [], images: { total: 0, done: 0 }, preview: null, text: {} }));
  try {
    await streamSite({ messageId, cardId: card.id, card: edits }, ({ event, data }) => {
      if (event === 'thinking') updateLive(card.id, (live) => ({ ...live, thinking: (live.thinking + String(data.text ?? '')).slice(-4000) }));
      else if (event === 'chunk') updateLive(card.id, (live) => ({ ...live, text: { ...live.text, [String(data.path)]: (live.text[String(data.path)] ?? '') + String(data.text ?? '') } }));
      else if (event === 'file') updateLive(card.id, (live) => ({ ...live, files: [...live.files.filter((file) => file.path !== data.path), { path: String(data.path), bytes: 0, done: false }] }));
      else if (event === 'progress') updateLive(card.id, (live) => ({ ...live, files: live.files.map((file) => (file.path === data.path ? { ...file, bytes: Number(data.bytes) } : file)) }));
      else if (event === 'filedone') updateLive(card.id, (live) => ({ ...live, files: live.files.map((file) => (file.path === data.path ? { ...file, bytes: Number(data.bytes), done: true } : file)) }));
      else if (event === 'images') updateLive(card.id, (live) => ({ ...live, images: { total: Number(data.count), done: 0 } }));
      else if (event === 'image') updateLive(card.id, (live) => ({ ...live, images: { ...live.images, done: live.images.done + 1 } }));
      else if (event === 'credits') setState((current) => (current.me ? { me: { ...current.me, credits: Number(data.credits) } } : {}));
      else if (event === 'done' || event === 'error') {
        if (data.card) replaceCard(messageId, data.card as SiteCard);
        if (typeof data.credits === 'number') setState((current) => (current.me ? { me: { ...current.me, credits: Number(data.credits) } } : {}));
        if (event === 'done' && typeof data.preview === 'string') updateLive(card.id, (live) => ({ ...live, preview: String(data.preview) }));
        if (event === 'error') toast(String(data.message ?? t('errGeneric')));
      }
    });
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'NETWORK';
    // The connection dropped mid-build: the build goes on on the server, so wait for its result.
    if (code === 'NETWORK' && state.chatId) { toast(t('siteStillBuilding')); pollSite(state.chatId, messageId, card.id); return; }
    replaceCard(messageId, { ...card, state: 'draft' });
    if (code === 'INSUFFICIENT_CREDITS') outOfCredits(card.credits);
    else toast(error instanceof ApiError && error.message && error.message !== 'error' && code !== 'NETWORK' ? error.message : t(code === 'NETWORK' ? 'errNetwork' : 'errGeneric'));
  }
}

/** Re-read the chat until a build that lost its connection is finished (up to 12 minutes). */
function pollSite(chatId: string, messageId: string, cardId: string, tries = 0) {
  if (tries > 72) return;
  setTimeout(async () => {
    const data = await api.chat(chatId).catch(() => null);
    const card = data?.messages.find((message) => message.id === messageId)?.cards.find((item) => item.id === cardId);
    if (card && card.type === 'site' && card.state !== 'building') { replaceCard(messageId, card); return; }
    pollSite(chatId, messageId, cardId, tries + 1);
  }, 10_000);
}

/** Create an image, room redesign or voiceover from its card (the click is the confirmation; price on the button). */
export async function createMedia(messageId: string, card: MediaCard, edits: { prompt?: string; style?: string }) {
  if (!state.me?.user) { openModal({ type: 'auth', reason: 'signup' }); return; }
  if ((state.me?.credits ?? 0) < card.credits) {
    updateMessage(messageId, (message) => ({ cards: [...message.cards.filter((c) => c.type !== 'notice'), { id: `notice-${card.id}`, type: 'notice', kind: 'upgrade', code: 'out_of_credits', credits: state.me?.credits ?? 0, needed: card.credits }] }));
    outOfCredits(card.credits);
    return;
  }
  replaceCard(messageId, { ...card, ...edits, state: 'making' });
  try {
    const result = await api.media(messageId, card.id, edits);
    replaceCard(messageId, result.card);
    setState((current) => (current.me ? { me: { ...current.me, credits: result.credits } } : {}));
  } catch (error) {
    replaceCard(messageId, card);
    const code = error instanceof ApiError ? error.code : 'NETWORK';
    if (code === 'INSUFFICIENT_CREDITS') {
      updateMessage(messageId, (message) => ({ cards: [...message.cards, { id: `notice-${card.id}`, type: 'notice', kind: 'upgrade', code: 'out_of_credits', credits: state.me?.credits ?? 0, needed: card.credits }] }));
      outOfCredits(card.credits);
    } else toast(t(code === 'NETWORK' ? 'errNetwork' : 'errGeneric'));
  }
}

export async function createVideo(messageId: string, card: StoryboardCard) {
  if (!state.me?.user) { openModal({ type: 'auth', reason: 'signup' }); return; }
  if ((state.me?.credits ?? 0) < card.credits) {
    updateMessage(messageId, (message) => ({ cards: [...message.cards.filter((c) => c.type !== 'notice'), { id: `notice-${card.id}`, type: 'notice', kind: 'upgrade', code: 'out_of_credits', credits: state.me?.credits ?? 0, needed: card.credits }] }));
    outOfCredits(card.credits);
    return;
  }
  replaceCard(messageId, { ...card, state: 'rendering', progress: 2 });
  try {
    const result = await api.render(messageId, card.id, card);
    replaceCard(messageId, result.card);
    setState((current) => (current.me ? { me: { ...current.me, credits: result.credits } } : {}));
    pollRender(messageId, card.id);
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'NETWORK';
    if (code === 'INSUFFICIENT_CREDITS') {
      replaceCard(messageId, { ...card, state: 'draft' });
      updateMessage(messageId, (message) => ({ cards: [...message.cards, { id: `notice-${card.id}`, type: 'notice', kind: 'upgrade', code: 'out_of_credits', credits: state.me?.credits ?? 0, needed: card.credits }] }));
      outOfCredits(card.credits);
    } else {
      replaceCard(messageId, { ...card, state: 'draft' });
      toast(t(code === 'NETWORK' ? 'errNetwork' : 'errGeneric'));
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Checkout happens inside the page (card fields and the PayPal button in a window over the chat): nobody leaves the
// site, the chat stays open behind it, and the video you were about to make is one click away afterwards.

export async function checkout(product: string): Promise<boolean> {
  if (!state.me?.user) { openModal({ type: 'auth', reason: 'signup' }); return false; }
  openModal({ type: 'checkout', product });
  return true;
}

/** After a payment in the page: show the welcome moment, which waits for the verified credits to arrive. */
export function paymentDone(before: number): void {
  openModal({ type: 'thanks', before });
  void loadMe();
}

/** After PayPal: back to the chat the purchase started from (if any). */
export async function returnFromCheckout(): Promise<void> {
  let chatId: string | null = null;
  try { chatId = sessionStorage.getItem('aiwebvideo_return_chat'); sessionStorage.removeItem('aiwebvideo_return_chat'); } catch { /* ignore */ }
  if (chatId && /^[0-9a-f-]{36}$/i.test(chatId)) await openChat(chatId);
}

function replaceCard(messageId: string, card: ChatCard) {
  updateMessage(messageId, (message) => ({ cards: message.cards.map((existing) => (existing.id === card.id ? card : existing)) }));
}

function resumeRenders(messages: Message[]) {
  for (const message of messages) {
    for (const card of message.cards ?? []) {
      if (card.type === 'storyboard' && card.state === 'rendering') pollRender(message.id, card.id);
      if (card.type === 'site' && card.state === 'building' && state.chatId) pollSite(state.chatId, message.id, card.id);
    }
  }
}

function pollRender(messageId: string, cardId: string) {
  const key = `${messageId}:${cardId}`;
  if (polling.has(key)) return;
  polling.add(key);
  const tick = async () => {
    if (!state.messages.some((message) => message.id === messageId)) { polling.delete(key); return; }
    try {
      const { card, video } = await api.renderStatus(messageId, cardId);
      replaceCard(messageId, card);
      if (video && !state.messages.find((m) => m.id === messageId)?.cards.some((c) => c.id === video.id)) {
        updateMessage(messageId, (message) => ({ cards: [...message.cards, video] }));
      }
      if (card.type === 'storyboard' && card.state === 'rendering') { setTimeout(tick, 4000); return; }
      polling.delete(key);
      void loadMe();
    } catch {
      setTimeout(tick, 8000);
    }
  };
  setTimeout(tick, 3000);
}
