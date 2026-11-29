import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Composer } from './components/Composer';
import { AssistantMessage, UserMessage } from './components/Message';
import { AuthModal } from './components/AuthModal';
import { BillingModal, InviteModal, LegalModal, SettingsModal, ThanksModal, UpgradeModal, applyTheme, readTheme } from './components/Dialogs';
import { Mark } from './components/Logo';
import { IconNew, IconSidebar } from './icons';
import { t, useT } from './i18n';
import { afterSignIn, applyRoute, loadChats, loadMe, newChat, openModal, parseRoute, rememberReferral, returnFromCheckout, setDraft, setOnline, toast, toggleSidebar, useStore } from './store';
import { completeGoogleRedirect } from './google';

function readPageExample(): string {
  try { return (JSON.parse(document.getElementById('page-data')?.textContent || '{}') as { example?: string }).example ?? ''; } catch { return ''; }
}

function Empty() {
  useT();
  const example = readPageExample();
  const chips = [
    { label: t('chip1'), prompt: t('chip1Prompt') },
    { label: t('chip2'), prompt: t('chip2Prompt') },
    { label: t('chip3'), prompt: t('chip3Prompt') },
    { label: t('chip4'), prompt: t('chip4Prompt') },
  ];
  return (
    <div className="empty">
      <div className="empty__hero">
        <Mark size={44} className="empty__mark" />
        <h1 className="empty__title">{t('tagline')}</h1>
      </div>
      <div className="empty__chips">
        {(example ? [{ label: example, prompt: example }, ...chips.slice(0, 3)] : chips).map((chip) => {
          // "Shoe store → TikTok ad": what you paste, and what you get (the part that sells the idea).
          const [from, to] = chip.label.split(/\s[→←]\s/);
          return (
            <button key={chip.label} className="chip chip--idea" dir="auto" onClick={() => setDraft(chip.prompt)}>
              {to ? <><span className="chip__from">{from}</span><span className="chip__to">{to}</span></> : <span className="chip__to">{chip.label}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Thread() {
  const messages = useStore((s) => s.messages);
  const shared = useStore((s) => s.shared);
  const streaming = useStore((s) => s.streaming);
  const scroller = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  // Soft follow: stay pinned to the newest words while streaming, unless the reader scrolls up.
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node && follow) node.scrollTop = node.scrollHeight;
  }, [messages, follow]);
  useEffect(() => { if (streaming) setFollow(true); }, [streaming]);

  const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant')?.id;
  const lastUser = [...messages].reverse().find((message) => message.role === 'user')?.id;
  return (
    <div className="thread" ref={scroller} role="log" aria-live="polite"
      onScroll={(event) => {
        const node = event.currentTarget;
        setFollow(node.scrollHeight - node.scrollTop - node.clientHeight < 80);
      }}>
      {shared && <div className="shared-head"><h1 dir="auto">{shared.title}</h1></div>}
      <div className="thread__inner">
        {messages.map((message) => message.role === 'user'
          ? <UserMessage key={message.id} message={message} editable={!shared && message.id === lastUser} />
          : <AssistantMessage key={message.id} message={message} last={message.id === lastAssistant} readOnly={Boolean(shared)} />)}
      </div>
    </div>
  );
}

function Topbar() {
  useT();
  const sidebar = useStore((s) => s.sidebar);
  const me = useStore((s) => s.me);
  const chats = useStore((s) => s.chats);
  const chatId = useStore((s) => s.chatId);
  const title = chats.find((chat) => chat.id === chatId)?.title ?? '';
  return (
    <header className="topbar">
      {!sidebar && (
        <>
          <button className="icon-btn" onClick={() => toggleSidebar(true)} aria-label={t('expand')}><IconSidebar /></button>
          <button className="icon-btn" onClick={newChat} aria-label={t('newChat')} title={t('newChat')}><IconNew /></button>
        </>
      )}
      <span className="topbar__title" dir="auto">{title}</span>
      <span className="topbar__spacer" />
      {me && !me.user && (
        <div className="topbar__actions">
          <button className="btn btn--ghost" onClick={() => openModal({ type: 'auth', reason: 'login' })}>{t('login')}</button>
          <button className="btn btn--ink" onClick={() => openModal({ type: 'auth', reason: 'signup' })}>{t('signup')}</button>
        </div>
      )}
    </header>
  );
}

function Toast() {
  const text = useStore((s) => s.toast);
  return text ? <div className="toast" role="status">{text}</div> : null;
}

function Modals() {
  const modal = useStore((s) => s.modal);
  if (!modal) return null;
  if (modal.type === 'auth') return <AuthModal />;
  if (modal.type === 'upgrade') return <UpgradeModal />;
  if (modal.type === 'settings') return <SettingsModal />;
  if (modal.type === 'legal') return <LegalModal id={modal.id} />;
  if (modal.type === 'thanks') return <ThanksModal before={modal.before} />;
  if (modal.type === 'invite') return <InviteModal />;
  if (modal.type === 'billing') return <BillingModal />;
  return null;
}

export function App() {
  const messages = useStore((s) => s.messages);
  const loading = useStore((s) => s.loadingChat);
  const notFound = useStore((s) => s.notFound);
  const shared = useStore((s) => s.shared);
  const online = useStore((s) => s.online);
  const chatOpen = messages.length > 0 || loading;

  useEffect(() => {
    applyTheme(readTheme());
    const boot = async () => {
      const ref = new URLSearchParams(window.location.search).get('ref');
      if (ref) {
        rememberReferral(ref);
        const url = new URL(window.location.href);
        url.searchParams.delete('ref');
        window.history.replaceState(null, '', url.pathname + url.search);
      }
      if (await completeGoogleRedirect().catch(() => false)) await afterSignIn();
      await loadMe();
      await Promise.all([loadChats(), applyRoute()]);
      const params = new URLSearchParams(window.location.search);
      const checkout = params.get('checkout');
      if (checkout) {
        // Paid: a small welcome moment that waits for the credits to land. Cancelled: one quiet line.
        if (checkout === 'success') {
          let before = -1;
          try { before = Number(sessionStorage.getItem('aiwebvideo_credits_before') ?? -1); } catch { /* ignore */ }
          await returnFromCheckout();
          openModal({ type: 'thanks', before });
        } else await returnFromCheckout();
        if (checkout !== 'success') toast(t(checkout === 'failed' ? 'checkoutFailed' : 'checkoutCancelled'));
        try { sessionStorage.removeItem('aiwebvideo_credits_before'); } catch { /* ignore */ }
        window.history.replaceState(null, '', window.location.pathname);
      }
    };
    void boot();
    const onPop = () => void applyRoute().then(() => { if (parseRoute(window.location.pathname).name === 'home') newChat(); });
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'k') { event.preventDefault(); window.dispatchEvent(new Event('linklest:search')); }
      if (mod && event.shiftKey && event.key.toLowerCase() === 'o') { event.preventDefault(); newChat(); }
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Hide the crawlable "About" block once there is a conversation on screen.
  useEffect(() => {
    const seo = document.getElementById('seo');
    if (seo) seo.hidden = chatOpen;
  }, [chatOpen]);

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        {!online && <div className="offline" role="status">{t('offline')}</div>}
        <Topbar />
        {notFound ? <div className="center-note">{t('notFound')}</div> : chatOpen ? <Thread /> : <Empty />}
        {/* Like ChatGPT and Claude inside a chat: the message box always sits at the bottom, before and after the
            first message, so it never moves. */}
        {shared ? (
          <div className="made-with"><button className="btn btn--primary" onClick={() => { newChat(); }}><Mark size={18} tile />{t('makeOne')}</button></div>
        ) : !notFound && (
          <div className="dock"><Composer autoFocus={!chatOpen && window.matchMedia('(min-width: 900px)').matches} /></div>
        )}
      </main>
      <Modals />
      <Toast />
    </div>
  );
}

