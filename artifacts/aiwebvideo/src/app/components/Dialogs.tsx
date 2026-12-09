import { useEffect, useState, type CSSProperties } from 'react';
import { Modal } from './Modal';
import { Mark } from './Logo';
import { IconBolt, IconCheck, IconLock, IconRetry } from '../icons';
import { t, useT } from '../i18n';
import { api, type Catalog, type MemoryState } from '../api';
import { checkout, closeModal, loadChats, loadMe, logout, newChat, openModal, openPage, toast, useStore } from '../store';
import { legalDocs } from '../../../../api-server/src/linklest/legal';
import { BRAND } from '../../lib/brand';
import { expiryText, prewarmCheckout } from './Checkout';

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

function longDate(value: string | null | undefined): string {
  if (!value) return '';
  try { return new Date(value).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); } catch { return ''; }
}

/** A plan price set like a price tag: the dollars large, the cents raised. Screen readers hear the full amount. */
function Price({ value }: { value: number }) {
  const [whole, cents] = value.toFixed(2).split('.');
  return (
    <div className="price" aria-label={`$${value.toFixed(2)} ${t('perMonthLong').trim()}`}>
      <span className="price__amount" aria-hidden><span className="price__cur">$</span>{whole}<span className="price__cents">.{cents}</span></span>
      {' '}<span className="price__per" aria-hidden>{t('perMonthLong').trim()}</span>
    </div>
  );
}

/**
 * The three plans side by side on one panel. The popular plan is the dark slab that stands out of it; a bar under
 * each price shows how much use the plan gives next to the biggest one (it fills when the window opens).
 */
export function PlanCards({ catalog }: { catalog: Catalog | null }) {
  useT();
  const member = Boolean(catalog?.currentPlan?.autoRenew);
  const plans = catalog?.plans ?? [];
  const most = Math.max(1, ...plans.map((plan) => plan.credits));
  return (
    <div className={`plans plans--3${catalog ? '' : ' plans--loading'}`}>
      {plans.map((plan) => (
        <section key={plan.id} aria-label={plan.name} className={`plan${plan.popular ? ' plan--popular' : ''}${plan.current ? ' plan--current' : ''}`}>
          <div className="plan__top">
            <h3 className="plan__name">{plan.name}</h3>
            {plan.current ? <span className="plan__tag plan__tag--current">{t('yourPlan')}</span> : plan.popular && <span className="plan__tag">{t('mostPopular')}</span>}
          </div>
          <p className="plan__tagline">{plan.tagline}</p>
          <Price value={plan.price} />
          <div className="plan__credits"><strong>{plan.credits.toLocaleString('en-US')}</strong> {t('creditsEveryMonth')}</div>
          <div className="plan__meter" role="img" aria-label={t('usageVsFree', { n: plan.usageVsFree })}>
            <span style={{ '--fill': `${Math.max(6, Math.round((plan.credits / most) * 100))}%` } as CSSProperties} />
          </div>
          <div className="plan__usage">{t('usageVsFree', { n: plan.usageVsFree })}</div>
          <button className={`btn btn--block plan__cta ${plan.current ? 'btn--ghost' : plan.popular ? 'btn--primary' : 'btn--line'}`} disabled={plan.current || !plan.available} onClick={() => void checkout(plan.id)}>
            {plan.current ? t('currentPlan') : !plan.available ? t('smallerPlan') : member ? t('upgradeTo', { name: plan.name }) : t('getPlan', { name: plan.name })}
          </button>
          <ul className="plan__points">{plan.points.map((line) => <li key={line}><IconCheck size={15} />{line}</li>)}</ul>
        </section>
      ))}
      {!catalog && [0, 1, 2].map((key) => <div key={key} className="plan plan--skeleton" />)}
    </div>
  );
}

/** Extra credits for members whose plan credits ran out: one row, the middle pack is the best value. */
export function TopupCards({ catalog }: { catalog: Catalog | null }) {
  useT();
  return (
    <div className="packs">
      {(catalog?.topups ?? []).map((pack, index) => (
        <button key={pack.id} className={`pack${index === 1 ? ' pack--best' : ''}`} onClick={() => void checkout(pack.id)}>
          {index === 1 && <span className="pack__tag">{t('bestValue')}</span>}
          <span className="pack__credits">{pack.credits.toLocaleString('en-US')}</span>
          <span className="pack__label">{t('credits', { n: '' }).trim()}</span>
          <span className="pack__buy">{t('buyFor', { price: `$${pack.price}` })}</span>
        </button>
      ))}
    </div>
  );
}

/** What every payment promises, in one quiet line. */
export function PlanTrust() {
  useT();
  return (
    <div className="plans-trust">
      <span><IconLock size={15} />{t('trustSecure')}</span>
      <span><IconRetry size={15} />{t('trustCancel')}</span>
      <span><IconBolt size={15} />{t('trustInstant')}</span>
    </div>
  );
}

export function CurrentPlanBanner({ catalog }: { catalog: Catalog | null }) {
  useT();
  const current = catalog?.currentPlan;
  if (!current) return null;
  return (
    <div className="plan-banner">
      <span className="plan-banner__icon"><Mark size={22} tile /></span>
      <div className="plan-banner__text">
        <strong>{t('onPlan', { name: current.name })}</strong>
        <span>{t('credits', { n: current.credits.toLocaleString('en-US') })}{t('everyMonthShort')} · {current.autoRenew ? t('renewsOn', { d: longDate(current.periodEnd) }) : t('endsOn', { d: longDate(current.periodEnd) })}</span>
      </div>
      <button className="link" onClick={() => openModal({ type: 'settings', tab: 'billing' })}>{t('manage')}</button>
    </div>
  );
}

export function UpgradeModal({ topup = false, needed = 0 }: { topup?: boolean; needed?: number }) {
  useT();
  const me = useStore((s) => s.me);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    api.plans().then(setCatalog).catch(() => setCatalog(null));
    if (me?.user) prewarmCheckout();
  }, [me?.user?.id]);
  const member = Boolean(catalog?.member);
  return (
    <Modal onClose={closeModal} wide label={t('plansTitle')} className="plans-modal">
      <div className="plans-head">
        <h2 className="modal__title">{topup ? t('outOfPlanCredits') : member ? t('upgradeTitle') : t('plansTitle')}</h2>
        <p className="modal__sub">{member ? t('memberSub') : topup ? t('plansSubTopup') : t('plansSub')}</p>
        {needed > 0 && <p className="plans-need"><IconBolt size={15} />{t('needMore', { n: needed.toLocaleString('en-US') })}</p>}
      </div>
      <CurrentPlanBanner catalog={catalog} />
      {/* Extra credits are one-time and cost more per credit than any plan: offered to everyone, first when asked for. */}
      {topup && (
        <section className="plans-section">
          <h3 className="plans-section__title">{t('buyCreditsNow')}</h3>
          <TopupCards catalog={catalog} />
        </section>
      )}
      <section className="plans-section">
        {topup && <h3 className="plans-section__title">{member ? t('orUpgrade') : t('choosePlan')}</h3>}
        {topup && !member && <p className="plans-note">{t('topUpVsPlan')}</p>}
        <PlanCards catalog={catalog} />
      </section>
      {!topup && (
        <section className="plans-section">
          <h3 className="plans-section__title">{member ? t('buyCreditsNow') : t('orBuyOnce')}</h3>
          <p className="plans-note">{t('topUpVsPlan')}</p>
          <TopupCards catalog={catalog} />
        </section>
      )}
      <PlanTrust />
      <div className="faq faq--plans">
        <h3 className="plans-section__title">{t('faq')}</h3>
        <details><summary>{t('faqCreditQ')}</summary><p>{t('faqCreditA', { chat: me?.prices.fast ?? '—', video: (me?.prices.linkVideo ?? me?.prices.video[15] ?? 0).toLocaleString('en-US') })}</p></details>
        <details><summary>{t('faqUpgradeQ')}</summary><p>{t('faqUpgradeA')}</p></details>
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

type Subscription = { id: string; plan: string; status: string; autoRenew: boolean; currentPeriodEnd: string | null; source?: 'card' | 'paypal'; card?: { brand: string; lastDigits: string } | null };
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
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [cards, setCards] = useState<Array<{ id: string; brand: string; lastDigits: string; expiry: string | null }>>([]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => {
    api.subscriptions().then((data) => setSubs(data.subscriptions)).catch(() => setSubs([]));
    api.billingHistory().then((data) => setPayments(data.payments.filter((p) => p.status !== 'pending'))).catch(() => setPayments([]));
    api.plans().then(setCatalog).catch(() => setCatalog(null));
    api.savedCards().then((data) => setCards(data.methods)).catch(() => setCards([]));
  };
  useEffect(load, []);
  const active = subs?.find((sub) => sub.status === 'active' || (sub.status === 'cancelled' && Boolean(sub.currentPeriodEnd) && new Date(sub.currentPeriodEnd!) > new Date()));
  const renewing = Boolean(active && active.status === 'active' && active.autoRenew);
  const end = longDate(active?.currentPeriodEnd ?? null);
  const current = catalog?.currentPlan;
  const turnOff = async () => {
    if (!active) return;
    setBusy(true);
    try { await api.cancelSubscription(active.id); toast(t('autoRenewOffOk', { d: end })); setConfirming(false); load(); void loadMe(); }
    catch { toast(t('errGeneric')); }
    setBusy(false);
  };
  const turnOn = async () => {
    if (!active) return;
    setBusy(true);
    try { await api.resumeSubscription(active.id); toast(t('autoRenewOnOk')); load(); void loadMe(); }
    catch { toast(t('cannotResume')); }
    setBusy(false);
  };
  const removeCard = async (id: string) => {
    try { await api.removeCard(id); setCards((list) => list.filter((card) => card.id !== id)); toast(t('cardRemoved')); }
    catch { toast(t('errGeneric')); }
  };
  return (
    <div className="billing">
      <div className="billing-plan">
        <div className="billing-plan__head">
          <div>
            <div className="billing-plan__label">{t('currentPlanLabel')}</div>
            <div className="billing-plan__name">{active ? (current?.name ?? planName(active.plan)) : t('freePlan')}</div>
          </div>
          {active && current && <div className="billing-plan__price">${current.price}<small>{t('perMonth')}</small></div>}
        </div>
        {active ? (
          <>
            <div className="billing-plan__facts">
              <span>{t('credits', { n: (current?.credits ?? 0).toLocaleString('en-US') })}{t('everyMonthShort')}</span>
              <span>{renewing ? t('renewsOn', { d: end }) : t('endsOn', { d: end })}</span>
              <span>{active.card ? `${active.card.brand} •••• ${active.card.lastDigits}` : active.source === 'card' ? t('savedCard') : 'PayPal'}</span>
            </div>
            <div className="billing-toggle">
              <div>
                <strong>{t('autoRenew')}</strong>
                <span className="muted small">{renewing ? t('autoRenewOnSub', { d: end }) : active.source === 'card' ? t('autoRenewOffCard', { d: end }) : t('autoRenewOffPaypal', { d: end })}</span>
              </div>
              <button className={`switch${renewing ? ' is-on' : ''}`} role="switch" aria-checked={renewing} aria-label={t('autoRenew')} disabled={busy || (!renewing && active.source !== 'card')}
                onClick={() => (renewing ? setConfirming(true) : void turnOn())}><i /></button>
            </div>
            {confirming && (
              <div className="billing__confirm" role="alert">
                <p>{t('autoRenewOffConfirm', { d: end })}</p>
                <div className="billing__actions">
                  <button className="btn btn--line" onClick={() => setConfirming(false)} disabled={busy}>{t('keepPlan')}</button>
                  <button className="btn btn--danger" onClick={() => void turnOff()} disabled={busy}>{t('turnOff')}</button>
                </div>
              </div>
            )}
            <div className="billing-plan__actions">
              <button className="btn btn--primary btn--sm" onClick={() => openModal({ type: 'upgrade' })}>{t('changePlan')}</button>
              <button className="btn btn--line btn--sm" onClick={() => openModal({ type: 'upgrade', topup: true })}>{t('buyCredits')}</button>
            </div>
          </>
        ) : (
          <div className="billing-plan__actions">
            <span className="muted small">{t('freePlanSub', { n: (me?.credits ?? 0).toLocaleString('en-US') })}</span>
            <button className="btn btn--primary btn--sm" onClick={() => openModal({ type: 'upgrade' })}>{t('seePlans')}</button>
          </div>
        )}
      </div>

      <div className="section-label">{t('paymentMethods')}</div>
      <div className="billing__list">
        {cards.length === 0 ? <div className="billing__empty">{t('noCards')}</div> : cards.map((card) => (
          <div key={card.id} className="billing__item">
            <span><strong>{card.brand}</strong> •••• {card.lastDigits}{card.expiry ? <span className="muted small"> · {expiryText(card.expiry)}</span> : null}</span>
            <button className="link" onClick={() => void removeCard(card.id)}>{t('remove')}</button>
          </div>
        ))}
      </div>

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
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Settings: language, version, sign out. (One light theme: there is nothing to choose.)                          */

type SettingsTab = 'general' | 'account' | 'memory' | 'usage' | 'billing' | 'data';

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
        {/* Only where a day's free messages are actually given (the cockpit decides). */}
        {(me?.prices?.freeDaily ?? 0) > 0 && <div className="usage__card"><span>{t('freeToday')}</span><strong>{Number(me?.freeMessagesLeft ?? '0')}</strong><small>{t('messagesLeft')}</small></div>}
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

/** Memory: every note the assistant keeps about this account, with a switch, a Forget on each and Forget everything. */
function MemoryPanel() {
  useT();
  const [state, setState] = useState<MemoryState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.memory().then(setState).catch(() => setState({ enabled: true, notes: [] })); }, []);
  const run = async (call: () => Promise<MemoryState>) => {
    setBusy(true);
    try { setState(await call()); } catch { toast(t('errGeneric')); }
    setBusy(false);
  };
  return (
    <div className="memory">
      <p className="muted small">{t('memoryIntro')}</p>
      <label className="settings-row memory__switch">
        <span>{t('memoryOn')}</span>
        <input type="checkbox" role="switch" checked={state?.enabled ?? true} disabled={!state || busy} onChange={(event) => void run(() => api.setMemory(event.target.checked))} />
      </label>
      {state && state.notes.length === 0 && <p className="memory__empty">{t('memoryEmpty')}</p>}
      <ul className="memory__list">
        {(state?.notes ?? []).map((item) => (
          <li key={item.id}>
            <span dir="auto">{item.note}</span>
            <button className="link" disabled={busy} onClick={() => void run(() => api.forgetMemory(item.id))}>{t('memoryForget')}</button>
          </li>
        ))}
      </ul>
      {state && state.notes.length > 0 && <button className="btn btn--line btn--sm" disabled={busy} onClick={() => void run(() => api.clearMemory())}>{t('memoryClear')}</button>}
      <p className="muted small">{t('memoryNever')}</p>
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
  const [version, setVersion] = useState('');
  useEffect(() => { api.health().then((h) => setVersion(h.commit)).catch(() => setVersion('')); }, []);
  const tabs: Array<[SettingsTab, string]> = me?.user
    ? [['general', t('general')], ['account', t('account')], ['memory', t('memory')], ['usage', t('usage')], ['billing', t('billing')], ['data', t('dataControls')]]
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
          {tab === 'memory' && <MemoryPanel />}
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
