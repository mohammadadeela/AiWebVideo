import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Mark } from './Logo';
import { IconCheck } from '../icons';
import { setLang, t, useLang, useT, type Lang } from '../i18n';
import { api, ApiError } from '../api';
import { closeModal, loadMe, logout, openModal, toast, useStore } from '../store';
import { legalDocs } from '../../../../api-server/src/linklest/legal';
import { BRAND } from '../../lib/brand';

/* ------------------------------------------------------------------------------------------------------------ */
/* Upgrade: Free vs Pro, top-ups, three questions. One recommended option.                                       */

interface Plans {
  pro: { id: string; price: number; credits: number; videos: number; current: boolean };
  packs: Array<{ id: string; price: number; credits: number; videos: number; bonus: number }>;
  firstPurchaseBonus: number;
  proBonus: number;
}

export function UpgradeModal() {
  useT();
  const me = useStore((s) => s.me);
  const [plans, setPlans] = useState<Plans | null>(null);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    fetch('/api/plans', { credentials: 'same-origin' }).then((r) => r.json()).then(setPlans).catch(() => setPlans(null));
  }, []);

  const buy = async (id: string) => {
    if (!me?.user) { openModal({ type: 'auth', reason: 'signup' }); return; }
    setBusy(id);
    try { sessionStorage.setItem('aiwebvideo_credits_before', String(me.credits)); } catch { /* ignore */ }
    try {
      const response = await fetch('/api/paypal/checkout', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: id }),
      });
      const body = (await response.json().catch(() => ({}))) as { checkoutUrl?: string; error?: string };
      if (!response.ok || !body.checkoutUrl) throw new ApiError(response.status, 'CHECKOUT', body.error ?? 'error');
      window.location.href = body.checkoutUrl;
    } catch {
      toast(t('errGeneric'));
      setBusy('');
    }
  };

  const free = [
    ...(me?.starterCredits ? [t('featStarter', { n: me.starterCredits })] : []),
    ...(me?.prices.freeDaily ? [t('featDaily', { n: me.prices.freeDaily })] : []),
    t('featTopUp'),
  ];
  return (
    <Modal onClose={closeModal} wide label={t('upgrade')}>
      <h2 className="modal__title">{t('upgrade')}</h2>
      {plans && plans.firstPurchaseBonus > 0 && <div className="offer">{t('firstBonus', { n: plans.firstPurchaseBonus })}</div>}
      <div className="plans">
        <div className="plan">
          <div className="plan__name">{t('freePlan')} {!me?.user?.plan || me.user.plan === 'free' ? <span className="tag">{t('current')}</span> : null}</div>
          <div className="plan__price">$0</div>
          <ul>{free.map((line) => <li key={line}><IconCheck size={16} />{line}</li>)}</ul>
        </div>
        <div className="plan plan--pro">
          <div className="plan__name">{t('proPlan')} <span className="tag">{plans?.pro.current ? t('current') : t('recommended')}</span></div>
          <div className="plan__price">${plans?.pro.price ?? '—'}<small>{t('perMonth')}</small></div>
          <div className="plan__value">{plans ? `${t('credits', { n: plans.pro.credits.toLocaleString() })} · ${t('approxVideos', { n: plans.pro.videos })}` : ''}</div>
          {plans && plans.proBonus > 0 && !plans.pro.current && <div className="plan__bonus">{t('plusBonus', { n: plans.proBonus.toLocaleString() })}</div>}
          <ul>
            {[t('featMonthly'), t('featBestPrice'), t('featCancel')].map((line) => <li key={line}><IconCheck size={16} />{line}</li>)}
          </ul>
          <button className="btn btn--primary btn--block" disabled={!plans || busy !== '' || plans.pro.current} onClick={() => plans && buy(plans.pro.id)}>{t('getPro')}</button>
        </div>
      </div>
      <div className="section-label">{t('topUps')}</div>
      <div className="packs">
        {(plans?.packs ?? []).map((pack) => (
          <button key={pack.id} className="pack" disabled={busy !== ''} onClick={() => buy(pack.id)}>
            <strong>${pack.price}</strong>
            <span>{t('credits', { n: pack.credits.toLocaleString() })}{pack.videos >= 1 ? ` · ${pack.videos === 1 ? t('approxVideo') : t('approxVideos', { n: pack.videos })}` : ''}</span>
            {pack.bonus > 0 && <span className="pack__bonus">{t('plusBonus', { n: pack.bonus.toLocaleString() })}</span>}
          </button>
        ))}
      </div>
      <div className="faq">
        <div className="section-label">{t('faq')}</div>
        <details><summary>{t('faqCreditQ')}</summary><p>{t('faqCreditA', { chat: me?.prices.fast ?? '—', video: me?.prices.video[15] ?? '—' })}</p></details>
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
  return (
    <Modal onClose={closeModal} label={pro ? t('welcomePro') : t('creditsAdded')}>
      <div className="thanks">
        <Mark size={44} tile thinking={!arrived} />
        <h2 className="modal__title">{pro ? t('welcomePro') : t('creditsAdded')}</h2>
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

function shortDate(value: string | null, lang: string): string {
  if (!value) return '';
  try { return new Date(value).toLocaleDateString(lang === 'ar' ? 'ar' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch { return ''; }
}

export function BillingModal() {
  useT();
  const lang = useLang();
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
  const end = shortDate(active?.currentPeriodEnd ?? null, lang);
  return (
    <Modal onClose={closeModal} label={t('billing')}>
      <h2 className="modal__title">{t('billing')}</h2>
      <div className="settings-row">
        <span>{t('plan')}</span>
        <span className="billing__plan">
          {active ? <>{t('proPlan')} <span className="tag">{active.status === 'active' && active.autoRenew ? t('renewsOn', { d: end }) : t('endsOn', { d: end })}</span></> : t('freePlan')}
        </span>
      </div>
      <div className="settings-row">
        <span>{t('credits', { n: (me?.credits ?? 0).toLocaleString() })}</span>
        <button className="btn btn--line btn--sm" onClick={() => openModal({ type: 'upgrade' })}>{active ? t('buyCredits') : t('upgrade')}</button>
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
              <span>{payment.kind.startsWith('subscription') ? t('proMonth') : t('credits', { n: payment.creditsGranted.toLocaleString() })}</span>
              <span className="billing__meta">{shortDate(payment.createdAt, lang)} · ${payment.amountUsd.toFixed(2)}{payment.status !== 'paid' ? ` · ${t('refunded')}` : ''}</span>
            </div>
          ))}
      </div>
      {me?.user && <p className="billing__note">{t('receiptsEmailed', { email: me.user.email })}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Settings: language, theme, version, sign out.                                                                 */

export type Theme = 'light' | 'dark' | 'system';
export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#121216' : '#ffffff');
}
export function readTheme(): Theme {
  try { const value = localStorage.getItem('aiwebvideo_theme'); return value === 'dark' || value === 'system' ? value : 'light'; } catch { return 'light'; }
}

export function SettingsModal() {
  useT();
  const lang = useLang();
  const me = useStore((s) => s.me);
  const [theme, setTheme] = useState<Theme>(readTheme());
  const [version, setVersion] = useState('');
  useEffect(() => { api.health().then((h) => setVersion(h.commit)).catch(() => setVersion('')); }, []);
  const chooseTheme = (value: Theme) => {
    setTheme(value);
    try { localStorage.setItem('aiwebvideo_theme', value); } catch { /* ignore */ }
    applyTheme(value);
  };
  return (
    <Modal onClose={closeModal} label={t('settings')}>
      <h2 className="modal__title">{t('settings')}</h2>
      {me?.user && <div className="settings-row"><span>{t('account')}</span><span style={{ color: 'var(--ink-2)' }}>{me.user.email}</span></div>}
      <div className="settings-row">
        <span>{t('language')}</span>
        <div className="seg">
          {(['en', 'ar'] as Lang[]).map((value) => (
            <button key={value} aria-pressed={lang === value} onClick={() => setLang(value)}>{value === 'en' ? 'English' : 'العربية'}</button>
          ))}
        </div>
      </div>
      <div className="settings-row">
        <span>{t('theme')}</span>
        <div className="seg">
          {(['light', 'dark', 'system'] as Theme[]).map((value) => (
            <button key={value} aria-pressed={theme === value} onClick={() => chooseTheme(value)}>{t(value)}</button>
          ))}
        </div>
      </div>
      <div className="settings-row">
        <span>{t('help')}</span>
        <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>
      </div>
      <div className="settings-row">
        <span style={{ display: 'flex', gap: 12 }}>
          <button className="link" onClick={() => openModal({ type: 'legal', id: 'terms' })}>{t('terms')}</button>
          <button className="link" onClick={() => openModal({ type: 'legal', id: 'privacy' })}>{t('privacy')}</button>
          <button className="link" onClick={() => openModal({ type: 'legal', id: 'refund' })}>{t('refund')}</button>
        </span>
        <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>{version ? t('version', { v: version }) : ''}</span>
      </div>
      {me?.user && <button className="btn btn--line btn--block" style={{ marginTop: 16 }} onClick={() => void logout()}>{t('logout')}</button>}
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
