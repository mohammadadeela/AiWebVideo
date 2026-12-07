import { useEffect, useState, type ReactNode } from 'react';
import { api, type Catalog, type ChatSummary } from '../api';
import { FEATURES } from '../features';
import { t, useT } from '../i18n';
import { IconArrowRight, IconCheck, IconFolder, IconPlug, IconSparkle } from '../icons';
import { createProject, loadConnections, loadProjects, openChat, openModal, openPage, openProject, startWith, toast, useStore } from '../store';
import { PROVIDER_INFO, ProviderLogo, connectProvider, providerInfo, type ProviderKind } from './Connect';
import { Mark } from './Logo';
import { CurrentPlanBanner, PlanCards, PlanTrust, TopupCards } from './Dialogs';
import { prewarmCheckout } from './Checkout';
import { STARTER_ICONS, StarterCard } from './Starter';
import { FeatureVisual, HeroShowcase } from './Showcase';
import { BRAND } from '../../lib/brand';

/* ------------------------------------------------------------------------------------------------------------ */
/* Shared bits                                                                                                   */


/** A page section. Content is simply there: no entrance animations. */
function Reveal({ children, className = '', as = 'section', id }: { children: ReactNode; className?: string; as?: 'section' | 'div'; id?: string }) {
  const Tag = as;
  return <Tag id={id} className={className}>{children}</Tag>;
}

function PageShell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`page ${className}`}><div className="page__inner">{children}</div></div>;
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Features: every feature, what it does and how to use it, with real pictures made by Linklest (Showcase.tsx).   */

export function FeaturesPage() {
  useT();
  return (
    <PageShell className="page--features">
      <header className="fx-hero">
        <Mark size={52} tile className="fx-hero__mark" />
        <span className="eyebrow">{t('featuresEyebrow')}</span>
        <h1 className="fx-hero__title">{t('featuresTitle')}</h1>
        <p className="fx-hero__sub">{t('featuresSub')}</p>
        <HeroShowcase />
        <div className="fx-hero__actions">
          <button className="btn btn--primary btn--lg" onClick={() => startWith('')}>{t('startFree')}</button>
          <button className="btn btn--line btn--lg" onClick={() => openPage('examples')}>{t('seeExamples')}</button>
        </div>
        <nav className="fx-toc" aria-label={t('features')}>
          {FEATURES.map((feature) => {
            const Icon = STARTER_ICONS[feature.icon];
            return <a key={feature.id} href={`#fx-${feature.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`fx-${feature.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}><Icon size={15} />{feature.name}</a>;
          })}
        </nav>
      </header>

      {FEATURES.map((feature, index) => {
        const Icon = STARTER_ICONS[feature.icon];
        return (
          <Reveal key={feature.id} id={`fx-${feature.id}`} className={`fx ${index % 2 ? 'fx--flip' : ''}`}>
            <div className="fx__text">
              <span className="fx__label"><Icon size={16} />{feature.name}</span>
              <h2>{feature.title}</h2>
              <p>{feature.body}</p>
              <ol className="fx__steps">{feature.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              <button className="btn btn--primary" onClick={() => startWith(feature.prompt)}>{t('tryIt')} <IconArrowRight size={16} /></button>
            </div>
            <div className="fx__visual"><FeatureVisual id={feature.id} /></div>
          </Reveal>
        );
      })}

      <Reveal className="fx fx--wide">
        <div className="fx__text">
          <span className="fx__label"><IconFolder size={16} />{t('projects')}</span>
          <h2>{t('featProjectsTitle')}</h2>
          <p>{t('featProjectsBody')}</p>
          <button className="btn btn--line" onClick={() => openPage('projects')}>{t('openProjects')} <IconArrowRight size={16} /></button>
        </div>
        <div className="fx__text">
          <span className="fx__label"><IconPlug size={16} />{t('connectors')}</span>
          <h2>{t('featConnectorsTitle')}</h2>
          <p>{t('featConnectorsBody')}</p>
          <button className="btn btn--line" onClick={() => openPage('connectors')}>{t('seeConnectors')} <IconArrowRight size={16} /></button>
        </div>
      </Reveal>

      <Reveal className="fx-cta">
        <h2>{t('featuresCta')}</h2>
        <p>{t('featuresCtaSub')}</p>
        <button className="btn btn--primary btn--lg" onClick={() => startWith('')}>{t('startFree')}</button>
      </Reveal>
    </PageShell>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Pricing                                                                                                       */

export function PricingPage() {
  useT();
  const me = useStore((s) => s.me);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => { api.plans().then(setCatalog).catch(() => setCatalog(null)); if (me?.user) prewarmCheckout(); }, [me?.user?.id]);
  const prices = me?.prices;
  const rows: Array<[string, number | undefined]> = prices ? [
    [t('rowFast'), prices.fast], [t('rowPro'), prices.pro], [t('rowLink'), prices.linkRead], [t('rowImage'), prices.image],
    [t('rowVoice'), prices.voice], [t('rowLinkVideo'), prices.linkVideo], [t('rowVideo8'), prices.video[8]], [t('rowVideo15'), prices.video[15]], [t('rowVideo30'), prices.video[30]],
  ] : [];
  return (
    <PageShell className="page--pricing">
      <header className="page-head">
        <span className="eyebrow">{t('pricing')}</span>
        <h1>{t('pricingTitle')}</h1>
        <p>{t('pricingSub', { n: (me?.starterCredits ?? 0).toLocaleString('en-US'), daily: prices?.freeDaily ?? 0 })}</p>
      </header>
      <CurrentPlanBanner catalog={catalog} />
      <PlanCards catalog={catalog} />
      <PlanTrust />
      <Reveal className="pricing-block">
        <h2>{t('topUpTitle')}</h2>
        <p className="muted">{catalog?.member ? t('topUpMember') : t('topUpMembersOnly')}</p>
        {catalog?.member ? <TopupCards catalog={catalog} /> : (
          <div className="price-strip">
            {(catalog?.topups ?? []).map((pack) => <span key={pack.id}><strong>{pack.credits.toLocaleString('en-US')}</strong> {t('credits', { n: '' }).trim()} · ${pack.price}</span>)}
          </div>
        )}
      </Reveal>
      <Reveal className="pricing-block">
        <h2>{t('whatCreditBuys')}</h2>
        <div className="price-table">
          {rows.map(([label, value]) => <div key={label} className="price-table__row"><span>{label}</span><strong>{t('credits', { n: (value ?? 0).toLocaleString('en-US') })}</strong></div>)}
        </div>
        <p className="muted small">{t('pricesNote')}</p>
      </Reveal>
      <Reveal className="pricing-block">
        <h2>{t('faq')}</h2>
        <HelpFaq />
      </Reveal>
    </PageShell>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Help                                                                                                          */

function HelpFaq() {
  useT();
  const me = useStore((s) => s.me);
  const items: Array<[string, string]> = [
    [t('faqCreditQ'), t('faqCreditA', { chat: me?.prices.fast ?? '—', video: (me?.prices.linkVideo ?? me?.prices.video[15] ?? 0).toLocaleString('en-US') })],
    [t('faqCancelQ'), t('faqCancelA')],
    [t('faqFailQ'), t('faqFailA')],
    [t('faqRefundQ'), t('faqRefundA')],
    [t('faqPhotoQ'), t('faqPhotoA')],
    [t('faqLangQ'), t('faqLangA')],
    [t('faqOwnQ'), t('faqOwnA')],
    [t('faqPrivacyQ'), t('faqPrivacyA')],
  ];
  return <div className="faq faq--page">{items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>;
}

export function HelpPage() {
  useT();
  const steps: Array<[string, string]> = [[t('help1T'), t('help1B')], [t('help2T'), t('help2B')], [t('help3T'), t('help3B')], [t('help4T'), t('help4B')]];
  return (
    <PageShell className="page--help">
      <header className="page-head">
        <span className="eyebrow">{t('help')}</span>
        <h1>{t('helpTitle')}</h1>
        <p>{t('helpSub')}</p>
      </header>
      <div className="help-steps">
        {steps.map(([title, body], index) => (
          <Reveal as="div" key={title} className="help-step"><span className="help-step__n">{index + 1}</span><h3>{title}</h3><p>{body}</p></Reveal>
        ))}
      </div>
      <Reveal className="pricing-block">
        <h2>{t('faq')}</h2>
        <HelpFaq />
      </Reveal>
      <Reveal className="pricing-block help-contact">
        <h2>{t('stillStuck')}</h2>
        <p className="muted">{t('stillStuckSub')}</p>
        <div className="help-contact__row">
          <a className="btn btn--primary" href={`mailto:${BRAND.supportEmail}?subject=${encodeURIComponent('Linklest help')}`}>{t('emailUs')}</a>
          <button className="btn btn--line" onClick={() => openModal({ type: 'legal', id: 'terms' })}>{t('terms')}</button>
          <button className="btn btn--line" onClick={() => openModal({ type: 'legal', id: 'privacy' })}>{t('privacy')}</button>
          <button className="btn btn--line" onClick={() => openModal({ type: 'legal', id: 'refund' })}>{t('refund')}</button>
        </div>
      </Reveal>
    </PageShell>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Projects                                                                                                      */

function ProjectForm({ onDone, initial }: { onDone: (saved: boolean) => void; initial?: { name: string; instructions: string } }) {
  useT();
  const [name, setName] = useState(initial?.name ?? '');
  const [instructions, setInstructions] = useState(initial?.instructions ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const project = await createProject(name.trim(), instructions.trim());
    setBusy(false);
    if (project) { onDone(true); openProject(project.id); }
  };
  return (
    <div className="project-form">
      <input className="field" placeholder={t('projectName')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-autofocus autoFocus />
      <textarea className="field field--area" placeholder={t('projectInstructionsPh')} value={instructions} maxLength={4000} rows={4} onChange={(e) => setInstructions(e.target.value)} />
      <div className="project-form__actions">
        <button className="btn btn--ghost" onClick={() => onDone(false)}>{t('cancel')}</button>
        <button className="btn btn--primary" disabled={!name.trim() || busy} onClick={() => void save()}>{t('createProject')}</button>
      </div>
    </div>
  );
}

export function ProjectsPage() {
  useT();
  const me = useStore((s) => s.me);
  const projects = useStore((s) => s.projects);
  const [creating, setCreating] = useState(false);
  useEffect(() => { void loadProjects(); }, [me?.user?.id]);
  return (
    <PageShell className="page--projects">
      <header className="page-head page-head--row">
        <div>
          <h1>{t('projects')}</h1>
          <p>{t('projectsSub')}</p>
        </div>
        <button className="btn btn--primary" onClick={() => (me?.user ? setCreating(true) : openModal({ type: 'auth', reason: 'signup' }))}>{t('newProject')}</button>
      </header>
      {creating && <ProjectForm onDone={() => setCreating(false)} />}
      {projects.length === 0 && !creating ? (
        <div className="empty-state">
          <span className="empty-state__icon"><IconFolder size={26} /></span>
          <h2>{t('noProjects')}</h2>
          <p>{t('noProjectsSub')}</p>
          <button className="btn btn--line" onClick={() => (me?.user ? setCreating(true) : openModal({ type: 'auth', reason: 'signup' }))}>{t('newProject')}</button>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((project) => (
            <button key={project.id} className="project-card" onClick={() => openProject(project.id)}>
              <span className="project-card__icon"><IconFolder size={18} /></span>
              <strong>{project.name}</strong>
              <span className="project-card__text">{project.instructions || t('noInstructions')}</span>
              <span className="project-card__meta">{project.chats === 1 ? t('oneChat') : t('nChats', { n: project.chats })}</span>
            </button>
          ))}
        </div>
      )}
    </PageShell>
  );
}

export function ProjectPage({ id }: { id: string }) {
  useT();
  const [project, setProject] = useState<{ id: string; name: string; instructions: string } | null>(null);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [instructions, setInstructions] = useState('');
  const [name, setName] = useState('');
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    api.project(id).then((data) => {
      if (!live) return;
      setProject(data.project); setChats(data.chats); setInstructions(data.project.instructions); setName(data.project.name);
    }).catch(() => live && setMissing(true));
    return () => { live = false; };
  }, [id]);
  if (missing) return <PageShell><div className="empty-state"><h2>{t('projectMissing')}</h2><button className="btn btn--line" onClick={() => openPage('projects')}>{t('projects')}</button></div></PageShell>;
  if (!project) return <PageShell><div className="checkout__loading"><span className="spinner" /></div></PageShell>;
  const dirty = instructions !== project.instructions || name !== project.name;
  const save = async () => {
    setSaving(true);
    try {
      await api.updateProject(project.id, { name: name.trim() || project.name, instructions });
      setProject({ ...project, name: name.trim() || project.name, instructions });
      void loadProjects();
      toast(t('saved'));
    } catch { toast(t('errGeneric')); }
    setSaving(false);
  };
  const remove = async () => {
    try { await api.deleteProject(project.id); await loadProjects(); openPage('projects'); toast(t('projectDeleted')); } catch { toast(t('errGeneric')); }
  };
  return (
    <PageShell className="page--project">
      <button className="link checkout__back" onClick={() => openPage('projects')}>← {t('projects')}</button>
      <input className="project-title" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label={t('projectName')} />
      <div className="project-layout">
        <section className="project-main">
          <div className="section-label">{t('projectChats')}</div>
          {chats.length === 0 ? <p className="muted">{t('projectNoChats')}</p> : (
            <div className="project-chats">
              {chats.map((chat) => (
                <button key={chat.id} className="project-chat" onClick={() => void openChat(chat.id)}>
                  <span>{chat.title}</span>
                  <small>{new Date(chat.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small>
                </button>
              ))}
            </div>
          )}
          <p className="muted small project-hint">{t('projectHint')}</p>
        </section>
        <aside className="project-side">
          <div className="section-label">{t('projectInstructions')}</div>
          <textarea className="field field--area" rows={8} maxLength={4000} value={instructions} placeholder={t('projectInstructionsPh')} onChange={(e) => setInstructions(e.target.value)} />
          <div className="project-form__actions">
            <button className="btn btn--danger-ghost btn--sm" onClick={() => void remove()}>{t('deleteProject')}</button>
            <button className="btn btn--primary btn--sm" disabled={!dirty || saving} onClick={() => void save()}>{t('save')}</button>
          </div>
        </aside>
      </div>
    </PageShell>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Connectors and plugins: what works today, and which integrations people ask for next. Nothing pretends to be   */
/* connected.                                                                                                    */

const WORKS_TODAY: Array<{ name: string; body: string }> = [
  { name: 'Any website', body: 'Landing pages, apps, portfolios: paste the address.' },
  { name: 'Online stores', body: 'Shopify, WooCommerce, Salla, Zid, Etsy and Amazon product pages.' },
  { name: 'Property listings', body: 'Listing pages from agencies and portals.' },
  { name: 'Restaurants & cafés', body: 'Menus, Google-style pages and websites.' },
  { name: 'Articles & blogs', body: 'News, blog posts and guides become explainers.' },
  { name: 'Photos & PDFs', body: 'Attach product photos, rooms, floor plans, menus.' },
];

export function ConnectorsPage() {
  useT();
  const me = useStore((s) => s.me);
  const connections = useStore((s) => s.connections);
  const [requested, setRequested] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!me?.user) { setLoaded(true); return; }
    void loadConnections().finally(() => setLoaded(true));
    api.connectorRequests().then((data) => setRequested(data.requested)).catch(() => undefined);
  }, [me?.user?.id]);
  // Back from Google sign-in: say how it went, then clean the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const done = params.get('connected');
    const failed = params.get('connect');
    if (!done && !failed) return;
    const reason = params.get('reason');
    if (done) toast(t('connectedTo', { name: providerInfo(done)?.name ?? done }));
    else if (failed === 'failed' && reason) toast(reason);
    else toast(t(failed === 'cancelled' ? 'connectCancelled' : 'connectFailed'));
    window.history.replaceState(window.history.state, '', '/connectors');
  }, []);
  const ask = async (id: string) => {
    if (!me?.user) { openModal({ type: 'auth', reason: 'signup' }); return; }
    setRequested((current) => [...new Set([...current, id])]);
    try { await api.requestConnector(id); toast(t('connectorRequested')); } catch { toast(t('errGeneric')); }
  };
  const disconnect = async (id: string) => {
    try { await api.disconnect(id); await loadConnections(); toast(t('disconnected')); } catch { toast(t('errGeneric')); }
  };
  const stateOf = (id: string) => connections.find((item) => item.id === id);
  const groups: Array<{ title: string; sub: string; kinds: ProviderKind[] }> = [
    { title: t('groupStores'), sub: t('groupStoresSub'), kinds: ['store'] },
    { title: t('groupSave'), sub: t('groupSaveSub'), kinds: ['google', 'hook'] },
    { title: t('groupSocial'), sub: t('groupSocialSub'), kinds: ['oauth'] },
  ];
  const connectedCount = connections.filter((item) => item.connected).length;
  return (
    <PageShell className="page--connectors">
      <header className="page-head">
        <span className="eyebrow">{t('connectors')}</span>
        <h1>{t('connectorsTitle')}</h1>
        <p>{t('connectorsSub')}</p>
        {me?.user && loaded && <p className="connectors-count">{connectedCount ? t('appsConnected', { n: connectedCount }) : t('noAppsYet')}</p>}
      </header>
      {groups.map((group) => (
        <Reveal key={group.title} className="pricing-block">
          <h2>{group.title}</h2>
          <p className="muted">{group.sub}</p>
          <div className="app-grid">
            {PROVIDER_INFO.filter((info) => group.kinds.includes(info.kind)).map((info) => {
              const connection = stateOf(info.id);
              const connected = Boolean(connection?.connected);
              const waiting = (info.kind === 'oauth' || info.kind === 'google') && Boolean(me?.user) && connection?.state !== 'ready';
              const asked = requested.includes(info.id);
              return (
                <div key={info.id} className={`app ${connected ? 'app--on' : ''}`}>
                  <div className="app__top">
                    <ProviderLogo info={info} />
                    <div className="app__name">
                      <strong>{info.name}</strong>
                      {connected ? <span className="pill pill--on"><IconCheck size={12} /> {connection?.label || t('connectedShort')}</span>
                        : waiting ? <span className="pill">{t('comingSoon')}</span> : null}
                    </div>
                  </div>
                  <p>{info.body}</p>
                  {connection?.error && connected && <p className="app__error">{t('lastSendFailed')}: {connection.error}</p>}
                  <div className="app__actions">
                    {connected ? (
                      <>
                        {info.kind === 'store' && <button className="btn btn--sm btn--line" onClick={() => openModal({ type: 'products' })}>{t('seeProducts')}</button>}
                        <button className="btn btn--sm btn--ghost" onClick={() => void disconnect(info.id)}>{t('disconnect')}</button>
                      </>
                    ) : waiting ? (
                      <button className={`btn btn--sm ${asked ? 'btn--ghost' : 'btn--line'}`} disabled={asked} onClick={() => void ask(info.id)}>{asked ? t('requested') : t('requestIt')}</button>
                    ) : (
                      <button className="btn btn--sm btn--primary" onClick={() => connectProvider(info.id, connection)}>{t('connect')}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Reveal>
      ))}
      <Reveal className="pricing-block">
        <h2><IconCheck size={18} /> {t('worksToday')}</h2>
        <p className="muted">{t('worksTodaySub')}</p>
        <div className="connector-grid">
          {WORKS_TODAY.map((item) => (
            <div key={item.name} className="connector connector--on"><strong>{item.name}</strong><span>{item.body}</span><em>{t('readyNow')}</em></div>
          ))}
        </div>
      </Reveal>
      <Reveal className="pricing-block">
        <h2><IconSparkle size={18} /> {t('plugins')}</h2>
        <p className="muted">{t('pluginsSub')}</p>
        <div className="starters starters--wide">
          {FEATURES.map((feature, index) => (
            <StarterCard key={feature.id} index={index} starter={{ icon: feature.icon, title: feature.name, from: feature.steps[0], meta: t('use'), prompt: feature.prompt }} onPick={(starter) => startWith(starter.prompt)} />
          ))}
        </div>
      </Reveal>
    </PageShell>
  );
}
