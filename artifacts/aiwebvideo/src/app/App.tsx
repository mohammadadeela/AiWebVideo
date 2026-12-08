import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Composer } from './components/Composer';
import { AssistantMessage, UserMessage } from './components/Message';
import { AuthModal } from './components/AuthModal';
import { CheckoutModal } from './components/Checkout';
import { ConnectorsPage, FeaturesPage, HelpPage, PricingPage, ProjectPage, ProjectsPage } from './components/Pages';
import { ExamplesPage } from './components/Examples';
import { ConnectModal, ProductsModal } from './components/Connect';
import { FilesModal } from './components/Files';
import { BillingModal, InviteModal, LegalModal, SettingsModal, ThanksModal, UpgradeModal } from './components/Dialogs';
import { Mark } from './components/Logo';
import { IconNew, IconSidebar } from './icons';
import { FEATURES, FOR_YOU, type Feature, type Starter } from './features';
import { STARTER_ICONS, StarterCard } from './components/Starter';
import { t, useT } from './i18n';
import { afterSignIn, applyRoute, loadChats, loadMe, newChat, openModal, openPage, parseRoute, rememberReferral, returnFromCheckout, setDraft, setOnline, setTool, toast, toggleSidebar, useStore } from './store';
import { completeGoogleRedirect } from './google';

interface PageContent { intro: string; steps: string[]; faqs: Array<[string, string]> }
interface PageData { path?: string; heading?: string; starter?: Starter | null; content?: PageContent | null; related?: Array<{ path: string; label: string }> }

/** What the server rendered for this entry URL (its heading and lead card). Only used while still on that URL. */
function readPageData(): PageData {
  try {
    const data = JSON.parse(document.getElementById('page-data')?.textContent || '{}') as PageData;
    const here = window.location.pathname.replace(/\/+$/, '') || '/';
    return data.path === here ? data : {};
  } catch { return {}; }
}

/**
 * Under the first screen of an entry page: what this page makes, how, and the questions people ask. The same words
 * the server sends in the first response, so a search engine reads what a person sees. Signed-in people know the
 * product already and do not get it.
 */
function Learn({ content, related }: { content: PageContent; related: Array<{ path: string; label: string }> }) {
  return (
    <section className="learn" aria-label={t('howItWorks')}>
      <p className="learn__intro">{content.intro}</p>
      <h2>{t('howItWorks')}</h2>
      <ol className="learn__steps">{content.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <h2>{t('faq')}</h2>
      <div className="faq">
        {content.faqs.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
      </div>
      {related.length > 0 && (
        <nav className="learn__more" aria-label={t('moreFrom')}>
          <h2>{t('moreFrom')}</h2>
          <ul>{related.map((link) => <li key={link.path}><a href={link.path}>{link.label}</a></li>)}</ul>
        </nav>
      )}
    </section>
  );
}

function Empty() {
  useT();
  const page = readPageData();
  const signedIn = useStore((s) => Boolean(s.me?.user));
  const learn = page.content && !signedIn ? page.content : null;
  const [tab, setTab] = useState<Feature['id'] | 'for-you'>('for-you');
  const lead = page.starter && STARTER_ICONS[page.starter.icon] ? page.starter : null;
  const base = tab === 'for-you' ? FOR_YOU : FEATURES.find((feature) => feature.id === tab)?.starters ?? FOR_YOU;
  // An entry page leads with its own card; the rest of the row never repeats the same kind.
  const cards = lead && tab === 'for-you' ? [lead, ...base.filter((card) => card.icon !== lead.icon).slice(0, 3)] : base;
  const first = (
    <>
      <div className="empty__hero">
        <Mark size={44} className="empty__mark" />
        <h1 className="empty__title">{page.heading || t('tagline')}</h1>
      </div>
      <div className="empty__below">
        <div className="tabs" role="tablist" aria-label={t('features')}>
          <button role="tab" aria-selected={tab === 'for-you'} className="tab" onClick={() => { setTab('for-you'); setTool(null); }}>{t('forYou')}</button>
          {FEATURES.map((feature) => {
            const Icon = STARTER_ICONS[feature.icon];
            // A category shows its cards and sets the chat box to its tool; a card then makes the finer choices.
            return <button key={feature.id} role="tab" aria-selected={tab === feature.id} className="tab" onClick={() => { setTab(feature.id); setTool(feature.tool); }}><Icon size={15} />{feature.name}</button>;
          })}
        </div>
        <div className="starters" key={tab}>
          {cards.map((card, index) => <StarterCard key={`${tab}-${card.title}`} starter={card} lead={Boolean(lead) && tab === 'for-you' && index === 0} index={index} />)}
        </div>
      </div>
    </>
  );
  // With a learn section the first screen keeps its full height and the section starts below it.
  if (!learn) return <div className="empty">{first}</div>;
  return (
    <div className="empty empty--long">
      <div className="empty__first">{first}</div>
      <Learn content={learn} related={page.related ?? []} />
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
  const page = useStore((s) => s.page);
  const pageTitles: Record<string, string> = { features: t('features'), pricing: t('pricing'), help: t('help'), projects: t('projects'), project: t('projects'), connectors: t('connectors'), examples: t('examples') };
  const title = chats.find((chat) => chat.id === chatId)?.title ?? (page ? pageTitles[page] : '');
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
          <button className="btn btn--ghost topbar__pricing" onClick={() => openPage('pricing')}>{t('pricing')}</button>
          <button className="btn btn--ghost" onClick={() => openModal({ type: 'auth', reason: 'login' })}>{t('login')}</button>
          <button className="btn btn--primary" onClick={() => openModal({ type: 'auth', reason: 'signup' })}>{t('signup')}</button>
        </div>
      )}
    </header>
  );
}

function Toast() {
  const text = useStore((s) => s.toast);
  const action = useStore((s) => s.toastAction);
  return text ? <div className="toast" role="status">{text}{action && <button className="toast__action" onClick={action.onClick}>{action.label}</button>}</div> : null;
}

function Modals() {
  const modal = useStore((s) => s.modal);
  if (!modal) return null;
  if (modal.type === 'auth') return <AuthModal />;
  if (modal.type === 'upgrade') return <UpgradeModal topup={modal.topup} needed={modal.needed} />;
  if (modal.type === 'checkout') return <CheckoutModal product={modal.product} />;
  if (modal.type === 'settings') return <SettingsModal tab={modal.tab} />;
  if (modal.type === 'legal') return <LegalModal id={modal.id} />;
  if (modal.type === 'thanks') return <ThanksModal before={modal.before} />;
  if (modal.type === 'invite') return <InviteModal />;
  if (modal.type === 'billing') return <BillingModal />;
  if (modal.type === 'connect') return <ConnectModal provider={modal.provider} />;
  if (modal.type === 'products') return <ProductsModal />;
  if (modal.type === 'files') return <FilesModal />;
  return null;
}

export function App() {
  const messages = useStore((s) => s.messages);
  const loading = useStore((s) => s.loadingChat);
  const notFound = useStore((s) => s.notFound);
  const shared = useStore((s) => s.shared);
  const online = useStore((s) => s.online);
  const page = useStore((s) => s.page);
  const projectId = useStore((s) => s.projectId);
  const chatOpen = messages.length > 0 || loading;
  const pageView = page === 'features' ? <FeaturesPage />
    : page === 'pricing' ? <PricingPage />
      : page === 'help' ? <HelpPage />
        : page === 'projects' ? <ProjectsPage />
          : page === 'connectors' ? <ConnectorsPage />
          : page === 'examples' ? <ExamplesPage />
            : page === 'project' && projectId ? <ProjectPage key={projectId} id={projectId} /> : null;

  useEffect(() => {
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

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        {!online && <div className="offline" role="status">{t('offline')}</div>}
        <Topbar />
        {notFound ? <div className="center-note">{t('notFound')}</div> : pageView && !chatOpen ? pageView : chatOpen ? <Thread /> : <Empty />}
        {/* Like ChatGPT and Claude inside a chat: the message box always sits at the bottom, before and after the
            first message, so it never moves. */}
        {shared ? (
          <div className="made-with"><button className="btn btn--primary" onClick={() => { newChat(); }}>{t('makeOne')}</button></div>
        ) : !notFound && (!pageView || chatOpen || page === 'project') && (
          <div className="dock"><Composer autoFocus={!chatOpen && window.matchMedia('(min-width: 900px)').matches} /></div>
        )}
      </main>
      <Modals />
      <Toast />
    </div>
  );
}

