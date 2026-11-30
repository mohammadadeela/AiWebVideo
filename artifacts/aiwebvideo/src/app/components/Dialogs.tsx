import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Mark } from './Logo';
import { IconCheck } from '../icons';
import { t, useT } from '../i18n';
import { api, type Catalog } from '../api';
import { checkout, closeModal, loadChats, loadMe, logout, newChat, openModal, openPage, toast, useStore } from '../store';
import { legalDocs } from '../../../../api-server/src/linklest/legal';
import { BRAND } from '../../lib/brand';

/* ------------------------------------------------------------------------------------------------------------ */
/* Plans: three monthly plans, one marked "Most popular". Top-ups show when credits are low (or were asked for).   */

/** The name people see for a plan id (legacy ids from before Nov 2026 included). */
export function planName(plan: string | null | undefined): string {
  switch (plan) {
    case 'lk_plus': return 'Plus';
    case 'lk_pro': return 'Pro';
    case 'lk_max': return 'Max';
    case 'creator': return 'Pro';
    case 'pro': return 'Pro';
    case 'agency': return 'Agency';
    default: return t('freePlan');
  }
}

export function UpgradeModal({ topup = false }: { topup?: boolean }) {
  useT();
  const me = useStore((s) => s.me);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    api.plans().then(setCatalog).catch(() => setCatalog(null));
  }, []);
  const low = (me?.credits ?? 0) < (me?.prices.video[15] ?? 0);
  const [showTopups, setShowTopups] = useState(topup);
  const onPlan = Boolean(me?.user && me.user.plan !== 'free');
  const buy = (id: string) => { void checkout(id); };

  return (
    <Modal onClose={closeModal} wide label={t('plansTitle')}>
      <div className="plans-head">
        <h2 className="modal__title">{showTopups ? t('topUpTitle') : t('plansTitle')}</h2>
        <p className="modal__sub">{showTopups ? t('topUpSub') : t('plansSub')}</p>
      </div>
      {!showTopups ? (
        <>
          <div className="plans plans--3">
            {(catalog?.plans ?? []).map((plan) => (
              <div key={plan.id} className={`plan${plan.popular ? ' plan--popular' : ''}${plan.current ? ' plan--current' : ''}`}>
                {plan.popular && <span className="plan__ribbon">{t('mostPopular')}</span>}
                <div className="plan__name">{plan.name}</div>
                <div className="plan__price">${plan.price}<small>{t('perMonth')}</small></div>
                <div className="plan__credits">{t('credits', { n: plan.credits.toLocaleString('en-US') })}<small>{t('everyMonthShort')}</small></div>
                <div className="plan__value">{plan.videos === 1 ? t('approxVideo') : t('approxVideos', { n: plan.videos })} · {t('approxMessages', { n: plan.messages.toLocaleString('en-US') })}</div>
                <ul>{plan.points.map((line) => <li key={line}><IconCheck size={16} />{line}</li>)}</ul>
                <button className={`btn btn--block ${plan.popular ? 'btn--primary' : 'btn--line'}`} disabled={plan.current || (onPlan && !plan.current)} onClick={() => buy(plan.id)}>
                  {plan.current ? t('currentPlan') : t('getPlan', { name: plan.name })}
                </button>
              </div>
            ))}
            {!catalog && [0, 1, 2].map((key) => <div key={key} className="plan plan--skeleton" />)}
          </div>
          {onPlan && !catalog?.plans.some((plan) => plan.current) && <p className="plans-note">{t('legacyPlanNote', { name: planName(me?.user?.plan) })}</p>}
          {onPlan && <p className="plans-note">{t('switchPlanNote')} <button className="link" onClick={() => openModal({ type: 'billing' })}>{t('billing')}</button></p>}
          {(low || topup) && (
            <button className="plans-topup" onClick={() => setShowTopups(true)}>
              <span><strong>{t('outShort')}</strong> {t('topUpLine', { price: catalog ? `$${catalog.topups[0]?.price}` : '' })}</span>
              <span aria-hidden="true">→</span>
            </button>
          )}
        </>
      ) : (
        <>
          <div className="packs">
            {(catalog?.topups ?? []).map((pack, index) => (
              <button key={pack.id} className={`pack${index === 1 ? ' pack--best' : ''}`} onClick={() => buy(pack.id)}>
                <span className="pack__credits">{pack.credits.toLocaleString('en-US')}</span>
                <span className="pack__label">{t('credits', { n: '' }).trim()}</span>
                <strong className="pack__price">${pack.price}</strong>
                <span className="pack__videos">{pack.videos >= 1 ? (pack.videos === 1 ? t('approxVideo') : t('approxVideos', { n: pack.videos })) : t('forMessages')}</span>
              </button>
            ))}
          </div>
          <p className="plans-note">{t('topUpVsPlan')} <button className="link" onClick={() => setShowTopups(false)}>{t('seePlans')}</button></p>
        </>
      )}
      <div className="faq">
        <div className="section-label">{t('faq')}</div>
        <details><summary>{t('faqCreditQ')}</summary><p>{t('faqCreditA', { chat: me?.prices.fast ?? '—', video: (me?.prices.video[15] ?? 0).toLocaleString('en-US') })}</p></details>
        <details><summary>{t('faqCancelQ')}</summary><p>{t('faqCancelA')}</p></details>
        <details><summary>{t('faqFailQ')}</summary><p>{t('faqFailA')}</p></details>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* After PayPal: a small welcome moment. Waits (up to ~30 s) for the verified payment to add the credits.        */

export function ThanksModal({ before }: { before: number }) {
  useT();
  const me = useStore((s) => s.me);
  const [tries, setTries] = useState(0);
  const arrived = Boolean(me?.user) && (before < 0 || (me?.credits ?? 0) > before);
  useEffect(() => {
    if (arrived || tries >= 10) return;
    const timer = setTimeout(() => { void loadMe().then(() => setTries((n) => n + 1)); }, 3000);
    return () => clearTimeout(timer);
  }, [arrived, tries]);
  const pro = Boolean(me?.user && me.user.plan !== 'free');
  const title = pro ? t('welcomePlan', { name: planName(me?.user?.plan) }) : t('creditsAdded');
  return (
    <Modal onClose={closeModal} label={title}>
      <div className="thanks">
        <Mark size={44} tile thinking={!arrived} />
        <h2 className="modal__title">{title}</h2>
        <div className="thanks__credits">{arrived ? t('credits', { n: (me?.credits ?? 0).toLocaleString() }) : t('creditsArriving')}</div>
        <button className="btn btn--primary btn--block" onClick={closeModal} data-autofocus>{t('startCreating')}</button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Invite friends: one link; both people get credits after the friend's first purchase.                         */

export function InviteModal() {
  useT();
  const [data, setData] = useState<{ link: string; reward: number; joined: number } | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { api.referral().then(setData).catch(() => { toast(t('errGeneric')); closeModal(); }); }, []);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const copy = async () => {
    if (!data) return;
    try { await navigator.clipboard.writeText(data.link); setCopied(true); } catch { toast(t('errGeneric')); }
  };
  const share = async () => {
    if (!data) return;
    try { await navigator.share({ title: BRAND.name, text: t('inviteShareText'), url: data.link }); } catch { /* closed */ }
  };
  return (
    <Modal onClose={closeModal} label={t('inviteTitle')}>
      <div className="thanks">
        <Mark size={40} tile />
        <h2 className="modal__title">{t('inviteTitle')}</h2>
        <p className="invite__line">{data ? t('inviteLine', { n: data.reward }) : ''}</p>
        <div className="invite__link">
          <input className="field" readOnly value={data?.link ?? ''} aria-label={t('inviteTitle')} onFocus={(e) => e.currentTarget.select()} dir="ltr" />
          <button className="btn btn--line" onClick={() => void copy()} disabled={!data}>{copied ? t('copied') : t('copyLink')}</button>
        </div>
        {canShare && <button className="btn btn--primary btn--block" onClick={() => void share()} disabled={!data}>{t('share')}</button>}
        {data && data.joined > 0 && <div className="invite__stat">{t('friendsJoined', { n: data.joined })}</div>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Billing: plan, credits, payments. Cancel is one honest step: no guilt, Pro stays until the period ends.        */

type Subscription = { id: string; plan: string; status: string; autoRenew: boolean; currentPeriodEnd: string | null };
type Payment = { id: string; kind: string; amountUsd: number; creditsGranted: number; status: string; createdAt: string };

function shortDate(value: string | null): string {
  if (!value) return '';
  try { return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch { return ''; }
}

export function BillingModal() {
  useT();
  return (
    <Modal onClose={closeModal} label={t('billing')}>
      <h2 className="modal__title">{t('billing')}</h2>
      <BillingPanel />
    </Modal>
  );
}

export function BillingPanel() {
  useT();
  const me = useStore((s) => s.me);
  const [subs, setSubs] = useState<Subscription[] | null>(null);
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => {
    api.subscriptions().then((data) => setSubs(data.subscriptions)).catch(() => setSubs([]));
    api.billingHistory().then((data) => setPayments(data.payments.filter((p) => p.status !== 'pending'))).catch(() => setPayments([]));
  };
  useEffect(load, []);
  const active = subs?.find((sub) => sub.status === 'active' || (sub.status === 'cancelled' && Boolean(sub.currentPeriodEnd) && new Date(sub.currentPeriodEnd!) > new Date()));
  const cancel = async () => {
    if (!active) return;
    setBusy(true);
    try { await api.cancelSubscription(active.id); toast(t('cancelledOk')); setConfirming(false); load(); }
    catch { toast(t('errGeneric')); }
    setBusy(false);
  };
  const end = shortDate(active?.currentPeriodEnd ?? null);
  return (
    <>
      <div className="settings-row">
        <span>{t('plan')}</span>
        <span className="billing__plan">
          {active ? <>{planName(active.plan)} <span className="tag">{active.status === 'active' && active.autoRenew ? t('renewsOn', { d: end }) : t('endsOn', { d: end })}</span></> : t('freePlan')}
        </span>
      </div>
      <div className="settings-row">
        <span>{t('credits', { n: (me?.credits ?? 0).toLocaleString() })}</span>
        <button className="btn btn--line btn--sm" onClick={() => openModal({ type: 'upgrade', topup: Boolean(active) })}>{active ? t('buyCredits') : t('seePlans')}</button>
      </div>
      {active && active.status === 'active' && active.autoRenew && (
        confirming ? (
          <div className="billing__confirm" role="alert">
            <p>{t('cancelConfirm', { d: end })}</p>
            <div className="billing__actions">
              <button className="btn btn--line" onClick={() => setConfirming(false)} disabled={busy}>{t('keepPlan')}</button>
              <button className="btn btn--danger" onClick={() => void cancel()} disabled={busy}>{t('cancelPlan')}</button>
            </div>
          </div>
        ) : (
          <button className="link billing__cancel" onClick={() => setConfirming(true)}>{t('cancelPlan')}</button>
        )
      )}
      <div className="section-label">{t('history')}</div>
      <div className="billing__list">
        {payments === null ? <div className="billing__empty">…</div>
          : payments.length === 0 ? <div className="billing__empty">{t('noPayments')}</div>
          : payments.slice(0, 12).map((payment) => (
            <div key={payment.id} className="billing__item">
              <span>{payment.kind.startsWith('subscription') ? t('planMonth') : t('creditsTopUp', { n: payment.creditsGranted.toLocaleString('en-US') })}</span>
              <span className="billing__meta">{shortDate(payment.createdAt)} · ${payment.amountUsd.toFixed(2)}{payment.status !== 'paid' ? ` · ${t('refunded')}` : ''}</span>
            </div>
          ))}
      </div>
      {me?.user && <p className="billing__note">{t('receiptsEmailed', { email: me.user.email })}</p>}
    </>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Settings: language, theme, version, sign out.                                                                 */

export type Theme = 'light' | 'dark' | 'system';
export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111113' : '#ffffff');
}
export function readTheme(): Theme {
  // Dark by default: the brand lives on black. Light and System stay one tap away in Settings.
  try { const value = localStorage.getItem('aiwebvideo_theme'); return value === 'light' || value === 'system' ? value : 'dark'; } catch { return 'dark'; }
}

type SettingsTab = 'general' | 'account' | 'usage' | 'billing' | 'data';

function UsagePanel() {
  useT();
  const me = useStore((s) => s.me);
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof api.usage>> | null>(null);
  useEffect(() => { setUsage(null); api.usage(days).then(setUsage).catch(() => setUsage({ days, total: 0, groups: [], daily: [], recent: [] })); }, [days]);
  const max = Math.max(1, ...(usage?.daily ?? []).map((day) => day.spent));
  return (
    <div className="usage">
      <div className="usage__cards">
        <div className="usage__card"><span>{t('balance')}</span><strong>{(me?.credits ?? 0).toLocaleString('en-US')}</strong><small>{t('credits', { n: '' }).trim()}</small></div>
        <div className="usage__card"><span>{t('usedInDays', { n: days })}</span><strong>{usage ? usage.total.toLocaleString('en-US') : '…'}</strong><small>{t('credits', { n: '' }).trim()}</small></div>
        <div className="usage__card"><span>{t('freeToday')}</span><strong>{Number(me?.freeMessagesLeft ?? '0')}</strong><small>{t('messagesLeft')}</small></div>
      </div>
      <div className="usage__head">
        <div className="section-label">{t('dailyUse')}</div>
        <div className="seg seg--sm">{[7, 30, 90].map((value) => <button key={value} aria-pressed={days === value} onClick={() => setDays(value)}>{t('nDays', { n: value })}</button>)}</div>
      </div>
      <div className="usage__chart" role="img" aria-label={t('dailyUse')}>
        {(usage?.daily ?? []).length === 0 ? <span className="muted small">{usage ? t('noUsage') : '…'}</span>
          : usage!.daily.map((day) => <i key={day.day} style={{ height: `${Math.max(4, (day.spent / max) * 100)}%` }} title={`${day.day}: ${day.spent.toLocaleString('en-US')}`} />)}
      </div>
      <div className="section-label">{t('byType')}</div>
      <div className="usage__groups">
        {(usage?.groups ?? []).map((group) => (
          <div key={group.label} className="usage__group">
            <span>{group.label}</span>
            <span className="usage__bar"><i style={{ width: `${usage && usage.total ? Math.max(2, (group.spent / usage.total) * 100) : 0}%` }} /></span>
            <strong>{group.spent.toLocaleString('en-US')}</strong>
          </div>
        ))}
      </div>
      <div className="section-label">{t('recentActivity')}</div>
      <div className="billing__list">
        {(usage?.recent ?? []).slice(0, 12).map((item, index) => (
          <div key={index} className="billing__item">
            <span>{item.label}{item.refund ? ` · ${t('returned')}` : ''}</span>
            <span className={`billing__meta ${item.refund ? 'usage__plus' : ''}`}>{shortDate(item.at)} · {item.units > 0 ? '+' : ''}{item.units.toLocaleString('en-US')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DataPanel() {
  useT();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const removeAll = async () => {
    setBusy(true);
    try { const result = await api.deleteAllChats(); toast(t('chatsDeleted', { n: result.deleted })); setConfirm(false); newChat(); await loadChats(); }
    catch { toast(t('errGeneric')); }
    setBusy(false);
  };
  return (
    <>
      <div className="settings-row">
        <span><strong>{t('exportData')}</strong><br /><small className="muted">{t('exportDataSub')}</small></span>
        <a className="btn btn--line btn--sm" href="/api/account/export" download>{t('export')}</a>
      </div>
      <div className="settings-row">
        <span><strong>{t('deleteChats')}</strong><br /><small className="muted">{t('deleteChatsSub')}</small></span>
        {confirm
          ? <span className="billing__actions"><button className="btn btn--line btn--sm" onClick={() => setConfirm(false)} disabled={busy}>{t('cancel')}</button><button className="btn btn--danger btn--sm" onClick={() => void removeAll()} disabled={busy}>{t('deleteAll')}</button></span>
          : <button className="btn btn--line btn--sm" onClick={() => setConfirm(true)}>{t('delete')}</button>}
      </div>
      <div className="settings-row">
        <span><strong>{t('deleteAccount')}</strong><br /><small className="muted">{t('deleteAccountSub')}</small></span>
        <a className="btn btn--line btn--sm" href={`mailto:${BRAND.supportEmail}?subject=${encodeURIComponent('Delete my Linklest account')}`}>{t('request')}</a>
      </div>
    </>
  );
}

export function SettingsModal({ tab: initial = 'general' }: { tab?: SettingsTab }) {
  useT();
  const me = useStore((s) => s.me);
  const [tab, setTab] = useState<SettingsTab>(me?.user ? initial : 'general');
  const [theme, setTheme] = useState<Theme>(readTheme());
  const [version, setVersion] = useState('');
  useEffect(() => { api.health().then((h) => setVersion(h.commit)).catch(() => setVersion('')); }, []);
  const chooseTheme = (value: Theme) => {
    setTheme(value);
    try { localStorage.setItem('aiwebvideo_theme', value); } catch { /* ignore */ }
    applyTheme(value);
  };
  const tabs: Array<[SettingsTab, string]> = me?.user
    ? [['general', t('general')], ['account', t('account')], ['usage', t('usage')], ['billing', t('billing')], ['data', t('dataControls')]]
    : [['general', t('general')]];
  return (
    <Modal onClose={closeModal} wide label={t('settings')}>
      <div className="settings">
        <nav className="settings__nav" aria-label={t('settings')}>
          <h2 className="settings__title">{t('settings')}</h2>
          {tabs.map(([id, label]) => <button key={id} className="settings__tab" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{label}</button>)}
        </nav>
        <div className="settings__body">
          {tab === 'general' && (
            <>
              <div className="settings-row">
                <span>{t('theme')}</span>
                <div className="seg">
                  {(['light', 'dark', 'system'] as Theme[]).map((value) => (
                    <button key={value} aria-pressed={theme === value} onClick={() => chooseTheme(value)}>{t(value)}</button>
                  ))}
                </div>
              </div>
              <div className="settings-row"><span>{t('replyLanguage')}</span><span className="muted small">{t('replyLanguageSub')}</span></div>
              <div className="settings-row"><span>{t('shortcuts')}</span><span className="muted small">{t('shortcutsList')}</span></div>
              <div className="settings-row">
                <span>{t('help')}</span>
                <span style={{ display: 'flex', gap: 12 }}>
                  <button className="link" onClick={() => openPage('help')}>{t('helpCenter')}</button>
                  <a className="link" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>
                </span>
              </div>
              <div className="settings-row">
                <span style={{ display: 'flex', gap: 12 }}>
                  <button className="link" onClick={() => openModal({ type: 'legal', id: 'terms' })}>{t('terms')}</button>
                  <button className="link" onClick={() => openModal({ type: 'legal', id: 'privacy' })}>{t('privacy')}</button>
                  <button className="link" onClick={() => openModal({ type: 'legal', id: 'refund' })}>{t('refund')}</button>
                </span>
                <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>{version ? t('version', { v: version }) : ''}</span>
              </div>
            </>
          )}
          {tab === 'account' && me?.user && (
            <>
              <div className="settings-profile">
                <span className="avatar avatar--lg">{me.user.email.slice(0, 1)}</span>
                <div><strong>{me.user.email}</strong><div className="muted small">{t('planIs', { name: planName(me.user.plan) })}</div></div>
              </div>
              <div className="settings-row"><span>{t('email')}</span><span className="muted">{me.user.email}</span></div>
              <div className="settings-row"><span>{t('plan')}</span><span className="billing__plan">{planName(me.user.plan)} <button className="link" onClick={() => setTab('billing')}>{t('manage')}</button></span></div>
              <div className="settings-row"><span>{t('signInMethod')}</span><span className="muted small">{t('signInMethodSub')}</span></div>
              <button className="btn btn--line btn--block" style={{ marginTop: 16 }} onClick={() => void logout()}>{t('logout')}</button>
            </>
          )}
          {tab === 'usage' && <UsagePanel />}
          {tab === 'billing' && <BillingPanel />}
          {tab === 'data' && <DataPanel />}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Legal: same text the server renders at /terms, /privacy and /refund.                                          */

export function LegalModal({ id }: { id: 'terms' | 'privacy' | 'refund' }) {
  useT();
  const doc = legalDocs(BRAND.supportEmail)[id];
  return (
    <Modal onClose={closeModal} wide label={doc.title}>
      <div style={{ display: 'grid', placeItems: 'center' }}><Mark size={32} tile /></div>
      <h2 className="modal__title">{doc.title}</h2>
      <div className="legal">
        {doc.sections.map(([heading, body]) => (
          <section key={heading}><h3>{heading}</h3><p>{body}</p></section>
        ))}
        <p style={{ marginTop: 18, color: 'var(--ink-3)', fontSize: 12 }}>{doc.updated}</p>
      </div>
    </Modal>
  );
}
